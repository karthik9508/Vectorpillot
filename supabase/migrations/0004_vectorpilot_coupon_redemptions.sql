-- VectorPilot private coupon redemption limits
--
-- Tracks per-order coupon reservations so a private coupon can be claimed by at
-- most a fixed number of distinct accounts (the app passes the limit; the
-- server-side billing code uses 50). Pending reservations expire after 24 hours
-- unless confirmed by a verified payment or explicitly released on checkout
-- dismissal/failure. Apply after 0003 in the Supabase SQL Editor or with
-- `supabase db push`.

create table if not exists public.coupon_redemptions (
  id uuid primary key default gen_random_uuid(),
  coupon_hash text not null check (char_length(coupon_hash) = 64),
  user_id uuid not null references auth.users (id) on delete cascade,
  order_id text not null unique check (char_length(order_id) between 1 and 200),
  payment_id text unique,
  status text not null default 'pending'
    check (status in ('pending', 'redeemed', 'expired', 'released')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  redeemed_at timestamptz
);

create index if not exists coupon_redemptions_coupon_status_idx
  on public.coupon_redemptions (coupon_hash, status);
create index if not exists coupon_redemptions_user_coupon_idx
  on public.coupon_redemptions (user_id, coupon_hash);
create unique index if not exists coupon_redemptions_one_redeemed_per_user_idx
  on public.coupon_redemptions (coupon_hash, user_id)
  where status = 'redeemed';

alter table public.coupon_redemptions enable row level security;
revoke all on table public.coupon_redemptions from anon, authenticated;
grant all on table public.coupon_redemptions to service_role;

-- Returns whether the account can still claim this coupon without consuming a
-- reservation. Accounts with an active pending reservation keep their slot.
create or replace function public.coupon_redemption_status(
  p_coupon_hash text,
  p_user_id uuid,
  p_max_users integer
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_already_redeemed boolean;
  v_user_active boolean;
  v_claimed integer;
begin
  if p_user_id is null
     or p_coupon_hash is null
     or p_max_users is null
     or p_max_users < 1
     or char_length(btrim(p_coupon_hash)) <> 64 then
    raise exception 'Invalid coupon status request' using errcode = '22023';
  end if;

  select exists (
    select 1
    from public.coupon_redemptions r
    where r.coupon_hash = p_coupon_hash
      and r.user_id = p_user_id
      and r.status = 'redeemed'
  ) into v_already_redeemed;

  if v_already_redeemed then
    return jsonb_build_object(
      'available', false,
      'reason', 'already_redeemed',
      'remaining', 0
    );
  end if;

  select exists (
    select 1
    from public.coupon_redemptions r
    where r.coupon_hash = p_coupon_hash
      and r.user_id = p_user_id
      and r.status = 'pending'
      and r.created_at > now() - interval '24 hours'
  ) into v_user_active;

  select count(distinct r.user_id) into v_claimed
  from public.coupon_redemptions r
  where r.coupon_hash = p_coupon_hash
    and (
      r.status = 'redeemed'
      or (r.status = 'pending' and r.created_at > now() - interval '24 hours')
    );

  return jsonb_build_object(
    'available', (v_user_active or v_claimed < p_max_users),
    'reason', case
      when (v_user_active or v_claimed < p_max_users) then 'available'
      else 'limit_reached'
    end,
    'remaining', greatest(0, p_max_users - v_claimed)
  );
end;
$$;

revoke all on function public.coupon_redemption_status(
  text, uuid, integer
) from public, anon, authenticated;
grant execute on function public.coupon_redemption_status(
  text, uuid, integer
) to service_role;

-- Atomically reserves one account slot for an order if the coupon still has
-- capacity. One account cannot redeem the same coupon twice, and all accounts
-- with an active reservation or completed redemption count toward the cap.
create or replace function public.reserve_coupon_redemption(
  p_coupon_hash text,
  p_user_id uuid,
  p_order_id text,
  p_max_users integer
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ttl interval := interval '24 hours';
  v_claimed integer;
begin
  if p_user_id is null
     or p_coupon_hash is null
     or p_order_id is null
     or p_max_users is null
     or p_max_users < 1
     or char_length(btrim(p_coupon_hash)) <> 64
     or char_length(btrim(p_order_id)) < 1 then
    raise exception 'Invalid coupon reservation request' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_coupon_hash, 0));

  update public.coupon_redemptions r
     set status = 'expired',
         updated_at = now()
   where r.coupon_hash = p_coupon_hash
     and r.status = 'pending'
     and r.created_at <= now() - v_ttl;

  if exists (
    select 1
    from public.coupon_redemptions r
    where r.coupon_hash = p_coupon_hash
      and r.user_id = p_user_id
      and r.status = 'redeemed'
  ) then
    return jsonb_build_object('status', 'already_redeemed');
  end if;

  -- Keep at most one active pending reservation per account; the account's
  -- existing slot is not lost because it still owns that pending row.
  update public.coupon_redemptions r
     set status = 'expired',
         updated_at = now()
   where r.coupon_hash = p_coupon_hash
     and r.user_id = p_user_id
     and r.status = 'pending';

  select count(distinct r.user_id) into v_claimed
  from public.coupon_redemptions r
  where r.coupon_hash = p_coupon_hash
    and (
      r.status = 'redeemed'
      or (r.status = 'pending' and r.created_at > now() - v_ttl)
    );

  if v_claimed >= p_max_users then
    return jsonb_build_object('status', 'limit_reached', 'remaining', 0);
  end if;

  insert into public.coupon_redemptions (
    coupon_hash,
    user_id,
    order_id,
    status
  )
  values (
    p_coupon_hash,
    p_user_id,
    p_order_id,
    'pending'
  );

  return jsonb_build_object('status', 'reserved');
end;
$$;

revoke all on function public.reserve_coupon_redemption(
  text, uuid, text, integer
) from public, anon, authenticated;
grant execute on function public.reserve_coupon_redemption(
  text, uuid, text, integer
) to service_role;

-- Confirms the reservation tied to a verified Razorpay order/payment. Safe to
-- call repeatedly for the same order (idempotent on already-redeemed rows).
create or replace function public.confirm_coupon_redemption(
  p_order_id text,
  p_user_id uuid,
  p_payment_id text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_coupon_hash text;
  v_row public.coupon_redemptions%rowtype;
  v_other_redeemed boolean;
begin
  if p_order_id is null
     or p_user_id is null
     or p_payment_id is null
     or char_length(btrim(p_order_id)) < 1
     or char_length(btrim(p_payment_id)) < 1 then
    raise exception 'Invalid coupon confirmation request' using errcode = '22023';
  end if;

  select r.coupon_hash into v_coupon_hash
  from public.coupon_redemptions r
  where r.order_id = p_order_id;

  if not found then
    return jsonb_build_object('status', 'missing');
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_coupon_hash, 0));

  select * into v_row
  from public.coupon_redemptions r
  where r.order_id = p_order_id
  for update;

  if not found then
    return jsonb_build_object('status', 'missing');
  end if;

  if v_row.user_id <> p_user_id then
    return jsonb_build_object('status', 'mismatch');
  end if;

  if v_row.status = 'redeemed' then
    return jsonb_build_object('status', 'already_redeemed');
  end if;

  select exists (
    select 1
    from public.coupon_redemptions r
    where r.coupon_hash = v_row.coupon_hash
      and r.user_id = p_user_id
      and r.status = 'redeemed'
      and r.order_id <> p_order_id
  ) into v_other_redeemed;

  if v_other_redeemed then
    return jsonb_build_object('status', 'already_redeemed_other');
  end if;

  update public.coupon_redemptions r
     set status = 'redeemed',
         payment_id = p_payment_id,
         redeemed_at = now(),
         updated_at = now()
   where r.id = v_row.id;

  update public.coupon_redemptions r
     set status = 'expired',
         updated_at = now()
   where r.coupon_hash = v_row.coupon_hash
     and r.user_id = p_user_id
     and r.status = 'pending'
     and r.id <> v_row.id;

  return jsonb_build_object('status', 'redeemed');
end;
$$;

revoke all on function public.confirm_coupon_redemption(
  text, uuid, text
) from public, anon, authenticated;
grant execute on function public.confirm_coupon_redemption(
  text, uuid, text
) to service_role;

-- Frees an unpaid pending reservation when checkout is dismissed or fails.
create or replace function public.release_coupon_redemption(
  p_order_id text,
  p_user_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_coupon_hash text;
  v_updated integer;
begin
  if p_order_id is null
     or p_user_id is null
     or char_length(btrim(p_order_id)) < 1 then
    raise exception 'Invalid coupon release request' using errcode = '22023';
  end if;

  select r.coupon_hash into v_coupon_hash
  from public.coupon_redemptions r
  where r.order_id = p_order_id
    and r.user_id = p_user_id;

  if not found then
    return jsonb_build_object('status', 'noop');
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_coupon_hash, 0));

  update public.coupon_redemptions r
     set status = 'released',
         updated_at = now()
   where r.order_id = p_order_id
     and r.user_id = p_user_id
     and r.status = 'pending';

  get diagnostics v_updated = row_count;

  return jsonb_build_object(
    'status', case when v_updated > 0 then 'released' else 'noop' end
  );
end;
$$;

revoke all on function public.release_coupon_redemption(
  text, uuid
) from public, anon, authenticated;
grant execute on function public.release_coupon_redemption(
  text, uuid
) to service_role;

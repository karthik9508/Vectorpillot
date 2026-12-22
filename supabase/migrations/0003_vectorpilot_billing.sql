-- VectorPilot plans & export limits (Free / Pro)
--
-- Free accounts can export 3 distinct designs per calendar month (IST). Pro
-- accounts have unlimited exports while their subscription is active.
-- Apply this migration in the Supabase SQL Editor or with `supabase db push`.

create table if not exists public.subscriptions (
  user_id uuid primary key references auth.users (id) on delete cascade,
  plan text not null default 'pro' check (plan in ('free', 'pro')),
  billing_interval text not null check (billing_interval in ('monthly', 'yearly')),
  started_at timestamptz not null default now(),
  expires_at timestamptz not null,
  razorpay_order_id text,
  razorpay_payment_id text,
  updated_at timestamptz not null default now()
);

alter table public.subscriptions enable row level security;

revoke all on table public.subscriptions from anon, authenticated;
grant select on table public.subscriptions to authenticated;
grant all on table public.subscriptions to service_role;

drop policy if exists "Users can read their own subscription" on public.subscriptions;
create policy "Users can read their own subscription"
  on public.subscriptions for select
  to authenticated
  using ((select auth.uid()) = user_id);

-- One row per (owner, month, design). Exporting the same design in several
-- formats within the same month only counts once.
create table if not exists public.design_exports (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  design_key text not null check (char_length(design_key) between 1 and 120),
  period text not null check (period ~ '^[0-9]{4}-[0-9]{2}$'),
  created_at timestamptz not null default now(),
  unique (owner_id, period, design_key)
);

create index if not exists design_exports_owner_period_idx
  on public.design_exports (owner_id, period);

alter table public.design_exports enable row level security;

revoke all on table public.design_exports from anon, authenticated;
grant select on table public.design_exports to authenticated;
grant all on table public.design_exports to service_role;

drop policy if exists "Users can read their own export usage" on public.design_exports;
create policy "Users can read their own export usage"
  on public.design_exports for select
  to authenticated
  using ((select auth.uid()) = owner_id);

-- Payment receipts created by verified Razorpay orders.
create table if not exists public.billing_payments (
  payment_id text primary key,
  order_id text not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  interval text not null check (interval in ('monthly', 'yearly')),
  amount integer not null check (amount > 0),
  currency text not null default 'INR',
  status text not null default 'captured',
  period_start timestamptz not null default now(),
  period_end timestamptz not null,
  created_at timestamptz not null default now()
);

alter table public.billing_payments enable row level security;

revoke all on table public.billing_payments from anon, authenticated;
grant select on table public.billing_payments to authenticated;
grant all on table public.billing_payments to service_role;

drop policy if exists "Users can read their own payments" on public.billing_payments;
create policy "Users can read their own payments"
  on public.billing_payments for select
  to authenticated
  using ((select auth.uid()) = user_id);

-- Atomically checks the caller's plan/usage and records one design export.
-- Returns JSON: { allowed, plan, interval, expiresAt, used, limit, period }.
create or replace function public.consume_design_export(p_design_key text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_period text := to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM');
  v_key text := left(coalesce(nullif(btrim(p_design_key), ''), 'untitled'), 120);
  v_plan text := 'free';
  v_interval text := null;
  v_expires timestamptz := null;
  v_pro boolean := false;
  v_used integer := 0;
  v_allowed boolean := false;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;

  select s.plan, s.billing_interval, s.expires_at,
         (s.plan = 'pro' and s.expires_at > now())
    into v_plan, v_interval, v_expires, v_pro
  from public.subscriptions s
  where s.user_id = v_uid;

  if not found then
    v_plan := 'free';
    v_interval := null;
    v_expires := null;
    v_pro := false;
  end if;

  if v_pro then
    v_plan := 'pro';
  end if;

  perform pg_advisory_xact_lock(hashtext(v_uid::text || ':' || v_period));

  select count(*)::int into v_used
  from public.design_exports e
  where e.owner_id = v_uid and e.period = v_period;

  if v_pro then
    v_allowed := true;
  elsif exists (
    select 1 from public.design_exports e
    where e.owner_id = v_uid
      and e.period = v_period
      and e.design_key = v_key
  ) then
    v_allowed := true;
  elsif v_used < 3 then
    insert into public.design_exports (owner_id, design_key, period)
    values (v_uid, v_key, v_period)
    on conflict (owner_id, period, design_key) do nothing;

    select count(*)::int into v_used
    from public.design_exports e
    where e.owner_id = v_uid and e.period = v_period;
    v_allowed := true;
  end if;

  return jsonb_build_object(
    'allowed', v_allowed,
    'plan', case when v_pro then 'pro' else 'free' end,
    'interval', case when v_pro then v_interval else null end,
    'expiresAt', case when v_pro then v_expires else null end,
    'used', v_used,
    'limit', case when v_pro then null else 3 end,
    'period', v_period
  );
end;
$$;

revoke all on function public.consume_design_export(text) from public, anon;
grant execute on function public.consume_design_export(text) to authenticated;

-- Moves a free user's export usage from an unsaved draft id to the saved
-- document id so saving a design does not count it twice in one month.
create or replace function public.transfer_design_export_key(
  p_old_key text,
  p_new_key text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_old text := left(coalesce(nullif(btrim(p_old_key), ''), 'untitled'), 120);
  v_new text := left(coalesce(nullif(btrim(p_new_key), ''), 'untitled'), 120);
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '28000';
  end if;
  if v_old = v_new then
    return;
  end if;

  delete from public.design_exports target
  using public.design_exports source
  where target.owner_id = v_uid
    and target.design_key = v_new
    and source.owner_id = v_uid
    and source.design_key = v_old
    and target.period = source.period;

  update public.design_exports
  set design_key = v_new
  where owner_id = v_uid and design_key = v_old;
end;
$$;

revoke all on function public.transfer_design_export_key(text, text) from public, anon;
grant execute on function public.transfer_design_export_key(text, text) to authenticated;

-- Activates or extends Pro for a verified Razorpay payment. Idempotent on
-- payment_id; only the service role (server-side billing routes) may call it.
create or replace function public.activate_pro_subscription(
  p_user_id uuid,
  p_interval text,
  p_payment_id text,
  p_order_id text,
  p_amount integer,
  p_currency text default 'INR'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := now();
  v_existing record;
  v_sub record;
  v_base timestamptz;
  v_start timestamptz;
  v_end timestamptz;
begin
  if p_interval not in ('monthly', 'yearly') then
    raise exception 'Invalid billing interval' using errcode = '22023';
  end if;

  select * into v_existing
  from public.billing_payments p
  where p.payment_id = p_payment_id;

  if found then
    if v_existing.user_id <> p_user_id then
      raise exception 'Payment belongs to a different account' using errcode = '42501';
    end if;
    select s.expires_at into v_end
    from public.subscriptions s
    where s.user_id = p_user_id;
    return jsonb_build_object(
      'status', 'already_processed',
      'plan', 'pro',
      'interval', p_interval,
      'expiresAt', v_end
    );
  end if;

  select * into v_sub
  from public.subscriptions s
  where s.user_id = p_user_id;

  if v_sub.user_id is not null
     and v_sub.plan = 'pro'
     and v_sub.expires_at > v_now then
    v_base := v_sub.expires_at;
    v_start := v_sub.started_at;
  else
    v_base := v_now;
    v_start := v_now;
  end if;

  if p_interval = 'monthly' then
    v_end := v_base + interval '1 month';
  else
    v_end := v_base + interval '1 year';
  end if;

  insert into public.billing_payments (
    payment_id,
    order_id,
    user_id,
    interval,
    amount,
    currency,
    period_start,
    period_end
  )
  values (
    p_payment_id,
    p_order_id,
    p_user_id,
    p_interval,
    p_amount,
    p_currency,
    v_base,
    v_end
  )
  on conflict (payment_id) do nothing;

  if not found then
    select s.expires_at into v_end
    from public.subscriptions s
    where s.user_id = p_user_id;
    return jsonb_build_object(
      'status', 'already_processed',
      'plan', 'pro',
      'interval', p_interval,
      'expiresAt', v_end
    );
  end if;

  insert into public.subscriptions (
    user_id,
    plan,
    billing_interval,
    started_at,
    expires_at,
    razorpay_order_id,
    razorpay_payment_id,
    updated_at
  )
  values (
    p_user_id,
    'pro',
    p_interval,
    v_start,
    v_end,
    p_order_id,
    p_payment_id,
    v_now
  )
  on conflict (user_id) do update set
    plan = 'pro',
    billing_interval = excluded.billing_interval,
    started_at = excluded.started_at,
    expires_at = excluded.expires_at,
    razorpay_order_id = excluded.razorpay_order_id,
    razorpay_payment_id = excluded.razorpay_payment_id,
    updated_at = excluded.updated_at;

  return jsonb_build_object(
    'status', 'activated',
    'plan', 'pro',
    'interval', p_interval,
    'expiresAt', v_end,
    'periodStart', v_base,
    'periodEnd', v_end
  );
end;
$$;

revoke all on function public.activate_pro_subscription(
  uuid, text, text, text, integer, text
) from public, anon, authenticated;
grant execute on function public.activate_pro_subscription(
  uuid, text, text, text, integer, text
) to service_role;

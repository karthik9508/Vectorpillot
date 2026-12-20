/**
 * Supabase Postgres document storage for the VectorPilot API.
 *
 * Documents live in the `public.documents` table (see
 * `supabase/migrations/0001_vectorpilot_documents.sql` and `0002_...`). Every
 * query carries the signed-in account's id and the table's row-level security
 * policies also enforce `owner_id = auth.uid()`, so one account can never read,
 * overwrite or delete another account's work. The authenticated Supabase
 * client is created per request by the route handler and passed in.
 *
 * Multi-page documents keep their page list in the optional `pages` column.
 * If a deployment has not applied that migration yet, the same data is stored
 * inside the artboard JSONB object as `_pages` so saves keep working.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { newId } from "@/lib/editor/factories";
import type { Artboard, Group, Page, Shape } from "@/lib/editor/types";
import {
  DOCUMENT_VERSION,
  sanitizeArtboard,
  sanitizeGroups,
  sanitizePages,
  sanitizeShapes,
  type DocumentInput,
  type DocumentSummary,
  type VectorPilotDocument,
} from "./model";

const TABLE = "documents";
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type StoredArtboard = Artboard & {
  /** Lightweight page count for document lists. */
  pageCount?: number;
  /** Legacy storage fallback when the `pages` column is unavailable. */
  _pages?: unknown;
};

type DocumentRow = {
  id: string;
  owner_id: string;
  name: string;
  artboard: StoredArtboard;
  groups: Group[] | null;
  shapes: Shape[] | null;
  pages?: unknown;
  shape_count: number | null;
  version: number | null;
  created_at: string;
  updated_at: string;
};

type SummaryRow = Pick<
  DocumentRow,
  "id" | "name" | "artboard" | "shape_count" | "updated_at"
>;

type DocumentWrite = {
  version: number;
  name: string;
  artboard: StoredArtboard;
  groups: Group[];
  shapes: Shape[];
  shape_count: number;
  updated_at: string;
  pages?: Page[];
};

/** Cached once a deployment reports whether the `pages` column exists. */
let pagesColumnAvailable: boolean | null = null;

function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}

function resolvePages(row: DocumentRow): Page[] {
  const storedPages =
    Array.isArray(row.pages) && row.pages.length > 0
      ? row.pages
      : Array.isArray(row.artboard?._pages) && row.artboard._pages.length > 0
        ? row.artboard._pages
        : null;

  if (storedPages) {
    const pages = sanitizePages(storedPages);
    if (pages.length > 0) return pages;
  }

  const artboard = sanitizeArtboard(row.artboard);
  const groups = sanitizeGroups(row.groups ?? []);
  const groupIds = new Set(groups.map((group) => group.id));
  const shapes = sanitizeShapes(row.shapes ?? [], groupIds);

  return [{ id: newId(), name: "Page 1", artboard, groups, shapes }];
}

function mapRow(row: DocumentRow): VectorPilotDocument {
  const pages = resolvePages(row);
  const primary = pages[0];

  return {
    version: row.version ?? DOCUMENT_VERSION,
    id: row.id,
    ownerId: row.owner_id,
    name: row.name,
    artboard: primary.artboard,
    groups: primary.groups,
    shapes: primary.shapes,
    pages,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapSummary(row: SummaryRow): DocumentSummary {
  const rawCount = row.artboard?.pageCount;
  const pageCount =
    typeof rawCount === "number" && Number.isFinite(rawCount)
      ? Math.max(1, Math.floor(rawCount))
      : 1;

  return {
    id: row.id,
    name: row.name,
    artboard: sanitizeArtboard(row.artboard),
    shapeCount: row.shape_count ?? 0,
    pageCount,
    updatedAt: row.updated_at,
  };
}

/** Lists the signed-in account's saved documents, newest first. */
export async function listDocuments(
  client: SupabaseClient,
  ownerId: string,
): Promise<DocumentSummary[]> {
  const { data, error } = await client
    .from(TABLE)
    .select("id, name, artboard, shape_count, updated_at")
    .eq("owner_id", ownerId)
    .order("updated_at", { ascending: false });

  if (error) throw error;
  return ((data ?? []) as SummaryRow[]).map(mapSummary);
}

/** Loads one full document owned by the signed-in account. */
export async function getDocument(
  client: SupabaseClient,
  ownerId: string,
  id: string,
): Promise<VectorPilotDocument | null> {
  if (!isUuid(id)) return null;

  const { data, error } = await client
    .from(TABLE)
    .select("*")
    .eq("id", id)
    .eq("owner_id", ownerId)
    .maybeSingle();

  if (error) throw error;
  return data ? mapRow(data as DocumentRow) : null;
}

function buildWrite(
  input: DocumentInput,
  now: string,
  includePagesColumn: boolean,
): DocumentWrite {
  const pages = input.pages.length > 0 ? input.pages : [];
  const primary = pages[0];

  if (!primary) {
    return {
      version: DOCUMENT_VERSION,
      name: input.name,
      artboard: input.artboard,
      groups: input.groups,
      shapes: input.shapes,
      shape_count: input.shapes.length,
      updated_at: now,
      ...(includePagesColumn ? { pages } : {}),
    };
  }

  const artboard: StoredArtboard = { ...primary.artboard };
  if (pages.length > 1) artboard.pageCount = pages.length;
  if (!includePagesColumn && pages.length > 1) artboard._pages = pages;

  return {
    version: DOCUMENT_VERSION,
    name: input.name,
    artboard,
    groups: primary.groups,
    shapes: primary.shapes,
    shape_count: pages.reduce(
      (total, page) => total + page.shapes.length,
      0,
    ),
    updated_at: now,
    ...(includePagesColumn ? { pages } : {}),
  };
}

function isMissingPagesColumn(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as {
    code?: unknown;
    message?: unknown;
    details?: unknown;
  };
  const code = typeof candidate.code === "string" ? candidate.code : "";
  if (code !== "42703" && code !== "PGRST204") return false;

  return /pages/i.test(
    `${candidate.message ?? ""} ${candidate.details ?? ""}`,
  );
}

async function persistWrite(
  client: SupabaseClient,
  ownerId: string,
  input: DocumentInput,
  write: DocumentWrite,
): Promise<VectorPilotDocument | null> {
  if (input.id !== undefined) {
    if (!isUuid(input.id)) return null;

    const { data: updated, error: updateError } = await client
      .from(TABLE)
      .update(write)
      .eq("id", input.id)
      .eq("owner_id", ownerId)
      .select("*")
      .maybeSingle();

    if (updateError) throw updateError;
    if (updated) return mapRow(updated as DocumentRow);

    // No visible row with that id: create the document under its supplied id.
    // If another account owns the id, the primary key rejects the insert and
    // we report it as not found instead of leaking its existence.
    const { data: created, error: insertError } = await client
      .from(TABLE)
      .insert({ id: input.id, owner_id: ownerId, ...write })
      .select("*")
      .single();

    if (insertError) {
      if (insertError.code === "23505") return null;
      throw insertError;
    }
    return mapRow(created as DocumentRow);
  }

  const { data: created, error: insertError } = await client
    .from(TABLE)
    .insert({ owner_id: ownerId, ...write })
    .select("*")
    .single();

  if (insertError) throw insertError;
  return mapRow(created as DocumentRow);
}

/**
 * Creates a document or updates an existing one. Returns null when a supplied
 * id already belongs to another account (or is not a valid document id), so a
 * guessed id can never overwrite someone else's work.
 */
export async function saveDocument(
  client: SupabaseClient,
  ownerId: string,
  input: DocumentInput,
): Promise<VectorPilotDocument | null> {
  const now = new Date().toISOString();

  if (pagesColumnAvailable !== false) {
    try {
      const saved = await persistWrite(
        client,
        ownerId,
        input,
        buildWrite(input, now, true),
      );
      pagesColumnAvailable = true;
      return saved;
    } catch (error) {
      if (!isMissingPagesColumn(error)) throw error;
      pagesColumnAvailable = false;
    }
  }

  return persistWrite(
    client,
    ownerId,
    input,
    buildWrite(input, now, false),
  );
}

/** Deletes one document owned by the signed-in account. */
export async function deleteDocument(
  client: SupabaseClient,
  ownerId: string,
  id: string,
): Promise<boolean> {
  if (!isUuid(id)) return false;

  const { data, error } = await client
    .from(TABLE)
    .delete()
    .eq("id", id)
    .eq("owner_id", ownerId)
    .select("id");

  if (error) throw error;
  return Array.isArray(data) && data.length > 0;
}

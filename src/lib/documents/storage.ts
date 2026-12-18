/**
 * Supabase Postgres document storage for the VectorPilot API.
 *
 * Documents live in the `public.documents` table (see
 * `supabase/migrations/0001_vectorpilot_documents.sql`). Every query carries
 * the signed-in account's id and the table's row-level security policies also
 * enforce `owner_id = auth.uid()`, so one account can never read, overwrite or
 * delete another account's work. The authenticated Supabase client is created
 * per request by the route handler and passed in.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Artboard, Group, Shape } from "@/lib/editor/types";
import {
  DOCUMENT_VERSION,
  type DocumentInput,
  type DocumentSummary,
  type VectorPilotDocument,
} from "./model";

const TABLE = "documents";
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type DocumentRow = {
  id: string;
  owner_id: string;
  name: string;
  artboard: Artboard;
  groups: Group[] | null;
  shapes: Shape[] | null;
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
  artboard: Artboard;
  groups: Group[];
  shapes: Shape[];
  shape_count: number;
  updated_at: string;
};

function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}

function mapRow(row: DocumentRow): VectorPilotDocument {
  return {
    version: row.version ?? DOCUMENT_VERSION,
    id: row.id,
    ownerId: row.owner_id,
    name: row.name,
    artboard: row.artboard,
    groups: row.groups ?? [],
    shapes: row.shapes ?? [],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapSummary(row: SummaryRow): DocumentSummary {
  return {
    id: row.id,
    name: row.name,
    artboard: row.artboard,
    shapeCount: row.shape_count ?? 0,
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
  const write: DocumentWrite = {
    version: DOCUMENT_VERSION,
    name: input.name,
    artboard: input.artboard,
    groups: input.groups,
    shapes: input.shapes,
    shape_count: input.shapes.length,
    updated_at: now,
  };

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

#!/usr/bin/env node
/**
 * Imports documents from the legacy `.data/documents.json` file store into the
 * Supabase Postgres `public.documents` table.
 *
 * Requires the service-role key (server-only — never expose it to the browser):
 *   NEXT_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
 *   SUPABASE_SERVICE_ROLE_KEY=<service-role-key>
 *
 * Usage:
 *   npm run import:documents -- --email you@example.com
 *   node --env-file=.env.local scripts/import-local-documents.mjs --email you@example.com [--file path]
 */

import { readFile } from "node:fs/promises";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function argValue(flag) {
  const index = process.argv.indexOf(flag);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function isoDate(value, fallback) {
  if (typeof value !== "string") return fallback;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? fallback : date.toISOString();
}

const email = (argValue("--email") ?? "").trim().toLowerCase();
const file = path.resolve(
  argValue("--file") ?? path.join(process.cwd(), ".data", "documents.json"),
);
const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

if (!email) {
  console.error("Missing required option: --email <account-email>");
  process.exit(1);
}
if (!url || !serviceKey) {
  console.error(
    "Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (for example in .env.local).",
  );
  process.exit(1);
}

let raw;
try {
  raw = JSON.parse(await readFile(file, "utf8"));
} catch (error) {
  console.error(`Could not read ${file}: ${error instanceof Error ? error.message : error}`);
  process.exit(1);
}

const documents = Array.isArray(raw?.documents) ? raw.documents : [];
if (documents.length === 0) {
  console.log(`No documents found in ${file}. Nothing to import.`);
  process.exit(0);
}

const supabase = createClient(url, serviceKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

async function findUserByEmail(targetEmail) {
  for (let page = 1; page <= 100; page += 1) {
    const { data, error } = await supabase.auth.admin.listUsers({
      page,
      perPage: 200,
    });
    if (error) throw error;
    const match = data.users.find(
      (user) => user.email?.toLowerCase() === targetEmail,
    );
    if (match) return match;
    if (data.users.length < 200) return null;
  }
  return null;
}

let user;
try {
  user = await findUserByEmail(email);
} catch (error) {
  console.error(
    `Could not look up auth users: ${error instanceof Error ? error.message : error}`,
  );
  process.exit(1);
}
if (!user) {
  console.error(
    `No Supabase Auth account found for ${email}. Create the account first, then run the import.`,
  );
  process.exit(1);
}

const now = new Date().toISOString();
const rows = [];
let skipped = 0;

for (const document of documents) {
  const id = typeof document?.id === "string" ? document.id : "";
  const shapes = Array.isArray(document?.shapes) ? document.shapes : null;
  if (!UUID_PATTERN.test(id) || !shapes) {
    skipped += 1;
    continue;
  }

  const groups = Array.isArray(document.groups) ? document.groups : [];
  const rawName = typeof document.name === "string" ? document.name.trim() : "";
  const name = (rawName || "Untitled canvas").slice(0, 120);
  const artboard =
    document.artboard &&
    typeof document.artboard === "object" &&
    !Array.isArray(document.artboard)
      ? document.artboard
      : { width: 1200, height: 800, background: "#ffffff" };
  const createdAt = isoDate(document.createdAt, now);
  const updatedAt = isoDate(document.updatedAt, createdAt);

  rows.push({
    id,
    owner_id: user.id,
    name,
    artboard,
    groups,
    shapes,
    shape_count: shapes.length,
    version: Number.isInteger(document.version) ? document.version : 3,
    created_at: createdAt,
    updated_at: updatedAt,
  });
}

if (rows.length === 0) {
  console.log(`No importable documents found (${skipped} skipped).`);
  process.exit(0);
}

const { error } = await supabase
  .from("documents")
  .upsert(rows, { onConflict: "id" });
if (error) {
  console.error(`Import failed: ${error.message}`);
  process.exit(1);
}

console.log(
  `Imported ${rows.length} document(s) into ${email}'s library${skipped ? ` (${skipped} skipped)` : ""}.`,
);

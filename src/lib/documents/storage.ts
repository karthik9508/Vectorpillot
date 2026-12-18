/**
 * File-backed document storage for the VectorPilot API.
 *
 * Stage 2 keeps things dependency-free: documents live in a single JSON file
 * under `.data/` and every mutation runs through a serialized queue so
 * concurrent saves cannot clobber each other. Swapping this module for a
 * database in a later stage only requires the same five functions.
 */

import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  DOCUMENT_VERSION,
  toDocumentSummary,
  type VectorPilotDocument,
  type DocumentInput,
  type DocumentSummary,
} from "./model";

const DATA_DIR = path.join(process.cwd(), ".data");
const DATA_FILE = path.join(DATA_DIR, "documents.json");

type Database = {
  version: number;
  documents: VectorPilotDocument[];
};

const emptyDatabase = (): Database => ({
  version: DOCUMENT_VERSION,
  documents: [],
});

async function readDatabase(): Promise<Database> {
  try {
    const raw = await readFile(DATA_FILE, "utf8");
    const parsed = JSON.parse(raw) as Partial<Database>;

    if (!Array.isArray(parsed.documents)) return emptyDatabase();
    return {
      version: DOCUMENT_VERSION,
      documents: parsed.documents,
    };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return emptyDatabase();
    }
    throw error;
  }
}

async function writeDatabase(database: Database): Promise<void> {
  await mkdir(DATA_DIR, { recursive: true });

  const tempFile = `${DATA_FILE}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(tempFile, JSON.stringify(database, null, 2), "utf8");
  await rename(tempFile, DATA_FILE);
}

let queue: Promise<unknown> = Promise.resolve();

/** Runs storage work one task at a time to keep reads and writes consistent. */
function serialized<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  queue = run.catch(() => undefined);
  return run;
}

export function listDocuments(): Promise<DocumentSummary[]> {
  return serialized(async () => {
    const database = await readDatabase();
    return database.documents
      .map(toDocumentSummary)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  });
}

export function getDocument(id: string): Promise<VectorPilotDocument | null> {
  return serialized(async () => {
    const database = await readDatabase();
    return database.documents.find((document) => document.id === id) ?? null;
  });
}

export function saveDocument(
  input: DocumentInput,
): Promise<VectorPilotDocument> {
  return serialized(async () => {
    const database = await readDatabase();
    const now = new Date().toISOString();
    const existingIndex = input.id
      ? database.documents.findIndex((document) => document.id === input.id)
      : -1;

    if (existingIndex >= 0) {
      const current = database.documents[existingIndex];
      const updated: VectorPilotDocument = {
        ...current,
        version: DOCUMENT_VERSION,
        name: input.name,
        artboard: input.artboard,
        groups: input.groups,
        shapes: input.shapes,
        updatedAt: now,
      };
      database.documents[existingIndex] = updated;
      await writeDatabase(database);
      return updated;
    }

    const document: VectorPilotDocument = {
      version: DOCUMENT_VERSION,
      id: input.id ?? randomUUID(),
      name: input.name,
      artboard: input.artboard,
      groups: input.groups,
      shapes: input.shapes,
      createdAt: now,
      updatedAt: now,
    };

    database.documents.unshift(document);
    await writeDatabase(database);
    return document;
  });
}

export function deleteDocument(id: string): Promise<boolean> {
  return serialized(async () => {
    const database = await readDatabase();
    const next = database.documents.filter((document) => document.id !== id);
    if (next.length === database.documents.length) return false;

    await writeDatabase({ ...database, documents: next });
    return true;
  });
}

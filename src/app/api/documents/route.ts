import { connection } from "next/server";
import { getApiContext, unauthorizedResponse } from "@/lib/auth/server";
import { parseDocumentInput } from "@/lib/documents/model";
import { listDocuments, saveDocument } from "@/lib/documents/storage";

export async function GET() {
  // Documents change at request time, so opt out of prerendering.
  await connection();

  const context = await getApiContext();
  if (!context) return unauthorizedResponse();

  try {
    const documents = await listDocuments(context.supabase, context.user.id);
    return Response.json(
      { documents },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    console.error("Failed to list documents", error);
    return Response.json(
      { error: "The document list could not be loaded." },
      { status: 500 },
    );
  }
}

export async function POST(request: Request) {
  const context = await getApiContext();
  if (!context) return unauthorizedResponse();

  let payload: unknown;

  try {
    payload = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = parseDocumentInput(payload);
  if (!parsed.ok) {
    return Response.json({ error: parsed.error }, { status: 400 });
  }

  try {
    const document = await saveDocument(
      context.supabase,
      context.user.id,
      parsed.value,
    );
    if (!document) {
      return Response.json({ error: "Document not found." }, { status: 404 });
    }
    return Response.json(document, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    console.error("Failed to save document", error);
    return Response.json(
      { error: "The document could not be saved." },
      { status: 500 },
    );
  }
}

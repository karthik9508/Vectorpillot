import { connection } from "next/server";
import { parseDocumentInput } from "@/lib/documents/model";
import { listDocuments, saveDocument } from "@/lib/documents/storage";

export async function GET() {
  // Documents change at request time, so opt out of prerendering.
  await connection();
  const documents = await listDocuments();
  return Response.json({ documents });
}

export async function POST(request: Request) {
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
    const document = await saveDocument(parsed.value);
    return Response.json(document);
  } catch (error) {
    console.error("Failed to save document", error);
    return Response.json(
      { error: "The document could not be saved." },
      { status: 500 },
    );
  }
}

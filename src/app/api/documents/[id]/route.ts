import { connection } from "next/server";
import { deleteDocument, getDocument } from "@/lib/documents/storage";

type RouteParams = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: RouteParams) {
  await connection();
  const { id } = await params;
  const document = await getDocument(id);

  if (!document) {
    return Response.json({ error: "Document not found." }, { status: 404 });
  }

  return Response.json(document);
}

export async function DELETE(_request: Request, { params }: RouteParams) {
  const { id } = await params;

  try {
    const deleted = await deleteDocument(id);
    if (!deleted) {
      return Response.json({ error: "Document not found." }, { status: 404 });
    }
    return new Response(null, { status: 204 });
  } catch (error) {
    console.error("Failed to delete document", error);
    return Response.json(
      { error: "The document could not be deleted." },
      { status: 500 },
    );
  }
}

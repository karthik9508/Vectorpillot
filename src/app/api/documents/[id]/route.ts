import { connection } from "next/server";
import { getApiContext, unauthorizedResponse } from "@/lib/auth/server";
import { deleteDocument, getDocument } from "@/lib/documents/storage";

type RouteParams = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: RouteParams) {
  await connection();

  const context = await getApiContext();
  if (!context) return unauthorizedResponse();

  const { id } = await params;
  try {
    const document = await getDocument(context.supabase, context.user.id, id);
    if (!document) {
      return Response.json({ error: "Document not found." }, { status: 404 });
    }
    return Response.json(document, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    console.error("Failed to load document", error);
    return Response.json(
      { error: "The document could not be loaded." },
      { status: 500 },
    );
  }
}

export async function DELETE(_request: Request, { params }: RouteParams) {
  const context = await getApiContext();
  if (!context) return unauthorizedResponse();

  const { id } = await params;

  try {
    const deleted = await deleteDocument(context.supabase, context.user.id, id);
    if (!deleted) {
      return Response.json({ error: "Document not found." }, { status: 404 });
    }
    return new Response(null, {
      status: 204,
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    console.error("Failed to delete document", error);
    return Response.json(
      { error: "The document could not be deleted." },
      { status: 500 },
    );
  }
}

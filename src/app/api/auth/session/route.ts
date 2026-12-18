import { connection } from "next/server";
import { getCurrentUser } from "@/lib/auth/server";

/** Returns the signed-in user for client-side session checks. */
export async function GET() {
  await connection();
  const user = await getCurrentUser();
  return Response.json(
    { user },
    { headers: { "Cache-Control": "private, no-store" } },
  );
}

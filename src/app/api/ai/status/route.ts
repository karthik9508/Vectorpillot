import { connection } from "next/server";
import { getPublicProviderInfo } from "@/lib/ai/server";

/** Reports whether the local planner or an env-configured model is active. */
export async function GET() {
  await connection();
  return Response.json({ provider: getPublicProviderInfo() });
}

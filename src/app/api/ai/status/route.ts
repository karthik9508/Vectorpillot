import { connection } from "next/server";
import { getApiUser, unauthorizedResponse } from "@/lib/auth/server";
import { getPublicImageProviderInfo } from "@/lib/ai/image";
import { getPublicProviderInfo } from "@/lib/ai/server";

/** Reports whether the local planner or an env-configured model is active. */
export async function GET() {
  await connection();

  const user = await getApiUser();
  if (!user) return unauthorizedResponse();

  return Response.json({
    provider: getPublicProviderInfo(),
    image: getPublicImageProviderInfo(),
  });
}

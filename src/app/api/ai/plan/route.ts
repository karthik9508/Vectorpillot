import { connection } from "next/server";
import { getApiUser, unauthorizedResponse } from "@/lib/auth/server";
import { parsePlanRequest, planAgentRequest } from "@/lib/ai/server";

/**
 * Plans an AI design request. Uses the configured OpenAI-compatible model when
 * present and otherwise (or on failure) answers with the built-in offline
 * planner. The response always contains validated editor actions.
 */
export async function POST(request: Request) {
  await connection();

  const user = await getApiUser();
  if (!user) return unauthorizedResponse();

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = parsePlanRequest(payload);
  if (!parsed.ok) {
    return Response.json({ error: parsed.error }, { status: 400 });
  }

  try {
    const result = await planAgentRequest(parsed.value, {
      signal: request.signal,
    });
    return Response.json(result, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    if (request.signal.aborted) {
      return Response.json(
        { error: "The request was cancelled." },
        { status: 499, headers: { "Cache-Control": "private, no-store" } },
      );
    }
    console.error("Failed to plan AI request", error);
    return Response.json(
      { error: "The AI planner could not build a plan." },
      { status: 500 },
    );
  }
}

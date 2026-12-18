import { connection } from "next/server";

/**
 * Simple liveness endpoint. It runs at request time so it can double as a
 * smoke test for the full-stack wiring.
 */
export async function GET() {
  await connection();

  return Response.json({
    status: "ok",
    app: "vectorpilot",
    stage: 8,
    timestamp: new Date().toISOString(),
  });
}

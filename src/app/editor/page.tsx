import type { Metadata } from "next";
import { EditorShell } from "@/components/editor/editor-shell";
import { requireAuthContext } from "@/lib/auth/server";
import { getBillingStatus } from "@/lib/billing/server";

export const metadata: Metadata = {
  title: "Studio",
  description: "Your VectorPilot vector design workspace.",
  robots: { index: false, follow: false },
};

// The editor renders per-account, so it is intentionally request-time.
export const instant = false;

export default async function EditorPage() {
  const { user, supabase } = await requireAuthContext("/editor");
  const billing = await getBillingStatus(supabase, user.id);
  return <EditorShell user={user} billing={billing} />;
}

import type { Metadata } from "next";
import { EditorShell } from "@/components/editor/editor-shell";
import { requireUser } from "@/lib/auth/server";

export const metadata: Metadata = {
  title: "Studio — VectorPilot",
  description: "Your VectorPilot vector design workspace.",
};

// The editor renders per-account, so it is intentionally request-time.
export const instant = false;

export default async function EditorPage() {
  const user = await requireUser("/editor");
  return <EditorShell user={user} />;
}

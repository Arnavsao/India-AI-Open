import type { Metadata } from "next";
import { headers } from "next/headers";
import { listApiTokens } from "@/services/auth";
import { Header } from "../_ui/Header";
import { requirePageUser, somethingWaiting } from "../_ui/session";
import { TokenManager } from "./TokenManager";

export const metadata: Metadata = { title: "Connect an assistant" };

export default async function Page() {
  const user = await requirePageUser();
  const [tokens, h, waiting] = await Promise.all([listApiTokens(user), headers(), somethingWaiting(user)]);
  const origin = `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host")}`;
  return (
    <>
      <Header waiting={waiting} />
      <main className="mx-auto w-full max-w-2xl px-4 py-10">
        <h1 className="text-balance text-3xl font-bold tracking-tight">Connect an assistant</h1>
        <p className="mt-2 max-w-[60ch] text-soft">
          Order from Claude, Cursor or any other MCP client. It gets the same tools as Genie and the same rules: your allergies and
          diet hold, and nothing is ordered without your yes.
        </p>
        <TokenManager origin={origin} initial={tokens.map((t) => ({ id: t.id, label: t.label, created: t.created_at.toISOString(), used: t.last_used_at?.toISOString() ?? null }))} />
      </main>
    </>
  );
}

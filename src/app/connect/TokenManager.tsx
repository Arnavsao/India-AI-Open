"use client";

import { useState, type FormEvent } from "react";
import { api, messageOf } from "../_ui/api";

interface TokenRow { id: string; label: string | null; created: string; used: string | null }

const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

function CopyBlock({ label, text }: { label: string; text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-semibold">{label}</h3>
        <button type="button" className="min-h-11 text-sm text-leaf underline underline-offset-4"
          onClick={() => navigator.clipboard.writeText(text).then(() => setCopied(true), () => setCopied(false))}>
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <pre tabIndex={0} className="overflow-x-auto rounded-lg border border-line bg-panel p-3 font-mono text-sm">{text}</pre>
    </div>
  );
}

export function TokenManager({ origin, initial }: { origin: string; initial: TokenRow[] }) {
  const [tokens, setTokens] = useState(initial);
  const [fresh, setFresh] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setProblem("");
    try {
      await work();
    } catch (error) {
      setProblem(messageOf(error));
    } finally {
      setBusy(false);
    }
  }

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const label = String(new FormData(form).get("label")).trim() || "My assistant";
    void run(async () => {
      const { id, token } = await api<{ id: string; token: string }>("POST", "/api/tokens", { label });
      setFresh(token);
      setTokens((list) => [{ id, label, created: new Date().toISOString(), used: null }, ...list]);
      form.reset();
    });
  }

  const url = `${origin}/mcp`;
  const token = fresh || "YOUR_TOKEN";
  const config = JSON.stringify({ mcpServers: { twiggy: { url, headers: { Authorization: `Bearer ${token}` } } } }, null, 2);

  return (
    <div className="mt-8 grid grid-cols-[minmax(0,1fr)] gap-10">
      <section>
        <h2 className="text-xl font-semibold">Your tokens</h2>
        <form onSubmit={create} className="mt-3 flex flex-wrap items-end gap-3">
          <div className="min-w-56 flex-1">
            <label htmlFor="label" className="label">Name of the assistant</label>
            <input id="label" name="label" maxLength={60} placeholder="Claude on my laptop" className="field" />
          </div>
          <button type="submit" disabled={busy} className="btn btn-main">Create token</button>
        </form>
        {problem && <p role="alert" className="mt-3 text-chilli">{problem}</p>}
        {fresh && (
          <div role="status" className="mt-4 rounded-lg bg-turmeric-tint p-4 text-turmeric">
            <p className="font-semibold">Copy this token now. It is not shown again.</p>
            <p className="mt-1 break-all font-mono text-sm">{fresh}</p>
          </div>
        )}
        {tokens.length === 0 ? (
          <p className="mt-4 text-soft">No tokens yet. Create one for each assistant, so you can cut off one without the others.</p>
        ) : (
          <ul className="mt-4 divide-y divide-line border-y border-line">
            {tokens.map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-4 py-2">
                <div>
                  <p className="font-medium">{t.label}</p>
                  <p className="text-sm text-soft">Created {day(t.created)}, {t.used ? `last used ${day(t.used)}` : "not used yet"}</p>
                </div>
                <button type="button" disabled={busy} aria-label={`Revoke ${t.label}`} className="btn btn-quiet text-sm"
                  onClick={() => run(async () => { await api("DELETE", `/api/tokens/${t.id}`); setTokens((list) => list.filter((x) => x.id !== t.id)); })}>
                  Revoke
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="grid grid-cols-[minmax(0,1fr)] gap-5">
        <h2 className="text-xl font-semibold">Set it up</h2>
        <CopyBlock label="Cursor (mcp.json) and other clients that take a URL" text={config} />
        <CopyBlock label="Claude Code" text={`claude mcp add --transport http twiggy ${url} --header "Authorization: Bearer ${token}"`} />
        <CopyBlock label="Claude Desktop (claude_desktop_config.json)" text={JSON.stringify({ mcpServers: { twiggy: { command: "npx", args: ["-y", "mcp-remote", url, "--header", `Authorization: Bearer ${token}`] } } }, null, 2)} />
      </section>
    </div>
  );
}

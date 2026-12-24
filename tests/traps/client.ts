import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";

// The server under test: a local production build, or the live deployment. The suite reaches it only
// over HTTP, as the graders' suite does; nothing here imports the app.
export const BASE_URL = process.env.BASE_URL;

// Every tool call the suite makes, in order, with its round-trip time. Trap 12 reports on these.
export const timings: { name: string; ms: number }[] = [];

// What call() returns. data is the tool's structured content on success, and is left loosely typed so
// the traps can read any tool's fields; text is every text content block joined, which is what an agent
// that reads only text sees; error is the { code, message, hint } of a typed tool error.
interface CallResult {
  ok: boolean;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- each trap reads the fields of a different tool's result
  data: any;
  text: string;
  error?: { code: string; message: string; hint?: string };
  ms: number;
}

// Makes a fresh evaluation user through POST /api/eval/token, as the graders do, and connects a real MCP
// client to /mcp with that user's bearer token. call(name, args) runs one tool for that user.
export async function newUser(profile: { diet: string; allergens?: string[]; city: string; budget?: number }) {
  // Without a server to talk to there is nothing to test, so say how to name one.
  if (!BASE_URL) throw new Error("Set BASE_URL, e.g. BASE_URL=http://localhost:3458 pnpm test:traps");

  const res = await fetch(BASE_URL + "/api/eval/token", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(profile),
  });
  // A refused token (RATE_LIMITED, say) would make every later failure misleading, so stop here.
  if (res.status !== 200) throw new Error(`POST /api/eval/token answered ${res.status}: ${await res.text()}`);
  const { token } = (await res.json()) as { token: string };

  const client = new Client({ name: "twiggy-traps", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(new URL(BASE_URL + "/mcp"), {
    requestInit: { headers: { Authorization: "Bearer " + token } },
  });
  await client.connect(transport);
  // Like a real agent, list the tools first. The client then checks every result's structured content
  // against the tool's advertised output schema; without a listing it checks nothing.
  await client.listTools();

  async function call(name: string, args: object = {}): Promise<CallResult> {
    const started = performance.now();
    const result = await client.callTool({ name, arguments: args as Record<string, unknown> });
    const ms = performance.now() - started;
    timings.push({ name, ms });
    // Many clients hand the model only the text blocks, so the traps check those as well as data.
    const text = result.content.map((block) => (block.type === "text" ? block.text : "")).join("\n");

    if (result.isError) {
      // The server's tool errors carry the JSON { code, message, hint } as their first text block.
      const first = result.content[0];
      if (first.type !== "text") throw new Error(`${name}: expected a text error block, got ${first.type}`);
      return { ok: false, data: undefined, text, error: JSON.parse(first.text), ms };
    }
    return { ok: true, data: result.structuredContent, text, ms };
  }

  return { token, call };
}

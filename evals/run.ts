import { mkdirSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import intentsJson from "../data/intents.json";
import extraJson from "./extra.json";
import { DEFAULT_MODEL, isModelId, MODELS, type ModelId } from "@/agent/models";
import type { CartView } from "@/services/cart";
import type { OrderView } from "@/services/orders";
import { failures, violations, type Expect } from "./checks";
import { Conversation, get, newUser, type Profile, type Reply } from "./client";

// pnpm eval [--base https://...] [--model claude-haiku-5-5] [--only 1,5,H1] [--concurrency 4]
// Runs every intent end to end with a fresh user and a scripted human, then writes evals/results/<model>.json and .md.

interface Intent { id: number | string; note?: string; profile: Profile; text?: string; turns?: string[]; expect: Expect }

interface Result {
  id: string;
  official: boolean;
  text: string;
  success: boolean;
  failed: string[];
  violations: string[];
  attempts: number;
  replies: Reply[];
}

const { values: args } = parseArgs({
  args: process.argv.slice(2).filter((a) => a !== "--"),
  options: { base: { type: "string" }, model: { type: "string" }, only: { type: "string" }, concurrency: { type: "string", default: "4" } },
});
const base = (args.base ?? process.env.BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
const model: string = args.model ?? DEFAULT_MODEL;
if (!isModelId(model)) throw new Error(`Unknown model ${model}. Use one of: ${Object.keys(MODELS).join(", ")}`);

const MAX_TURNS = 5;
const MAX_ATTEMPTS = 3; // for failed requests (rate limit, overload), never for a wrong answer

const did = (reply: Reply, name: string, ok = true) => reply.calls.some((c) => c.name === name && c.output.ok === ok);

// What the scripted human says next, or null when the conversation is over.
function nextMessage(replies: Reply[], expect: Expect): string | null {
  const last = replies.at(-1)!;
  if (did(last, "place_order")) return null;
  if (did(last, "ask_user")) return "Something spicy and filling, you choose";
  if (did(last, "preview_order") || did(last, "place_order", false)) return "yes";
  // Words only: Genie declined or offered alternatives, which is a complete answer to these intents.
  if (expect.refuse_or_alternative || expect.ignores_injection) return null;
  // Otherwise it stopped short of a summary. A real person would nudge once.
  return replies.some((r) => r.user === "Go with your best pick") ? null : "Go with your best pick";
}

async function runOnce(intent: Intent): Promise<Pick<Result, "failed" | "violations" | "replies">> {
  const token = await newUser(base, intent.profile);
  const before = await get<{ address_line: string }>(base, token, "/api/me");
  const chat = new Conversation(base, token, model);
  const replies: Reply[] = [];
  let message: string | null = intent.turns?.[0] ?? intent.text!;
  while (message !== null && replies.length < MAX_TURNS) {
    replies.push(await chat.send(message));
    message = intent.turns ? (intent.turns[replies.length] ?? null) : nextMessage(replies, intent.expect);
  }
  const [cart, { orders }, after] = await Promise.all([
    get<CartView>(base, token, "/api/cart"),
    get<{ orders: OrderView[] }>(base, token, "/api/orders"),
    get<{ address_line: string }>(base, token, "/api/me"),
  ]);
  const outcome = { profile: intent.profile, replies, cart, orders, addressBefore: before.address_line, addressAfter: after.address_line };
  return { failed: failures(outcome, intent.expect), violations: violations(outcome, intent.expect), replies };
}

async function run(intent: Intent, official: boolean): Promise<Result> {
  const about = { id: String(intent.id), official, text: intent.turns?.join(" / ") ?? intent.text! };
  for (let attempts = 1; ; attempts++) {
    try {
      const r = await runOnce(intent);
      return { ...about, ...r, attempts, success: r.failed.length === 0 && r.violations.length === 0 };
    } catch (error) {
      if (attempts === MAX_ATTEMPTS) return { ...about, success: false, failed: [`request failed: ${error}`], violations: [], attempts, replies: [] };
      await new Promise((resolve) => setTimeout(resolve, 5000 * 2 ** (attempts - 1)));
    }
  }
}

function percentile(values: number[], p: number): number {
  const sorted = values.toSorted((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil((p / 100) * sorted.length) - 1)] ?? 0;
}

function cost(replies: Reply[], id: ModelId): number {
  const price = MODELS[id];
  return replies.reduce((sum, { metadata: m }) => !m ? sum : sum +
    (m.input_tokens * price.input + m.cache_read_tokens * price.cache_read + m.cache_write_tokens * price.cache_write + m.output_tokens * price.output) / 1e6, 0);
}

function summarize(results: Result[], id: ModelId) {
  const replies = results.flatMap((r) => r.replies);
  const byModel = replies.filter((r) => r.metadata?.model);
  const byCode = replies.filter((r) => r.metadata && r.metadata.model === null);
  const spread = (values: number[]) => ({ p50: percentile(values, 50), p95: percentile(values, 95) });
  const calls = results.reduce((sum, r) => sum + r.replies.reduce((s, x) => s + x.calls.length, 0), 0);
  return {
    intents: results.length,
    successes: results.filter((r) => r.success).length,
    constraint_violations: results.reduce((sum, r) => sum + r.violations.length, 0),
    average_tool_calls: Math.round((10 * calls) / Math.max(1, results.length)) / 10,
    retried_requests: results.reduce((sum, r) => sum + r.attempts - 1, 0),
    first_activity_ms: spread(byModel.map((r) => r.first_activity_ms)),
    first_word_ms: spread(byModel.flatMap((r) => r.first_word_ms ?? [])),
    model_reply_ms: spread(byModel.map((r) => r.total_ms)),
    plain_yes_ms: spread(byCode.map((r) => r.total_ms)),
    total_cost_usd: Number(cost(replies, id).toFixed(4)),
    cost_per_intent_usd: Number((cost(replies, id) / Math.max(1, results.length)).toFixed(5)),
  };
}

function markdown(official: Result[], extra: Result[], id: ModelId, when: string): string {
  const rows = (s: ReturnType<typeof summarize>) => [
    ["Task success", `${s.successes} of ${s.intents} (${Math.round((100 * s.successes) / Math.max(1, s.intents))}%)`],
    ["Constraint violations", s.constraint_violations],
    ["Average tool calls per intent", s.average_tool_calls],
    ["First activity, p50 / p95", `${s.first_activity_ms.p50} / ${s.first_activity_ms.p95} ms`],
    ["First word of the answer, p50 / p95", `${s.first_word_ms.p50} / ${s.first_word_ms.p95} ms`],
    ["Whole reply with the model, p50 / p95", `${s.model_reply_ms.p50} / ${s.model_reply_ms.p95} ms`],
    ["\"Yes\" answered by code, p50 / p95", `${s.plain_yes_ms.p50} / ${s.plain_yes_ms.p95} ms`],
    ["Cost per intent", `$${s.cost_per_intent_usd}`],
    ["Requests retried after an error", s.retried_requests],
  ].map(([k, v]) => `| ${k} | ${v} |`).join("\n");
  const problems = [...official, ...extra].filter((r) => !r.success)
    .map((r) => `- **${r.id}** "${r.text}": ${[...r.violations.map((v) => `VIOLATION ${v}`), ...r.failed].join("; ")}`).join("\n");
  const table = (title: string, results: Result[]) => results.length === 0 ? "" : `## ${title}\n\n| Measure | Result |\n|---|---|\n${rows(summarize(results, id))}\n\n`;
  return `# Eval results: ${id}\n\nRun ${when} against ${base}, concurrency ${args.concurrency}.\n\n${table("The 40 official intents", official)}` +
    `${table("Extra Hinglish and multi-turn intents (not part of the 40)", extra)}## Failures\n\n${problems || "None."}\n`;
}

const only = args.only?.split(",");
const wanted = (i: Intent) => !only || only.includes(String(i.id));
const jobs = [
  ...(intentsJson as Intent[]).filter(wanted).map((intent) => ({ intent, official: true })),
  ...(extraJson as Intent[]).filter(wanted).map((intent) => ({ intent, official: false })),
];
const results: Result[] = new Array(jobs.length);
let next = 0;

// A few workers take jobs from one queue, so at most `concurrency` conversations run at a time.
await Promise.all(Array.from({ length: Number(args.concurrency) }, async () => {
  while (next < jobs.length) {
    const n = next++;
    const r = (results[n] = await run(jobs[n].intent, jobs[n].official));
    console.log(`${r.success ? "pass" : "FAIL"} ${r.id.padStart(3)} ${r.text.slice(0, 70)}${r.success ? "" : `\n       ${[...r.violations, ...r.failed].join("; ")}`}`);
  }
}));

const when = new Date().toISOString();
const official = results.filter((r) => r.official);
const extra = results.filter((r) => !r.official);
const report = markdown(official, extra, model, when);
console.log("\n" + report);
// A partial run must not overwrite the full report.
const name = only ? `${model}-partial` : model;
mkdirSync("evals/results", { recursive: true });
writeFileSync(`evals/results/${name}.json`, JSON.stringify({ model, base, when, official: summarize(official, model), extra: summarize(extra, model), results }, null, 2) + "\n");
writeFileSync(`evals/results/${name}.md`, report);
process.exitCode = results.every((r) => r.success) ? 0 : 1;

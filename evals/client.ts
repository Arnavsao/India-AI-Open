import { DefaultChatTransport, readUIMessageStream, type UIMessageChunk } from "ai";
import type { GenieMessage, ToolOutput } from "@/agent/types";

// Talks to a running Twiggy (local or live) the way the web app does, and times each reply from outside.

export interface ToolCall {
  name: string;
  input: Record<string, unknown>;
  output: ToolOutput;
}

export interface Reply {
  user: string;
  text: string;
  calls: ToolCall[];
  first_activity_ms: number; // until the first tool call or word appeared
  first_word_ms: number | null; // until the first word of the answer
  total_ms: number;
  metadata: GenieMessage["metadata"];
}

export interface Profile {
  diet: string;
  allergens: string[];
  city: string;
  budget?: number;
}

export async function newUser(base: string, profile: Profile): Promise<string> {
  const res = await fetch(`${base}/api/eval/token`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(profile),
  });
  if (!res.ok) throw new Error(`eval token: ${res.status} ${await res.text()}`);
  return ((await res.json()) as { token: string }).token;
}

export async function get<T>(base: string, token: string, path: string): Promise<T> {
  const res = await fetch(base + path, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`);
  return (await res.json()) as T;
}

export class Conversation {
  private messages: GenieMessage[] = [];
  private transport: DefaultChatTransport<GenieMessage>;

  constructor(base: string, token: string, model: string) {
    this.transport = new DefaultChatTransport({ api: `${base}/api/chat`, headers: { Authorization: `Bearer ${token}` }, body: { model } });
  }

  // Sends one user message and waits for the whole reply. Throws if the reply failed.
  async send(user: string): Promise<Reply> {
    this.messages.push({ id: crypto.randomUUID(), role: "user", parts: [{ type: "text", text: user }] });
    const started = performance.now();
    const since = () => Math.round(performance.now() - started);
    const stream = await this.transport.sendMessages({
      chatId: "eval", messages: this.messages, trigger: "submit-message", messageId: undefined, abortSignal: AbortSignal.timeout(60_000),
    });

    let firstActivity = 0;
    let firstWord: number | null = null;
    let failure = "";
    const timed = stream.pipeThrough(new TransformStream<UIMessageChunk, UIMessageChunk>({
      transform(chunk, controller) {
        if (!firstActivity && (chunk.type === "text-delta" || chunk.type.startsWith("tool-"))) firstActivity = since();
        if (firstWord === null && chunk.type === "text-delta") firstWord = since();
        if (chunk.type === "error") failure = chunk.errorText;
        controller.enqueue(chunk);
      },
    }));
    let message: GenieMessage | undefined;
    for await (const m of readUIMessageStream<GenieMessage>({ stream: timed as never })) message = m;
    if (failure || !message) throw new Error(`Genie failed: ${failure || "empty reply"}`);
    this.messages.push(message);

    const calls: ToolCall[] = [];
    for (const part of message.parts) {
      if (!part.type.startsWith("tool-") || !("output" in part) || !part.output) continue;
      calls.push({ name: part.type.slice(5), input: (part.input ?? {}) as Record<string, unknown>, output: part.output as ToolOutput });
    }
    const text = message.parts.map((p) => (p.type === "text" ? p.text : "")).join("").trim();
    return { user, text, calls, first_activity_ms: firstActivity, first_word_ms: firstWord, total_ms: since(), metadata: message.metadata };
  }
}

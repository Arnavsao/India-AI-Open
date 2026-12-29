import { createUIMessageStream, isStepCount, streamText, toUIMessageStream } from "ai";
import type { LanguageModel, ModelMessage, UIMessageStreamWriter } from "ai";
import { DomainError } from "@/domain/errors";
import type { Profile } from "@/domain/types";
import { getCart, type CartView } from "@/services/cart";
import { pendingConfirmation, type OrderPreview, type OrderView } from "@/services/orders";
import { contextText, dishesShown, loadContext, type Pending } from "./context";
import { CACHE_HERE, PROVIDER_OPTIONS } from "./models";
import { isPlainYes } from "./plainYes";
import { SYSTEM_PROMPT } from "./prompt";
import { connectTools, genieTools, type TurnGates } from "./tools";
import type { AskInput, ConfirmClick, GenieMessage, GenieMetadata, ToolOutput } from "./types";

const MAX_HISTORY = 12; // messages
const MAX_TEXT = 2000; // characters of one message
const MAX_STEPS = 8; // model calls in one turn

type Writer = UIMessageStreamWriter<GenieMessage>;

export interface TurnInput {
  profile: Profile;
  messages: GenieMessage[]; // the browser's copy of the chat; the last one is the user's new message
  confirm?: ConfirmClick;
  review?: boolean; // the cart panel's "Review order" button: show the summary, no model needed
  model: LanguageModel;
  modelId: string;
  signal?: AbortSignal;
}

// ---- reading the chat history ----

export function textOf(message: GenieMessage): string {
  const text = message.parts.map((p) => (p.type === "text" ? p.text : "")).join("");
  return text.trim().slice(0, MAX_TEXT);
}

// The finished result of a tool in a message, if that tool was called and allowed.
function toolResult(message: GenieMessage | undefined, name: string): { input: unknown; output: ToolOutput } | null {
  for (const part of message?.parts ?? []) {
    if (part.type === `tool-${name}` && "output" in part && part.output) {
      return { input: "input" in part ? part.input : undefined, output: part.output as ToolOutput };
    }
  }
  return null;
}

// The conversation as text only. Tool results are left out: what still matters from them (cart, pending order,
// dishes shown) is read fresh into the context, which is both shorter and never out of date.
export function historyForModel(messages: GenieMessage[]): ModelMessage[] {
  const history: ModelMessage[] = [];
  for (const message of messages.slice(-MAX_HISTORY)) {
    let text = textOf(message);
    if (message.role === "assistant") {
      const asked = toolResult(message, "ask_user");
      if (asked?.output.ok) {
        const { question, options } = asked.input as AskInput;
        text = `${text}\n${question} (${options.join(" / ")})`.trim();
      }
    }
    // The API needs a user message first and refuses empty ones.
    if (text === "" || (history.length === 0 && message.role !== "user")) continue;
    history.push({ role: message.role === "assistant" ? "assistant" : "user", content: text });
  }
  return history;
}

// True when the reply just before the user's message ended by asking them to confirm this very order. Without
// this, "yes" to some other question ("Shall I add naan?") could place an older pending order.
export function justAskedToConfirm(previous: GenieMessage | undefined, pending: Pending): boolean {
  if (!previous || previous.role !== "assistant" || toolResult(previous, "ask_user")) return false;
  const placed = toolResult(previous, "place_order");
  if (placed) return pending.challenged && placed.output.error?.code === "RECONFIRMATION_REQUIRED";
  const preview = toolResult(previous, "preview_order");
  return (preview?.output.data as OrderPreview | undefined)?.confirmation_id === pending.confirmation_id;
}

// ---- writing the reply ----

function say(writer: Writer, text: string): void {
  const id = crypto.randomUUID();
  writer.write({ type: "text-start", id });
  writer.write({ type: "text-delta", id, delta: text });
  writer.write({ type: "text-end", id });
}

// Sends the new cart or order to the page when a tool has changed it.
async function pushState(writer: Writer, profile: Profile, name: string, output: ToolOutput): Promise<void> {
  if (!output.ok) return;
  if (["add_to_cart", "update_cart_item", "clear_cart", "set_constraints", "view_cart", "preview_order"].includes(name)) {
    writer.write({ type: "data-cart", data: output.data as CartView, transient: true });
  }
  if (["place_order", "cancel_order", "track_order"].includes(name)) {
    writer.write({ type: "data-order", data: output.data as OrderView, transient: true });
  }
  if (name === "place_order") writer.write({ type: "data-cart", data: await getCart(profile), transient: true });
}

// ---- the path without a model ----

function placedText(order: OrderView): string {
  return `Order placed. ${order.restaurant.name} has it, ₹${order.total}, arriving in about ${order.minutes_remaining} minutes.`;
}

// Calls Genie's tools from code instead of from a model, writing each call into the trace exactly as a model's
// call would appear. `show` can keep a failure out of the trace.
type RunTool = (name: string, input: Record<string, unknown>, show?: (code: string) => boolean) => Promise<ToolOutput>;

async function withTools(writer: Writer, profile: Profile, gates: TurnGates, work: (run: RunTool) => Promise<boolean>): Promise<boolean> {
  const client = await connectTools(profile);
  try {
    const tools = await genieTools(client, gates, { mayAsk: false });
    return await work(async (name, input, show = () => true) => {
      const toolCallId = crypto.randomUUID();
      const output = (await tools[name].execute!(input, { toolCallId, messages: [], context: {} })) as ToolOutput;
      if (output.ok || show(output.error!.code)) {
        writer.write({ type: "tool-input-available", toolCallId, toolName: name, input });
        writer.write({ type: "tool-output-available", toolCallId, output });
        await pushState(writer, profile, name, output);
      }
      return output;
    });
  } finally {
    await client.close();
  }
}

// Places a pending order straight from code: a few database round trips instead of a model call. Returns false
// when this needs the model after all (nothing has been written then).
function confirmWithoutModel(writer: Writer, profile: Profile, click: ConfirmClick, fromButton: boolean): Promise<boolean> {
  // The click carries its own proof (an id only preview_order can issue), and place_order checks everything else.
  const pending: Pending = { confirmation_id: click.confirmation_id, total: 0, challenged: click.second };
  return withTools(writer, profile, { pending, asked: false, cartChanged: false, limits: {}, said: "" }, async (run) => {
    const input = { confirmation_id: click.confirmation_id, ...(click.second && { second_confirmation: true }) };
    const placed = await run("place_order", input, (code) => fromButton || code === "RECONFIRMATION_REQUIRED");
    if (placed.ok) {
      say(writer, placedText(placed.data as OrderView));
      return true;
    }
    const { code, message } = placed.error!;
    if (code === "RECONFIRMATION_REQUIRED") {
      // Only the reason is for the user; the codes and the instruction after it are for agents.
      const reason = message.replace(/ \([A-Z0-9_, ]+\), so the user.*$/, "");
      say(writer, `Before I place it: ${reason.charAt(0).toLowerCase()}${reason.slice(1)}. Shall I still place it?`);
      return true;
    }
    if (!fromButton) return false;

    // The summary went out of date while it was on screen: show the current one and ask again.
    if (code === "CONFIRMATION_STALE" || code === "CONFIRMATION_EXPIRED") {
      const preview = await run("preview_order", {});
      say(writer, preview.ok ? "That summary was out of date, so here is the current one. Shall I place it?" : preview.error!.message);
      return true;
    }
    say(writer, message);
    return true;
  });
}

function reviewWithoutModel(writer: Writer, profile: Profile): Promise<boolean> {
  return withTools(writer, profile, { pending: null, asked: false, cartChanged: false, limits: {}, said: "" }, async (run) => {
    const preview = await run("preview_order", {});
    say(writer, preview.ok ? "Here is your order. Shall I place it?" : preview.error!.message);
    return true;
  });
}

// ---- the path with a model ----

async function answerWithModel(writer: Writer, input: TurnInput, startedAt: Date): Promise<GenieMetadata> {
  const { profile, messages, model, modelId, signal } = input;
  const [ctx, client] = await Promise.all([loadContext(profile, startedAt), connectTools(profile)]);
  try {
    const previous = messages.at(-2);
    const latest = textOf(messages.findLast((m) => m.role === "user") ?? messages.at(-1)!);
    const gates: TurnGates = { pending: ctx.pending, asked: false, cartChanged: false, limits: ctx.cart.constraints, said: latest };
    const tools = await genieTools(client, gates, {
      mayAsk: !toolResult(previous, "ask_user")?.output.ok,
      onResult: (name, output) => pushState(writer, profile, name, output),
    });

    const result = streamText({
      model,
      instructions: { role: "system", content: SYSTEM_PROMPT, providerOptions: CACHE_HERE },
      // The context goes last, as a system message: after the cached part, and with more authority than chat text.
      messages: [...historyForModel(messages), { role: "system", content: contextText(profile, ctx, dishesShown(messages), startedAt, latest) }],
      allowSystemInMessages: true,
      tools,
      stopWhen: [isStepCount(MAX_STEPS), () => gates.asked],
      maxOutputTokens: 4000,
      providerOptions: PROVIDER_OPTIONS,
      abortSignal: signal,
      onError: ({ error }) => console.error("Genie model call failed:", error),
    });

    let spoke = false;
    const chunks = toUIMessageStream<typeof tools, GenieMessage>({
      stream: result.stream,
      sendStart: false,
      sendFinish: false,
      sendReasoning: false,
      onError: () => "Genie could not finish that. Please try again in a moment.",
    });
    for await (const chunk of chunks) {
      if (chunk.type === "text-delta" || chunk.type === "error") spoke = true;
      writer.write(chunk);
    }
    // The step limit can end a turn mid-work; the user must never be left with silence.
    if (!spoke && !gates.asked && !signal?.aborted) say(writer, "I could not finish that one. Could you put it another way?");

    const usage = await result.usage;
    return {
      model: modelId,
      ms: Date.now() - startedAt.getTime(),
      input_tokens: usage.inputTokenDetails.noCacheTokens ?? usage.inputTokens ?? 0,
      cache_read_tokens: usage.inputTokenDetails.cacheReadTokens ?? 0,
      cache_write_tokens: usage.inputTokenDetails.cacheWriteTokens ?? 0,
      output_tokens: usage.outputTokens ?? 0,
    };
  } finally {
    await client.close();
  }
}

// One user message in, one streamed reply out.
export function runTurn(input: TurnInput) {
  const { profile, messages, confirm } = input;
  const startedAt = new Date();

  return createUIMessageStream<GenieMessage>({
    execute: async ({ writer }) => {
      writer.write({ type: "start" });
      const byCode = (): GenieMetadata => ({
        model: null, ms: Date.now() - startedAt.getTime(), input_tokens: 0, cache_read_tokens: 0, cache_write_tokens: 0, output_tokens: 0,
      });

      let metadata: GenieMetadata | null = null;
      if (confirm) {
        await confirmWithoutModel(writer, profile, confirm, true);
        metadata = byCode();
      } else if (input.review) {
        await reviewWithoutModel(writer, profile);
        metadata = byCode();
      } else if (isPlainYes(textOf(messages.at(-1)!))) {
        const pending = await pendingConfirmation(profile, startedAt);
        if (pending && justAskedToConfirm(messages.at(-2), pending)) {
          const click = { confirmation_id: pending.confirmation_id, second: pending.challenged };
          if (await confirmWithoutModel(writer, profile, click, false)) metadata = byCode();
        }
      }
      metadata ??= await answerWithModel(writer, input, startedAt);
      writer.write({ type: "finish", messageMetadata: metadata });
    },
    onError: (error) => {
      console.error("Genie turn failed:", error);
      return error instanceof DomainError ? error.message : "Genie is not available right now. Your cart is safe; please try again in a moment.";
    },
  });
}

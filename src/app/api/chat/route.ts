import { createUIMessageStreamResponse } from "ai";
import { clientIp, handle, readJson, requireUser } from "@/app/api/_lib/http";
import { DEFAULT_MODEL, isModelId, modelFor } from "@/agent/models";
import { runTurn } from "@/agent/turn";
import type { ConfirmClick, GenieMessage } from "@/agent/types";
import { DomainError } from "@/domain/errors";
import { checkRateLimit } from "@/services/auth";

export const maxDuration = 60; // seconds; a turn normally takes a few

// The browser's chat history, checked just enough to be safe to read. A forged history can only mislead its own
// sender: carts, confirmations and orders are always read from the database.
function parseMessages(value: unknown): GenieMessage[] {
  const valid =
    Array.isArray(value) &&
    value.every((m) => m && (m.role === "user" || m.role === "assistant") && Array.isArray(m.parts) &&
      m.parts.every((p: unknown) => typeof p === "object" && p !== null && typeof (p as { type?: unknown }).type === "string"));
  if (!valid || value.at(-1)?.role !== "user") {
    throw new DomainError("INVALID_INPUT", "messages must be a list of chat messages ending with the user's.");
  }
  return value as GenieMessage[];
}

function parseConfirm(value: unknown): ConfirmClick | undefined {
  if (value === undefined || value === null) return undefined;
  const { confirmation_id, second } = value as { confirmation_id?: unknown; second?: unknown };
  if (typeof confirmation_id !== "string") throw new DomainError("INVALID_INPUT", "confirm needs a confirmation_id.");
  return { confirmation_id, second: second === true };
}

// POST /api/chat with { messages, confirm?, review?, model? }: streams Genie's reply (AI SDK UI message stream).
export const POST = handle(async (req) => {
  const profile = await requireUser(req);
  // Model calls cost money, and anyone can make an eval user, so both the user and the address are limited.
  await Promise.all([checkRateLimit("chat:" + profile.userId, 30), checkRateLimit("chat-ip:" + clientIp(req), 90)]);
  const body = await readJson(req);
  const messages = parseMessages(body.messages);
  const confirm = parseConfirm(body.confirm);
  const modelId = isModelId(body.model) ? body.model : DEFAULT_MODEL;
  return createUIMessageStreamResponse({
    stream: runTurn({ profile, messages, confirm, review: body.review === true, model: modelFor(modelId), modelId, signal: req.signal }),
  });
});

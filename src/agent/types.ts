import type { UIMessage } from "ai";
import type { CartView } from "@/services/cart";
import type { OrderView } from "@/services/orders";

// Shared by the server and the browser, so this file holds types only.

// What every Genie tool returns: the tool's structured data or its typed error, plus what the trace shows.
export interface ToolOutput {
  ok: boolean;
  summary: string; // one line for the trace
  ms: number; // how long the tool took
  data?: unknown; // the MCP tool's structured content
  error?: { code: string; message: string; hint?: string };
}

export interface AskInput {
  question: string;
  options: string[];
}

// Sent once, when a reply is complete. The evals add these up; the chat shows the time.
export interface GenieMetadata {
  model: string | null; // null: code answered, no model was called
  ms: number;
  input_tokens: number;
  cache_read_tokens: number;
  cache_write_tokens: number;
  output_tokens: number;
}

// Pushed to the page the moment a tool changes them, so the cart panel and tracker never lag the chat.
export type GenieData = { cart: CartView; order: OrderView };

export type GenieMessage = UIMessage<GenieMetadata, GenieData>;

// The Confirm button: places this exact confirmation id. second is true only on the button of the second question.
export interface ConfirmClick {
  confirmation_id: string;
  second: boolean;
}

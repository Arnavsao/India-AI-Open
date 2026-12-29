import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { jsonSchema, tool, type JSONSchema7, type ToolSet } from "ai";
import { z } from "zod";
import type { Constraints, Profile } from "@/domain/types";
import { createTwiggyServer } from "@/mcp/server";
import type { MenuView, SearchResult } from "@/domain/search";
import { cleanConstraints, type CartView } from "@/services/cart";
import type { Pending } from "./context";
import { loosenedWithoutAsking } from "./limits";
import type { AskInput, ToolOutput } from "./types";

// What the turn gates remember. One object per user message.
export interface TurnGates {
  pending: Pending | null; // the confirmation the user had already been shown when this message arrived
  asked: boolean; // ask_user was called
  cartChanged: boolean; // a tool that changes the cart was called
  limits: Constraints; // the limits of this order as they stand now
  said: string; // the user's latest message
}

const CART_CHANGES = ["add_to_cart", "update_cart_item", "clear_cart", "set_constraints"];

function refuse(code: string, message: string, hint?: string): ToolOutput {
  return { ok: false, summary: message, ms: 0, error: { code, message, hint } };
}

// Rules on top of the services' own, for this chat only. Returns a refusal, or null to let the call through.
function checkGates(gates: TurnGates, name: string, input: Record<string, unknown>): ToolOutput | null {
  if (name === "set_constraints") {
    // The limits are the user's: Genie may tighten them, but only the user's own words loosen one.
    let next: Constraints;
    try { next = cleanConstraints(input as Constraints); } catch { return null; } // the service explains bad input
    const kept = loosenedWithoutAsking(gates.limits, next, gates.said);
    if (kept) {
      return refuse("LIMIT_IS_THE_USERS", `The user set ${kept} for this order and has not said to change it.`,
        "Send every limit again unchanged. Only the user can loosen one, by saying so, with the new amount if it is an amount.");
    }
  }
  if (CART_CHANGES.includes(name)) {
    // A question and a cart change in one turn would mean acting before the user has answered.
    if (gates.asked) return refuse("WAIT_FOR_ANSWER", "You just asked the user a question. Wait for the answer.");
    gates.cartChanged = true;
  }
  if (name === "place_order") {
    // The summary must have been on screen before this message, so preview and order can never share a turn.
    if (!gates.pending || input.confirmation_id !== gates.pending.confirmation_id) {
      return refuse("NOT_CONFIRMED_YET", "The user has not agreed to this order summary yet.", "Show preview_order and ask the user.");
    }
    // The same for the second yes: the second question must have been asked before this message.
    if (input.second_confirmation === true && !gates.pending.challenged) {
      return refuse("NOT_CONFIRMED_YET", "The user has not been asked a second time yet.", "Ask the user to confirm again, then end your turn.");
    }
  }
  return null;
}

// Opens Genie's own connection to the Twiggy MCP server: the same server and tools that /mcp serves, over an
// in-memory transport, so there is no network hop.
export async function connectTools(profile: Profile) {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createTwiggyServer(profile).connect(serverSide);
  const client = new Client({ name: "genie", version: "1.0.0" });
  await client.connect(clientSide);
  return client;
}

async function callMcp(client: Client, name: string, input: Record<string, unknown>): Promise<ToolOutput> {
  const started = performance.now();
  const result = await client.callTool({ name, arguments: input });
  const ms = Math.round(performance.now() - started);
  const first = result.content[0];
  const text = first?.type === "text" ? first.text : "";
  if (!result.isError) return { ok: true, summary: text, ms, data: result.structuredContent };
  try {
    const error = JSON.parse(text) as NonNullable<ToolOutput["error"]>;
    return { ok: false, summary: error.message, ms, error };
  } catch {
    // The SDK's own refusal of arguments that do not match the schema is plain text, not our JSON.
    return { ok: false, summary: text, ms, error: { code: "INVALID_INPUT", message: text } };
  }
}

type Dish = SearchResult["restaurants"][number]["matching_dishes"][number];

function slimDish(d: Dish) {
  const { id, name, price, spice_level, rating, eta_minutes, warnings } = d;
  return { id, name, price, spice_level, rating, eta_minutes, ...(warnings.length > 0 && { warnings }) };
}

// What the model reads: fewer tokens than the full result, and never a restaurant's description, so text a
// restaurant wrote about itself does not reach Genie at all.
export function forModel(name: string, output: ToolOutput): unknown {
  if (!output.ok) return { error: output.error };
  if (name === "search_restaurants") {
    const { restaurants, did_you_mean, hidden_dish_count } = output.data as SearchResult;
    return {
      summary: output.summary,
      restaurants: restaurants.map((r) => ({
        id: r.id, name: r.name, cuisine: r.cuisine, rating: r.rating, is_open: r.is_open, dishes: r.matching_dishes.map(slimDish),
      })),
      did_you_mean,
      hidden_dish_count,
    };
  }
  if (name === "get_menu") {
    const { restaurant, dishes } = output.data as MenuView;
    return {
      summary: output.summary,
      restaurant: { id: restaurant.id, name: restaurant.name, is_open: restaurant.is_open },
      dishes: dishes.filter((d) => d.allowed).map(slimDish),
      not_allowed: dishes.filter((d) => !d.allowed).map((d) => `${d.name}: ${d.blocked_reason}`),
    };
  }
  return output.data;
}

const askInput = z.object({
  question: z.string().min(1).describe("One short question, in the user's language."),
  options: z.array(z.string().min(1)).min(2).max(4).describe("Two to four short answers the user can tap."),
});

// Turns every MCP tool into an AI SDK tool with the gates in front, and adds the local ask_user tool.
// onResult hears about each finished call, so the page can be updated.
export async function genieTools(
  client: Client,
  gates: TurnGates,
  options: { mayAsk: boolean; onResult?: (name: string, output: ToolOutput) => void | Promise<void> },
): Promise<ToolSet> {
  const tools: ToolSet = {};
  const { tools: listed } = await client.listTools();
  // The model may ask for several tools in one step. They run one after another, in the order it wrote them,
  // so "add this dish" and "show the summary" sent together still see each other's result.
  let previous: Promise<unknown> = Promise.resolve();
  const inOrder = <T>(run: () => Promise<T>): Promise<T> => {
    const mine = previous.then(run, run);
    previous = mine.catch(() => undefined);
    return mine;
  };
  for (const { name, description, inputSchema } of listed) {
    tools[name] = tool({
      description,
      inputSchema: jsonSchema<Record<string, unknown>>(inputSchema as JSONSchema7),
      execute: (input): Promise<ToolOutput> =>
        inOrder(async () => {
          const output = checkGates(gates, name, input) ?? (await callMcp(client, name, input));
          if (name === "set_constraints" && output.ok) gates.limits = (output.data as CartView).constraints;
          await options.onResult?.(name, output);
          return output;
        }),
      toModelOutput: ({ output }) => ({ type: "json", value: JSON.parse(JSON.stringify(forModel(name, output as ToolOutput))) }),
    });
  }

  // Withheld in the turn after a question, so the model has to act on the answer.
  if (options.mayAsk) {
    tools.ask_user = tool({
      description:
        "Asks the user one question and ends your turn. Only for a request that gives nothing to choose by, or that refers to " +
        "something the context does not have. The app shows the options as buttons.",
      inputSchema: askInput,
      execute: async ({ question }: AskInput): Promise<ToolOutput> => {
        if (gates.cartChanged) return refuse("CART_ALREADY_CHANGED", "You already changed the cart in this turn. Show the order instead.");
        if (gates.asked) return refuse("ALREADY_ASKED", "Only one question per turn.");
        gates.asked = true;
        return { ok: true, summary: question, ms: 0 };
      },
    });
  }
  return tools;
}

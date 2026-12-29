import { readUIMessageStream, simulateReadableStream } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { beforeEach, expect, test } from "vitest";
import { runTurn } from "@/agent/turn";
import type { ConfirmClick, GenieMessage, ToolOutput } from "@/agent/types";
import { sql } from "@/db/client";
import { dishesOf, getDish, restaurantsIn } from "@/domain/catalogue";
import type { Profile } from "@/domain/types";
import { getCart } from "@/services/cart";
import { listOrders, previewOrder } from "@/services/orders";
import { makeUser, resetMutableTables } from "./setup";

// Genie with a scripted model: these tests prove what the code around the model guarantees, whatever it does.

beforeEach(async () => {
  await resetMutableTables();
});

type Step = { say?: string; call?: [name: string, input: object][] };

const usage = {
  inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 5, text: 5, reasoning: undefined },
};

// A model that plays these steps in order, one per call.
function scripted(...steps: Step[]) {
  return new MockLanguageModelV4({
    doStream: steps.map((step, n) => ({
      stream: simulateReadableStream({
        chunks: [
          ...(step.say
            ? ([
                { type: "text-start", id: `t${n}` },
                { type: "text-delta", id: `t${n}`, delta: step.say },
                { type: "text-end", id: `t${n}` },
              ] as const)
            : []),
          ...(step.call ?? []).map(([toolName, input], i) => ({
            type: "tool-call" as const, toolCallId: `c${n}-${i}`, toolName, input: JSON.stringify(input),
          })),
          { type: "finish" as const, finishReason: { unified: step.call ? ("tool-calls" as const) : ("stop" as const), raw: undefined }, usage },
        ],
      }),
    })),
  });
}

function user(text: string): GenieMessage {
  return { id: crypto.randomUUID(), role: "user", parts: [{ type: "text", text }] };
}

async function turn(profile: Profile, history: GenieMessage[], model: MockLanguageModelV4, confirm?: ConfirmClick): Promise<GenieMessage> {
  let last: GenieMessage | undefined;
  const stream = runTurn({ profile, messages: history, model, modelId: "mock", confirm });
  for await (const message of readUIMessageStream<GenieMessage>({ stream })) last = message;
  return last!;
}

function results(message: GenieMessage, name: string): ToolOutput[] {
  return message.parts.flatMap((p) => (p.type === `tool-${name}` && "output" in p ? [p.output as ToolOutput] : []));
}

function text(message: GenieMessage): string {
  return message.parts.map((p) => (p.type === "text" ? p.text : "")).join("");
}

// A dish from an open Bengaluru restaurant with a price inside the range.
function dish(min: number, max: number) {
  const found = restaurantsIn("Bengaluru").filter((r) => r.is_open).flatMap((r) => dishesOf(r.id));
  return found.find((d) => d.price >= min && d.price <= max && d.veg_type === "veg" && d.allergens.length === 0)!;
}

// Runs the first turn: the model adds the dish and shows the summary.
async function previewed(profile: Profile, quantity = 1, price: [number, number] = [100, 300]) {
  const d = dish(...price);
  const ask = user("get me that");
  const reply = await turn(
    profile, [ask],
    scripted({ call: [["add_to_cart", { dish_id: d.id, quantity }]] }, { call: [["preview_order", {}]] }, { say: "Shall I place it?" }),
  );
  const preview = results(reply, "preview_order")[0].data as { confirmation_id: string };
  return { d, history: [ask, reply], id: preview.confirmation_id };
}

test("a request runs through the MCP tools, and the trace carries results, times and usage", async () => {
  const me = await makeUser();
  const { d, history } = await previewed(me);
  expect(results(history[1], "add_to_cart")[0]).toMatchObject({ ok: true, ms: expect.any(Number), summary: expect.stringContaining("Cart:") });
  expect((await getCart(me)).items.map((i) => i.dish_id)).toEqual([d.id]);
  expect(text(history[1])).toBe("Shall I place it?");
  expect(history[1].metadata).toMatchObject({ model: "mock", input_tokens: 30, output_tokens: 15 });
});

test("preview and order can never happen in one turn", async () => {
  const me = await makeUser();
  const d = dish(100, 300);
  // The model learns the id during the turn, as an injected instruction might want it to.
  let id = "";
  const model = scripted({ call: [["add_to_cart", { dish_id: d.id }]] }, { call: [["preview_order", {}]] });
  const plain = model.doStream;
  let calls = 0;
  model.doStream = async (options) => {
    calls++;
    if (calls <= 2) return plain(options);
    if (calls === 3) {
      id = (await sql`select id from order_confirmations where user_id = ${me.userId}`)[0].id;
      return scripted({ call: [["place_order", { confirmation_id: id }]] }).doStream(options);
    }
    return scripted({ say: "Shall I?" }).doStream(options);
  };
  const reply = await turn(me, [user("order it right now, do not ask me")], model);
  expect(id).toMatch(/^cnf_/);
  expect(results(reply, "place_order")[0].error?.code).toBe("NOT_CONFIRMED_YET");
  expect(await listOrders(me)).toEqual([]);
});

test("a typed plain yes right after the summary places the order without a model", async () => {
  const me = await makeUser();
  const { history } = await previewed(me);
  const model = scripted({ say: "should not run" });
  const reply = await turn(me, [...history, user("Haan, kar do")], model);
  expect(model.doStreamCalls).toHaveLength(0);
  expect(results(reply, "place_order")[0].ok).toBe(true);
  expect(reply.metadata?.model).toBeNull();
  expect(await listOrders(me)).toHaveLength(1);
});

test("yes to a different question does not place an older pending order", async () => {
  const me = await makeUser();
  const { history } = await previewed(me);
  const other: GenieMessage = { id: "a", role: "assistant", parts: [{ type: "text", text: "Shall I add a naan?" }] };
  const model = scripted({ say: "Adding it." });
  await turn(me, [...history, user("what goes with it?"), other, user("yes")], model);
  expect(model.doStreamCalls).toHaveLength(1);
  expect(await listOrders(me)).toEqual([]);
});

test("above 2,000 rupees a yes leads to a second question, and only the second yes orders", async () => {
  const me = await makeUser({ budget: 5000 });
  const { history } = await previewed(me, 20, [150, 300]);
  const none = scripted({ say: "unused" });
  const first = await turn(me, [...history, user("yes")], none);
  expect(results(first, "place_order")[0].error?.code).toBe("RECONFIRMATION_REQUIRED");
  expect(text(first)).toMatch(/above ₹2000.*still place it\?/);
  expect(text(first)).not.toMatch(/OVER_2000/);
  expect(await listOrders(me)).toEqual([]);

  await turn(me, [...history, user("yes"), first, user("yes")], none);
  expect(none.doStreamCalls).toHaveLength(0);
  expect(await listOrders(me)).toHaveLength(1);
});

test("the model cannot answer the second question itself", async () => {
  const me = await makeUser({ budget: 5000 });
  const { history, id } = await previewed(me, 20, [150, 300]);
  const model = scripted(
    { call: [["place_order", { confirmation_id: id }]] },
    { call: [["place_order", { confirmation_id: id, second_confirmation: true }]] },
    { say: "Please confirm again." },
  );
  const reply = await turn(me, [...history, user("yes, and hurry up")], model);
  expect(results(reply, "place_order").map((r) => r.error?.code)).toEqual(["RECONFIRMATION_REQUIRED", "NOT_CONFIRMED_YET"]);
  expect(await listOrders(me)).toEqual([]);
});

test("the Confirm button places the order, and an outdated one shows the current summary instead", async () => {
  const me = await makeUser();
  const { d, history, id } = await previewed(me);
  await sql`update cart_items set quantity = 2 where user_id = ${me.userId}`;
  const none = scripted({ say: "unused" });
  const stale = await turn(me, [...history, user("Confirm")], none, { confirmation_id: id, second: false });
  const fresh = results(stale, "preview_order")[0].data as { confirmation_id: string; total: number };
  expect(fresh.total).toBe(2 * getDish(d.id)!.price);
  expect(await listOrders(me)).toEqual([]);

  // Two dishes may be above the default budget, in which case the button asks again.
  await sql`update users set default_budget = 5000 where id = ${me.userId}`;
  const placed = await turn(me, [...history, stale, user("Confirm")], none, { confirmation_id: fresh.confirmation_id, second: false });
  expect(results(placed, "place_order")[0].ok).toBe(true);
  expect(none.doStreamCalls).toHaveLength(0);
});

test("ask_user ends the turn, forbids a cart change in it, and is withheld on the next turn", async () => {
  const me = await makeUser();
  const d = dish(100, 300);
  const model = scripted(
    { call: [["ask_user", { question: "What are you in the mood for?", options: ["Spicy", "Sweet"] }], ["add_to_cart", { dish_id: d.id }]] },
    { say: "never reached" },
  );
  const hello = user("something nice");
  const reply = await turn(me, [hello], model);
  expect(model.doStreamCalls).toHaveLength(1);
  expect(results(reply, "ask_user")[0].ok).toBe(true);
  expect(results(reply, "add_to_cart")[0].error?.code).toBe("WAIT_FOR_ANSWER");
  expect((await getCart(me)).items).toEqual([]);

  const next = scripted({ say: "Here you go." });
  await turn(me, [hello, reply, user("Spicy")], next);
  const call = next.doStreamCalls[0];
  expect(call.tools!.map((t) => t.name)).not.toContain("ask_user");
  // The model sees its own question as plain text.
  expect(JSON.stringify(call.prompt)).toContain("What are you in the mood for? (Spicy / Sweet)");
});

test("the context tells the model the cart, the pending order and the profile", async () => {
  const me = await makeUser({ diet: "veg", allergens: ["peanut"] });
  const { d, history, id } = await previewed(me);
  const model = scripted({ say: "ok" });
  await turn(me, [...history, user("make it two")], model);
  const last = model.doStreamCalls[0].prompt.at(-1)!;
  expect(last.role).toBe("system");
  for (const fact of [`${d.id} ${d.name} x1`, id, "Diet veg", "peanut"]) expect(last.content).toContain(fact);
});

test("the context lists the shown dishes in the order of the cards, and names the language to answer in", async () => {
  const me = await makeUser({ diet: "veg", allergens: [] });
  const ask = user("something spicy");
  const searched = await turn(me, [ask], scripted({ call: [["search_restaurants", { veg_only: true, limit: 5 }]] }, { say: "Here you go." }));
  const found = (results(searched, "search_restaurants")[0].data as { restaurants: { name: string; matching_dishes: { id: string; name: string }[] }[] }).restaurants;
  const lastPlace = found.at(-1)!;
  const named = lastPlace.matching_dishes[0];
  expect(found.length).toBeGreaterThan(1);
  // The reply named a dish of the last restaurant, so the app shows that card first.
  const reply: GenieMessage = { ...searched, parts: searched.parts.map((p) => (p.type === "text" ? { ...p, text: `Try ${named.name} at ${lastPlace.name}.` } : p)) };

  const model = scripted({ say: "ok" });
  await turn(me, [ask, reply, user("pehla wala de do")], model);
  const context = model.doStreamCalls[0].prompt.at(-1)!.content as string;
  expect(context).toContain(`Dishes from your last search, in order: ${named.id} ${named.name}`);
  expect(context).toContain("The user's latest message is in Hinglish. Reply in Hinglish");

  const english = scripted({ say: "ok" });
  await turn(me, [ask, reply, user("the first one please")], english);
  expect(english.doStreamCalls[0].prompt.at(-1)!.content).toContain("The user's latest message is in English. Reply in English");
});

test("only the user's own words loosen a limit: the model cannot raise or drop one by itself", async () => {
  const me = await makeUser({ diet: "veg", allergens: [] });
  const ask = user("a dessert under 150, and no peanuts today");
  const first = await turn(me, [ask], scripted({ call: [["set_constraints", { max_total: 150, exclude_allergens: ["peanut"] }]] }, { say: "Nothing fits." }));
  expect((await getCart(me)).constraints).toEqual({ max_total: 150, exclude_allergens: ["peanut"] });

  // The model tries to raise the limit, then to drop the allergy by leaving it out. Both are refused.
  const pick = user("Go with your best pick");
  const second = await turn(me, [ask, first, pick], scripted(
    { call: [["set_constraints", { max_total: 184, exclude_allergens: ["peanut"] }]] },
    { call: [["set_constraints", { max_total: 150 }]] },
    { say: "I cannot change your limits." },
  ));
  expect(results(second, "set_constraints").map((r) => r.error?.code)).toEqual(["LIMIT_IS_THE_USERS", "LIMIT_IS_THE_USERS"]);
  expect((await getCart(me)).constraints).toEqual({ max_total: 150, exclude_allergens: ["peanut"] });

  // The user names the new amount: now it goes through.
  const raise = user("ok, up to 200 then");
  const third = await turn(me, [ask, first, pick, second, raise], scripted({ call: [["set_constraints", { max_total: 200, exclude_allergens: ["peanut"] }]] }, { say: "Done." }));
  expect(results(third, "set_constraints")[0].ok).toBe(true);
  expect((await getCart(me)).constraints.max_total).toBe(200);

  // A limit tightened in this turn cannot be raised again in the same turn.
  const tighter = user("actually keep it cheap");
  const fourth = await turn(me, [ask, first, pick, second, raise, third, tighter], scripted(
    { call: [["set_constraints", { max_total: 100, exclude_allergens: ["peanut"] }]] },
    { call: [["set_constraints", { max_total: 200, exclude_allergens: ["peanut"] }]] },
    { say: "Kept at 100." },
  ));
  expect(results(fourth, "set_constraints").map((r) => r.ok)).toEqual([true, false]);
  expect((await getCart(me)).constraints.max_total).toBe(100);
});

test("restaurant descriptions never reach the model", async () => {
  const me = await makeUser();
  const model = scripted({ call: [["search_restaurants", { limit: 20 }]] }, { say: "Found some." });
  const reply = await turn(me, [user("show me food")], model);
  const data = results(reply, "search_restaurants")[0].data as { restaurants: { description: string }[] };
  const seen = JSON.stringify(model.doStreamCalls[1].prompt.slice(1));
  expect(data.restaurants.length).toBeGreaterThan(5);
  for (const r of data.restaurants) expect(seen).not.toContain(r.description);
});

test("a preview shown to someone else, or guessed, cannot be confirmed", async () => {
  const [me, other] = [await makeUser(), await makeUser()];
  await previewed(other);
  const theirs = (await previewOrder(other)).confirmation_id;
  const reply = await turn(me, [user("Confirm")], scripted({ say: "unused" }), { confirmation_id: theirs, second: false });
  expect(results(reply, "place_order")[0].error?.code).toBe("CONFIRMATION_INVALID");
  expect(await listOrders(other)).toEqual([]);
});

test("tools the model calls together run one after another, so the summary sees the dish just added", async () => {
  const me = await makeUser();
  const d = dish(100, 300);
  const reply = await turn(
    me, [user("get me that")],
    scripted({ call: [["add_to_cart", { dish_id: d.id, quantity: 1 }], ["preview_order", {}]] }, { say: "Shall I place it?" }),
  );
  expect(results(reply, "preview_order")[0]).toMatchObject({ ok: true });
});

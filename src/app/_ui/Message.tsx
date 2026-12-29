"use client";

import { getToolName, isToolUIPart } from "ai";
import { useEffect, useRef, useState } from "react";
import { MAX_SHOWN, namedFirst } from "@/agent/dishOrder";
import type { AskInput, ConfirmClick, GenieMessage, ToolOutput } from "@/agent/types";
import type { DishView, MenuView, SearchResult } from "@/domain/search";
import type { CartView } from "@/services/cart";
import type { OrderPreview, OrderView } from "@/services/orders";
import { api, messageOf, rupees } from "./api";
import { Warning } from "./CartPanel";
import { CuisineTile, Icon, Star, VegMark } from "./icons";
import { OrderTracker } from "./OrderTracker";
import { richLines } from "./richText";
import { warningTexts } from "./warnings";

// Each tool in words: when it is done, and while it runs.
const TOOL_LABELS: Record<string, [done: string, running: string]> = {
  search_restaurants: ["Searched restaurants", "Searching restaurants"],
  get_menu: ["Read the menu", "Reading the menu"],
  add_to_cart: ["Added to cart", "Adding to cart"],
  view_cart: ["Checked the cart", "Checking the cart"],
  preview_order: ["Prepared the order", "Preparing the order"],
  place_order: ["Placed the order", "Placing the order"],
  track_order: ["Checked the order", "Checking the order"],
  cancel_order: ["Cancelled the order", "Cancelling the order"],
  update_cart_item: ["Changed the cart", "Changing the cart"],
  clear_cart: ["Emptied the cart", "Emptying the cart"],
  set_constraints: ["Set your limits", "Setting your limits"],
  get_profile: ["Read your profile", "Reading your profile"],
  ask_user: ["Asked you", "Asking you"],
};

const HIDDEN_ARGS = ["confirmation_id", "question", "options"];

// "max price 300, veg only": the arguments that matter, without ids that mean nothing to a person.
function argsText(input: unknown, output: ToolOutput | undefined): string {
  const args = { ...((input ?? {}) as Record<string, unknown>) };
  // A dish id is shown as the dish's name, which the returned cart has.
  const items = (output?.data as Partial<CartView> | undefined)?.items;
  const dish = items?.find((i) => i.dish_id === args.dish_id);
  if (dish) args.dish_id = dish.name;
  return Object.entries(args)
    .filter(([key, value]) => !HIDDEN_ARGS.includes(key) && value !== null && value !== false)
    .map(([key, value]) => (value === true ? key : key === "dish_id" ? String(value) : `${key} ${Array.isArray(value) ? value.join(" + ") : value}`).replaceAll("_", " "))
    .join(", ");
}

type ToolPart = Extract<GenieMessage["parts"][number], { toolCallId: string }>;

function outputOf(part: ToolPart): ToolOutput | undefined {
  return part.state === "output-available" ? (part.output as ToolOutput) : undefined;
}

function failed(part: ToolPart): boolean {
  return part.state === "output-error" || outputOf(part)?.ok === false;
}

// Asking a second time is the safety rule working, not a failure.
function askedAgain(part: ToolPart): boolean {
  return outputOf(part)?.error?.code === "RECONFIRMATION_REQUIRED";
}

function labelOf(part: ToolPart): string {
  const name = getToolName(part);
  if (askedAgain(part)) return "Needs a second yes";
  return failed(part) ? `Refused: ${name.replaceAll("_", " ")}` : (TOOL_LABELS[name]?.[0] ?? name);
}

// What Genie did, as one small chip: the step running now, or the count and time when done. Opening it lists
// every tool call with its arguments, its time and the tool's own summary.
function Trace({ tools }: { tools: ToolPart[] }) {
  const running = tools.find((p) => !outputOf(p) && p.state !== "output-error");
  const ms = tools.reduce((sum, p) => sum + (outputOf(p)?.ms ?? 0), 0);
  const refused = tools.filter((p) => failed(p) && !askedAgain(p)).length;
  return (
    <details className="group text-sm">
      <summary className="press inline-flex min-h-8 list-none items-center gap-1.5 rounded-full border border-line bg-card py-1 pr-2 pl-2.5 text-soft hover:border-fire hover:text-ink [&::-webkit-details-marker]:hidden">
        {running ? (
          <>
            <span className="relative mx-0.5 size-2 rounded-full bg-fire"><span className="absolute inset-0 rounded-full bg-fire animate-ring" /></span>
            <span className="font-medium text-ink">{TOOL_LABELS[getToolName(running)]?.[1] ?? "Working"}</span>
          </>
        ) : (
          <>
            <Icon name="spark" className="size-4 text-fire" />
            <span className="font-medium text-ink">{tools.length} {tools.length === 1 ? "step" : "steps"}</span>
            {ms > 0 && <span className="tabular-nums">{ms} ms</span>}
            {refused > 0 && <span className="rounded-full bg-chilli-tint px-1.5 text-xs font-semibold text-chilli">{refused} refused</span>}
          </>
        )}
        <Icon name="down" className="size-4 transition-transform duration-200 group-open:rotate-180" />
      </summary>
      <ol className="mt-2 grid gap-2 rounded-2xl border border-line bg-card p-3">
        {tools.map((part) => {
          const output = outputOf(part);
          const bad = failed(part) && !askedAgain(part);
          const args = argsText(part.input, output);
          return (
            <li key={part.toolCallId} className="grid grid-cols-[auto_minmax(0,1fr)_auto] gap-x-2">
              <Icon name={bad ? "cross" : "check"} className={`mt-0.5 size-4 ${bad ? "text-chilli" : output ? "text-veg" : "text-line"}`} />
              <p className="min-w-0">
                <span className="font-medium">{labelOf(part)}</span>
                {args && <span className="text-soft"> {args}</span>}
              </p>
              {output && output.ms > 0 && <span className="text-soft tabular-nums">{output.ms} ms</span>}
              <p className="col-start-2 col-end-4 break-words text-soft">{output?.error ? `${output.error.code}: ${output.error.message}` : (output?.summary ?? "Working")}</p>
            </li>
          );
        })}
      </ol>
    </details>
  );
}

type Found = { dish: DishView; restaurant: { id: string; name: string; cuisine: string; is_open: boolean } };

// The dishes of the latest search or menu, flattened for the cards. Dishes the profile blocks are left out.
function dishesFound(tools: ToolPart[]): Found[] {
  const part = tools.findLast((p) => ["search_restaurants", "get_menu"].includes(getToolName(p)) && outputOf(p)?.ok);
  if (!part) return [];
  const data = outputOf(part)!.data;
  const groups = getToolName(part) === "get_menu"
    ? [{ restaurant: (data as MenuView).restaurant, dishes: (data as MenuView).dishes }]
    : (data as SearchResult).restaurants.map((r) => ({ restaurant: r, dishes: r.matching_dishes }));
  return groups.flatMap(({ restaurant, dishes }) => dishes.filter((d) => d.allowed).map((dish) => ({ dish, restaurant })));
}

// One dish, the way a delivery app shows it: the food mark, the rating, the price, and a button that adds it.
function DishCard({ found: { dish, restaurant }, inCart, disabled, onCart }: {
  found: Found;
  inCart: number;
  disabled: boolean;
  onCart: (cart: CartView) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  async function add() {
    setBusy(true);
    setProblem("");
    try {
      onCart(await api<CartView>("POST", "/api/cart/items", { dish_id: dish.id, quantity: 1 }));
    } catch (error) {
      setProblem(messageOf(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="card relative grid w-60 shrink-0 snap-start grid-rows-[auto_1fr_auto] gap-2.5 p-3">
      <div className="flex items-start gap-2.5">
        <CuisineTile cuisine={restaurant.cuisine} />
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5"><VegMark type={dish.veg_type} className="size-3.5" />
            <span className="flex items-center gap-0.5 rounded-md bg-veg px-1.5 py-0.5 text-xs leading-none font-bold text-white tabular-nums"><Star className="size-3" />{dish.rating.toFixed(1)}</span>
          </p>
          <p className="mt-1 truncate text-xs text-soft">{restaurant.name}</p>
        </div>
      </div>
      <h4 className="text-[0.9375rem] leading-snug font-semibold text-pretty">{dish.name}</h4>
      <div className="flex items-end justify-between gap-2">
        <div>
          <p className="font-bold tabular-nums">{rupees(dish.price)}</p>
          <p className="flex items-center gap-2 text-xs text-soft">
            <span className="flex items-center gap-0.5 tabular-nums"><Icon name="clock" className="size-3.5" />{dish.eta_minutes} min</span>
            {dish.spice_level > 0 && (
              <span className="flex text-chilli" role="img" aria-label={`Spice ${dish.spice_level} of 5`}>
                {Array.from({ length: Math.min(3, Math.ceil(dish.spice_level / 2)) }, (_, i) => <Icon key={i} name="chilli" className="-mr-0.5 size-3.5" />)}
              </span>
            )}
          </p>
        </div>
        <button type="button" onClick={add} disabled={disabled || busy || !restaurant.is_open} aria-label={`Add ${dish.name} to the cart`}
          className={`press relative grid size-10 place-items-center rounded-full border font-bold disabled:opacity-50 ${inCart > 0 ? "border-veg bg-veg text-white" : "border-fire/40 bg-fire-tint text-fire-strong enabled:hover:bg-fire enabled:hover:text-on-fire"}`}>
          <Icon name="plus" className={busy ? "animate-spin" : ""} />
          {inCart > 0 && <span key={inCart} className="badge -top-1.5 -right-1.5 bg-ink">{inCart}</span>}
        </button>
      </div>
      {!restaurant.is_open && <p className="text-xs font-semibold text-chilli">Closed right now</p>}
      {problem && <p role="alert" className="text-xs text-chilli">{problem}</p>}
    </li>
  );
}

// The dishes of a reply, side by side. While the reply is written, the dishes it names move to the front; the
// browser would then keep the old first card in view, so the row goes back to its start whenever its first card changes.
function DishRow({ dishes, disabled, cart, onCart }: { dishes: Found[]; disabled: boolean; cart: CartView; onCart: (cart: CartView) => void }) {
  const row = useRef<HTMLUListElement>(null);
  const first = dishes[0].dish.id;
  useEffect(() => {
    row.current?.scrollTo({ left: 0 });
  }, [first]);
  return (
    <ul ref={row} aria-label="Dishes found" className="no-bar -mx-1 flex snap-x gap-3 overflow-x-auto px-1 pt-1 pb-3">
      {dishes.map((found) => (
        <DishCard key={found.dish.id} found={found} disabled={disabled} onCart={onCart}
          inCart={cart.items.find((i) => i.dish_id === found.dish.id)?.quantity ?? 0} />
      ))}
    </ul>
  );
}

// The order summary as a bill: items, a dashed tear line, the total, then one button that names the amount.
function PreviewCard({ preview, active, onConfirm }: { preview: OrderPreview; active: boolean; onConfirm: (click: ConfirmClick) => void }) {
  return (
    <section aria-label="Order summary" className="card max-w-md animate-rise overflow-hidden">
      <div className="flex items-center gap-2 px-4 pt-4">
        <Icon name="receipt" className="text-fire" />
        <h3 className="min-w-0 flex-1 truncate font-semibold">{preview.restaurant?.name}</h3>
      </div>
      <ul className="grid gap-1.5 px-4 py-3">
        {preview.items.map((i) => (
          <li key={i.dish_id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-baseline gap-x-2 text-[0.9375rem] tabular-nums">
            <VegMark type={i.veg_type} className="size-3.5 translate-y-0.5" />
            <span><span className="font-semibold">{i.quantity} ×</span> {i.name}</span><span>{rupees(i.line_total)}</span>
          </li>
        ))}
      </ul>
      <div className="mx-4 border-t-2 border-dashed border-line" />
      <p className="flex justify-between px-4 pt-3 text-lg font-bold tabular-nums"><span>To pay</span><span>{rupees(preview.total)}</span></p>
      <div className="grid gap-1 px-4 pt-1 pb-4 text-sm text-soft">
        <p className="flex items-center gap-1.5"><Icon name="clock" className="size-4" /> About {preview.eta_minutes} min</p>
        <p className="flex items-start gap-1.5"><Icon name="pin" className="mt-0.5 size-4" /> {preview.address_line || "Your saved address"}</p>
      </div>
      {(preview.over_budget_by > 0 || preview.warnings.length > 0) && (
        <div className="grid gap-2 px-4 pb-4">
          {preview.over_budget_by > 0 && <Warning>{rupees(preview.over_budget_by)} over your usual budget</Warning>}
          {warningTexts(preview).map((w) => <Warning key={w}>{w}</Warning>)}
        </div>
      )}
      {active && (
        <div className="border-t border-line bg-panel/50 p-3">
          <button type="button" onClick={() => onConfirm({ confirmation_id: preview.confirmation_id, second: false })} className="btn btn-main min-h-12 w-full justify-between">
            <span>Place order</span><span className="flex items-center gap-1 tabular-nums">{rupees(preview.total)} <Icon name="right" /></span>
          </button>
        </div>
      )}
    </section>
  );
}

// Genie's words, with the **bold** and "- " lists a model sometimes writes shown as such.
function RichText({ text }: { text: string }) {
  return richLines(text).map(({ bullet, pieces }, i) => {
    const words = pieces.map((piece, n) => (piece.bold ? <strong key={n} className="font-semibold">{piece.text}</strong> : piece.text));
    if (!bullet) return <p key={i} className="min-h-3">{words}</p>;
    return (
      <p key={i} className="flex gap-2.5">
        <span aria-hidden="true" className="mt-[0.6em] size-1.5 shrink-0 rounded-full bg-fire" />
        <span>{words}</span>
      </p>
    );
  });
}

// Three dots: Genie is working and has not said anything yet.
export function Typing() {
  return (
    <span role="status" aria-label="Genie is looking" className="flex w-fit gap-1 rounded-3xl rounded-tl-lg bg-card px-4 py-3.5 shadow-lift">
      {[0, 1, 2].map((i) => <span key={i} className="size-2 rounded-full bg-fire animate-typing" style={{ animationDelay: `${i * 0.15}s` }} />)}
    </span>
  );
}

export function Message({ message, last, busy, cart, liveOrder, minutes, onSend, onConfirm, onOrder, onCart }: {
  message: GenieMessage;
  last: boolean;
  busy: boolean;
  cart: CartView;
  liveOrder: OrderView | null;
  minutes: number | null;
  onSend: (text: string) => void;
  onConfirm: (click: ConfirmClick) => void;
  onOrder: (order: OrderView) => void;
  onCart: (cart: CartView) => void;
}) {
  if (message.role === "user") {
    const text = message.parts.map((p) => (p.type === "text" ? p.text : "")).join("");
    return <p className="ml-auto w-fit max-w-[85%] animate-rise rounded-3xl rounded-br-lg bg-fire px-4 py-2.5 whitespace-pre-wrap break-words text-on-fire shadow-lift">{text}</p>;
  }

  const active = last && !busy;
  const tools = message.parts.filter((p) => isToolUIPart(p)) as ToolPart[];
  const latest = (name: string) => tools.findLast((p) => getToolName(p) === name);
  const placePart = latest("place_order");
  const placed = placePart && outputOf(placePart);
  const preview = latest("preview_order");
  const previewData = preview && outputOf(preview)?.ok ? (outputOf(preview)!.data as OrderPreview) : null;
  const asked = latest("ask_user");
  const question = asked && outputOf(asked)?.ok ? (asked.input as AskInput) : null;
  const order = placed?.ok ? (placed.data as OrderView) : null;
  const reconfirmId = placed?.error?.code === "RECONFIRMATION_REQUIRED" ? (placePart!.input as { confirmation_id: string }).confirmation_id : null;
  const text = message.parts.map((p) => (p.type === "text" ? p.text : "")).join("").trim();
  const dishes = previewData || order ? [] : namedFirst(dishesFound(tools), text).slice(0, MAX_SHOWN);
  // The reply has started but has nothing to show yet.
  const waiting = last && busy && tools.length === 0 && !text;

  return (
    <article className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2.5">
      <span className="grid size-8 place-items-center rounded-full bg-fire-tint text-fire-strong"><Icon name="spark" className="size-4.5" /></span>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-2.5">
        {waiting && <Typing />}
        {tools.length > 0 && <Trace tools={tools} />}
        {dishes.length > 0 && <DishRow dishes={dishes} disabled={!active} cart={cart} onCart={onCart} />}
        {previewData && !order && <PreviewCard preview={previewData} active={active} onConfirm={onConfirm} />}
        {text && <div className="w-fit max-w-[62ch] rounded-3xl rounded-tl-lg bg-card px-4 py-2.5 break-words shadow-lift"><RichText text={text} /></div>}
        {question && (
          <div className="grid gap-2">
            <p className="w-fit max-w-[62ch] rounded-3xl rounded-tl-lg bg-card px-4 py-2.5 shadow-lift">{question.question}</p>
            <div className="flex flex-wrap gap-2">
              {question.options.map((option) => (
                <button key={option} type="button" disabled={!active} onClick={() => onSend(option)} className="btn btn-quiet min-h-10 px-4 text-[0.9375rem]">{option}</button>
              ))}
            </div>
          </div>
        )}
        {reconfirmId && active && (
          <button type="button" onClick={() => onConfirm({ confirmation_id: reconfirmId, second: true })} className="btn btn-main w-fit">
            <Icon name="check" /> Yes, place it anyway
          </button>
        )}
        {order && (
          // The live copy when this is the order being followed, otherwise the order as it was when placed.
          <div className="max-w-md">
            <OrderTracker order={liveOrder?.order_id === order.order_id ? liveOrder : order} minutes={liveOrder?.order_id === order.order_id ? minutes : null} onChange={onOrder} />
          </div>
        )}
      </div>
    </article>
  );
}

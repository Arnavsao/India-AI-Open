"use client";

import { getToolName, isToolUIPart } from "ai";
import type { AskInput, ConfirmClick, GenieMessage, ToolOutput } from "@/agent/types";
import type { CartView } from "@/services/cart";
import type { OrderPreview, OrderView } from "@/services/orders";
import { rupees } from "./api";
import { Icon } from "./icons";
import { OrderTracker } from "./OrderTracker";
import { warningTexts } from "./warnings";

const TOOL_LABELS: Record<string, string> = {
  search_restaurants: "Searched restaurants",
  get_menu: "Read the menu",
  add_to_cart: "Added to cart",
  view_cart: "Checked the cart",
  preview_order: "Prepared the order",
  place_order: "Placed the order",
  track_order: "Checked the order",
  cancel_order: "Cancelled the order",
  update_cart_item: "Changed the cart",
  clear_cart: "Emptied the cart",
  set_constraints: "Set your limits",
  get_profile: "Read your profile",
  ask_user: "Asked you",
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

// One line per tool call: what was done, with what, how long it took. Opening it shows the tool's own summary.
function TraceLine({ part }: { part: ToolPart }) {
  const name = getToolName(part);
  const output = outputOf(part);
  const failed = part.state === "output-error" || output?.ok === false;
  const args = argsText(part.input, output);
  // Asking a second time is the safety rule working, not a failure.
  const askedAgain = output?.error?.code === "RECONFIRMATION_REQUIRED";
  const label = askedAgain ? "Needs a second yes" : failed ? `Refused: ${name.replaceAll("_", " ")}` : (TOOL_LABELS[name] ?? name);
  return (
    <details className="group text-sm">
      <summary className="flex min-h-8 list-none items-center gap-2 text-soft hover:text-ink [&::-webkit-details-marker]:hidden">
        {output || failed ? (
          <Icon name={failed && !askedAgain ? "cross" : "check"} className={`size-4 ${failed && !askedAgain ? "text-chilli" : "text-leaf"}`} />
        ) : (
          <span className="mx-1 size-2 animate-pulse rounded-full bg-leaf" />
        )}
        <span className="min-w-0 truncate">
          <span className="font-medium text-ink">{label}</span>
          {args && <span> {args}</span>}
        </span>
        {output && output.ms > 0 && <span className="ml-auto shrink-0 tabular-nums">{output.ms} ms</span>}
      </summary>
      <p className="mb-2 ml-6 break-words text-soft">{output?.error ? `${output.error.code}: ${output.error.message}` : (output?.summary ?? "Working")}</p>
    </details>
  );
}

function PreviewCard({ preview, active, onConfirm }: { preview: OrderPreview; active: boolean; onConfirm: (click: ConfirmClick) => void }) {
  return (
    <section aria-label="Order summary" className="rounded-xl border border-line bg-card p-4">
      <h3 className="font-semibold">{preview.restaurant?.name}</h3>
      <ul className="mt-1">
        {preview.items.map((i) => (
          <li key={i.dish_id} className="flex justify-between gap-4 tabular-nums">
            <span>{i.quantity} × {i.name}</span><span>{rupees(i.line_total)}</span>
          </li>
        ))}
      </ul>
      <p className="mt-2 flex justify-between border-t border-line pt-2 text-lg font-semibold tabular-nums">
        <span>Total</span><span>{rupees(preview.total)}</span>
      </p>
      <p className="text-soft">About {preview.eta_minutes} min, to {preview.address_line || "your saved address"}</p>
      {preview.over_budget_by > 0 && <p className="mt-2 rounded-lg bg-turmeric-tint px-3 py-2 text-sm text-turmeric">{rupees(preview.over_budget_by)} over your usual budget</p>}
      {warningTexts(preview).map((w) => <p key={w} className="mt-2 rounded-lg bg-turmeric-tint px-3 py-2 text-sm text-turmeric">{w}</p>)}
      {active && (
        <button type="button" onClick={() => onConfirm({ confirmation_id: preview.confirmation_id, second: false })} className="btn btn-main mt-3 w-full sm:w-auto">
          Place order for {rupees(preview.total)}
        </button>
      )}
    </section>
  );
}

export function Message({ message, last, busy, liveOrder, minutes, onSend, onConfirm, onOrder }: {
  message: GenieMessage;
  last: boolean;
  busy: boolean;
  liveOrder: OrderView | null;
  minutes: number | null;
  onSend: (text: string) => void;
  onConfirm: (click: ConfirmClick) => void;
  onOrder: (order: OrderView) => void;
}) {
  if (message.role === "user") {
    const text = message.parts.map((p) => (p.type === "text" ? p.text : "")).join("");
    return <p className="ml-auto w-fit max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-leaf-tint px-4 py-2">{text}</p>;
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

  return (
    <article className="grid max-w-[68ch] grid-cols-[minmax(0,1fr)] gap-3">
      {tools.length > 0 && <div>{tools.map((part) => <TraceLine key={part.toolCallId} part={part} />)}</div>}
      {previewData && !order && <PreviewCard preview={previewData} active={active} onConfirm={onConfirm} />}
      {message.parts.map((part, i) => (part.type === "text" && part.text.trim() ? <p key={i} className="whitespace-pre-wrap break-words">{part.text}</p> : null))}
      {question && (
        <div>
          <p>{question.question}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {question.options.map((option) => (
              <button key={option} type="button" disabled={!active} onClick={() => onSend(option)} className="btn btn-quiet">{option}</button>
            ))}
          </div>
        </div>
      )}
      {reconfirmId && active && (
        <button type="button" onClick={() => onConfirm({ confirmation_id: reconfirmId, second: true })} className="btn btn-main w-full sm:w-fit">
          Yes, place it anyway
        </button>
      )}
      {order && (
        // The live copy when this is the order being followed, otherwise the order as it was when placed.
        <OrderTracker order={liveOrder?.order_id === order.order_id ? liveOrder : order} minutes={liveOrder?.order_id === order.order_id ? minutes : null} onChange={onOrder} />
      )}
    </article>
  );
}

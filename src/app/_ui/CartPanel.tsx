"use client";

import { useState } from "react";
import type { CartView } from "@/services/cart";
import { api, messageOf, rupees } from "./api";
import { Icon, VegMark, type IconName } from "./icons";
import { warningTexts } from "./warnings";

// The limits Genie set for this order, each as a small chip.
function limits({ constraints: c }: CartView): { icon: IconName; text: string }[] {
  return [
    c.max_total ? { icon: "wallet" as const, text: `Up to ${rupees(c.max_total)}` } : null,
    c.max_eta_minutes ? { icon: "clock" as const, text: `${c.max_eta_minutes} min` } : null,
    c.diet ? { icon: "shield" as const, text: `${c.diet} only` } : null,
    c.exclude_allergens?.length ? { icon: "shield" as const, text: `No ${c.exclude_allergens.join(", ").replaceAll("_", " ")}` } : null,
  ].filter((x) => x !== null);
}

function Limits({ cart }: { cart: CartView }) {
  const chips = limits(cart);
  if (chips.length === 0) return null;
  return (
    <ul aria-label="Limits for this order" className="flex flex-wrap gap-1.5">
      {chips.map(({ icon, text }) => (
        <li key={text} className="flex items-center gap-1 rounded-full bg-veg-tint px-2.5 py-1 text-xs font-semibold text-veg">
          <Icon name={icon} className="size-3.5" /> {text}
        </li>
      ))}
    </ul>
  );
}

export function Warning({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex items-start gap-2 rounded-xl bg-turmeric-tint px-3 py-2 text-sm text-turmeric">
      <Icon name="alert" className="mt-0.5 size-4" /> <span>{children}</span>
    </p>
  );
}

// The live cart. Its buttons call the REST API directly, so no model is involved.
export function CartPanel({ cart, busy, onChange, onReview }: {
  cart: CartView;
  busy: boolean; // Genie is replying, and may be changing this cart
  onChange: (cart: CartView) => void;
  onReview: () => void;
}) {
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState("");

  async function change(work: () => Promise<CartView>) {
    setSaving(true);
    setProblem("");
    try {
      onChange(await work());
    } catch (error) {
      setProblem(messageOf(error));
    } finally {
      setSaving(false);
    }
  }
  const setQuantity = (dishId: string, quantity: number) =>
    change(() => api<CartView>("PATCH", `/api/cart/items/${dishId}`, { quantity }));

  const off = busy || saving;
  const count = cart.items.reduce((sum, i) => sum + i.quantity, 0);

  if (cart.items.length === 0) {
    return (
      <section aria-label="Cart" className="grid justify-items-center gap-3 px-4 py-10 text-center">
        <svg viewBox="0 0 120 90" className="w-32" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <ellipse cx="60" cy="62" rx="46" ry="14" fill="var(--panel)" />
          <ellipse cx="60" cy="56" rx="40" ry="12" fill="white" stroke="var(--line)" strokeWidth="2" />
          <ellipse cx="60" cy="55" rx="25" ry="7" stroke="var(--line)" strokeWidth="2" />
          <path d="M50 30c0-5 5-5 5-10M62 30c0-5 5-5 5-10" stroke="var(--fire)" strokeWidth="2.5" opacity="0.5" />
        </svg>
        <h2 className="font-semibold">Your plate is empty</h2>
        <p className="max-w-[30ch] text-sm text-soft">Tell Genie what you feel like. Dishes you pick land here.</p>
        <Limits cart={cart} />
      </section>
    );
  }

  return (
    <section aria-label="Cart" className="grid gap-3">
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-semibold">{cart.restaurant?.name}</h2>
          <p className="flex items-center gap-1 text-sm text-soft"><Icon name="clock" className="size-4" /> About {cart.eta_minutes} min</p>
        </div>
        <button type="button" disabled={off} onClick={() => change(() => api<CartView>("DELETE", "/api/cart"))} aria-label="Empty the cart" className="icon-btn tip tip-end">
          <Icon name="trash" />
        </button>
      </div>

      <ul className="card divide-y divide-dashed divide-line px-3.5">
        {cart.items.map((item) => (
          <li key={item.dish_id} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2.5 py-3">
            <VegMark type={item.veg_type} />
            <div>
              <p className="text-[0.9375rem] leading-snug font-medium">{item.name}</p>
              <p className="text-sm text-soft tabular-nums">{rupees(item.line_total)}</p>
            </div>
            <div className="flex items-center rounded-full border border-fire/35 bg-fire-tint text-fire-strong">
              <button type="button" disabled={off} onClick={() => setQuantity(item.dish_id, item.quantity - 1)} aria-label={`One less ${item.name}`} className="press grid size-9 place-items-center rounded-full enabled:hover:bg-card disabled:opacity-50">
                <Icon name="minus" className="size-4" />
              </button>
              <span key={item.quantity} className="w-5 text-center text-sm font-bold tabular-nums animate-pop">{item.quantity}</span>
              <button type="button" disabled={off} onClick={() => setQuantity(item.dish_id, item.quantity + 1)} aria-label={`One more ${item.name}`} className="press grid size-9 place-items-center rounded-full enabled:hover:bg-card disabled:opacity-50">
                <Icon name="plus" className="size-4" />
              </button>
            </div>
          </li>
        ))}
      </ul>

      <Limits cart={cart} />
      {!cart.within_budget && <Warning>{rupees(cart.over_budget_by)} over your usual budget</Warning>}
      {warningTexts(cart).map((w) => <Warning key={w}>{w}</Warning>)}
      {problem && <p role="alert" className="text-sm text-chilli">{problem}</p>}

      <button type="button" disabled={off} onClick={onReview} className="btn btn-main min-h-13 justify-between pr-3 pl-5">
        <span className="text-left leading-tight">
          <span className="block text-xs font-medium opacity-90">{count} {count === 1 ? "item" : "items"}</span>
          <span className="tabular-nums">{rupees(cart.total)}</span>
        </span>
        <span className="flex items-center gap-1">Review order <Icon name="right" /></span>
      </button>
    </section>
  );
}

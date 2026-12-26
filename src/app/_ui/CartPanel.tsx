"use client";

import { useState } from "react";
import type { CartView } from "@/services/cart";
import { api, messageOf, rupees } from "./api";
import { Icon } from "./icons";
import { warningTexts } from "./warnings";

function limitsText({ constraints: c }: CartView): string {
  return [
    c.max_total && `up to ${rupees(c.max_total)}`,
    c.max_eta_minutes && `within ${c.max_eta_minutes} min`,
    c.diet && `${c.diet} only`,
    c.exclude_allergens?.length && `no ${c.exclude_allergens.join(", ").replaceAll("_", " ")}`,
  ].filter(Boolean).join(", ");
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

  const limits = limitsText(cart);
  const off = busy || saving;
  if (cart.items.length === 0) {
    return (
      <section aria-label="Cart">
        <h2 className="text-lg font-semibold">Your cart</h2>
        <p className="mt-1 text-soft">Nothing here yet. Tell Genie what you feel like, and it will fill the cart for you to check.</p>
        {limits && <p className="mt-2 text-sm">Limits for this order: {limits}</p>}
      </section>
    );
  }

  return (
    <section aria-label="Cart">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-lg font-semibold">{cart.restaurant?.name}</h2>
        <button type="button" disabled={off} onClick={() => change(() => api<CartView>("DELETE", "/api/cart"))} className="min-h-11 text-sm text-soft underline underline-offset-4 enabled:hover:text-ink disabled:opacity-55">
          Empty cart
        </button>
      </div>
      <ul className="divide-y divide-line">
        {cart.items.map((item) => (
          <li key={item.dish_id} className="grid grid-cols-[1fr_auto] items-center gap-x-3 py-3">
            <div>
              <p className="font-medium leading-snug">{item.name}</p>
              <p className="text-sm text-soft tabular-nums">{rupees(item.line_total)}</p>
            </div>
            <div className="flex items-center rounded-lg border border-line bg-card">
              <button type="button" disabled={off} onClick={() => setQuantity(item.dish_id, item.quantity - 1)} aria-label={`One less ${item.name}`} className="grid size-11 place-items-center enabled:hover:text-leaf disabled:opacity-55">
                <Icon name="minus" className="size-4" />
              </button>
              <span className="w-6 text-center font-semibold tabular-nums">{item.quantity}</span>
              <button type="button" disabled={off} onClick={() => setQuantity(item.dish_id, item.quantity + 1)} aria-label={`One more ${item.name}`} className="grid size-11 place-items-center enabled:hover:text-leaf disabled:opacity-55">
                <Icon name="plus" className="size-4" />
              </button>
            </div>
          </li>
        ))}
      </ul>
      <div className="border-t border-line pt-3">
        <p className="flex justify-between text-lg font-semibold tabular-nums"><span>Total</span><span>{rupees(cart.total)}</span></p>
        <p className="flex justify-between text-soft tabular-nums"><span>Delivery</span><span>about {cart.eta_minutes} min</span></p>
        {!cart.within_budget && <p className="mt-2 rounded-lg bg-turmeric-tint px-3 py-2 text-sm text-turmeric">{rupees(cart.over_budget_by)} over your usual budget</p>}
        {warningTexts(cart).map((w) => <p key={w} className="mt-2 rounded-lg bg-turmeric-tint px-3 py-2 text-sm text-turmeric">{w}</p>)}
        {limits && <p className="mt-2 text-sm">Limits for this order: {limits}</p>}
        {problem && <p role="alert" className="mt-2 text-chilli">{problem}</p>}
        <button type="button" disabled={off} onClick={onReview} className="btn btn-main mt-3 w-full">Review order</button>
      </div>
    </section>
  );
}

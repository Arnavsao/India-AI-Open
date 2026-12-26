"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport } from "ai";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ConfirmClick, GenieMessage } from "@/agent/types";
import type { CartView } from "@/services/cart";
import type { OrderView } from "@/services/orders";
import type { Suggestion } from "@/services/suggestions";
import { api, rupees } from "./api";
import { CartPanel } from "./CartPanel";
import { Header } from "./Header";
import { Icon } from "./icons";
import { Message } from "./Message";
import { OrderTracker } from "./OrderTracker";
import { useLiveOrder } from "./useLiveOrder";
import { useVoice, type VoiceLanguage } from "./useVoice";

const HISTORY_SENT = 12; // the server reads no more than this many messages

function isOpen(order: OrderView | null): order is OrderView {
  return order !== null && order.status !== "DELIVERED" && order.status !== "CANCELLED";
}

export function Genie({ userId, name, initialCart, initialOrder }: {
  userId: string;
  name: string;
  initialCart: CartView;
  initialOrder: OrderView | null;
}) {
  const [cart, setCart] = useState(initialCart);
  const [order, setOrder] = useState(isOpen(initialOrder) ? initialOrder : null);
  const [text, setText] = useState("");
  const [notice, setNotice] = useState("");
  const [language, setLanguage] = useState<VoiceLanguage>("en-IN");
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [cartOpen, setCartOpen] = useState(false); // phones only; wide screens always show it
  const spoken = useRef(false); // the last message was spoken, so the reply is read aloud
  const end = useRef<HTMLDivElement>(null);
  const storageKey = `genie-chat-${userId}`;

  const transport = useMemo(
    () => new DefaultChatTransport<GenieMessage>({
      api: "/api/chat",
      prepareSendMessagesRequest: ({ messages, body }) => ({ body: { ...body, messages: messages.slice(-HISTORY_SENT) } }),
    }),
    [],
  );
  const { messages, setMessages, sendMessage, status, error, stop, clearError } = useChat<GenieMessage>({
    transport,
    throttle: 40,
    onData: (part) => {
      if (part.type === "data-cart") setCart(part.data);
      if (part.type === "data-order") setOrder(part.data);
    },
    onFinish: ({ message, messages: all }) => {
      sessionStorage.setItem(storageKey, JSON.stringify(all));
      if (!spoken.current) return;
      const asked = message.parts.find((p) => p.type === "tool-ask_user");
      const question = asked && "input" in asked ? (asked.input as { question?: string }).question : "";
      voice.speak([...message.parts.map((p) => (p.type === "text" ? p.text : "")), question].join(" ").trim());
    },
  });
  const busy = status === "submitted" || status === "streaming";

  const minutes = useLiveOrder(isOpen(order) ? order.order_id : null, setOrder);

  // A reload keeps the conversation (this tab only). It is read after the first render, which must match the server's.
  useEffect(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(storageKey) ?? "[]") as GenieMessage[];
      if (saved.length > 0) setMessages(saved);
    } catch { /* an unreadable copy is ignored */ }
    api<{ suggestions: Suggestion[] }>("GET", "/api/suggestions").then((r) => setSuggestions(r.suggestions), () => {});
  }, [storageKey, setMessages]);

  // Follow the reply as it grows.
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" });
  }, [messages]);

  const send = useCallback((message: string, extra?: { confirm?: ConfirmClick; review?: boolean }, bySpeech = false) => {
    if (!message.trim()) return;
    spoken.current = bySpeech;
    setText("");
    setNotice("");
    setCartOpen(false);
    clearError();
    void sendMessage({ text: message.trim() }, { body: extra });
  }, [clearError, sendMessage]);

  const voice = useVoice({ onHearing: setText, onHeard: (heard) => send(heard, undefined, true), onProblem: setNotice });

  const newChat = () => {
    setMessages([]);
    sessionStorage.removeItem(storageKey);
  };

  const orderInChat = order !== null && messages.some((m) => m.parts.some((p) => p.type === "tool-place_order" && "output" in p &&
    (p.output as { data?: { order_id?: string } } | undefined)?.data?.order_id === order.order_id));
  const count = cart.items.reduce((sum, i) => sum + i.quantity, 0);

  return (
    <div className="flex h-dvh flex-col">
      <Header />
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_23rem]">
        <main className={`min-h-0 flex-col ${cartOpen ? "hidden lg:flex" : "flex"}`}>
          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-8">
            <div className="mx-auto grid max-w-3xl grid-cols-[minmax(0,1fr)] gap-6">
              {messages.length === 0 && (
                <div className="py-[8vh]">
                  <h1 className="text-balance text-3xl font-bold tracking-tight">What do you feel like eating, {name.split(" ")[0]}?</h1>
                  <p className="mt-2 max-w-[55ch] text-soft">Say it your way, in English, Hindi or Hinglish. Genie keeps to your diet and allergies, and orders only after you agree.</p>
                  <div className="mt-6 grid gap-2 sm:grid-cols-2">
                    {suggestions.map((s) => (
                      <button key={s.label} type="button" onClick={() => send(s.text)} className="rounded-lg border border-line bg-card px-4 py-3 text-left transition-colors hover:border-leaf hover:bg-leaf-tint">
                        <span className="block font-semibold">{s.label}</span>
                        <span className="text-soft">{s.text}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {messages.map((m, i) => (
                <Message key={m.id} message={m} last={i === messages.length - 1} busy={busy} liveOrder={order} minutes={minutes}
                  onSend={send} onConfirm={(confirm) => send(confirm.second ? "Yes, place it anyway" : "Place the order", { confirm })} onOrder={setOrder} />
              ))}
              {status === "submitted" && <p role="status" className="animate-pulse text-soft">Genie is looking</p>}
              {error && <p role="alert" className="rounded-lg bg-chilli-tint px-4 py-3 text-chilli">{errorText(error)}</p>}
              <div ref={end} />
            </div>
          </div>

          <form onSubmit={(e) => { e.preventDefault(); if (!busy) send(text); }} className="border-t border-line px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 sm:px-8">
            <div className="mx-auto max-w-3xl">
              {notice && <p role="alert" className="mb-2 text-sm text-chilli">{notice}</p>}
              <button type="button" onClick={() => setCartOpen(true)} className="btn btn-quiet mb-2 w-full justify-between lg:hidden">
                <span className="flex items-center gap-2"><Icon name="cart" /> {isOpen(order) && count === 0 ? "Your order" : "Cart"}</span>
                <span className="tabular-nums">{count > 0 ? `${count} ${count === 1 ? "item" : "items"}, ${rupees(cart.total)}` : isOpen(order) ? `${minutes ?? order.minutes_remaining} min` : "Empty"}</span>
              </button>
              <div className="flex items-end gap-2">
                <textarea value={text} onChange={(e) => setText(e.target.value)} rows={1} maxLength={2000} aria-label="Message to Genie"
                  placeholder={voice.listening ? "Listening" : "Something spicy under ₹300"}
                  onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (!busy) send(text); } }}
                  className="field field-sizing-content max-h-40 resize-none py-2.5" />
                <button type="button" onClick={() => (voice.listening ? voice.stopListening() : voice.listen(language))} disabled={busy}
                  aria-label={voice.listening ? "Stop listening" : "Speak your order"} aria-pressed={voice.listening}
                  className={`btn px-3 ${voice.listening ? "btn-main animate-pulse" : "btn-quiet"}`}>
                  <Icon name={voice.listening ? "stop" : "mic"} />
                </button>
                {busy ? (
                  <button type="button" onClick={stop} aria-label="Stop the reply" className="btn btn-main px-3"><Icon name="stop" /></button>
                ) : (
                  <button type="submit" disabled={!text.trim()} aria-label="Send" className="btn btn-main px-3"><Icon name="send" /></button>
                )}
              </div>
              <div className="mt-1 flex justify-between text-sm text-soft">
                <button type="button" onClick={() => setLanguage(language === "en-IN" ? "hi-IN" : "en-IN")} className="min-h-8 hover:text-ink">
                  Voice: {language === "en-IN" ? "English" : "हिन्दी"}
                </button>
                {messages.length > 0 && <button type="button" onClick={newChat} disabled={busy} className="min-h-8 enabled:hover:text-ink disabled:opacity-55">New chat</button>}
              </div>
            </div>
          </form>
        </main>

        <aside aria-label="Cart and order" className={`min-h-0 overflow-y-auto border-line bg-panel px-5 py-5 lg:block lg:border-l ${cartOpen ? "block" : "hidden"}`}>
          <button type="button" onClick={() => setCartOpen(false)} className="btn btn-quiet mb-4 lg:hidden">Back to chat</button>
          {order && (!orderInChat || cartOpen) && <div className="mb-6"><OrderTracker order={order} minutes={minutes} onChange={setOrder} /></div>}
          <CartPanel cart={cart} busy={busy} onChange={setCart} onReview={() => send("Review my order", { review: true })} />
        </aside>
      </div>
    </div>
  );
}

// A refused request carries our JSON error as its text; a broken stream carries the sentence itself.
function errorText(error: Error): string {
  try {
    return (JSON.parse(error.message) as { error: { message: string } }).error.message;
  } catch {
    return error.message || "Genie could not reply. Please try again.";
  }
}

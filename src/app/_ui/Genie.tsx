"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, getToolName, isToolUIPart } from "ai";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ConfirmClick, GenieMessage, ToolOutput } from "@/agent/types";
import type { CartView } from "@/services/cart";
import type { OrderPreview, OrderView } from "@/services/orders";
import type { Suggestion } from "@/services/suggestions";
import { api, rupees } from "./api";
import { CartPanel } from "./CartPanel";
import { Header } from "./Header";
import { CUISINE_NAMES, CuisineTile, Icon } from "./icons";
import { Message } from "./Message";
import { OrderTracker } from "./OrderTracker";
import { useLiveOrder } from "./useLiveOrder";
import { useVoice, type VoiceLanguage } from "./useVoice";
import { VoiceMode, type VoicePhase } from "./VoiceMode";

const HISTORY_SENT = 12; // the server reads no more than this many messages

function isOpen(order: OrderView | null): order is OrderView {
  return order !== null && order.status !== "DELIVERED" && order.status !== "CANCELLED";
}

function textOf(message: GenieMessage | undefined): string {
  if (!message) return "";
  const asked = message.parts.find((p) => p.type === "tool-ask_user");
  const question = asked && "input" in asked ? ((asked.input as { question?: string }).question ?? "") : "";
  return [...message.parts.map((p) => (p.type === "text" ? p.text : "")), question].join(" ").trim();
}

// The order summary still waiting for a yes in this message, if any.
function waitingSummary(message: GenieMessage | undefined): OrderPreview | null {
  if (!message || message.role !== "assistant") return null;
  const tools = message.parts.filter((p) => isToolUIPart(p));
  const output = (name: string) => {
    const part = tools.findLast((p) => getToolName(p) === name);
    return part?.state === "output-available" ? (part.output as ToolOutput) : undefined;
  };
  const preview = output("preview_order");
  return preview?.ok && !output("place_order")?.ok ? (preview.data as OrderPreview) : null;
}

export function Genie({ userId, name, place, initialCart, initialOrder }: {
  userId: string;
  name: string;
  place: string;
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
  const [talking, setTalking] = useState(false); // the hands-free voice chat is open
  const [heard, setHeard] = useState(""); // the words recognised so far in the voice chat
  const end = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const storageKey = `genie-chat-${userId}`;
  const voice = useVoice();
  // The chat's callbacks outlive a render, so what they need to know now is kept in refs.
  const talkingNow = useRef(false);
  const languageNow = useRef(language);
  const takeTurn = useRef(() => {});
  useEffect(() => {
    talkingNow.current = talking;
    languageNow.current = language;
  });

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
      // In the voice chat the answer is read aloud, and then it is the user's turn again.
      if (talkingNow.current) voice.speak(textOf(message), () => takeTurn.current());
    },
    onError: () => {
      if (talkingNow.current) setNotice("Genie could not reply. Tap the circle to try again.");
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
    if (messages.length > 0) end.current?.scrollIntoView({ block: "end" });
  }, [messages, status]);

  const send = useCallback((message: string, extra?: { confirm?: ConfirmClick; review?: boolean }) => {
    if (!message.trim()) return;
    voice.cancelListening();
    setText("");
    setNotice("");
    setCartOpen(false);
    clearError();
    void sendMessage({ text: message.trim() }, { body: extra });
  }, [clearError, sendMessage, voice]);

  // Dictation: the words appear in the box as they are recognised, after whatever was already typed. Nothing is
  // sent; the user reads it, fixes it, and sends it.
  function dictate() {
    if (voice.listening) return voice.stopListening();
    const before = text.trim() ? text.trimEnd() + " " : "";
    setNotice("");
    voice.listen({
      language,
      keepGoing: true,
      onWords: (words) => setText(before + words),
      onDone: () => box.current?.focus(),
      onProblem: setNotice,
    });
  }

  // One turn of the voice chat: listen, and send what was heard.
  useEffect(() => {
    takeTurn.current = () => {
      if (!talkingNow.current) return;
      setHeard("");
      voice.listen({
        language: languageNow.current,
        onWords: setHeard,
        onDone: (words) => { if (words && talkingNow.current) send(words); },
        onProblem: setNotice,
      });
    };
  }, [send, voice]);

  function startTalking() {
    setNotice("");
    setTalking(true);
    talkingNow.current = true;
    takeTurn.current();
  }
  const stopTalking = useCallback(() => {
    talkingNow.current = false;
    setTalking(false);
    setNotice("");
    voice.cancelListening();
    voice.stopSpeaking();
  }, [voice]);

  const phase: VoicePhase = voice.listening ? "listening" : busy ? "thinking" : voice.speaking ? "speaking" : "idle";
  function onOrb() {
    if (phase === "listening") return voice.stopListening();
    voice.stopSpeaking();
    takeTurn.current();
  }

  const newChat = () => {
    setMessages([]);
    sessionStorage.removeItem(storageKey);
  };

  const lastMessage = messages.at(-1);
  const summary = busy ? null : waitingSummary(lastMessage);
  const orderInChat = order !== null && messages.some((m) => m.parts.some((p) => p.type === "tool-place_order" && "output" in p &&
    (p.output as { data?: { order_id?: string } } | undefined)?.data?.order_id === order.order_id));
  const count = cart.items.reduce((sum, i) => sum + i.quantity, 0);
  const first = name.split(" ")[0];

  return (
    <div className="flex h-dvh flex-col">
      <Header place={place} liveOrder={isOpen(order)} />
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_24rem]">
        <main className={`relative min-h-0 flex-col ${cartOpen ? "hidden lg:flex" : "flex"}`}>
          {messages.length > 0 && (
            <button type="button" onClick={newChat} disabled={busy} aria-label="New chat" className="icon-btn tip tip-end absolute top-3 right-3 z-10 border border-line bg-card shadow-lift sm:right-6">
              <Icon name="pencil" />
            </button>
          )}
          <div className={`min-h-0 flex-1 overflow-y-auto px-3 pb-4 sm:px-8 ${messages.length > 0 ? "pt-16" : "pt-6"}`}>
            <div className="mx-auto grid max-w-3xl grid-cols-[minmax(0,1fr)] gap-5">
              {messages.length === 0 && (
                <div className="grid grid-cols-[minmax(0,1fr)] gap-7 pt-[4vh]">
                  <div>
                    <h1 className="text-3xl font-bold tracking-tight text-balance sm:text-4xl">What are you craving, {first}?</h1>
                    <p className="mt-2 flex items-center gap-1.5 text-soft"><Icon name="shield" className="size-4.5 text-veg" /> Your diet and allergies hold. Nothing is ordered without your yes.</p>
                  </div>
                  <ul aria-label="Cuisines" className="no-bar -mx-3 flex gap-1 overflow-x-auto px-3 sm:mx-0 sm:flex-wrap sm:gap-x-2 sm:gap-y-4 sm:px-0">
                    {CUISINE_NAMES.map((cuisine) => (
                      <li key={cuisine}>
                        <button type="button" onClick={() => send(`Show me good ${cuisine} food`)} className="press group grid w-[4.75rem] justify-items-center gap-1.5 rounded-2xl py-1 text-center">
                          <CuisineTile cuisine={cuisine} className="size-15 transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:shadow-lift" />
                          <span className="text-xs leading-tight font-medium">{cuisine}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                  {suggestions.length > 0 && (
                    <ul aria-label="Ideas for now" className="grid grid-cols-[minmax(0,1fr)] gap-2.5 sm:grid-cols-[repeat(2,minmax(0,1fr))]">
                      {suggestions.map((s) => (
                        <li key={s.label}>
                          <button type="button" onClick={() => send(s.text)} className="press card group flex w-full items-center gap-3 p-3.5 text-left hover:shadow-lift-high">
                            <span className="min-w-0 flex-1">
                              <span className="block text-sm font-semibold text-fire-strong">{s.label}</span>
                              <span className="block truncate text-[0.9375rem]">{s.text}</span>
                            </span>
                            <Icon name="right" className="text-soft transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-fire" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
              {messages.map((m, i) => (
                <Message key={m.id} message={m} last={i === messages.length - 1} busy={busy} cart={cart} liveOrder={order} minutes={minutes}
                  onSend={send} onConfirm={(confirm) => send(confirm.second ? "Yes, place it anyway" : "Place the order", { confirm })} onOrder={setOrder} onCart={setCart} />
              ))}
              {status === "submitted" && (
                <div role="status" aria-label="Genie is looking" className="flex animate-rise items-center gap-2.5">
                  <span className="grid size-8 place-items-center rounded-full bg-fire-tint text-fire-strong"><Icon name="spark" className="size-4.5" /></span>
                  <span className="flex gap-1 rounded-3xl rounded-tl-lg bg-card px-4 py-3.5 shadow-lift">
                    {[0, 1, 2].map((i) => <span key={i} className="size-2 rounded-full bg-fire animate-bounce-dot" style={{ animationDelay: `${i * 0.15}s` }} />)}
                  </span>
                </div>
              )}
              {error && <p role="alert" className="flex items-start gap-2 rounded-2xl bg-chilli-tint px-4 py-3 text-chilli"><Icon name="alert" className="mt-0.5" /> {errorText(error)}</p>}
              <div ref={end} />
            </div>
          </div>

          <div className="px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-8">
            <div className="mx-auto grid max-w-3xl gap-2">
              {/* Phones: the cart, or the order on its way, as one bar above the box. */}
              {(count > 0 || isOpen(order)) && (
                <button type="button" onClick={() => setCartOpen(true)} className={`press flex min-h-13 animate-rise items-center gap-3 rounded-2xl px-4 text-left text-white shadow-lift-high lg:hidden ${count > 0 ? "bg-ink" : "bg-veg"}`}>
                  <span className="relative"><Icon name={count > 0 ? "bag" : "rider"} className="size-6" />{count > 0 && <span key={count} className="badge -top-1.5 -right-2 ring-ink">{count}</span>}</span>
                  <span className="min-w-0 flex-1 truncate font-semibold tabular-nums">
                    {count > 0 ? rupees(cart.total) : `Arriving in ${minutes ?? order!.minutes_remaining} min`}
                    {count > 0 && <span className="ml-2 text-sm font-normal opacity-80">{cart.restaurant?.name}</span>}
                  </span>
                  <span className="flex items-center gap-0.5 text-sm font-semibold">{count > 0 ? "View cart" : "Track"} <Icon name="right" className="size-4.5" /></span>
                </button>
              )}
              {notice && !talking && <p role="alert" className="flex items-center gap-1.5 px-2 text-sm text-chilli"><Icon name="alert" className="size-4" /> {notice}</p>}
              <form onSubmit={(e) => { e.preventDefault(); if (!busy) send(text); }}
                className="flex items-end gap-0.5 rounded-[1.75rem] border border-line bg-card p-1.5 shadow-lift-high transition-[border-color,box-shadow] focus-within:border-fire focus-within:shadow-[0_0_0_3px_var(--fire-tint),var(--lift-high)]">
                <button type="button" onClick={dictate} disabled={busy} aria-pressed={voice.listening && !talking}
                  aria-label={voice.listening ? "Stop dictating" : "Dictate into the box"}
                  className={`icon-btn tip tip-up tip-start ${voice.listening && !talking ? "icon-btn-main" : ""}`}>
                  {voice.listening && !talking && <span className="absolute inset-0 rounded-full bg-fire animate-ring" />}
                  <Icon name={voice.listening && !talking ? "stop" : "mic"} className="relative size-5" />
                </button>
                <textarea ref={box} value={text} rows={1} maxLength={2000} aria-label="Message to Genie"
                  onChange={(e) => { if (voice.listening) voice.cancelListening(); setText(e.target.value); }}
                  placeholder={voice.listening && !talking ? "Listening. Your words appear here" : "Spicy, under ₹300"}
                  onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (!busy) send(text); } }}
                  className="field-sizing-content max-h-40 min-h-11 min-w-0 flex-1 resize-none bg-transparent px-2 py-2.5 placeholder:text-soft focus-visible:outline-none" />
                <button type="button" onClick={() => setLanguage(language === "en-IN" ? "hi-IN" : "en-IN")} aria-label={`Voice language: ${language === "en-IN" ? "English" : "Hindi"}. Tap to change`}
                  className="icon-btn tip tip-up tip-end text-xs font-bold">
                  {language === "en-IN" ? "EN" : "हि"}
                </button>
                {busy ? (
                  <button type="button" onClick={stop} aria-label="Stop the reply" className="icon-btn icon-btn-main tip tip-up tip-end"><Icon name="stop" /></button>
                ) : text.trim() ? (
                  <button type="submit" aria-label="Send" className="icon-btn icon-btn-main tip tip-up tip-end animate-pop"><Icon name="send" /></button>
                ) : (
                  <button type="button" onClick={startTalking} aria-label="Talk with Genie" className="icon-btn tip tip-up tip-end bg-ink text-white enabled:hover:bg-fire enabled:hover:text-on-fire"><Icon name="wave" /></button>
                )}
              </form>
            </div>
          </div>
        </main>

        <aside aria-label="Cart and order" className={`min-h-0 overflow-y-auto border-line bg-panel/60 p-4 lg:block lg:border-l ${cartOpen ? "block" : "hidden"}`}>
          <button type="button" onClick={() => setCartOpen(false)} aria-label="Back to chat" className="icon-btn mb-2 rotate-180 border border-line bg-card lg:hidden"><Icon name="right" /></button>
          <div className="mx-auto grid max-w-md gap-5">
            {order && (!orderInChat || cartOpen) && <OrderTracker order={order} minutes={minutes} onChange={setOrder} />}
            <CartPanel cart={cart} busy={busy} onChange={setCart} onReview={() => send("Review my order", { review: true })} />
          </div>
        </aside>
      </div>

      {talking && (
        <VoiceMode phase={phase} heard={heard} reply={notice || textOf(lastMessage?.role === "assistant" ? lastMessage : undefined)}
          hint={summary ? `Say "yes" to place it for ${rupees(summary.total)}` : ""}
          language={language} onLanguage={() => setLanguage(language === "en-IN" ? "hi-IN" : "en-IN")} onOrb={onOrb} onClose={stopTalking} />
      )}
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

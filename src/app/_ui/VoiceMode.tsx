"use client";

import { useEffect, useRef } from "react";
import { Icon } from "./icons";
import type { VoiceLanguage } from "./useVoice";

export type VoicePhase = "listening" | "thinking" | "speaking" | "idle";

const STATUS: Record<VoicePhase, string> = {
  listening: "Listening",
  thinking: "Genie is on it",
  speaking: "Genie is speaking",
  idle: "Tap to talk",
};

// Talking with Genie hands-free: you speak, Genie answers aloud, then listens again. The circle in the middle
// shows whose turn it is, and tapping it takes the turn back. A real <dialog>, so the page behind cannot be
// reached and Escape closes it.
export function VoiceMode({ phase, heard, reply, hint, language, onLanguage, onOrb, onClose }: {
  phase: VoicePhase;
  heard: string; // the user's words as they are recognised
  reply: string; // Genie's latest answer, or a problem to show
  hint: string; // what saying "yes" would do right now, or ""
  language: VoiceLanguage;
  onLanguage: () => void;
  onOrb: () => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const element = dialog.current;
    if (element && !element.open) element.showModal();
    return () => element?.close();
  }, []);

  return (
    <dialog ref={dialog} aria-label="Talk with Genie" onCancel={(event) => { event.preventDefault(); onClose(); }}
      className="m-0 h-dvh max-h-none w-screen max-w-none animate-rise border-0 bg-paper/90 p-0 text-ink backdrop-blur-xl backdrop:bg-transparent">
      <div className="grid h-full grid-rows-[1fr_auto_1fr] justify-items-center gap-6 px-6 py-8">
        <div className="flex w-full max-w-xl flex-col justify-end text-center">
          {phase === "listening"
            ? <p className="min-h-16 text-2xl font-semibold text-balance">{heard || <span className="text-soft">Say what you feel like eating</span>}</p>
            : reply && <p className="line-clamp-5 text-lg text-pretty text-soft">{reply}</p>}
        </div>

        <div className="grid justify-items-center gap-5">
          <button type="button" autoFocus onClick={onOrb} disabled={phase === "thinking"}
            aria-label={phase === "listening" ? "Done speaking" : phase === "speaking" ? "Interrupt and speak" : "Start speaking"}
            className="press relative grid size-36 place-items-center rounded-full bg-fire text-on-fire shadow-lift-high outline-offset-8 disabled:opacity-75">
            {phase === "listening" && (
              <>
                <span className="absolute inset-0 rounded-full bg-fire animate-ring" />
                <span className="absolute inset-0 rounded-full bg-fire animate-ring [animation-delay:0.8s]" />
              </>
            )}
            <span className={`relative grid size-full place-items-center rounded-full bg-fire ${phase === "speaking" ? "animate-breathe" : ""}`}>
              {phase === "thinking" ? (
                <span className="flex gap-1.5">{[0, 1, 2].map((i) => <span key={i} className="size-2.5 rounded-full bg-white animate-typing" style={{ animationDelay: `${i * 0.15}s` }} />)}</span>
              ) : phase === "idle" ? (
                <Icon name="mic" className="size-12" />
              ) : (
                <span className="flex h-12 items-center gap-1.5">
                  {[0.5, 0.9, 0.65, 1, 0.55].map((height, i) => (
                    <span key={i} className="w-1.5 rounded-full bg-white animate-bar" style={{ height: `${height * 100}%`, animationDelay: `${i * 0.12}s`, animationDuration: phase === "speaking" ? "1.2s" : "0.8s" }} />
                  ))}
                </span>
              )}
            </span>
          </button>
          <p role="status" className="font-semibold">{STATUS[phase]}</p>
          {hint && <p className="flex items-center gap-1.5 rounded-full bg-veg-tint px-3 py-1.5 text-sm font-semibold text-veg"><Icon name="shield" className="size-4" /> {hint}</p>}
        </div>

        <div className="flex items-end gap-4 self-end">
          <button type="button" onClick={onLanguage} aria-label={`Voice language: ${language === "en-IN" ? "English" : "Hindi"}. Tap to change`} className="icon-btn tip tip-up size-13 border border-line bg-card text-sm font-bold text-ink">
            {language === "en-IN" ? "EN" : "हि"}
          </button>
          <button type="button" onClick={onClose} aria-label="End voice chat" className="icon-btn tip tip-up size-13 border border-line bg-card text-chilli">
            <Icon name="cross" />
          </button>
        </div>
      </div>
    </dialog>
  );
}

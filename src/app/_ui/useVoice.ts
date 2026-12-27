"use client";

import { useCallback, useRef, useState } from "react";

// Speech in and out with the browser's own engines: no server, no cost. Only the parts used are typed, because
// TypeScript's DOM types do not include speech recognition.
interface Recognition {
  lang: string;
  interimResults: boolean;
  onresult: (event: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void;
  onerror: (event: { error: string }) => void;
  onend: () => void;
  start(): void;
  stop(): void;
}

export type VoiceLanguage = "en-IN" | "hi-IN";

const PROBLEMS: Record<string, string> = {
  "not-allowed": "The microphone is blocked. Allow it in your browser's site settings.",
  "no-speech": "I did not hear anything. Tap the microphone and try again.",
};

export function useVoice(options: { onHearing: (text: string) => void; onHeard: (text: string) => void; onProblem: (text: string) => void }) {
  const [listening, setListening] = useState(false);
  const recognition = useRef<Recognition | null>(null);

  function listen(language: VoiceLanguage) {
    window.speechSynthesis?.cancel(); // do not record Genie's own voice
    const browser = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
    const Engine = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
    if (!Engine) return options.onProblem("This browser cannot listen. Chrome, Edge and Safari can.");

    const engine = new Engine();
    recognition.current = engine;
    engine.lang = language;
    engine.interimResults = true;
    let heard = "";
    engine.onresult = ({ results }) => {
      const all = Array.from(results);
      heard = all.map((r) => r[0].transcript).join("").trim();
      options.onHearing(heard);
    };
    engine.onerror = ({ error }) => {
      heard = "";
      if (error !== "aborted") options.onProblem(PROBLEMS[error] ?? "Listening failed. You can type instead.");
    };
    engine.onend = () => {
      setListening(false);
      if (heard) options.onHeard(heard);
    };
    engine.start();
    setListening(true);
  }

  const speak = useCallback((text: string) => {
    if (!window.speechSynthesis || !text) return;
    const speech = new SpeechSynthesisUtterance(text.replaceAll("₹", "rupees "));
    // Hindi script needs a Hindi voice; everything else is read with an Indian English one.
    speech.lang = /[\u0900-\u097F]/.test(text) ? "hi-IN" : "en-IN";
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(speech);
  }, []);

  return { listening, listen, stopListening: () => recognition.current?.stop(), speak };
}

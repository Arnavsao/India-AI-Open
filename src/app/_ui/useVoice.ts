"use client";

import { useCallback, useEffect, useRef, useState } from "react";

// Speech in and out with the browser's own engines: no server, no cost. Only the parts used are typed, because
// TypeScript's DOM types do not include speech recognition.
interface Recognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: (event: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void;
  onerror: (event: { error: string }) => void;
  onend: () => void;
  start(): void;
  stop(): void;
  abort(): void;
}

export type VoiceLanguage = "en-IN" | "hi-IN";

const PROBLEMS: Record<string, string> = {
  "not-allowed": "The microphone is blocked. Allow it in your browser's site settings.",
  "service-not-allowed": "The microphone is blocked. Allow it in your browser's site settings.",
  "no-speech": "I did not hear anything. Tap the microphone and try again.",
  "audio-capture": "No microphone was found.",
};

export interface Listening {
  language: VoiceLanguage;
  keepGoing?: boolean; // keep listening through pauses, until stopped (dictation into the box)
  onWords: (text: string) => void; // everything heard so far, as it is recognised
  onDone: (text: string) => void; // listening ended; the final words, or "" when nothing was heard
  onProblem: (text: string) => void;
}

export function useVoice() {
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const recognition = useRef<Recognition | null>(null);

  const stopSpeaking = useCallback(() => {
    window.speechSynthesis?.cancel();
    setSpeaking(false);
  }, []);

  const listen = useCallback((options: Listening) => {
    stopSpeaking(); // do not record Genie's own voice
    recognition.current?.abort();
    const browser = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
    const Engine = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
    if (!Engine) return options.onProblem("This browser cannot listen. Chrome, Edge and Safari can.");

    const engine = new Engine();
    recognition.current = engine;
    engine.lang = options.language;
    engine.interimResults = true;
    // Chrome on Android repeats earlier words in every result when it keeps going, so there it stops at a pause.
    engine.continuous = (options.keepGoing ?? false) && !/Android/i.test(navigator.userAgent);
    let heard = "";
    engine.onresult = ({ results }) => {
      heard = Array.from(results).map((r) => r[0].transcript).join("").trim();
      options.onWords(heard);
    };
    engine.onerror = ({ error }) => {
      if (error === "aborted") return;
      if (error !== "no-speech" || !heard) options.onProblem(PROBLEMS[error] ?? "Listening failed. You can type instead.");
    };
    engine.onend = () => {
      if (recognition.current !== engine) return; // replaced by a newer session
      recognition.current = null;
      setListening(false);
      options.onDone(heard);
    };
    try {
      engine.start();
      setListening(true);
    } catch {
      options.onProblem("Listening failed. You can type instead.");
    }
  }, [stopSpeaking]);

  // Ends listening and delivers what was heard.
  const stopListening = useCallback(() => recognition.current?.stop(), []);
  // Ends listening and throws away what was heard.
  const cancelListening = useCallback(() => {
    const engine = recognition.current;
    recognition.current = null;
    engine?.abort();
    setListening(false);
  }, []);

  const speak = useCallback((text: string, onEnd?: () => void) => {
    if (!window.speechSynthesis || !text) return onEnd?.();
    const speech = new SpeechSynthesisUtterance(text.replaceAll("₹", "rupees ").replace(/[*_#`]/g, ""));
    // Hindi script needs a Hindi voice; everything else is read with an Indian English one.
    speech.lang = /[\u0900-\u097F]/.test(text) ? "hi-IN" : "en-IN";
    let ended = false;
    const end = () => {
      if (ended) return;
      ended = true;
      setSpeaking(false);
      onEnd?.();
    };
    speech.onend = end;
    speech.onerror = end;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(speech);
    setSpeaking(true);
  }, []);

  useEffect(() => () => {
    recognition.current?.abort();
    window.speechSynthesis?.cancel();
  }, []);

  return { listening, speaking, listen, stopListening, cancelListening, speak, stopSpeaking };
}

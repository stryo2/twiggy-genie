"use client";

import { useEffect, useRef, useState } from "react";

// Speech in and out, with the browser's own Web Speech API. What is heard is sent as an ordinary chat message,
// so a spoken yes goes through the same order gate as a typed one.

export type VoiceLanguage = "en-IN" | "hi-IN";

interface Recognition {
  lang: string;
  interimResults: boolean;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

function recognitionClass(): (new () => Recognition) | undefined {
  const w = window as unknown as Record<string, (new () => Recognition) | undefined>;
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
}

const PROBLEMS: Record<string, string> = {
  "not-allowed": "The microphone is blocked. Allow it in the browser's site settings, or type instead.",
  "service-not-allowed": "This browser doesn't allow speech recognition. Type instead.",
  "audio-capture": "No microphone was found. Type instead.",
  "no-speech": "I didn't hear anything. Tap the microphone and try again.",
  network: "Speech recognition couldn't connect. Try again, or type instead.",
  "language-not-supported": "This browser can't recognise that language. Switch the language, or type instead.",
};

/** `onText` gets the words so far while the user speaks; `onDone` gets the whole message once they stop. */
export function useVoice({ onText, onDone }: { onText: (text: string) => void; onDone: (text: string) => void }) {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const active = useRef<Recognition | null>(null);
  // Recognition outlives the render that started it, so it calls whatever the latest render passed in.
  const callbacks = useRef({ onText, onDone });
  useEffect(() => { callbacks.current = { onText, onDone }; });

  // Only the browser knows, so the button appears after the page has loaded.
  useEffect(() => {
    setSupported(!!recognitionClass());
    return () => {
      cancel();
      stopSpeaking();
    };
  }, []);

  function listen(language: VoiceLanguage) {
    const Recognizer = recognitionClass();
    if (!Recognizer || active.current) return;
    stopSpeaking(); // or Genie would hear itself
    setProblem(null);
    const recognition = new Recognizer();
    recognition.lang = language;
    recognition.interimResults = true;
    let text = "";
    let failed = false;
    recognition.onresult = ({ results }) => {
      text = Array.from(results, (result) => result[0]!.transcript).join("").trim();
      callbacks.current.onText(text);
    };
    recognition.onerror = ({ error }) => {
      failed = true;
      if (error !== "aborted") setProblem(PROBLEMS[error] ?? "Speech recognition failed. Try again, or type instead.");
    };
    recognition.onend = () => {
      if (active.current !== recognition) return; // cancelled
      active.current = null;
      setListening(false);
      if (text && !failed) callbacks.current.onDone(text);
    };
    active.current = recognition;
    setListening(true);
    try {
      recognition.start();
    } catch {
      active.current = null;
      setListening(false);
      setProblem("Speech recognition failed. Try again, or type instead.");
    }
  }

  /** Stops listening and sends what was heard. */
  const finish = () => active.current?.stop();
  /** Stops listening and drops what was heard. */
  function cancel() {
    const recognition = active.current;
    active.current = null;
    recognition?.abort();
    setListening(false);
  }

  return { supported, listening, problem, listen, finish, cancel };
}

export function stopSpeaking() {
  if ("speechSynthesis" in window) window.speechSynthesis.cancel();
}

/** Reads a reply aloud, with a Hindi voice if it is written in Devanagari. */
export function speak(markdown: string) {
  if (!("speechSynthesis" in window)) return;
  stopSpeaking();
  // One utterance per line or sentence: some browsers cut off a long one.
  for (const sentence of speakable(markdown).split(/\n+|(?<=[^\d][.!?।])\s+/)) {
    if (!sentence.trim()) continue;
    const utterance = new SpeechSynthesisUtterance(sentence.trim());
    utterance.lang = /\p{Script=Devanagari}/u.test(sentence) ? "hi-IN" : "en-IN";
    window.speechSynthesis.speak(utterance);
  }
}

/** The words of a reply, without Markdown marks or the long order id. */
export function speakable(markdown: string) {
  return markdown
    .replace(/^.*[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f-]+.*$/gim, "Your order id is on the screen.")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s*[-*+]\s+/gm, "")
    .replace(/[*_#`>|]/g, "")
    .replace(/₹\s?([\d,]*\d(?:\.\d+)?)/g, "$1 rupees");
}

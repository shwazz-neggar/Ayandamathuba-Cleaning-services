/**
 * Voice for Z.O.E using the browser's own speech APIs (no audio leaves the browser through
 * WisdomCorp's servers). Speech-to-text needs Chrome, Edge or Safari; where it isn't
 * available, `supported` is false and the UI says so instead of showing a dead button.
 */
import { useCallback, useEffect, useRef, useState } from "react";

type Recognition = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult:
    | ((e: {
        results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }>;
      }) => void)
    | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
};

function recognitionClass(): (new () => Recognition) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as Record<string, unknown>;
  return (
    ((w["SpeechRecognition"] ?? w["webkitSpeechRecognition"]) as new () => Recognition) ?? null
  );
}

const MIC_ERRORS: Record<string, string> = {
  "not-allowed": "Microphone access was blocked. Allow it in your browser's site settings.",
  "service-not-allowed": "Speech recognition isn't allowed in this browser.",
  "no-speech": "I didn't hear anything. Tap the microphone and try again.",
  "audio-capture": "No microphone was found.",
  network: "Speech recognition needs an internet connection.",
};

export function useSpeechInput(onFinal: (text: string) => void) {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState("");
  const [error, setError] = useState<string | null>(null);
  const rec = useRef<Recognition | null>(null);
  const finalText = useRef("");
  const cb = useRef(onFinal);
  cb.current = onFinal;

  useEffect(() => setSupported(!!recognitionClass()), []);
  useEffect(() => () => rec.current?.abort(), []);

  const start = useCallback(() => {
    const R = recognitionClass();
    if (!R) {
      setError("Voice input isn't supported in this browser. Type your instruction instead.");
      return;
    }
    setError(null);
    setInterim("");
    finalText.current = "";
    const r = new R();
    r.lang = "en-ZA";
    r.interimResults = true;
    r.continuous = false;
    r.onresult = (e) => {
      let all = "";
      let done = "";
      for (let i = 0; i < e.results.length; i++) {
        const res = e.results[i]!;
        all += res[0]!.transcript;
        if (res.isFinal) done += res[0]!.transcript;
      }
      setInterim(all);
      if (done) finalText.current = done;
    };
    r.onerror = (e) => setError(MIC_ERRORS[e.error] ?? `Microphone error: ${e.error}`);
    r.onend = () => {
      setListening(false);
      const text = finalText.current.trim();
      setInterim("");
      if (text) cb.current(text);
    };
    rec.current = r;
    try {
      r.start();
      setListening(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't start the microphone");
    }
  }, []);

  const stop = useCallback(() => rec.current?.stop(), []);
  return { supported, listening, interim, error, start, stop, clearError: () => setError(null) };
}

/** Plain text for reading aloud: no markdown symbols, no links. */
export function speakable(text: string) {
  return text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/https?:\/\/\S+/g, "link")
    .replace(/[*_#>`|]/g, "")
    .replace(/^\s*[-•]\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 1800);
}

export function useSpeechOutput() {
  const [supported, setSupported] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  useEffect(() => {
    setSupported(typeof window !== "undefined" && "speechSynthesis" in window);
    return () => {
      if (typeof window !== "undefined" && "speechSynthesis" in window)
        window.speechSynthesis.cancel();
    };
  }, []);

  const speak = useCallback((text: string) => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const synth = window.speechSynthesis;
    synth.cancel();
    const u = new SpeechSynthesisUtterance(speakable(text));
    const voices = synth.getVoices();
    // Prefer a female English voice where the browser names one; otherwise the default.
    u.voice =
      voices.find(
        (v) => /en[-_](ZA|GB)/i.test(v.lang) && /female|libby|sonia|leah|serena|kate/i.test(v.name),
      ) ??
      voices.find(
        (v) =>
          /^en/i.test(v.lang) &&
          /female|samantha|zira|aria|jenny|libby|sonia|google uk english female/i.test(v.name),
      ) ??
      voices.find((v) => /^en/i.test(v.lang)) ??
      null;
    u.rate = 1.03;
    u.onstart = () => setSpeaking(true);
    u.onend = () => setSpeaking(false);
    u.onerror = () => setSpeaking(false);
    synth.speak(u);
  }, []);

  const stop = useCallback(() => {
    if (typeof window !== "undefined" && "speechSynthesis" in window)
      window.speechSynthesis.cancel();
    setSpeaking(false);
  }, []);
  return { supported, speaking, speak, stop };
}

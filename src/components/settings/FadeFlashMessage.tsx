"use client";

import { useEffect, useRef, useState } from "react";

type Phase = "idle" | "enter" | "hold" | "exit";

const HOLD_MS = 2000;

/** Brief pill toast — bottom-left of the settings panel. */
export function FadeFlashMessage({
  message,
  flashKey,
}: {
  message: string;
  flashKey: number;
}) {
  const [phase, setPhase] = useState<Phase>("idle");
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (flashKey === 0) return;
    if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
    setPhase("enter");
  }, [flashKey]);

  useEffect(() => {
    if (phase !== "exit") return;
    const fallback = window.setTimeout(() => setPhase("idle"), 500);
    return () => window.clearTimeout(fallback);
  }, [phase]);

  useEffect(() => {
    return () => {
      if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
    };
  }, []);

  function onAnimationEnd(e: React.AnimationEvent<HTMLDivElement>) {
    if (e.target !== e.currentTarget) return;

    if (e.animationName.includes("settings-saved-pill-in")) {
      setPhase("hold");
      holdTimerRef.current = setTimeout(() => {
        setPhase("exit");
        holdTimerRef.current = null;
      }, HOLD_MS);
      return;
    }

    if (e.animationName.includes("settings-saved-pill-out")) {
      setPhase("idle");
    }
  }

  if (phase === "idle") return null;

  return (
    <div
      role="status"
      aria-live="polite"
      onAnimationEnd={onAnimationEnd}
      className={[
        "settings-saved-pill",
        phase === "enter" ? "settings-saved-pill--entering" : "",
        phase === "hold" ? "settings-saved-pill--hold" : "",
        phase === "exit" ? "settings-saved-pill--exiting" : "",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {message}
    </div>
  );
}

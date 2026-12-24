"use client";
import { useEffect, useSyncExternalStore } from "react";

type Message = { text: string; undo?: () => void };
let current: Message | null = null;
const listeners = new Set<() => void>();
export const toast = (message: Message | null) => { current = message; listeners.forEach((l) => l()); };

export function Toast() {
  const message = useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => current, () => null);
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => toast(null), 7000);
    return () => clearTimeout(timer);
  }, [message]);
  return <div role="status">{message && <div className="toast">{message.text}{message.undo && <button onClick={() => { message.undo!(); toast(null); }}>Undo</button>}</div>}</div>;
}

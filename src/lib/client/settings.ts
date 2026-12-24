import { useSyncExternalStore } from "react";
import { PROVIDERS, PROVIDER_IDS, type ProviderId } from "../providers";

export type Settings = { keys: Partial<Record<ProviderId, string>>; provider: ProviderId | null; ownGstin: string };
const EMPTY: Settings = { keys: {}, provider: null, ownGstin: "" };
const NAME = "milaan-settings";

let cached: Settings | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function getSettings(): Settings {
  if (typeof window === "undefined") return EMPTY;
  if (!cached) {
    try { cached = { ...EMPTY, ...JSON.parse(localStorage.getItem(NAME) ?? "{}") }; } catch { cached = EMPTY; }
  }
  return cached!;
}

export function saveSettings(patch: Partial<Settings>) {
  cached = { ...getSettings(), ...patch };
  localStorage.setItem(NAME, JSON.stringify(cached));
  emit();
}

export const useSettings = () => useSyncExternalStore(
  (l) => {
    const sync = (e: StorageEvent) => { if (e.key === NAME) { cached = null; l(); } };
    listeners.add(l);
    window.addEventListener("storage", sync);
    return () => { listeners.delete(l); window.removeEventListener("storage", sync); };
  }, getSettings, () => EMPTY);

/** The chosen provider if it has a key, otherwise the first that does. */
export const activeProvider = (s: Settings): ProviderId | null => (s.provider && s.keys[s.provider] ? s.provider : PROVIDER_IDS.find((p) => s.keys[p]) ?? null);

let server: Promise<ProviderId | null> | null = null;
export const serverProvider = () => (server ??= fetch("/api/config").then((r) => r.json()).then((c) => c.serverProvider).catch(() => { server = null; return null; }));

export const currentProvider = async () => activeProvider(getSettings()) ?? (await serverProvider());

export class RequestError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

export async function api(path: string, init: RequestInit, override?: { provider: ProviderId; key: string }): Promise<Response> {
  const settings = getSettings();
  const provider = override?.provider ?? activeProvider(settings);
  const key = override?.key ?? (provider && settings.keys[provider]);
  let response: Response;
  try {
    response = await fetch(path, { ...init, headers: { ...init.headers, ...(provider && key ? { [PROVIDERS[provider].header]: key } : {}) } });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new RequestError("No connection", 0);
  }
  if (response.ok) return response;
  const message = await response.json().then((b) => b.error, () => null);
  throw new RequestError(message ?? (response.status === 413 ? "This file is too large" : "Something broke on the server"), response.status);
}

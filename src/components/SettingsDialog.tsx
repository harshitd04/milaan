"use client";
import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cleanGstin, gstinProblem } from "@/lib/gstin";
import { PROVIDERS, PROVIDER_IDS, type ProviderId } from "@/lib/providers";
import { db } from "@/lib/client/db";
import { retry } from "@/lib/client/ingest";
import { activeProvider, api, saveSettings, serverProvider, useSettings } from "@/lib/client/settings";
import { go, useData } from "./data";
import { toast } from "./Toast";

export function SettingsDialog({ close }: { close: () => void }) {
  const settings = useSettings();
  const { docs, ownGstin } = useData();
  const dialog = useRef<HTMLDialogElement>(null);
  const [provider, setProvider] = useState<ProviderId>(activeProvider(settings) ?? "deepseek");
  const [keys, setKeys] = useState(settings.keys);
  const [gstin, setGstin] = useState(settings.ownGstin || ownGstin || "");
  const [server, setServer] = useState<ProviderId | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { dialog.current?.showModal(); void serverProvider().then(setServer); }, []);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    const key = keys[provider]?.trim();
    const own = cleanGstin(gstin);
    const problem = own && gstinProblem(own);
    if (problem) return setError(`Your GSTIN ${problem}`);
    if (key && key !== settings.keys[provider]) {
      setBusy(true);
      try { await api("/api/key", { method: "POST" }, { provider, key }); } catch (e) { setError((e as Error).message); return; } finally { setBusy(false); }
    }
    const kept = Object.fromEntries(PROVIDER_IDS.flatMap((p) => { const value = p === provider ? key : settings.keys[p]; return value ? [[p, value]] : []; }));
    saveSettings({ keys: kept, provider: key ? provider : null, ownGstin: own });
    close();
    retry();
    toast({ text: "Saved" });
  }

  async function erase() {
    if (!window.confirm(`Delete all ${docs.length} documents from this browser? This cannot be undone.`)) return;
    await Promise.all([db.docs.clear(), db.files.clear(), db.returns.clear()]);
    go("");
    close();
  }

  const spent = docs.reduce((sum, d) => sum + d.cost, 0);
  return (
    <dialog ref={dialog} onClose={close} onClick={(e) => e.target === dialog.current && close()} aria-labelledby="settings">
      <header><h1 id="settings">Settings</h1><button className="icon" onClick={close} aria-label="Close"><X size={20} /></button></header>
      <form onSubmit={save}>
        <div className="seg" role="group" aria-label="AI provider">{PROVIDER_IDS.map((p) => <button key={p} type="button" aria-pressed={p === provider} onClick={() => { setProvider(p); setError(null); }}>{PROVIDERS[p].name}</button>)}</div>
        <label><span className="row">API key<a href={PROVIDERS[provider].url} target="_blank" rel="noreferrer">Get a key</a></span>
          <input className="field" type="password" autoComplete="off" spellCheck={false} value={keys[provider] ?? ""} placeholder={server === provider ? "Using the key in .env" : ""} onChange={(e) => setKeys({ ...keys, [provider]: e.target.value })} />
        </label>
        <label>Your GSTIN<input className="field" value={gstin} onChange={(e) => setGstin(e.target.value.toUpperCase())} autoComplete="off" spellCheck={false} maxLength={20} /></label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn main" disabled={busy}>{busy ? "Checking the key" : "Save"}</button>
        {docs.length > 0 && <div className="row"><span>{docs.length} {docs.length === 1 ? "document" : "documents"}{spent > 0 && ` read for $${spent.toFixed(3)}`}</span><button type="button" className="btn" onClick={erase}>Delete all</button></div>}
      </form>
    </dialog>
  );
}

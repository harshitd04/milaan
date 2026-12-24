"use client";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { addFiles } from "@/lib/client/ingest";
import { Analysis } from "./Analysis";
import { Ask } from "./Ask";
import { Bills } from "./Bills";
import { DataProvider, useData, useRoute } from "./data";
import { DocumentView } from "./DocumentView";
import { Filed } from "./Filed";
import { Orders } from "./Orders";
import { SettingsDialog } from "./SettingsDialog";
import { Toast } from "./Toast";

const TABS = [["", "Bills"], ["orders", "Orders"], ["filed", "GSTR-2B"], ["analysis", "Analysis"]] as const;
export const ACCEPT = ".pdf,.jpg,.jpeg,.png,.webp,.heic,.xlsx,.csv,.json";

export function App() {
  // Everything shown comes from this browser's storage, so there is nothing to render on the server.
  const ready = useSyncExternalStore(() => () => {}, () => true, () => false);
  return ready ? <DataProvider><Shell /></DataProvider> : null;
}

function Shell() {
  const [view = "", id] = useRoute();
  const { docs } = useData();
  const [asking, setAsking] = useState(false);
  const [settings, setSettings] = useState(false);
  const [dragging, setDragging] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const pick = () => picker.current?.click();

  useEffect(() => {
    let depth = 0;
    const has = (e: DragEvent) => e.dataTransfer?.types.includes("Files");
    const enter = (e: DragEvent) => { if (has(e)) { depth++; setDragging(true); } };
    const leave = (e: DragEvent) => { if (has(e) && --depth <= 0) { depth = 0; setDragging(false); } };
    const over = (e: DragEvent) => { if (has(e)) e.preventDefault(); };
    const add = (files: FileList | undefined) => { if (files?.length) { addFiles(files); void navigator.storage?.persist?.(); } };
    const drop = (e: DragEvent) => { if (!has(e)) return; e.preventDefault(); depth = 0; setDragging(false); add(e.dataTransfer?.files); };
    const paste = (e: ClipboardEvent) => add(e.clipboardData?.files);
    const events = { dragenter: enter, dragleave: leave, dragover: over, drop, paste } as unknown as Record<string, EventListener>;
    for (const [name, fn] of Object.entries(events)) window.addEventListener(name, fn);
    return () => { for (const [name, fn] of Object.entries(events)) window.removeEventListener(name, fn); };
  }, []);

  const doc = view === "doc" ? docs.find((d) => d.id === id) : undefined;
  const tab = view === "bills" ? "" : doc ? (doc.data.type === "invoice" || doc.data.type === "credit_note" || doc.data.type === "other" ? "" : "orders") : view;

  return (
    <div className={asking ? "app asking" : "app"}>
      <header className="bar">
        <a className="brand" href="#/">Milaan</a>
        <nav className="tabs">{TABS.map(([path, name]) => <a key={path} href={`#/${path}`} aria-current={tab === path ? "page" : undefined}>{name}</a>)}</nav>
        <div className="tools">
          <button className="text" onClick={() => setAsking(!asking)} aria-expanded={asking}>Ask</button>
          <button className="text" onClick={() => setSettings(true)}>Settings</button>
          <button className="btn main" onClick={pick}>Add files</button>
        </div>
        <input ref={picker} type="file" multiple hidden accept={ACCEPT} onChange={(e) => { if (e.target.files?.length) { addFiles(e.target.files); void navigator.storage?.persist?.(); } e.target.value = ""; }} />
      </header>
      {doc ? <DocumentView key={doc.id} doc={doc} /> : (
        <main className="view"><div className="wrap">
          {view === "orders" ? <Orders pick={pick} /> : view === "filed" ? <Filed pick={pick} /> : view === "analysis" ? <Analysis /> : <Bills key={id} query={id} pick={pick} openSettings={() => setSettings(true)} />}
        </div></main>
      )}
      {asking && <Ask openId={doc?.id} close={() => setAsking(false)} openSettings={() => setSettings(true)} />}
      {settings && <SettingsDialog close={() => setSettings(false)} />}
      {dragging && <div className="drop">Drop to add</div>}
      <Toast />
    </div>
  );
}

"use client";
import { ArrowUp, Square, X } from "lucide-react";
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { api, getSettings, RequestError } from "@/lib/client/settings";
import { docLink, useData } from "./data";

type Turn = { role: "user" | "assistant"; content: string; step?: string; error?: string; needsKey?: boolean };

export function Ask({ openId, close, openSettings }: { openId?: string; close: () => void; openSettings: () => void }) {
  const { docs, returns, ownGstin } = useData();
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState("");
  const [abort, setAbort] = useState<AbortController | null>(null);
  const log = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  useEffect(() => input.current?.focus(), []);
  useEffect(() => { log.current?.scrollTo({ top: log.current.scrollHeight }); }, [turns]);
  useEffect(() => () => abort?.abort(), [abort]);

  async function ask(question: string) {
    if (!question.trim() || abort) return;
    const history: Turn[] = [...turns.filter((t) => !t.error), { role: "user", content: question.trim() }];
    let answer: Turn = { role: "assistant", content: "", step: "Thinking" };
    const show = (change: Partial<Turn>) => { answer = { ...answer, ...change }; setTurns([...history, answer]); };
    show({});
    setDraft("");
    const controller = new AbortController();
    setAbort(controller);
    try {
      const slim = docs.map(({ id, data, createdAt, status, ungrounded, qr, dismissed }) => ({ id, data, createdAt, status, ungrounded, qr, dismissed }));
      const response = await api("/api/ask", { method: "POST", signal: controller.signal, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messages: history.map(({ role, content }) => ({ role, content })), openId, context: { docs: slim, gstr2b: returns.map(({ period, gstin, rows }) => ({ period, gstin, rows })), ownGstin: getSettings().ownGstin || ownGstin } }) });
      const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += value;
        const lines = buffer.split("\n");
        buffer = lines.pop()!;
        for (const line of lines) {
          const event = JSON.parse(line);
          if (event.text) show({ content: answer.content + event.text, step: undefined });
          if (event.clear) show({ content: "" });
          if (event.step) show({ step: event.step });
          if (event.error) show({ error: event.error, step: undefined });
        }
      }
      show({ step: undefined, ...(answer.content || answer.error ? {} : { error: "No answer came back. Try again" }) });
    } catch (error) {
      if (controller.signal.aborted) show({ step: undefined });
      else show({ step: undefined, error: error instanceof RequestError ? error.message : "The answer stopped early. Try again", needsKey: error instanceof RequestError && error.status === 401 });
    } finally {
      setAbort(null);
    }
  }

  const ideas = openId ? ["Are the HSN codes and GST rates on this bill right?", "Write to the supplier about these problems"] : ["Which bills should I hold back, and why?", "How much GST credit am I about to lose?"];
  return (
    <aside className="ask" aria-label="Ask" onKeyDown={(e) => e.key === "Escape" && close()}>
      <header><h1>Ask</h1><button className="icon" onClick={close} aria-label="Close"><X size={20} /></button></header>
      <div className="log" ref={log}>
        {!turns.length && <div className="try">{ideas.map((q) => <button key={q} onClick={() => ask(q)}>{q}</button>)}</div>}
        {turns.map((t, i) => t.role === "user" ? <p key={i} className="me">{t.content}</p> : (
          <div key={i} className="it" aria-live="polite">{t.content && <Rich text={t.content} />}{t.step && <p className="step">{t.step}</p>}{t.error && <p className="error">{t.error}</p>}{t.needsKey && <button className="btn" onClick={openSettings}>Settings</button>}</div>
        ))}
      </div>
      <form onSubmit={(e) => { e.preventDefault(); void ask(draft); }}>
        <textarea ref={input} className="field" rows={1} aria-label="Your question" value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void ask(draft); } }} />
        {abort ? <button type="button" className="btn" aria-label="Stop" onClick={() => abort.abort()}><Square size={16} /></button> : <button className="btn main" aria-label="Send" disabled={!draft.trim()}><ArrowUp size={18} /></button>}
      </form>
    </aside>
  );
}

/** Bold, links and lists: all the assistant is asked to use. Anything else shows as plain text, never as HTML. */
function Rich({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  let items: string[] = [], ordered = false;
  const flush = () => { if (items.length) { const List = ordered ? "ol" : "ul"; blocks.push(<List key={blocks.length}>{items.map((t, i) => <li key={i}><Inline text={t} /></li>)}</List>); items = []; } };
  for (const line of text.split("\n")) {
    const item = line.match(/^\s*(?:[-*•]|(\d+)[.)])\s+(.*)/);
    if (item) { if (!items.length) ordered = !!item[1]; items.push(item[2]!); continue; }
    if (!line.trim() || /^\s*(-{3,}|\*{3,})\s*$/.test(line)) continue;
    flush();
    blocks.push(<p key={blocks.length}><Inline text={line.replace(/^#+\s*/, "")} /></p>);
  }
  flush();
  return <>{blocks}</>;
}

function Inline({ text }: { text: string }) {
  return <>{text.split(/(\*\*[^*]+\*\*|\[[^\]]+\]\([^)\s]+\))/g).map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**")) return <strong key={i}><Inline text={part.slice(2, -2)} /></strong>;
    const link = part.match(/^\[([^\]]+)\]\(([^)\s]+)\)$/);
    if (link?.[2]!.startsWith("bill:")) return <a key={i} href={docLink(link[2]!.slice(5))}>{link[1]}</a>;
    if (link && /^https?:\/\//.test(link[2]!)) return <a key={i} href={link[2]} target="_blank" rel="noreferrer">{link[1]}</a>;
    return <Fragment key={i}>{link ? link[1] : part}</Fragment>;
  })}</>;
}

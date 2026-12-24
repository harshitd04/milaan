"use client";
import { ArrowLeft, ArrowUpRight, ChevronLeft, ChevronRight, Minus, Plus, X } from "lucide-react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useMemo, useRef, useState } from "react";
import { isBill, issueKey, type Issue } from "@/lib/checks";
import { count, money } from "@/lib/format";
import { locate, type Spot } from "@/lib/ground";
import { getPath, setPath } from "@/lib/schema";
import { db, removeDoc, type StoredDoc, type StoredFile } from "@/lib/client/db";
import { openPdf, renderPage } from "@/lib/client/pdf";
import { docLink, go, useData } from "./data";
import { toast } from "./Toast";

type Kind = "text" | "number" | "date";
const TYPES = { invoice: "Invoice", credit_note: "Credit note", purchase_order: "Purchase order", delivery_note: "Delivery note", other: "Other" };
const STATUSES = [["open", "Open"], ["approved", "Approved"], ["paid", "Paid"]] as const;

export function DocumentView({ doc }: { doc: StoredDoc }) {
  const { entries } = useData();
  const file = useLiveQuery(() => db.files.get(doc.fileId), [doc.fileId]);
  const [active, setActive] = useState<string | null>(null);
  const facts = useRef<HTMLElement>(null);
  const d = doc.data;
  const bill = isBill(d);
  const issues = entries.find((e) => e.doc.id === doc.id)?.issues ?? [];
  const byField = useMemo(() => {
    const map = new Map<string, Issue["level"]>();
    for (const issue of [...issues].reverse()) for (const path of [issue.field, ...(issue.also ?? [])]) map.set(path, issue.level);
    return map;
  }, [issues]);

  const peers = entries.filter((e) => isBill(e.doc.data) === bill);
  const at = peers.findIndex((e) => e.doc.id === doc.id);
  const update = (change: Partial<StoredDoc>) => db.docs.update(doc.id, change);
  const save = (path: string, value: unknown) => update({ data: setPath(d, path, value), edited: [...new Set([...doc.edited, path])], ungrounded: doc.ungrounded?.filter((p) => p !== path) });
  const remove = async () => {
    const stored = await db.files.get(doc.fileId);
    await removeDoc(doc);
    go(bill ? "" : "orders");
    toast({ text: `${d.number ?? "Document"} deleted`, undo: () => void db.transaction("rw", db.docs, db.files, async () => { if (stored) await db.files.put(stored); await db.docs.put(doc); }) });
  };
  const focusIssue = (issue: Issue) => {
    setActive(issue.field);
    const input = facts.current?.querySelector<HTMLElement>(`[data-path="${issue.field}"]`);
    input?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" });
    if (issue.level === "missing") input?.focus({ preventScroll: true });
  };

  const cell = (path: string, kind: Kind = "text", label?: string) => (
    <Cell path={path} kind={kind} value={getPath(d, path)} level={byField.get(path)} label={label} onSave={save} onActive={setActive} />
  );
  const field = (label: string, path: string, kind?: Kind) => <label>{label}{cell(path, kind)}</label>;
  const total = (label: string, path: string, always = false) => (always || getPath(d, path) != null || byField.has(path)) && <tr key={path}><th scope="row">{label}</th><td>{cell(path, "number", label)}</td></tr>;

  return (
    <div className="split">
      <Paper file={file} doc={doc} levels={byField} active={active} />
      <section className="facts" ref={facts} aria-label="Details">
        <div className="nav">
          <a className="icon" href={bill ? "#/" : "#/orders"} aria-label="Back" title="Back"><ArrowLeft size={20} /></a>
          <button className="icon" aria-label="Previous" title="Previous" disabled={at <= 0} onClick={() => go(`doc/${peers[at - 1]!.doc.id}`)}><ChevronLeft size={20} /></button>
          <button className="icon" aria-label="Next" title="Next" disabled={at >= peers.length - 1} onClick={() => go(`doc/${peers[at + 1]!.doc.id}`)}><ChevronRight size={20} /></button>
          <button className="text" onClick={remove}>Delete</button>
          {bill
            ? <div className="seg" role="group" aria-label="Status">{STATUSES.map(([id, name]) => <button key={id} aria-pressed={(doc.status ?? "open") === id} onClick={() => update({ status: id })}>{name}</button>)}</div>
            : <select className="field" style={{ width: "auto", marginLeft: "auto" }} aria-label="Type" value={d.type} onChange={(e) => save("type", e.target.value)}>{Object.entries(TYPES).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>}
        </div>
        <div className="title"><h1>{d.supplier.name ?? "Unknown supplier"}</h1><strong>{money(d.total, d.currency)}</strong></div>
        {issues.length > 0 && <ul className="slips">{issues.map((issue) => (
          <li key={issueKey(issue)} className={`slip ${issue.level}${active === issue.field ? " on" : ""}`}>
            <button onClick={() => focusIssue(issue)}><span>{issue.message}</span>{!!issue.amount && issue.level === "problem" && <b>{money(issue.amount, d.currency)}</b>}</button>
            {issue.ref && <a className="icon" href={docLink(issue.ref)} aria-label="Open the other document" title="Open the other document"><ArrowUpRight size={18} /></a>}
            {issue.level !== "missing" && <button className="icon" aria-label={`Dismiss: ${issue.message}`} title="Dismiss" onClick={() => { const before = doc.dismissed ?? []; void update({ dismissed: [...before, issueKey(issue)] }); toast({ text: "Dismissed", undo: () => void update({ dismissed: before }) }); }}><X size={17} /></button>}
          </li>
        ))}</ul>}
        {!!doc.dismissed?.length && <button className="btn" style={{ marginBottom: 24 }} onClick={() => update({ dismissed: [] })}>Restore {doc.dismissed.length} dismissed</button>}
        <div className="grid">
          {field("Supplier", "supplier.name")}{field("Supplier GSTIN", "supplier.gstin")}
          {field("Number", "number")}{field("Date", "date", "date")}
          {bill && field("Order", "poNumber")}{bill && field("Due", "dueDate", "date")}
          {!bill && d.type === "delivery_note" && field("Order", "poNumber")}
          {field("Buyer", "buyer.name")}{field("Buyer GSTIN", "buyer.gstin")}
          {bill && <>{field("Place of supply", "placeOfSupply")}{field("Currency", "currency")}{field("Bank account", "bankAccount")}{field("IFSC", "ifsc")}</>}
          {(d.irn || byField.has("irn")) && field("IRN", "irn")}{(d.udyam || byField.has("udyam")) && field("Udyam", "udyam")}
        </div>
        {d.lines.length > 0 && <div className="scroll"><table className="lines">
          <thead><tr><th>Item</th><th>HSN</th><th className="num">Qty</th><th className="num">Rate</th><th className="num">Tax %</th><th className="num">Amount</th></tr></thead>
          <tbody>{d.lines.map((_, i) => (
            <tr key={i}>
              <td>{cell(`lines.${i}.description`, "text", "Item")}</td><td>{cell(`lines.${i}.hsn`, "text", "HSN")}</td>
              {(["quantity", "rate", "taxRate", "amount"] as const).map((f) => <td key={f} className="num">{cell(`lines.${i}.${f}`, "number", f)}</td>)}
            </tr>
          ))}</tbody>
        </table></div>}
        {d.type !== "delivery_note" && <table className="totals"><tbody>
          {total("Taxable", "taxable", true)}{total("CGST", "cgst")}{total("SGST", "sgst")}{total(d.supplier.gstin ? "IGST" : "Tax", "igst")}{total("Cess", "cess")}{total("Other charges", "otherCharges")}{total("Round-off", "roundOff")}{total("Total", "total", true)}
        </tbody></table>}
      </section>
    </div>
  );
}

const show = (value: unknown, kind: Kind, path: string) => (value == null ? "" : kind === "number" && typeof value === "number" ? (/quantity|taxRate/.test(path) ? count(value) : value.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 4 })) : String(value));

function Cell({ path, kind, value, level, label, onSave, onActive }: { path: string; kind: Kind; value: unknown; level?: Issue["level"]; label?: string; onSave: (path: string, value: unknown) => void; onActive: (path: string | null) => void }) {
  const shown = show(value, kind, path);
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft == null) return;
    setDraft(null);
    const text = draft.trim();
    if (text === shown) return;
    if (kind === "number") {
      const n = Number(text.replace(/[₹,\s]/g, ""));
      if (text && Number.isNaN(n)) return;
      onSave(path, text ? n : null);
    } else onSave(path, text || null);
  };
  return (
    <input className={`cell ${level ?? ""}${shown ? "" : " blank"}`} data-path={path} aria-label={label} aria-invalid={level === "problem" || undefined} type={kind === "date" ? "date" : "text"} inputMode={kind === "number" ? "decimal" : undefined}
      value={draft ?? shown} title={draft == null && shown.length > 18 ? shown : undefined} autoComplete="off" spellCheck={false}
      onChange={(e) => setDraft(e.target.value)} onBlur={commit} onFocus={() => onActive(path)} onMouseEnter={() => onActive(path)}
      onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") setDraft(null); }} />
  );
}

function Paper({ file, doc, levels, active }: { file?: StoredFile; doc: StoredDoc; levels: Map<string, Issue["level"]>; active: string | null }) {
  const [zoom, setZoom] = useState(1);
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = box.current!;
    const observer = new ResizeObserver(() => setWidth(Math.min(900, el.clientWidth - 2 * parseFloat(getComputedStyle(el).paddingLeft))));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const spot = useMemo(() => (path: string): Spot | null => (file ? locate(doc.data, path, getPath(doc.data, path), file.texts) : null), [file, doc.data]);
  const marks = useMemo(() => [...levels].flatMap(([path, level]) => { const s = spot(path); return s ? [{ ...s, path, level: level as string }] : []; }), [levels, spot]);
  const focus = active ? spot(active) : null;

  useEffect(() => {
    if (!focus || !box.current) return;
    const page = box.current.querySelector<HTMLElement>(`[data-page="${focus.page}"]`);
    if (!page) return;
    const top = page.offsetTop + focus.y * page.offsetHeight, el = box.current;
    if (top < el.scrollTop + 40 || top > el.scrollTop + el.clientHeight - 80) el.scrollTo({ top: top - el.clientHeight / 3, behavior: "smooth" });
    const left = page.offsetLeft + focus.x * page.offsetWidth;
    if (left < el.scrollLeft || left > el.scrollLeft + el.clientWidth - 60) el.scrollTo({ left: left - el.clientWidth / 3 });
  }, [active, focus?.page, focus?.y]); // eslint-disable-line react-hooks/exhaustive-deps

  const pages = file?.texts.map((t) => t.page).filter((p) => !doc.data.pages.length || doc.data.pages.includes(p)) ?? [];
  const numbers = pages.length ? pages : file?.texts.map((t) => t.page) ?? [];
  const overlay = (page: number) => <>
    {[...marks, ...(focus && !marks.some((m) => m.path === active) ? [{ ...focus, path: "active", level: "active" }] : [])].filter((m) => m.page === page).map((m) => <i key={m.path} className={`mark ${m.level}${m.path === active ? " on" : ""}`} style={{ left: `${m.x * 100}%`, top: `${m.y * 100}%`, width: `${m.w * 100}%`, height: `${m.h * 100}%` }} />)}
  </>;

  return (
    <div className="desk">
      <div className="paper" ref={box} tabIndex={0} role="region" aria-label={file?.name ?? "Document"}>
      {file && width > 0 && (file.kind === "sheet"
        ? <table className="sheetview"><tbody>{file.rows!.map((row, r) => <tr key={r}>{row.map((c, i) => <td key={i} className={focus && Math.round(focus.y * file.rows!.length) === r && Math.floor(focus.x * row.length + 1e-6) === i ? "active" : ""}>{c}</td>)}</tr>)}</tbody></table>
        : file.kind === "image"
          ? <Picture blob={file.blob} width={width * zoom}>{overlay(1)}</Picture>
          : <Pdf blob={file.blob} pages={numbers} width={width * zoom} overlay={overlay} />)}
      </div>
      {file?.kind !== "sheet" && <div className="zoom"><button className="icon" aria-label="Zoom out" disabled={zoom <= 1} onClick={() => setZoom(Math.max(1, zoom - 0.5))}><Minus size={18} /></button><button className="icon" aria-label="Zoom in" disabled={zoom >= 3} onClick={() => setZoom(zoom + 0.5)}><Plus size={18} /></button></div>}
    </div>
  );
}

function Picture({ blob, width, children }: { blob: Blob; width: number; children: React.ReactNode }) {
  const [url, setUrl] = useState<string>();
  useEffect(() => { const u = URL.createObjectURL(blob); setUrl(u); return () => URL.revokeObjectURL(u); }, [blob]);
  return <div className="page" data-page={1} style={{ width }}>{url && <img src={url} alt="The document" />}{children}</div>;
}

function Pdf({ blob, pages, width, overlay }: { blob: Blob; pages: number[]; width: number; overlay: (page: number) => React.ReactNode }) {
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  useEffect(() => {
    let live = true, opened: PDFDocumentProxy | undefined;
    openPdf(blob).then((p) => { opened = p; if (live) setPdf(p); else void p.loadingTask.destroy(); }).catch(console.error);
    return () => { live = false; void opened?.loadingTask.destroy(); };
  }, [blob]);
  return <>{pdf && pages.map((n) => <PdfPage key={n} pdf={pdf} number={n} width={width}>{overlay(n)}</PdfPage>)}</>;
}

function PdfPage({ pdf, number, width, children }: { pdf: PDFDocumentProxy; number: number; width: number; children: React.ReactNode }) {
  const holder = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const observer = new IntersectionObserver(([e]) => { if (e!.isIntersecting) setNear(true); }, { rootMargin: "800px" });
    observer.observe(holder.current!);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!near) return;
    let live = true;
    renderPage(pdf, number, Math.round(width * Math.min(2, window.devicePixelRatio || 1))).then((canvas) => {
      if (!live) return;
      holder.current?.querySelector("canvas")?.remove();
      holder.current?.prepend(canvas);
    }).catch(() => {});
    return () => { live = false; };
  }, [near, pdf, number, width]);
  return <div className="page" ref={holder} data-page={number} style={{ width, minHeight: width * 1.2 }}>{children}</div>;
}

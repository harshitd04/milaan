"use client";
import { useState } from "react";
import { REASONS } from "@/lib/checks";
import { day, money } from "@/lib/format";
import { billsCsv, download } from "@/lib/client/export";
import { loadSamples, useJobs } from "@/lib/client/ingest";
import { docLink, go, needsWork, useData, type Entry } from "./data";
import { Jobs } from "./Jobs";
import { toast } from "./Toast";

const FILTERS: [string, (e: Entry) => boolean][] = [
  ["All", () => true], ["To fix", needsWork], ["Approved", (e) => e.doc.status === "approved"], ["Paid", (e) => e.doc.status === "paid"],
];

export function Finding({ entry }: { entry: Entry }) {
  const [first, ...rest] = entry.issues;
  if (!first) return <span className="tag clear">Clear</span>;
  return <><span className={`tag ${first.level}`}>{first.message}</span>{rest.length > 0 && <span className="more">+{rest.length}</span>}</>;
}

/** An open pencil ring that overshoots where it closes, the way a hand draws one. */
const ring = (x: number, y: number, w: number, h: number) =>
  `M${x + w * 0.42},${y - h * 0.5} C${x + w * 0.1},${y - h * 0.78} ${x - w * 0.62},${y - h * 0.5} ${x - w * 0.56},${y + h * 0.08} C${x - w * 0.5},${y + h * 0.66} ${x + w * 0.42},${y + h * 0.72} ${x + w * 0.58},${y + h * 0.1} C${x + w * 0.68},${y - h * 0.4} ${x + w * 0.2},${y - h * 0.72} ${x - w * 0.2},${y - h * 0.62}`;

function Specimen() {
  return (
    <svg className="specimen" viewBox="0 0 1640 1166" role="img" aria-label="An invoice with its errors circled in red">
      <image href="/specimen.webp" width="1640" height="1200" />
      <path d={ring(907, 670, 84, 60)} /><path d="M866 702 C846 756 800 790 764 836" /><text x="756" y="880" textAnchor="end">Received 440</text>
      <path d={ring(1168, 670, 108, 60)} /><path d="M1118 640 C1104 612 1096 588 1096 562" /><text x="1010" y="546">Ordered at ₹{"\u200a"}26.00</text>
      <path d={ring(1476, 842, 158, 60)} /><text x="1366" y="853" textAnchor="end">Filed ₹{"\u200a"}16,840</text>
    </svg>
  );
}

export function Bills({ query: initial = "", pick, openSettings }: { query?: string; pick: () => void; openSettings: () => void }) {
  const { bills, entries, returns } = useData();
  const jobs = useJobs();
  const [filter, setFilter] = useState(0);
  const [text, setText] = useState(initial);
  const [loading, setLoading] = useState(false);

  const samples = async () => {
    setLoading(true);
    await loadSamples().catch(() => toast({ text: "The samples did not load" }));
    setLoading(false);
  };

  if (!entries.length && !returns.length) return (
    <>
      <Jobs openSettings={openSettings} />
      {(!jobs.length || jobs.every((j) => j.state === "failed")) && <div className="start">
        <div><h1>Drop your invoices here</h1><p><button className="btn main" onClick={pick}>Choose files</button><button className="btn" onClick={samples} disabled={loading}>{loading ? "Opening" : "Open sample books"}</button></p></div>
        <Specimen />
      </div>}
    </>
  );

  const query = text.trim().toLowerCase();
  const shown = bills
    .filter(FILTERS[filter]![1])
    .filter(({ doc: { data: d }, issues }) => !query || [d.supplier.name, d.number, d.supplier.gstin, d.poNumber, String(d.total ?? ""), ...d.lines.map((l) => l.description), ...issues.map((i) => REASONS[i.code])].some((v) => v?.toLowerCase().includes(query)))
    .sort((a, b) => Number(needsWork(b)) - Number(needsWork(a)) || b.stake - a.stake || (b.doc.data.date ?? "").localeCompare(a.doc.data.date ?? ""));
  const open = bills.filter(needsWork);
  const stake = open.reduce((sum, e) => sum + ((e.doc.data.currency ?? "INR") === "INR" ? e.stake : 0), 0);

  return (
    <>
      <div className="lead">
        <h1>{open.length ? <>{open.length} {open.length === 1 ? "bill" : "bills"} to fix{stake > 0 && <>, <b>{money(stake, "INR", true)}</b> at stake</>}</> : bills.length ? "Every bill is clear" : "No bills yet"}</h1>
        <div className="filters">
          <input className="field search" type="search" placeholder="Search" aria-label="Search bills" value={text} onChange={(e) => setText(e.target.value)} />
          <div className="seg" role="group" aria-label="Show">{FILTERS.map(([name], i) => <button key={name} aria-pressed={i === filter} onClick={() => setFilter(i)}>{name}</button>)}</div>
          <button className="text" onClick={() => download("bills.csv", billsCsv(shown))}>Export</button>
        </div>
      </div>
      <Jobs openSettings={openSettings} />
      <div className="sheet">
        {shown.length ? (
          <table className="list bills">
            <thead><tr><th>Supplier</th><th>Number</th><th>Date</th><th>Finding</th><th className="num">At stake</th><th className="num">Total</th></tr></thead>
            <tbody>{shown.map((entry) => {
              const { doc, stake: amount } = entry, d = doc.data;
              return (
                <tr key={doc.id} data-open onClick={() => go(`doc/${doc.id}`)}>
                  <td><a href={docLink(doc.id)} onClick={(e) => e.stopPropagation()}>{d.supplier.name ?? "Unknown supplier"}</a></td>
                  <td className="nowrap">{d.number}</td>
                  <td className="nowrap c-date">{day(d.date)}</td>
                  <td className="c-find"><Finding entry={entry} /></td>
                  <td className="num c-stake">{amount > 0 && money(amount, d.currency)}</td>
                  <td className="num c-total">{money(d.total, d.currency)}</td>
                </tr>
              );
            })}</tbody>
          </table>
        ) : <p className="none">{bills.length ? "Nothing here" : "Add an invoice to begin"}</p>}
      </div>
    </>
  );
}

"use client";
import { REASONS, duplicateOf, supplierKey, taxOf } from "@/lib/checks";
import { money } from "@/lib/format";
import { useData } from "./data";

const compact = (n: number) => (Math.abs(n) >= 1e7 ? `₹\u200a${(n / 1e7).toFixed(1)}Cr` : Math.abs(n) >= 1e5 ? `₹\u200a${(n / 1e5).toFixed(1)}L` : Math.abs(n) >= 1e3 ? `₹\u200a${(n / 1e3).toFixed(1)}K` : `₹\u200a${Math.round(n)}`);

export function Analysis() {
  const { bills, docs, returns } = useData();
  const rupee = bills.filter((e) => (e.doc.data.currency ?? "INR") === "INR" && !duplicateOf(e.doc, docs)?.certain);
  const signed = (e: (typeof bills)[number]) => (e.doc.data.total ?? 0) * (e.doc.data.type === "credit_note" ? -1 : 1);

  const months = new Map<string, number>();
  const suppliers = new Map<string, { name: string; sum: number }>();
  for (const e of rupee) {
    const m = e.doc.data.date?.slice(0, 7);
    if (m) months.set(m, (months.get(m) ?? 0) + signed(e));
    const s = suppliers.get(supplierKey(e.doc.data)) ?? { name: e.doc.data.supplier.name ?? "Unknown", sum: 0 };
    s.sum += signed(e);
    suppliers.set(supplierKey(e.doc.data), s);
  }
  const byMonth = [...months].sort(([a], [b]) => a.localeCompare(b)).slice(-8);
  const bySupplier = [...suppliers.values()].sort((a, b) => b.sum - a.sum).slice(0, 7);
  const topMonth = Math.max(1, ...byMonth.map(([, v]) => v)), topSupplier = Math.max(1, bySupplier[0]?.sum ?? 1);

  const credit = { matched: 0, risk: 0, waiting: 0 };
  for (const e of rupee) {
    const d = e.doc.data, tax = taxOf(d) * (d.type === "credit_note" ? -1 : 1);
    if (!tax) continue;
    const blocked = e.issues.some((i) => i.level === "problem" && ["2b_missing", "2b_blocked", "2b_differs", "not_ours", "gstin", "itc_time", "tax_type", "unpaid_180", "reverse_charge"].includes(i.code)) || e.issues.some((i) => i.field === "buyer.gstin" && i.level === "missing");
    const covered = returns.some((r) => r.period >= (d.date ?? "9999").slice(0, 7));
    if (blocked) credit.risk += tax; else if (covered) credit.matched += tax; else credit.waiting += tax;
  }

  const wrong = new Map<string, number>();
  for (const e of bills) if ((e.doc.data.currency ?? "INR") === "INR") for (const i of e.issues) if (i.level === "problem" && i.amount) wrong.set(i.code, (wrong.get(i.code) ?? 0) + i.amount);
  const reasons = [...wrong].sort((a, b) => b[1] - a[1]).slice(0, 5);

  if (!rupee.length) return <div className="empty"><h1>Add bills to see where the money goes</h1></div>;
  return (
    <>
      <div className="lead"><h1>{money(rupee.reduce((s, e) => s + signed(e), 0), "INR", true)} billed by {suppliers.size} {suppliers.size === 1 ? "supplier" : "suppliers"}</h1></div>
      <div className="panels">
        <section className="panel"><h2>By month</h2>
          <div className="months">{byMonth.map(([m, v]) => <div key={m} title={money(v)}><b>{compact(v)}</b><i style={{ height: `${Math.max(0, v / topMonth) * 74}%` }} />{new Date(`${m}-01T00:00:00Z`).toLocaleDateString("en-IN", { month: "short", year: "2-digit", timeZone: "UTC" })}</div>)}</div>
        </section>
        <section className="panel"><h2>By supplier</h2>
          <div className="rank">{bySupplier.map((s) => <a key={s.name} href={`#/bills/${encodeURIComponent(s.name)}`} title={money(s.sum)}><span>{s.name}</span><b>{money(s.sum, "INR", true)}</b><i style={{ width: `${Math.max(0, s.sum / topSupplier) * 100}%` }} /></a>)}</div>
        </section>
        <section className="panel"><h2>GST credit</h2>
          <div className="credit">
            <div className="clear"><span>In GSTR-2B</span><b>{money(credit.matched)}</b></div>
            <div className="problem"><span>At risk</span><b>{money(credit.risk)}</b></div>
            {credit.waiting !== 0 && <a href="#/filed" style={{ color: "inherit", textDecoration: "none" }}><div className="caution"><span>Waiting for GSTR-2B</span><b>{money(credit.waiting)}</b></div></a>}
          </div>
        </section>
        {reasons.length > 0 && <section className="panel"><h2>What went wrong</h2>
          <div className="rank wrong">{reasons.map(([code, sum]) => <a key={code} href={`#/bills/${encodeURIComponent(REASONS[code] ?? code)}`} title={money(sum)}><span>{REASONS[code] ?? code}</span><b>{money(sum, "INR", true)}</b><i style={{ width: `${(sum / reasons[0]![1]) * 100}%` }} /></a>)}</div>
        </section>}
      </div>
    </>
  );
}

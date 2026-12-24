"use client";
import { cleanGstin } from "@/lib/gstin";
import { duplicateOf, sameNumberKey, taxOf } from "@/lib/checks";
import { day, money } from "@/lib/format";
import { db } from "@/lib/client/db";
import { docLink, useData } from "./data";
import { Jobs } from "./Jobs";
import { toast } from "./Toast";

const month = (period: string) => new Date(`${period}-01T00:00:00Z`).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });

export function Filed({ pick }: { pick: () => void }) {
  const { returns, docs, bills } = useData();
  if (!returns.length) return <><Jobs /><div className="empty"><h1>Drop your GSTR-2B here</h1><div><button className="btn main" onClick={pick}>Choose file</button><a className="btn" href="https://www.gst.gov.in/" target="_blank" rel="noreferrer">Open GST portal</a></div></div></>;

  const billFor = (gstin: string, number: string) => docs.find((d) => d.data.type === "invoice" && cleanGstin(d.data.supplier.gstin ?? "") === gstin && sameNumberKey(d.data.number) === sameNumberKey(number) && !duplicateOf(d, docs)?.certain);
  const absent = bills.filter((e) => e.issues.some((i) => i.code === "2b_missing"));
  return (
    <>
      <Jobs />
      {[...returns].sort((a, b) => b.period.localeCompare(a.period)).map((r) => {
        const rows = r.rows.map((row) => { const bill = billFor(row.gstin, row.number); const tax = row.igst + row.cgst + row.sgst + row.cess; return { row, bill, tax, state: !bill ? 2 : Math.abs(tax - taxOf(bill.data)) > 1 ? 1 : 0 }; }).sort((a, b) => b.state - a.state || b.tax - a.tax);
        const remove = async () => { await db.returns.delete(r.id); toast({ text: `${month(r.period)} removed`, undo: () => void db.returns.put(r) }); };
        return (
          <section key={r.id} style={{ marginBottom: 32 }}>
            <div className="lead"><h1>{month(r.period)}</h1><button className="text" onClick={remove}>Remove</button></div>
            <div className="list-scroll"><table className="list">
              <thead><tr><th>Supplier</th><th>Number</th><th>Date</th><th>Match</th><th className="num">Tax filed</th><th className="num">Tax billed</th></tr></thead>
              <tbody>{rows.map(({ row, bill, tax, state }) => (
                <tr key={row.gstin + row.number}>
                  <td>{row.name || row.gstin}</td><td className="nowrap">{bill ? <a href={docLink(bill.id)} className="under">{row.number}</a> : row.number}</td><td className="nowrap">{day(row.date)}</td>
                  <td><span className={`tag ${["clear", "problem", "missing"][state]}`}>{["Matches", "Amounts differ", "No bill from you"][state]}</span></td>
                  <td className="num">{money(tax)}</td><td className="num">{bill && money(taxOf(bill.data))}</td>
                </tr>
              ))}</tbody>
            </table></div>
          </section>
        );
      })}
      {absent.length > 0 && <section>
        <div className="lead"><h1>Not filed by the supplier</h1></div>
        <div className="list-scroll"><table className="list"><thead><tr><th>Supplier</th><th>Number</th><th>Date</th><th className="num">Tax billed</th></tr></thead>
          <tbody>{absent.map(({ doc }) => <tr key={doc.id}><td>{doc.data.supplier.name}</td><td><a href={docLink(doc.id)} className="under">{doc.data.number}</a></td><td className="nowrap">{day(doc.data.date)}</td><td className="num">{money(taxOf(doc.data))}</td></tr>)}</tbody></table></div>
      </section>}
    </>
  );
}

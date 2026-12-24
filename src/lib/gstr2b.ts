import { cleanGstin } from "./gstin";

/** Reads GSTR-2B as downloaded from the GST portal, in JSON or Excel. */

export type Gstr2bRow = { gstin: string; name: string; number: string; date: string; total: number; taxable: number; igst: number; cgst: number; sgst: number; cess: number; itc: boolean | null };
export type Gstr2b = { period: string; gstin: string | null; rows: Gstr2bRow[] };

const num = (v: unknown) => (typeof v === "number" ? v : parseFloat(String(v ?? "").replace(/[₹,\s]/g, "")) || 0);
const iso = (v: unknown) => {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  const m = String(v ?? "").match(/^(\d{2})[-/](\d{2})[-/](\d{4})/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : String(v ?? "").slice(0, 10);
};

export function parseGstr2bJson(json: any): Gstr2b | null {
  const data = json?.data?.docdata ? json.data : json?.docdata ? json : null;
  if (!data) return null;
  const rows: Gstr2bRow[] = [];
  for (const party of data.docdata.b2b ?? [])
    for (const inv of party.inv ?? []) {
      // The portal has used invoice-level totals and per-rate items, with two sets of tax keys.
      const parts: any[] = inv.txval != null ? [inv] : inv.items ?? [];
      const sum = (...keys: string[]) => Math.round(parts.reduce((s, p) => s + num(keys.map((k) => p[k]).find((v) => v != null)), 0) * 100) / 100;
      rows.push({
        gstin: cleanGstin(party.ctin ?? ""), name: party.trdnm ?? "", number: String(inv.inum ?? ""), date: iso(inv.dt), total: num(inv.val),
        taxable: sum("txval"), igst: sum("igst", "iamt"), cgst: sum("cgst", "camt"), sgst: sum("sgst", "samt"), cess: sum("cess", "csamt"),
        itc: inv.itcavl ? inv.itcavl === "Y" : null,
      });
    }
  const p = String(data.rtnprd ?? "");
  return { period: /^\d{6}$/.test(p) ? `${p.slice(2)}-${p.slice(0, 2)}` : latest(rows), gstin: data.gstin ?? null, rows };
}

const latest = (rows: Gstr2bRow[]) => rows.map((r) => r.date.slice(0, 7)).sort().at(-1) ?? "";

const COLUMNS: [keyof Gstr2bRow, RegExp][] = [
  ["gstin", /gstin of supplier/], ["name", /trade|legal name/], ["number", /invoice number/], ["date", /invoice date/], ["total", /invoice value/],
  ["taxable", /taxable value/], ["igst", /integrated tax/], ["cgst", /central tax/], ["sgst", /state\/? ?ut tax|state tax/], ["cess", /cess/], ["itc", /itc availability/],
];

/** Header text is spread over two or three merged rows, so columns are found by content rather than position. */
export function parseGstr2bRows(sheet: unknown[][]): Gstr2b | null {
  const top = sheet.slice(0, 12);
  const at = new Map<keyof Gstr2bRow, number>();
  let lastHeader = 0;
  top.forEach((row, r) => row.forEach((cell, c) => {
    const text = String(cell ?? "").toLowerCase().replace(/\s+/g, " ");
    if (text.length > 80) return;
    for (const [key, pattern] of COLUMNS) if (!at.has(key) && pattern.test(text)) { at.set(key, c); lastHeader = Math.max(lastHeader, r); }
  }));
  if (!["gstin", "number", "taxable"].every((k) => at.has(k as keyof Gstr2bRow))) return null;
  const merged = new Map<string, Gstr2bRow>();
  for (const row of sheet.slice(lastHeader + 1)) {
    const get = (k: keyof Gstr2bRow) => (at.has(k) ? row[at.get(k)!] : null);
    const gstin = cleanGstin(String(get("gstin") ?? "")), number = String(get("number") ?? "").trim();
    if (gstin.length !== 15 || !number) continue;
    const key = `${gstin}|${number}`;
    const known = merged.get(key);
    const itc = String(get("itc") ?? "").trim();
    const next = { gstin, name: String(get("name") ?? ""), number, date: iso(get("date")), total: num(get("total")), taxable: num(get("taxable")), igst: num(get("igst")), cgst: num(get("cgst")), sgst: num(get("sgst")), cess: num(get("cess")), itc: itc ? /^y/i.test(itc) : null };
    if (known) for (const k of ["taxable", "igst", "cgst", "sgst", "cess"] as const) known[k] += next[k];
    else merged.set(key, next);
  }
  const rows = [...merged.values()];
  return rows.length ? { period: latest(rows), gstin: null, rows } : null;
}

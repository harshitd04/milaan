import type { DocData, LineData } from "./schema";
import { STATES, cleanGstin, gstinProblem, stateCode } from "./gstin";
import { addDays, count, day, money, todayInIndia, wordsToNumber } from "./format";
import type { Gstr2b } from "./gstr2b";

/** Every rule lives here as plain arithmetic. No model decides whether an invoice is right. */

export type Level = "problem" | "caution" | "missing";
export type Issue = {
  code: string;
  level: Level;
  /** Dotted path of the field the issue belongs to. */
  field: string;
  message: string;
  /** Further fields the same issue covers. */
  also?: string[];
  /** Money at stake, in the document's currency. */
  amount?: number;
  /** Another document that explains the issue. */
  ref?: string;
};
export type QrData = { sellerGstin?: string; buyerGstin?: string; number?: string; date?: string; total?: number; irn?: string };
export type Doc = {
  id: string;
  data: DocData;
  createdAt: number;
  status?: "open" | "approved" | "paid";
  /** Values not found in the document's own text. */
  ungrounded?: string[];
  qr?: QrData | null;
  /** Issue keys the user has dismissed. */
  dismissed?: string[];
};
export type Context = { docs: Doc[]; gstr2b?: Gstr2b[]; ownGstin?: string | null; today?: string };

export const issueKey = (i: Issue) => `${i.code}:${i.field}`;
const near = (a: number, b: number, tolerance = 1) => Math.abs(a - b) <= tolerance + 1e-6;
const round = (n: number) => Math.round(n * 100) / 100;

/** "NPP/26-27/0412" and "NPP-26-27-412" are the same number. */
export const sameNumberKey = (n: string | null) => (n ?? "").toLowerCase().match(/\d+|[a-z]+/g)?.map((p) => p.replace(/^0+(?=\d)/, "")).join("|") ?? "";
const nameKey = (n: string | null) => (n ?? "").toLowerCase().replace(/\b(pvt|private|ltd|limited|llp|co|company|inc|pte|the|m\/s)\b/g, "").replace(/[^a-z0-9]/g, "");

export const supplierKey = (d: DocData) => (d.supplier.gstin && !gstinProblem(d.supplier.gstin) ? cleanGstin(d.supplier.gstin) : nameKey(d.supplier.name));
export function sameSupplier(a: DocData, b: DocData) {
  if (a.supplier.gstin && b.supplier.gstin) return cleanGstin(a.supplier.gstin) === cleanGstin(b.supplier.gstin);
  return !!nameKey(a.supplier.name) && nameKey(a.supplier.name) === nameKey(b.supplier.name);
}

export const taxOf = (d: DocData) => round((d.cgst ?? 0) + (d.sgst ?? 0) + (d.igst ?? 0) + (d.cess ?? 0));
export const isBill = (d: DocData) => d.type === "invoice" || d.type === "credit_note";
const isIndian = (d: DocData) => {
  if (d.supplier.gstin) return true;
  if (d.supplier.country && !/india|bharat/i.test(d.supplier.country)) return false;
  return !d.currency || d.currency === "INR";
};

/** The GSTIN most bills are addressed to, used until the user sets their own. */
export function inferOwnGstin(docs: Doc[]): string | null {
  const tally = new Map<string, number>();
  for (const { data } of docs) if (data.buyer.gstin && !gstinProblem(data.buyer.gstin)) {
    const gstin = cleanGstin(data.buyer.gstin);
    tally.set(gstin, (tally.get(gstin) ?? 0) + 1);
  }
  const [top, second] = [...tally].sort((a, b) => b[1] - a[1]);
  return top && top[1] >= 2 && top[1] > (second?.[1] ?? 0) ? top[0] : null;
}

function missing(d: DocData, indian: boolean): Issue[] {
  const out: Issue[] = [];
  const need = (field: string, value: unknown, message: string) => {
    if (value == null || value === "") out.push({ code: "missing", level: "missing", field, message });
  };
  need("number", d.number, "No invoice number");
  need("date", d.date, "No date");
  need("supplier.name", d.supplier.name, "No supplier name");
  need("total", d.total, "No total");
  if (indian && d.type === "invoice") {
    need("supplier.gstin", d.supplier.gstin, "No supplier GSTIN");
    if (taxOf(d) > 0) {
      need("buyer.gstin", d.buyer.gstin, "No buyer GSTIN, so the tax credit is at risk");
      if (d.igst) need("placeOfSupply", d.placeOfSupply, "No place of supply on an inter-state bill");
      const [first, ...also] = d.lines.flatMap((line, i) => (line.hsn ? [] : [`lines.${i}.hsn`]));
      if (first) out.push({ code: "missing", level: "missing", field: first, message: also.length ? `No HSN code on ${also.length + 1} lines` : "No HSN code", also });
    }
  }
  return out;
}

function arithmetic(d: DocData): Issue[] {
  const out: Issue[] = [];
  const cur = d.currency;
  const m = (n: number) => money(round(n), cur);
  let linesAgree = d.lines.length > 0;

  d.lines.forEach((line, i) => {
    if (line.amount == null) { linesAgree = false; return; }
    if (line.quantity == null || line.rate == null) return;
    const gross = line.quantity * line.rate;
    const net = gross - (line.discount ?? 0);
    const accepted = [net, gross, gross * (1 - (line.discount ?? 0) / 100), net * (1 + (line.taxRate ?? 0) / 100)];
    if (!accepted.some((v) => near(v, line.amount!, Math.max(1, gross * 0.0005))))
      out.push({ code: "line_math", level: "problem", field: `lines.${i}.amount`, message: `${count(line.quantity)} × ${m(line.rate)} is ${m(net)}, not ${m(line.amount)}`, amount: Math.max(0, round(line.amount - net)) });
  });

  const tax = taxOf(d);
  const lineSum = d.lines.reduce((sum, l) => sum + (l.amount ?? 0), 0);
  const slack = Math.max(1, d.lines.length * 0.5);
  if (linesAgree && d.taxable != null) {
    const accepted = [lineSum, lineSum + (d.otherCharges ?? 0), lineSum - tax, lineSum - d.lines.reduce((s, l) => s + (l.discount ?? 0), 0)];
    if (!accepted.some((v) => near(v, d.taxable!, slack)))
      out.push({ code: "lines_sum", level: "problem", field: "taxable", message: `Lines add up to ${m(lineSum)}, not ${m(d.taxable)}`, amount: Math.max(0, round(d.taxable - lineSum)) });
  }

  if (d.total != null && (d.taxable != null || linesAgree)) {
    const base = d.taxable ?? lineSum;
    const sum = base + tax + (d.roundOff ?? 0);
    const accepted = [sum + (d.otherCharges ?? 0), sum, sum + Math.abs(d.roundOff ?? 0), sum - 2 * Math.abs(d.roundOff ?? 0)];
    if (!accepted.some((v) => near(v, d.total!))) {
      const expected = round(sum + (d.otherCharges ?? 0));
      out.push({ code: "total_math", level: "problem", field: "total", message: `Adds up to ${m(expected)}, not ${m(d.total)}`, amount: Math.max(0, round(d.total - expected)) });
    }
  }

  if (d.amountInWords && d.total != null) {
    const words = wordsToNumber(d.amountInWords);
    if (words != null && !near(words, d.total)) out.push({ code: "words", level: "problem", field: "total", message: `The words say ${m(words)}, the figure says ${m(d.total)}`, amount: Math.abs(round(words - d.total)) });
  }
  if (d.roundOff && Math.abs(d.roundOff) > 1) out.push({ code: "round_off", level: "caution", field: "roundOff", message: `Round-off of ${m(d.roundOff)} is more than a rupee` });
  return out;
}

const RATES = [0, 0.1, 0.25, 1, 1.5, 3, 5, 6, 7.5, 18, 40];
function rateNote(rate: number, date: string | null): string | null {
  if (RATES.includes(rate)) return null;
  const on = date ?? todayInIndia();
  if (rate === 12) return on >= "2025-09-22" ? "The 12% rate ended on 22 Sep 2025" : null;
  if (rate === 28) return on >= "2026-02-01" ? "The 28% rate has ended" : on >= "2025-09-22" ? "28% now applies to tobacco goods only" : null;
  return `${rate}% is not a usual GST rate`;
}

function gst(d: DocData, own: string | null, today: string): Issue[] {
  const out: Issue[] = [];
  const m = (n: number) => money(round(n), d.currency);
  const tax = taxOf(d);
  for (const side of ["supplier", "buyer"] as const) {
    const gstin = d[side].gstin;
    const problem = gstin && gstinProblem(gstin);
    if (problem) out.push({ code: "gstin", level: "problem", field: `${side}.gstin`, message: `GSTIN ${problem}`, amount: tax });
  }
  if (own && d.type === "invoice" && d.buyer.gstin && !gstinProblem(d.buyer.gstin) && cleanGstin(d.buyer.gstin) !== own && cleanGstin(d.supplier.gstin ?? "") !== own)
    out.push({ code: "not_ours", level: "problem", field: "buyer.gstin", message: "Billed to a GSTIN that is not yours", amount: tax });

  if (d.number && d.type === "invoice") {
    if (d.number.length > 16) out.push({ code: "number_format", level: "caution", field: "number", message: `${d.number.length} characters. GST allows 16` });
    else if (/[^A-Za-z0-9/-]/.test(d.number)) out.push({ code: "number_format", level: "caution", field: "number", message: "GST allows only letters, digits, - and /" });
  }

  const from = stateCode(d.supplier.gstin?.slice(0, 2)) ?? stateCode(d.supplier.address);
  const to = stateCode(d.placeOfSupply) ?? stateCode(d.buyer.gstin?.slice(0, 2));
  if (from && to && tax > 0) {
    if (from !== to && (d.cgst || d.sgst))
      out.push({ code: "tax_type", level: "problem", field: "cgst", message: `${STATES[from]} to ${STATES[to]} takes IGST, not CGST and SGST`, amount: tax });
    if (from === to && d.igst)
      out.push({ code: "tax_type", level: "caution", field: "igst", message: `Both sides are in ${STATES[to]}, so CGST and SGST apply unless this is an SEZ supply`, amount: tax });
  }
  if ((d.cgst ?? 0) !== (d.sgst ?? 0) && !near(d.cgst ?? 0, d.sgst ?? 0, 0.05))
    out.push({ code: "cgst_sgst", level: "problem", field: "sgst", message: `CGST ${m(d.cgst ?? 0)} and SGST ${m(d.sgst ?? 0)} should be equal` });

  const noted = new Set<number>();
  d.lines.forEach((line, i) => {
    if (line.taxRate == null || noted.has(line.taxRate)) return;
    noted.add(line.taxRate);
    const note = rateNote(line.taxRate, d.date);
    if (note) out.push({ code: "rate", level: "caution", field: `lines.${i}.taxRate`, message: note });
  });

  const gstTax = round((d.cgst ?? 0) + (d.sgst ?? 0) + (d.igst ?? 0));
  if (d.lines.length && d.lines.every((l) => l.taxRate != null && l.amount != null) && !d.reverseCharge) {
    const expected = d.lines.reduce((sum, l) => sum + (l.amount! * l.taxRate!) / 100, 0);
    const inclusive = d.lines.reduce((sum, l) => sum + l.amount! - l.amount! / (1 + l.taxRate! / 100), 0);
    const slack = Math.max(1, d.lines.length * 0.5);
    // Freight taxed with the goods legitimately raises tax above the line total.
    if (!near(expected, gstTax, slack) && !near(inclusive, gstTax, slack) && !(d.otherCharges && gstTax > expected) && near(d.lines.reduce((s, l) => s + l.amount!, 0), d.taxable ?? NaN, slack))
      out.push({ code: "tax_math", level: "problem", field: d.igst ? "igst" : "cgst", message: `The rates give ${m(expected)} tax, not ${m(gstTax)}`, amount: Math.abs(round(gstTax - expected)) });
  }
  if (d.reverseCharge && gstTax > 0) out.push({ code: "reverse_charge", level: "problem", field: "reverseCharge", message: "Reverse charge, yet tax is charged. Pay it to the government, not the supplier", amount: gstTax });
  if (d.irn && !/^[0-9a-f]{64}$/i.test(d.irn.replace(/\s/g, ""))) out.push({ code: "irn", level: "caution", field: "irn", message: "An IRN has 64 characters, 0-9 and a-f" });

  if (d.date && tax > 0 && d.type === "invoice" && /^\d{4}-\d\d-\d\d$/.test(d.date)) {
    const fyEnd = +d.date.slice(0, 4) + (+d.date.slice(5, 7) >= 4 ? 1 : 0);
    const last = `${fyEnd}-11-30`;
    if (today > last) out.push({ code: "itc_time", level: "problem", field: "date", message: `Tax credit had to be claimed by ${day(last)}`, amount: tax });
    else if (addDays(today, 45) > last) out.push({ code: "itc_time", level: "caution", field: "date", message: `Claim the tax credit by ${day(last)}`, amount: tax });
  }
  return out;
}

function dates(doc: Doc, today: string): Issue[] {
  const d = doc.data, out: Issue[] = [];
  if (!d.date || !/^\d{4}-\d\d-\d\d$/.test(d.date)) return out;
  if (d.date > today) out.push({ code: "future", level: "caution", field: "date", message: "Dated in the future" });
  if (d.dueDate && d.dueDate < d.date) out.push({ code: "due", level: "caution", field: "dueDate", message: "Due before it was issued" });
  if (doc.status === "paid" || d.type !== "invoice") return out;
  if (d.udyam) {
    const last = addDays(d.date, 45);
    if (addDays(today, 10) >= last) out.push({ code: "msme", level: today > last ? "problem" : "caution", field: "udyam", message: `MSME supplier. ${today > last ? "Payment was due" : "Pay"} by ${day(last)}, or sooner if agreed`, amount: d.total ?? undefined });
  }
  if (isIndian(d) && taxOf(d) > 0 && !d.reverseCharge) {
    const last = addDays(d.date, 180);
    if (addDays(today, 30) >= last) out.push({ code: "unpaid_180", level: today > last ? "problem" : "caution", field: "date", message: `Unpaid past ${day(last)} means giving back the tax credit`, amount: taxOf(d) });
  }
  return out;
}

function qrCheck(d: DocData, qr: QrData): Issue[] {
  const out: Issue[] = [];
  const add = (field: string, message: string, amount?: number) => out.push({ code: "qr", level: "problem", field, message, amount });
  if (qr.total != null && d.total != null && !near(qr.total, d.total)) add("total", `The e-invoice QR says ${money(qr.total)}`, Math.abs(round(qr.total - d.total)));
  if (qr.number && d.number && qr.number.toLowerCase() !== d.number.toLowerCase()) add("number", `The e-invoice QR says ${qr.number}`);
  if (qr.sellerGstin && d.supplier.gstin && qr.sellerGstin !== cleanGstin(d.supplier.gstin)) add("supplier.gstin", `The e-invoice QR says ${qr.sellerGstin}`);
  if (qr.buyerGstin && d.buyer.gstin && qr.buyerGstin !== "URP" && qr.buyerGstin !== cleanGstin(d.buyer.gstin)) add("buyer.gstin", `The e-invoice QR says ${qr.buyerGstin}`);
  if (qr.date && d.date && qr.date !== d.date) add("date", `The e-invoice QR says ${day(qr.date)}`);
  return out;
}

const earlier = (a: Doc, b: Doc) => a.createdAt < b.createdAt || (a.createdAt === b.createdAt && a.id < b.id);

export function duplicateOf(doc: Doc, docs: Doc[]): { doc: Doc; certain: boolean } | null {
  const d = doc.data;
  if (d.type !== "invoice") return null;
  let maybe: Doc | null = null;
  for (const other of docs) {
    const o = other.data;
    if (other.id === doc.id || o.type !== "invoice" || !earlier(other, doc) || !sameSupplier(d, o)) continue;
    const key = sameNumberKey(d.number);
    if (key && key === sameNumberKey(o.number) && (d.total == null || o.total == null || near(d.total, o.total) || d.date === o.date)) return { doc: other, certain: true };
    if (d.total && d.total === o.total && d.taxable === o.taxable && d.date && o.date && Math.abs(Date.parse(d.date) - Date.parse(o.date)) <= 7 * 864e5) maybe ??= other;
  }
  return maybe && { doc: maybe, certain: false };
}

function history(doc: Doc, docs: Doc[]): Issue[] {
  const d = doc.data, out: Issue[] = [];
  const dup = duplicateOf(doc, docs);
  if (dup)
    out.push({ code: "duplicate", level: dup.certain ? "problem" : "caution", field: "number", message: dup.certain ? `Same bill as ${dup.doc.data.number}, dated ${day(dup.doc.data.date)}` : `Same amount as ${dup.doc.data.number}, a few days apart`, amount: d.total ?? undefined, ref: dup.doc.id });
  if (d.bankAccount) {
    const digits = (s: string) => s.replace(/\W/g, "");
    const before = docs
      .filter((o) => o.id !== doc.id && isBill(o.data) && o.data.bankAccount && sameSupplier(d, o.data) && ((o.data.date ?? "") < (d.date ?? "") || (o.data.date === d.date && earlier(o, doc))))
      .sort((a, b) => (a.data.date ?? "").localeCompare(b.data.date ?? ""));
    const last = before.at(-1);
    if (last && !before.some((o) => digits(o.data.bankAccount!) === digits(d.bankAccount!)))
      out.push({ code: "bank_changed", level: "problem", field: "bankAccount", message: `Bank account differs from ${last.data.number ?? "the last bill"}. Call the supplier before paying`, amount: d.total ?? undefined, ref: last.id });
  }
  return out;
}

const words = (s: string | null) => new Set((s ?? "").toLowerCase().match(/[a-z]+|\d+(?:\.\d+)?/g) ?? []);
function similarity(a: LineData, b: LineData): number {
  const x = words(a.description), y = words(b.description);
  const shared = [...x].filter((w) => y.has(w)).length;
  const text = shared / Math.max(1, Math.min(x.size, y.size)) * 0.6 + shared / Math.max(1, new Set([...x, ...y]).size) * 0.4;
  const hsn = a.hsn && b.hsn && a.hsn.slice(0, 4) === b.hsn.slice(0, 4) ? 0.15 : 0;
  return text + hsn + (a.rate != null && a.rate === b.rate ? 0.1 : 0);
}

/** Pairs each line with its best counterpart, strongest pairs first, each used once. */
export function pairLines(a: LineData[], b: LineData[]): (number | null)[] {
  const pairs = a.flatMap((x, i) => b.map((y, j) => ({ i, j, s: similarity(x, y) }))).filter((p) => p.s >= 0.45).sort((p, q) => q.s - p.s);
  const result: (number | null)[] = a.map(() => null);
  const used = new Set<number>();
  for (const { i, j } of pairs) if (result[i] == null && !used.has(j)) { result[i] = j; used.add(j); }
  return result;
}

const orderKey = (d: DocData) => sameNumberKey(d.type === "purchase_order" ? d.number ?? d.poNumber : d.poNumber);

export function orderFor(doc: Doc, docs: Doc[]): Doc | null {
  const key = orderKey(doc.data);
  return key ? docs.find((o) => o.data.type === "purchase_order" && orderKey(o.data) === key) ?? null : null;
}

function orders(doc: Doc, docs: Doc[]): Issue[] {
  const d = doc.data, out: Issue[] = [];
  if (d.type !== "invoice") return out;
  const order = orderFor(doc, docs);
  if (!order) {
    const theirs = docs.some((o) => o.data.type === "purchase_order" && sameSupplier(o.data, d));
    if (theirs) out.push({ code: "no_order", level: "caution", field: "poNumber", message: d.poNumber ? "You have no order with this number" : "Quotes no order, though you order from this supplier" });
    return out;
  }
  if (duplicateOf(doc, docs)?.certain) return out;
  const po = order.data;
  if (po.supplier.name && d.supplier.name && !sameSupplier(po, d)) out.push({ code: "order_supplier", level: "problem", field: "supplier.name", message: `The order was placed with ${po.supplier.name}`, amount: d.total ?? undefined, ref: order.id });

  const siblings = docs.filter((o) => o.id !== doc.id && o.data.type === "invoice" && earlier(o, doc) && orderFor(o, docs)?.id === order.id && !duplicateOf(o, docs)?.certain);
  const notes = docs.filter((o) => o.data.type === "delivery_note" && orderFor(o, docs)?.id === order.id);
  const pairs = pairLines(d.lines, po.lines);
  const quantityIn = (list: Doc[], line: LineData) => list.reduce((sum, o) => { const j = pairLines([line], o.data.lines)[0]; return sum + (j == null ? 0 : o.data.lines[j]!.quantity ?? 0); }, 0);

  d.lines.forEach((line, i) => {
    const j = pairs[i];
    const field = (name: string) => `lines.${i}.${name}`;
    if (j == null) {
      out.push({ code: "not_ordered", level: "problem", field: field("description"), message: `Not on order ${po.number}`, amount: line.amount ?? undefined, ref: order.id });
      return;
    }
    const ordered = po.lines[j!]!;
    const before = quantityIn(siblings, line);
    const received = notes.length ? quantityIn(notes, line) : Infinity;
    // Units that should not be billed at all are counted once, under quantity.
    const payable = Math.max(0, Math.min(line.quantity ?? 1, (ordered.quantity ?? Infinity) - before, received - before));
    if (line.rate != null && ordered.rate != null && line.rate > ordered.rate + 0.005)
      out.push({ code: "over_rate", level: "problem", field: field("rate"), message: `Billed at ${money(line.rate, d.currency)}, ordered at ${money(ordered.rate, d.currency)}`, amount: round((line.rate - ordered.rate) * payable), ref: order.id });
    if (line.quantity == null) return;
    if (ordered.quantity != null && line.quantity + before > ordered.quantity + 1e-6)
      out.push({ code: "over_quantity", level: "problem", field: field("quantity"), message: before ? `Billed ${count(line.quantity)}, but ${count(before)} of ${count(ordered.quantity)} ordered were already billed` : `Billed ${count(line.quantity)}, ordered ${count(ordered.quantity)}`, amount: round((line.quantity + before - ordered.quantity) * (line.rate ?? 0)), ref: order.id });
    if (line.quantity + before > received + 1e-6)
      out.push({ code: "not_received", level: "problem", field: field("quantity"), message: `Billed ${count(line.quantity + before)}, received ${count(received)}`, amount: round((line.quantity + before - received) * (line.rate ?? 0)), ref: notes[0]!.id });
  });
  return out;
}

function filed(doc: Doc, returns: Gstr2b[], own: string | null, docs: Doc[]): Issue[] {
  const d = doc.data;
  const gstin = d.supplier.gstin && cleanGstin(d.supplier.gstin);
  if (d.type !== "invoice" || !gstin || !d.number || !d.date || !taxOf(d) || gstin === own || duplicateOf(doc, docs)?.certain) return [];
  const key = sameNumberKey(d.number);
  const hit = returns.flatMap((r) => r.rows).find((r) => r.gstin === gstin && sameNumberKey(r.number) === key);
  if (hit) {
    const tax = round(hit.igst + hit.cgst + hit.sgst + hit.cess);
    const out: Issue[] = [];
    if (!near(tax, taxOf(d))) out.push({ code: "2b_differs", level: "problem", field: "taxable", message: `Supplier filed ${money(tax)} tax on ${money(hit.taxable)}`, amount: Math.max(0, round(taxOf(d) - tax)) });
    if (hit.itc === false) out.push({ code: "2b_blocked", level: "problem", field: "number", message: "GSTR-2B marks this credit as not available", amount: tax });
    return out;
  }
  const covering = returns.filter((r) => r.period >= d.date!.slice(0, 7));
  return covering.length ? [{ code: "2b_missing", level: "problem", field: "number", message: "Not in GSTR-2B. The supplier has not filed it", amount: taxOf(d) }] : [];
}

/** Short names for the kinds of finding, used in analysis and search. */
export const REASONS: Record<string, string> = {
  duplicate: "Billed twice", bank_changed: "Bank account changed", over_rate: "Charged above the ordered rate", over_quantity: "Billed more than ordered", not_received: "Billed more than received", not_ordered: "Never ordered", order_supplier: "Wrong supplier for the order",
  total_math: "Total does not add up", line_math: "Line does not multiply", lines_sum: "Lines do not add up", words: "Words and figures differ", tax_math: "Tax does not follow the rate", tax_type: "Wrong type of GST", gstin: "Invalid GSTIN", not_ours: "Billed to another GSTIN", cgst_sgst: "CGST and SGST differ",
  reverse_charge: "Tax charged under reverse charge", itc_time: "Credit deadline passed", unpaid_180: "Unpaid past 180 days", msme: "MSME payment overdue", qr: "Differs from the e-invoice QR", "2b_missing": "Not in GSTR-2B", "2b_differs": "Differs from GSTR-2B", "2b_blocked": "Credit not available in GSTR-2B",
};

const ORDER: Record<Level, number> = { problem: 0, missing: 1, caution: 2 };

export function checkDocument(doc: Doc, context: Context): Issue[] {
  const d = doc.data;
  const today = context.today ?? todayInIndia();
  const own = context.ownGstin ? cleanGstin(context.ownGstin) : inferOwnGstin(context.docs);
  const unread: Issue[] = (doc.ungrounded ?? []).map((field) => ({ code: "unread", level: "caution", field, message: "Could not find this on the page. Check it" }));
  if (d.type === "other") return [];
  if (!isBill(d)) return unread;
  const indian = isIndian(d);
  const issues = [
    ...missing(d, indian),
    ...arithmetic(d),
    ...(indian ? gst(d, own, today) : []),
    ...dates(doc, today),
    ...(doc.qr ? qrCheck(d, doc.qr) : []),
    ...history(doc, context.docs),
    ...orders(doc, context.docs),
    ...(context.gstr2b?.length ? filed(doc, context.gstr2b, own, context.docs) : []),
    ...unread,
  ];
  return issues.sort((a, b) => ORDER[a.level] - ORDER[b.level] || (b.amount ?? 0) - (a.amount ?? 0));
}

/** Overcharges on separate fields add up. Doubts about the whole bill or its tax overlap, so only the largest counts. */
const OVERCHARGE = ["over_rate", "over_quantity", "not_received", "not_ordered", "line_math", "total_math"];
export function atStake(doc: Doc, issues: Issue[]): number {
  const overcharges = new Map<string, number>();
  let largest = 0;
  for (const { level, code, field, amount = 0 } of issues) {
    if (level !== "problem") continue;
    if (OVERCHARGE.includes(code)) overcharges.set(field, Math.max(overcharges.get(field) ?? 0, amount));
    else largest = Math.max(largest, amount);
  }
  return round(Math.min(doc.data.total ?? Infinity, Math.max(largest, [...overcharges.values()].reduce((a, b) => a + b, 0))));
}

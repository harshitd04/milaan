import { taxOf } from "../checks";
import type { Entry } from "@/components/data";

const COLUMNS: [string, (e: Entry) => unknown][] = [
  ["Supplier", ({ doc }) => doc.data.supplier.name], ["Supplier GSTIN", ({ doc }) => doc.data.supplier.gstin], ["Type", ({ doc }) => doc.data.type], ["Number", ({ doc }) => doc.data.number],
  ["Date", ({ doc }) => doc.data.date], ["Due", ({ doc }) => doc.data.dueDate], ["Order", ({ doc }) => doc.data.poNumber], ["Place of supply", ({ doc }) => doc.data.placeOfSupply],
  ["Currency", ({ doc }) => doc.data.currency], ["Taxable", ({ doc }) => doc.data.taxable], ["CGST", ({ doc }) => doc.data.cgst], ["SGST", ({ doc }) => doc.data.sgst], ["IGST", ({ doc }) => doc.data.igst], ["Cess", ({ doc }) => doc.data.cess],
  ["Total tax", ({ doc }) => taxOf(doc.data)], ["Total", ({ doc }) => doc.data.total], ["Status", ({ doc }) => doc.status], ["At stake", (e) => e.stake || null], ["Findings", (e) => e.issues.map((i) => i.message).join("; ")],
];

/** Text starting with = + - @ would run as a formula in Excel, and this text comes from strangers' invoices. */
const cell = (value: unknown) => {
  if (value == null) return "";
  if (typeof value === "number") return String(value);
  const text = String(value).replace(/^[=+\-@\t\r]/, "'$&");
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};

export const billsCsv = (entries: Entry[]) => `\ufeff${[COLUMNS.map(([name]) => name), ...entries.map((e) => COLUMNS.map(([, get]) => get(e)))].map((row) => row.map(cell).join(",")).join("\r\n")}`;

export function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  Object.assign(document.createElement("a"), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

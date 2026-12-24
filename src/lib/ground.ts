import type { DocData } from "./schema";

/**
 * Grounding: finds each extracted value in the document's own text. A value that cannot be found was
 * misread or invented, which is how hallucinations get caught without asking another model.
 */

/** A run of text with its box as fractions of the page. Boxes are absent when only plain text is known. */
export type Run = { t: string; x: number; y: number; w: number; h: number };
export type PageText = { page: number; runs: Run[] };
export type Spot = { page: number; x: number; y: number; w: number; h: number };

const MONTHS = "january february march april may june july august september october november december".split(" ");
const squash = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

function dateForms(iso: string): string[] {
  const [y, m, d] = iso.split("-") as [string, string, string];
  const month = MONTHS[+m - 1];
  if (!month || !d) return [];
  const forms = new Set<string>();
  for (const dd of [d, String(+d)])
    for (const yy of [y, y.slice(2)]) {
      for (const mm of [m, String(+m)]) for (const parts of [[dd, mm, yy], [mm, dd, yy], [yy, mm, dd]]) forms.add(parts.join(""));
      for (const mon of [month, month.slice(0, 3), month.slice(0, 4)])
        for (const ord of ["", "st", "nd", "rd", "th"]) { forms.add(dd + ord + mon + yy); forms.add(mon + dd + ord + yy); }
    }
  return [...forms].sort((a, b) => b.length - a.length);
}

/** Rough advance width of text in a proportional font. Only the width of a whole run is known. */
const advance = (text: string) => {
  let sum = 0;
  for (const c of text) sum += /[il.,:;'|!()\[\]\/ ]/.test(c) ? 0.5 : /[mwMW]/.test(c) ? 1.5 : /[A-Z&%@]/.test(c) ? 1.25 : /[ftrj1-]/.test(c) ? 0.75 : 1;
  return sum;
};
const part = (page: number, run: Run, from: number, to: number): Spot => {
  const unit = run.w / advance(run.t);
  return { page, y: run.y, h: run.h, x: run.x + unit * advance(run.t.slice(0, from)), w: unit * advance(run.t.slice(from, to)) };
};

function join(spots: Spot[]): Spot {
  const line = spots.filter((s) => Math.abs(s.y - spots[0]!.y) < 0.012);
  const x = Math.min(...line.map((s) => s.x)), y = Math.min(...line.map((s) => s.y));
  return { page: line[0]!.page, x, y, w: Math.max(...line.map((s) => s.x + s.w)) - x, h: Math.max(...line.map((s) => s.y + s.h)) - y };
}

function findText(pages: PageText[], needles: string[]): Spot[] {
  const found: Spot[] = [];
  for (const { page, runs } of pages) {
    let hay = "";
    const at: [number, number][] = [];
    runs.forEach((run, r) => {
      for (let i = 0; i < run.t.length; i++) for (const ch of squash(run.t[i]!)) { hay += ch; at.push([r, i]); }
    });
    for (const needle of needles) {
      if (!needle) continue;
      for (let i = hay.indexOf(needle); i >= 0; i = hay.indexOf(needle, i + 1)) {
        const spans = new Map<number, [number, number]>();
        for (const [r, c] of at.slice(i, i + needle.length)) {
          const span = spans.get(r);
          if (span) span[1] = c + 1;
          else spans.set(r, [c, c + 1]);
        }
        found.push(join([...spans].map(([r, [a, b]]) => part(page, runs[r]!, a, b))));
      }
      if (found.length) break;
    }
  }
  return found;
}

function findNumber(pages: PageText[], value: number): Spot[] {
  const found: Spot[] = [];
  const target = Math.abs(value);
  for (const { page, runs } of pages)
    for (const run of runs)
      for (const m of run.t.matchAll(/\d[\d,]*(?:\.\d+)?|\.\d+/g))
        if (Math.abs(parseFloat(m[0].replaceAll(",", "")) - target) < 0.005) found.push(part(page, run, m.index, m.index + m[0].length));
  return found;
}

export function locate(data: DocData, path: string, value: unknown, pages: PageText[]): Spot | null {
  const own = data.pages.length ? pages.filter((p) => data.pages.includes(p.page)) : pages;
  const scope = own.length ? own : pages;
  if (value == null || value === "") return null;

  const field = path.split(".").pop()!;
  let spots: Spot[];
  if (typeof value === "number") spots = findNumber(scope, value);
  else if (field === "date" || field === "dueDate") spots = findText(scope, dateForms(String(value)));
  else spots = findText(scope, [squash(String(value))]);
  if (!spots.length) return null;

  if (path.startsWith("lines.") && field !== "description") {
    // Quantities and rates repeat all over an invoice, so take the match on the same row as the description.
    const line = data.lines[+path.split(".")[1]!];
    const row = line?.description ? locate(data, `${path.split(".").slice(0, 2).join(".")}.description`, line.description, pages) : null;
    if (row) {
      const gap = (s: Spot) => (s.page === row.page ? Math.abs(s.y - row.y) : 9);
      return spots.reduce((best, s) => (gap(s) < gap(best) ? s : best));
    }
  }
  return ["total", "bankAccount"].includes(field) ? spots.at(-1)! : spots[0]!;
}

/** Fields that must be printed on the page. Sums such as tax across several rates are left out on purpose. */
const MUST_APPEAR = ["number", "date", "dueDate", "poNumber", "supplier.gstin", "buyer.gstin", "supplier.name", "irn", "bankAccount", "ifsc", "total"];

export function ungrounded(data: DocData, pages: PageText[]): string[] {
  if (!pages.some((p) => p.runs.length)) return [];
  const read = (path: string) => path.split(".").reduce<any>((node, key) => node?.[key], data);
  const paths = [...MUST_APPEAR, ...data.lines.flatMap((_, i) => ["quantity", "rate", "amount"].map((f) => `lines.${i}.${f}`))];
  return paths.filter((path) => {
    const value = read(path);
    return value != null && value !== "" && value !== 0 && !locate(data, path, value, pages);
  });
}

/** Lays runs out as reading-order text for the model, keeping columns apart. */
export function pageToText({ runs }: PageText): string {
  const rows: Run[][] = [];
  for (const run of [...runs].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const row = rows.at(-1);
    if (row && Math.abs(row[0]!.y + row[0]!.h / 2 - (run.y + run.h / 2)) < Math.max(0.004, Math.min(row[0]!.h, run.h) * 0.5)) row.push(run);
    else rows.push([run]);
  }
  return rows
    .map((row) => {
      row.sort((a, b) => a.x - b.x);
      return row.reduce((line, run, i) => {
        const prev = row[i - 1];
        const gap = prev ? run.x - (prev.x + prev.w) : 0;
        return line + (!prev ? "" : gap > 0.015 ? " | " : gap > 0.002 ? " " : "") + run.t;
      }, "");
    })
    .join("\n");
}

/** DeepSeek OCR returns blocks tagged with 0-1000 coordinates; tables come as HTML inside one block. */
export function ocrToRuns(raw: string): Run[] {
  const runs: Run[] = [];
  const decode = (s: string) => s.replace(/<br\s*\/?>/g, " ").replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").trim();
  const blocks = raw.matchAll(/<｜box｜>\[\[(\d+),(\d+),(\d+),(\d+)\]\]<｜\/box｜>([\s\S]*?)(?=<｜ref｜>|$)/g);
  for (const m of blocks) {
    const [x, y, x2, y2] = m.slice(1, 5).map((n) => +n / 1000) as [number, number, number, number];
    const body = m[5]!;
    const trs = [...body.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map((r) => [...r[1]!.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/g)].map((c) => decode(c[1]!)));
    const rows = trs.length ? trs : decode(body).split(/\n+/).filter(Boolean).map((t) => [t]);
    const h = (y2 - y) / Math.max(rows.length, 1);
    rows.forEach((cells, r) => {
      const w = (x2 - x) / cells.length;
      cells.forEach((t, c) => t && runs.push({ t, x: x + c * w, y: y + r * h, w: w * 0.96, h }));
    });
  }
  return runs;
}

import { useSyncExternalStore } from "react";
import type { QrData } from "../checks";
import { pageToText, ungrounded, type PageText, type Run } from "../ground";
import { parseGstr2bJson, parseGstr2bRows } from "../gstr2b";
import { MAX_PAGES, readPdfText } from "../pdf-text";
import { parseEinvoiceQr } from "../qr";
import type { DocData } from "../schema";
import { db, type StoredFile } from "./db";
import { openPdf, renderPage } from "./pdf";
import { api, currentProvider, RequestError } from "./settings";

/** Turns dropped files into checked documents. Parsing happens here in the browser; only text or page images are sent out. */

export type Job = { id: string; file: File; state: "waiting" | "reading" | "failed"; error?: string; needsKey?: boolean; canRetry?: boolean; addedAt: number };

let jobs: Job[] = [];
const listeners = new Set<() => void>();
const set = (next: Job[]) => { jobs = next; listeners.forEach((l) => l()); };
const patch = (id: string, change: Partial<Job>) => set(jobs.map((j) => (j.id === id ? { ...j, ...change } : j)));
const NONE: Job[] = [];
export const useJobs = () => useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => jobs, () => NONE);

const PARALLEL = 3;
let running = 0;

export function addFiles(files: Iterable<File>) {
  set([...jobs, ...[...files].map((file, i) => ({ id: crypto.randomUUID(), file, state: "waiting" as const, addedAt: Date.now() + i }))]);
  pump();
}
export const dropJob = (id: string) => set(jobs.filter((j) => j.id !== id));
export function retry(id?: string) {
  set(jobs.map((j) => (j.state === "failed" && j.canRetry && (!id || j.id === id) ? { ...j, state: "waiting", error: undefined, needsKey: false } : j)));
  pump();
}

function pump() {
  while (running < PARALLEL) {
    const next = jobs.find((j) => j.state === "waiting");
    if (!next) return;
    running++;
    patch(next.id, { state: "reading" });
    ingest(next.file, next.addedAt)
      .then(() => dropJob(next.id))
      .catch((error) => {
        if (!(error instanceof RequestError) && !(error instanceof Unreadable)) console.error(error);
        patch(next.id, { state: "failed", error: error instanceof RequestError || error instanceof Unreadable ? error.message : "Could not read this file", canRetry: !(error instanceof Unreadable), needsKey: error instanceof RequestError && error.status === 401 });
      })
      .finally(() => { running--; pump(); });
  }
}

class Unreadable extends Error {}

async function sha256(blob: Blob) {
  const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function ingest(file: File, addedAt: number) {
  const id = await sha256(file);
  if ((await db.docs.where("fileId").equals(id).count()) || (await db.returns.get(id))) throw new Unreadable("Already added");
  const name = file.name.toLowerCase();

  if (name.endsWith(".json")) {
    let json: unknown;
    try { json = JSON.parse(await file.text()); } catch { throw new Unreadable("Not a valid JSON file"); }
    const parsed = parseGstr2bJson(json);
    if (!parsed) throw new Unreadable("Not a GSTR-2B file");
    await db.returns.put({ ...parsed, id, name: file.name, createdAt: Date.now() });
    return;
  }
  if (/\.(xlsx|csv)$/.test(name)) {
    const sheets = name.endsWith(".csv") ? [parseCsv(await file.text())] : await readWorkbook(file);
    const filed = sheets.map(parseGstr2bRows).find(Boolean);
    if (filed) { await db.returns.put({ ...filed, id, name: file.name, createdAt: Date.now() }); return; }
    const rows = sheets.find((s) => s.length)?.map((r) => r.map((c) => (c instanceof Date ? c.toISOString().slice(0, 10) : String(c ?? "")))) ?? [];
    if (!rows.length) throw new Unreadable("This sheet is empty");
    if (rows.length > 2000) throw new Unreadable("This sheet has more than 2,000 rows");
    const h = 1 / rows.length;
    const runs: Run[] = rows.flatMap((cells, r) => cells.flatMap((t, c) => (t.trim() ? [{ t, x: c / cells.length, y: r * h, w: 0.9 / cells.length, h }] : [])));
    await finish({ id, name: file.name, kind: "sheet", blob: file, rows, texts: [{ page: 1, runs }] }, [], addedAt);
    return;
  }
  if (name.endsWith(".pdf") || file.type === "application/pdf") return ingestPdf(id, file, addedAt);
  if (file.type.startsWith("image/")) return ingestImage(id, file, addedAt);
  throw new Unreadable("Add a PDF, image, Excel, CSV or GSTR-2B file");
}

async function ingestPdf(id: string, file: File, addedAt: number) {
  const pdf = await openPdf(file).catch((error) => { throw new Unreadable(error?.name === "PasswordException" ? "This PDF has a password" : "This PDF is damaged"); });
  try {
    if (pdf.numPages > MAX_PAGES) throw new Unreadable(`${pdf.numPages} pages. Split it into files of ${MAX_PAGES} or fewer`);
    const texts = await readPdfText(pdf);
    const images = new Map<number, Blob>();
    const qrs = new Map<number, QrData>();
    for (const { page, runs } of texts) {
      const scanned = !runs.length;
      if (!scanned && page > 12) continue;
      const canvas = await renderPage(pdf, page, scanned ? 1900 : 1700);
      const qr = await findQr(canvas);
      if (qr) qrs.set(page, qr);
      if (scanned) images.set(page, await toJpeg(canvas));
    }
    await finish({ id, name: file.name, kind: "pdf", blob: file, texts }, [...images], addedAt, qrs);
  } finally {
    void pdf.loadingTask.destroy();
  }
}

async function ingestImage(id: string, file: File, addedAt: number) {
  const bitmap = await createImageBitmap(file).catch(() => { throw new Unreadable("This browser cannot open this image. Save it as JPEG"); });
  const canvas = draw(bitmap, 2200);
  const qr = await findQr(canvas);
  await finish({ id, name: file.name, kind: "image", blob: file, texts: [{ page: 1, runs: [] }] }, [[1, await toJpeg(canvas)]], addedAt, qr ? new Map([[1, qr]]) : undefined);
}

function draw(source: ImageBitmap | HTMLCanvasElement, maxSide: number) {
  const scale = Math.min(1, maxSide / Math.max(source.width, source.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(source.width * scale);
  canvas.height = Math.round(source.height * scale);
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}
const toJpeg = (canvas: HTMLCanvasElement, quality = 0.85) => new Promise<Blob>((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error("Encoding failed"))), "image/jpeg", quality));
const toDataUrl = (blob: Blob) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result as string); r.onerror = () => no(r.error); r.readAsDataURL(blob); });

let zxing: Promise<typeof import("zxing-wasm/reader")> | null = null;
async function findQr(canvas: HTMLCanvasElement): Promise<QrData | null> {
  try {
    const reader = await (zxing ??= import("zxing-wasm/reader").then((m) => { m.prepareZXingModule({ overrides: { locateFile: (path: string) => (path.endsWith(".wasm") ? "/vendor/zxing_reader.wasm" : path) } }); return m; }));
    const image = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
    for (const code of await reader.readBarcodes(image, { formats: ["QRCode"], tryHarder: true, maxNumberOfSymbols: 4 })) {
      const qr = parseEinvoiceQr(code.text);
      if (qr) return qr;
    }
  } catch (error) {
    console.warn("QR reading is unavailable", error);
  }
  return null;
}

/** Vercel rejects bodies over 4.5 MB, so page images sent straight to a vision model share this budget. */
const IMAGE_BUDGET = 3_000_000;

async function finish(file: StoredFile, images: [number, Blob][], addedAt: number, qrs?: Map<number, QrData>) {
  let cost = 0;
  let texts = file.texts;
  const pictures = new Map<number, string>();
  if (images.length) {
    const provider = await currentProvider();
    if (!provider) throw new RequestError("Add an API key in Settings", 401);
    if (provider === "deepseek") {
      const read = new Map<number, Run[]>();
      const queue = [...images];
      await Promise.all(Array.from({ length: 4 }, async () => {
        for (let next = queue.shift(); next; next = queue.shift()) {
          const result = await (await api("/api/ocr", { method: "POST", headers: { "Content-Type": "image/jpeg" }, body: next[1] })).json();
          read.set(next[0], result.runs);
          cost += result.cost;
        }
      }));
      texts = texts.map((p) => (read.has(p.page) ? { page: p.page, runs: read.get(p.page)! } : p));
      if (!texts.some((p) => p.runs.length)) throw new Unreadable("No text found in this image");
    } else {
      const total = images.reduce((sum, [, b]) => sum + b.size, 0);
      for (const [page, blob] of images) {
        const share = total > IMAGE_BUDGET ? draw(await createImageBitmap(blob), Math.max(900, 2200 * Math.sqrt(IMAGE_BUDGET / total))) : null;
        pictures.set(page, await toDataUrl(share ? await toJpeg(share, 0.7) : blob));
      }
      if ([...pictures.values()].reduce((s, p) => s + p.length, 0) > 4_300_000) throw new Unreadable("Too many scanned pages at once. Split the file, or use a DeepSeek key");
    }
  }
  const pages = texts.map((p) => ({ page: p.page, ...(p.runs.length ? { text: pageToText(p) } : {}), ...(pictures.has(p.page) ? { image: pictures.get(p.page) } : {}) }));
  const result = await (await api("/api/extract", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ pages }) })).json();
  if (!result.documents.length) throw new Unreadable("No invoice, order or delivery note found");
  await store({ ...file, texts }, result.documents, cost + result.cost, qrs, addedAt);
}

async function store(file: StoredFile, documents: DocData[], cost: number, qrs: Map<number, QrData> | undefined, createdAt: number) {
  await db.transaction("rw", db.files, db.docs, async () => {
    await db.files.put(file);
    await db.docs.bulkPut(documents.map((data, i) => {
      const onPages = qrs && [...qrs].filter(([page]) => documents.length === 1 || data.pages.includes(page)).map(([, qr]) => qr);
      return { id: `${file.id.slice(0, 10)}${i}`, fileId: file.id, createdAt: createdAt + i / 1000, data, status: "open" as const, cost: cost / documents.length, edited: [], ungrounded: ungrounded(data, file.texts), qr: onPages?.[0] ?? null };
    }));
  });
}

/** Sample books were read once by the live pipeline and shipped, so they open without a key. */
export async function loadSamples() {
  const books: { file: string; documents: DocData[]; texts?: PageText[] }[] = await (await fetch("/samples/books.json")).json();
  const start = Date.now() - books.length * 10;
  const ready = await Promise.all(books.map(async (book, i) => {
    const response = await fetch(`/samples/${book.file}`);
    const blob = await response.blob();
    const id = await sha256(blob);
    const kind = book.file.endsWith(".pdf") ? ("pdf" as const) : ("image" as const);
    let texts = book.texts ?? [];
    const qrs = new Map<number, QrData>();
    if (kind === "pdf") {
      const pdf = await openPdf(blob);
      texts = await readPdfText(pdf);
      const qr = await findQr(await renderPage(pdf, 1, 1700));
      if (qr) qrs.set(1, qr);
      void pdf.loadingTask.destroy();
    }
    return () => store({ id, name: book.file, kind, blob, texts }, book.documents, 0, qrs, start + i * 10);
  }));
  const blob = await (await fetch("/samples/gstr2b-112026.json")).blob();
  const filed = { ...parseGstr2bJson(JSON.parse(await blob.text()))!, id: await sha256(blob), name: "gstr2b-112026.json", createdAt: Date.now() };
  // One transaction, so the books appear together and checked against each other.
  await db.transaction("rw", db.files, db.docs, db.returns, async () => {
    for (const save of ready) await save();
    await db.returns.put(filed);
  });
}

async function readWorkbook(file: File): Promise<unknown[][][]> {
  const { default: readExcel } = await import("read-excel-file/browser");
  try {
    return (await readExcel(file)).map((sheet: { data: unknown[][] }) => sheet.data);
  } catch {
    throw new Unreadable("This Excel file is damaged");
  }
}

function parseCsv(text: string): string[][] {
  const rows: string[][] = [[]];
  for (const m of text.replace(/^\ufeff/, "").matchAll(/(?:"((?:[^"]|"")*)"|([^,\r\n]*))(,|\r?\n|$)/g)) {
    rows.at(-1)!.push(m[1]?.replaceAll('""', '"') ?? m[2] ?? "");
    if (m[3] !== ",") { if (m.index + m[0].length >= text.length || !m[3]) break; rows.push([]); }
  }
  return rows.filter((r) => r.some((c) => c.trim()));
}

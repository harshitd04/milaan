import { getDocumentProxy } from "unpdf";
import { pageToText, ungrounded, type PageText } from "../ground";
import { readPdfText } from "../pdf-text";
import type { DocData } from "../schema";
import { ApiError, extract, ocr, type Access, type PageInput } from "./llm";

export type ReadResult = { document: DocData; notFoundOnPage: string[] };

/** Whole pipeline for callers without a browser: text layer first, OCR only when the PDF is a scan. */
export async function readFile(access: Access, bytes: Uint8Array, name: string): Promise<{ documents: ReadResult[]; cost: number }> {
  const head = new TextDecoder("latin1").decode(bytes.slice(0, 12));
  const mime = head.startsWith("%PDF") ? "application/pdf" : head.startsWith("\x89PNG") ? "image/png" : head.startsWith("\xff\xd8") ? "image/jpeg" : head.startsWith("RIFF") && head.endsWith("WEBP") ? "image/webp" : null;
  if (!mime) throw new ApiError(415, "Send a PDF, PNG, JPEG or WebP file");
  let texts: PageText[] = [], cost = 0;
  if (mime === "application/pdf") {
    try {
      // Copied because pdf.js takes ownership of the memory it is given.
      texts = await readPdfText(await getDocumentProxy(new Uint8Array(bytes)));
    } catch {
      throw new ApiError(422, "This PDF is damaged or password protected");
    }
  }
  const scanned = !texts.length || texts.some((p) => !p.runs.length);
  let pages: PageInput[];
  if (scanned && access.provider === "deepseek") {
    const result = await ocr(access, new Blob([new Uint8Array(bytes)], { type: mime }), name);
    cost += result.cost;
    texts = result.pages.map((runs, i) => ({ page: i + 1, runs }));
  }
  if (texts.some((p) => p.runs.length)) pages = texts.map((p) => ({ page: p.page, text: pageToText(p) }));
  else if (mime !== "application/pdf") pages = [{ page: 1, image: `data:${mime};base64,${Buffer.from(bytes).toString("base64")}` }];
  else throw new ApiError(422, "This PDF is a scan. Send its pages as images, or use a DeepSeek key");
  const result = await extract(access, pages);
  return { cost: cost + result.cost, documents: result.documents.map((document) => ({ document, notFoundOnPage: ungrounded(document, texts) })) };
}

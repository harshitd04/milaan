import type { PageText, Run } from "./ground";

type TextItem = { str: string; width: number; height: number; transform: number[] };
type PdfDocument = { numPages: number; getPage(n: number): Promise<any> };

export const MAX_PAGES = 100;
/** Fewer characters than this means the page is a scan with at most a stamp or footer as text. */
const MIN_CHARS = 40;

/** Reads the text layer with positions as fractions of the page. Works with pdf.js in the browser and on the server. */
export async function readPdfText(pdf: PdfDocument): Promise<PageText[]> {
  const pages: PageText[] = [];
  for (let n = 1; n <= Math.min(pdf.numPages, MAX_PAGES); n++) {
    const page = await pdf.getPage(n);
    const view = page.getViewport({ scale: 1 });
    const [a, b, c, d, e, f] = view.transform as [number, number, number, number, number, number];
    const { items } = (await page.getTextContent()) as { items: TextItem[] };
    const runs: Run[] = [];
    for (const item of items) {
      if (!item.str?.trim()) continue;
      const [tx, ty] = [item.transform[4]!, item.transform[5]!];
      const x = a * tx + c * ty + e, base = b * tx + d * ty + f;
      const h = item.height || Math.hypot(item.transform[2]!, item.transform[3]!);
      runs.push({ t: item.str, x: x / view.width, y: (base - h * 0.9) / view.height, w: item.width / view.width, h: (h * 1.15) / view.height });
    }
    const usable = runs.reduce((sum, r) => sum + r.t.length, 0) >= MIN_CHARS;
    pages.push({ page: n, runs: usable ? runs : [] });
  }
  return pages;
}

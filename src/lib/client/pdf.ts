import type { PDFDocumentProxy } from "pdfjs-dist";

let library: Promise<typeof import("pdfjs-dist")> | null = null;
const load = () => (library ??= import("pdfjs-dist").then((pdfjs) => {
  pdfjs.GlobalWorkerOptions.workerSrc = "/vendor/pdf.worker.min.mjs";
  return pdfjs;
}));

export async function openPdf(blob: Blob): Promise<PDFDocumentProxy> {
  const pdfjs = await load();
  return pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()), cMapUrl: "/vendor/cmaps/", cMapPacked: true, standardFontDataUrl: "/vendor/standard_fonts/", wasmUrl: "/vendor/wasm/" }).promise;
}

export async function renderPage(pdf: PDFDocumentProxy, number: number, width: number, canvas = document.createElement("canvas")) {
  const page = await pdf.getPage(number);
  const viewport = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width });
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  await page.render({ canvas, viewport }).promise;
  return canvas;
}

// Copies the binary assets pdf.js and zxing need at runtime into public/, so the app never loads code from a CDN.
import { cpSync, mkdirSync, existsSync } from "node:fs";

const files = [
  ["node_modules/pdfjs-dist/build/pdf.worker.min.mjs", "public/vendor/pdf.worker.min.mjs"],
  ["node_modules/pdfjs-dist/cmaps", "public/vendor/cmaps"],
  ["node_modules/pdfjs-dist/standard_fonts", "public/vendor/standard_fonts"],
  ["node_modules/pdfjs-dist/wasm", "public/vendor/wasm"],
  ["node_modules/zxing-wasm/dist/reader/zxing_reader.wasm", "public/vendor/zxing_reader.wasm"],
];
mkdirSync("public/vendor", { recursive: true });
for (const [from, to] of files) if (existsSync(from)) cpSync(from, to, { recursive: true });

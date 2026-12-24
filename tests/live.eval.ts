import { readFileSync, writeFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { getPath } from "@/lib/schema";
import { PROVIDERS, PROVIDER_IDS } from "@/lib/providers";
import { ocr } from "@/lib/server/llm";
import { readFile } from "@/lib/server/read-file";

try { process.loadEnvFile(".env"); } catch {}

const SELLER = { nandi: "29ZZNFN0002B1Z", deccan: "36ZZDFD0003C1Z", balaji: "29ZZBPB0004D1Z" };
const cases: Record<string, Record<string, unknown>> = {
  "nandi-0412.pdf": { type: "invoice", number: "NPP/26-27/0412", date: "2026-11-18", poNumber: "KH-PO-118", total: 65254, taxable: 55300, cgst: 4977, sgst: 4977, igst: null, bankAccount: "0412201000771", "lines.0.quantity": 200, "lines.1.rate": 4.2, "lines.1.hsn": "4817", reverseCharge: false, "lines.length": 2, seller: SELLER.nandi },
  "nandi-0412-resent.pdf": { type: "invoice", number: "NPP-26-27-412", date: "2026-11-25", total: 65254, "lines.length": 2, seller: SELLER.nandi },
  "deccan-881.pdf": { type: "invoice", number: "DPC/881", date: "2026-11-28", dueDate: "2026-12-28", poNumber: "KH-PO-121", igst: 1403.7, roundOff: 0.3, total: 19494, "lines.0.taxRate": 5, "lines.0.quantity": 500, seller: SELLER.deccan },
  "deccan-894.pdf": { type: "invoice", number: "DPC/894", date: "2026-12-11", cgst: 260, sgst: 260, total: 10920, poNumber: null, bankAccount: "917020099887766", seller: SELLER.deccan },
  "lumen-cloud.pdf": { type: "invoice", number: "LC-2026-11-7731", date: "2026-11-30", currency: "USD", total: 182.8, "supplier.gstin": null, "supplier.country": "Singapore" },
  "balaji-2093.jpg": { type: "invoice", number: "2093", date: "2026-12-05", taxable: 8460, total: 10082.8, "buyer.gstin": null, "lines.length": 3, "lines.0.hsn": null, "lines.2.amount": 450, seller: SELLER.balaji },
  "po-121.pdf": { type: "purchase_order", number: "KH-PO-121", "lines.0.rate": 26, total: 18181.2, seller: SELLER.deccan },
  "deccan-challan.pdf": { type: "delivery_note", number: "DC-2207", poNumber: "KH-PO-121", "lines.0.quantity": 440, total: null },
};

for (const provider of PROVIDER_IDS) {
  const key = process.env[PROVIDERS[provider].env];
  describe.skipIf(!key).concurrent(provider, () => {
    test.each(Object.entries(cases))("%s", async (file, want) => {
      const { documents, cost } = await readFile({ provider, key: key! }, readFileSync(`public/samples/${file}`), file);
      expect(documents).toHaveLength(1);
      const { document, notFoundOnPage } = documents[0]!;
      const got = Object.fromEntries(Object.keys(want).map((path) => [path, path === "seller" ? document.supplier.gstin?.slice(0, 14) : getPath(document, path)]));
      console.log(provider, file, `$${cost.toFixed(6)}`, notFoundOnPage);
      expect(got).toEqual(want);
      expect(notFoundOnPage).toEqual([]);
    });
  });
}

// Run with UPDATE_SAMPLES=1 to rebuild the sample books that open without a key.
test.skipIf(!process.env.UPDATE_SAMPLES)("write books.json", async () => {
  const access = { provider: "deepseek" as const, key: process.env.DEEPSEEK_API_KEY! };
  const books = await Promise.all(["po-118.pdf", "nandi-0412.pdf", "po-121.pdf", "deccan-challan.pdf", "deccan-881.pdf", "nandi-0412-resent.pdf", "balaji-2093.jpg", "deccan-894.pdf", "lumen-cloud.pdf"].map(async (file) => {
    const bytes = readFileSync(`public/samples/${file}`);
    const { documents } = await readFile(access, bytes, file);
    const texts = file.endsWith(".jpg") ? (await ocr(access, new Blob([bytes], { type: "image/jpeg" }), file)).pages.map((runs, i) => ({ page: i + 1, runs })) : undefined;
    return { file, documents: documents.map((d) => d.document), ...(texts ? { texts } : {}) };
  }));
  writeFileSync("public/samples/books.json", JSON.stringify(books));
});

test.skipIf(!process.env.DEEPSEEK_API_KEY)("one PDF with two typed invoices and a scan", async () => {
  const { documents } = await readFile({ provider: "deepseek", key: process.env.DEEPSEEK_API_KEY! }, readFileSync("tests/fixtures/batch.pdf"), "batch.pdf");
  expect(documents.map(({ document: d }) => [d.number, d.total, d.pages])).toEqual([["DPC/894", 10920, [1]], ["LC-2026-11-7731", 182.8, [2]], ["2093", 10082.8, [3]]]);
});

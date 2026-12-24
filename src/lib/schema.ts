import { z } from "zod";

/** The one definition of a document. The model's output schema, the API contract and the UI all derive from it. */

const text = z.string().nullable();
const num = z.number().nullable();

export const DOC_TYPES = ["invoice", "credit_note", "purchase_order", "delivery_note", "other"] as const;

const Party = z.object({
  name: text,
  address: text,
  gstin: text.describe("Indian GSTIN exactly as printed, even if it looks wrong. Null for a foreign tax number"),
  country: text.describe("English country name if printed or evident from the address"),
});

const Line = z.object({
  description: text,
  hsn: text,
  quantity: num,
  unit: text,
  rate: num.describe("Price per unit"),
  discount: num.describe("Discount in money, not percent"),
  taxRate: num.describe("Total GST or VAT percent; add CGST% and SGST% together"),
  amount: num.describe("Printed line amount before tax"),
});

export const DocumentSchema = z.object({
  type: z.enum(DOC_TYPES).describe("delivery_note includes delivery challans and goods receipts; other means not a business document of these kinds"),
  pages: z.array(z.number().int()).describe("Page numbers this document occupies"),
  number: text.describe("The document's own number"),
  date: text.describe("YYYY-MM-DD"),
  dueDate: text.describe("YYYY-MM-DD, only if a due date is printed"),
  poNumber: text.describe("Purchase order number it refers to; for a purchase order, its own number"),
  currency: text.describe("ISO 4217"),
  supplier: Party.describe("The seller; on a purchase order, the vendor being ordered from"),
  buyer: Party.describe("The customer; on a purchase order, whoever issued it"),
  placeOfSupply: text,
  reverseCharge: z.boolean().nullable(),
  irn: text,
  udyam: text.describe("Supplier's Udyam (MSME) registration number"),
  bankAccount: text.describe("Account number only"),
  ifsc: text.describe("IFSC code only"),
  lines: z.array(Line),
  taxable: num.describe("Total before tax"),
  cgst: num.describe("Sum across all rates"),
  sgst: num.describe("SGST or UTGST, sum across all rates"),
  igst: num.describe("Sum across all rates; also foreign VAT or sales tax"),
  cess: num,
  otherCharges: num.describe("Freight, packing, TCS and similar charges not already in the total before tax"),
  roundOff: num.describe("Negative if it reduces the total"),
  total: num.describe("Grand total payable"),
  amountInWords: text,
});

export const ExtractionSchema = z.object({ documents: z.array(DocumentSchema) });

export type DocData = z.infer<typeof DocumentSchema>;
export type LineData = z.infer<typeof Line>;
export type DocType = (typeof DOC_TYPES)[number];

const { $schema: _omit, ...jsonSchema } = z.toJSONSchema(ExtractionSchema, {
  // Strict modes reject the safe-integer bounds zod adds to .int().
  override: ({ jsonSchema: s }) => {
    delete s.minimum;
    delete s.maximum;
  },
});
export const extractionJsonSchema = jsonSchema;

const party = { name: null, address: null, gstin: null, country: null };
export const emptyDoc = (over: Partial<DocData> = {}): DocData => ({
  type: "invoice", pages: [1], number: null, date: null, dueDate: null, poNumber: null, currency: "INR",
  supplier: { ...party }, buyer: { ...party }, placeOfSupply: null, reverseCharge: null, irn: null, udyam: null,
  bankAccount: null, ifsc: null, lines: [], taxable: null, cgst: null, sgst: null, igst: null, cess: null,
  otherCharges: null, roundOff: null, total: null, amountInWords: null, ...over,
});

/** Reads and writes values by dotted path, e.g. "lines.0.rate". */
export function getPath(data: DocData, path: string): unknown {
  return path.split(".").reduce<unknown>((node, key) => (node as Record<string, unknown> | undefined)?.[key], data);
}

export function setPath(data: DocData, path: string, value: unknown): DocData {
  const copy = structuredClone(data);
  const keys = path.split(".");
  const last = keys.pop()!;
  const parent = keys.reduce<Record<string, unknown>>((node, key) => node[key] as Record<string, unknown>, copy as unknown as Record<string, unknown>);
  parent[last] = value;
  return copy;
}

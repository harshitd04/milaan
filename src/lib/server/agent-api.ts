import { z } from "zod";
import { DocumentSchema } from "../schema";
import { checkDocument, type Doc } from "../checks";
import { parseGstr2bJson } from "../gstr2b";
import { ApiError } from "./llm";

/** Shared by the REST endpoints and the MCP server. */

const loose = DocumentSchema.partial().extend({ supplier: DocumentSchema.shape.supplier.partial().optional(), buyer: DocumentSchema.shape.buyer.partial().optional(), lines: z.array(DocumentSchema.shape.lines.element.partial()).optional() });

export const CheckInput = z.object({
  document: loose.describe("The invoice to check, as returned by extract. Absent fields count as not printed"),
  others: z.array(loose).default([]).describe("Earlier invoices, purchase orders and delivery notes, oldest first. Enables duplicate, bank-change and order matching"),
  gstr2b: z.any().optional().describe("GSTR-2B JSON as downloaded from the GST portal"),
  ownGstin: z.string().optional().describe("The buyer's own GSTIN"),
  today: z.string().optional().describe("YYYY-MM-DD, defaults to today in India"),
});

export async function check(input: z.input<typeof CheckInput>) {
  const { emptyDoc } = await import("../schema");
  const args = CheckInput.parse(input);
  const fill = (d: z.infer<typeof loose>, id: string, createdAt: number): Doc => {
    const base = emptyDoc();
    const nulls = { description: null, hsn: null, quantity: null, unit: null, rate: null, discount: null, taxRate: null, amount: null };
    return { id, createdAt, data: { ...base, ...d, supplier: { ...base.supplier, ...d.supplier }, buyer: { ...base.buyer, ...d.buyer }, lines: (d.lines ?? []).map((l) => ({ ...nulls, ...l })) } };
  };
  const docs = args.others.map((d, i) => fill(d, `others[${i}]`, i));
  const doc = fill(args.document, "document", docs.length);
  const filed = args.gstr2b ? parseGstr2bJson(args.gstr2b) : null;
  if (args.gstr2b && !filed) throw new ApiError(400, "gstr2b is not a GSTR-2B JSON file from the GST portal");
  const issues = checkDocument(doc, { docs: [...docs, doc], gstr2b: filed ? [filed] : [], ownGstin: args.ownGstin, today: args.today });
  return { ok: !issues.some((i) => i.level !== "caution"), issues };
}

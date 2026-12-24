import { describe, expect, test } from "vitest";
import { atStake, checkDocument, inferOwnGstin, pairLines, sameNumberKey, type Doc } from "@/lib/checks";
import { emptyDoc, type DocData, type LineData } from "@/lib/schema";
import { gstinCheckDigit, gstinProblem, stateCode } from "@/lib/gstin";
import { wordsToNumber } from "@/lib/format";
import { parseGstr2bJson, parseGstr2bRows } from "@/lib/gstr2b";
import { parseEinvoiceQr } from "@/lib/qr";

const g = (base: string) => base + gstinCheckDigit(base);
const KA = g("29ZZNFN0002B1Z"), TG = g("36ZZDFD0003C1Z"), US = g("29ZZKCK0001A1Z");
const line = (over: Partial<LineData> = {}): LineData => ({ description: "A4 copier paper", hsn: "4802", quantity: 10, unit: "Ream", rate: 100, discount: null, taxRate: 18, amount: 1000, ...over });
const party = (name: string, gstin: string | null) => ({ name, gstin, address: null, country: "India" });
const good = (over: Partial<DocData> = {}) => emptyDoc({ number: "A/1", date: "2026-11-10", supplier: party("Nandi", KA), buyer: party("Kaveri", US), placeOfSupply: "Karnataka", lines: [line()], taxable: 1000, cgst: 90, sgst: 90, total: 1180, ...over });
let clock = 0;
const doc = (data: DocData, over: Partial<Doc> = {}): Doc => ({ id: `d${++clock}`, createdAt: clock, data, ...over });
const run = (d: Doc, others: Doc[] = [], extra = {}) => checkDocument(d, { docs: [...others, d], ownGstin: US, today: "2026-12-24", ...extra });
const codes = (d: Doc, others?: Doc[], extra?: object) => run(d, others, extra).map((i) => i.code);

test("a correct invoice raises nothing", () => expect(run(doc(good()))).toEqual([]));

describe("GSTIN", () => {
  test("published example passes and one wrong character fails", () => {
    expect(gstinProblem("27AAPFU0939F1ZV")).toBeNull();
    expect(gstinProblem("27AAPFU0939F1ZW")).toMatch(/check digit/);
    expect(gstinProblem("27AAPFU0939F1Z")).toMatch(/14 characters/);
  });
  test.each([["Karnataka (29)", "29"], ["29-Karnataka", "29"], ["36", "36"], ["Bengaluru 560001, Karnataka", "29"], ["Orissa", "21"], ["Plot 22, Peenya", "22"], [null, null]])("state of %s", (t, c) => expect(stateCode(t)).toBe(c));
});

describe("amount in words", () => {
  test.each<[string, number | null]>([
    ["Sixty Five Thousand Two Hundred Fifty Four Rupees Only", 65254], ["INR One Lakh Twenty-Three Thousand Only", 123000], ["Two Crore Five Lakh", 20500000],
    ["Rupees Ten and Fifty Paise Only", 10.5], ["One Hundred Rupees and Paise Five Only", 100.05], ["Rupees Zorp Only", null], ["One Hundred and Five Only", 105],
  ])("%s", (t, n) => expect(wordsToNumber(t)).toBe(n));
});

describe("arithmetic", () => {
  test("wrong total, with the overcharge", () => expect(run(doc(good({ total: 1280 })))).toMatchObject([{ code: "total_math", amount: 100 }]));
  test("wrong line", () => expect(codes(doc(good({ lines: [line({ amount: 1100 })], taxable: 1100, cgst: 99, sgst: 99, total: 1298 })))).toEqual(["line_math"]));
  test("lines not adding up", () => expect(codes(doc(good({ lines: [line(), line()] })))).toContain("lines_sum"));
  test("words against figures", () => expect(codes(doc(good({ amountInWords: "One Thousand Eight Hundred Eleven Only" })))).toEqual(["words"]));
  test.each([[{ roundOff: -0.4, taxable: 1000.4, lines: [line({ amount: 1000.4, rate: 100.04 })] }], [{ otherCharges: 50, total: 1230 }], [{ lines: [line({ discount: 10, amount: 900 })], taxable: 900, cgst: 81, sgst: 81, total: 1062 }]])("legitimate variations pass %#", (over) => expect(codes(doc(good(over)))).toEqual([]));
  test("unknown amounts are not treated as zero", () => expect(codes(doc(good({ lines: [line({ amount: null })] })))).toEqual([]));
});

describe("GST", () => {
  test("CGST and SGST across states", () => expect(run(doc(good({ supplier: party("Deccan", TG) })))).toMatchObject([{ code: "tax_type", level: "problem", amount: 180 }]));
  test("IGST within a state allows for SEZ", () => expect(run(doc(good({ cgst: null, sgst: null, igst: 180 })))).toMatchObject([{ code: "tax_type", level: "caution" }]));
  test("tax that does not follow from the rate", () => expect(codes(doc(good({ cgst: 140, sgst: 140, total: 1280 })))).toEqual(["tax_math"]));
  test("retired 12% rate, only after it ended", () => {
    const at12 = { lines: [line({ taxRate: 12 })], cgst: 60, sgst: 60, total: 1120 };
    expect(codes(doc(good(at12)))).toEqual(["rate"]);
    expect(codes(doc(good({ ...at12, date: "2025-09-21" })))).not.toContain("rate");
  });
  test("someone else's GSTIN", () => expect(codes(doc(good({ buyer: party("X", g("29ZZXCX0009A1Z")) })))).toEqual(["not_ours"]));
  test("credit deadline of 30 November after the year ends", () => {
    expect(codes(doc(good({ date: "2025-06-01" }), { status: "paid" }))).toEqual(["itc_time"]);
    expect(run(doc(good({ date: "2026-03-31" }), { status: "paid" }), [], { today: "2026-11-01" })).toMatchObject([{ code: "itc_time", level: "caution" }]);
  });
  test("reverse charge with tax", () => expect(codes(doc(good({ reverseCharge: true })))).toContain("reverse_charge"));
  test("foreign invoices skip GST rules", () => expect(codes(doc(good({ supplier: { ...party("Lumen", null), country: "Singapore" }, currency: "USD", cgst: null, sgst: null, total: 1000, buyer: party("K", null), lines: [line({ hsn: null, taxRate: null })] })))).toEqual([]));
});

test("missing fields are listed for input", () => expect(run(doc(good({ buyer: party("Kaveri", null), lines: [line({ hsn: null })], number: null }))).map((i) => i.field)).toEqual(["number", "buyer.gstin", "lines.0.hsn"]));

describe("history", () => {
  test("the same number written differently", () => {
    expect(sameNumberKey("NPP/26-27/0412")).toBe(sameNumberKey("NPP-26-27-412"));
    const first = doc(good({ number: "NPP/0412" }));
    expect(run(doc(good({ number: "NPP-412" })), [first])).toMatchObject([{ code: "duplicate", level: "problem", ref: first.id, amount: 1180 }]);
  });
  test("a monthly bill of equal value is not a duplicate, a near one is a caution", () => {
    const first = doc(good());
    expect(codes(doc(good({ number: "A/2", date: "2026-12-10" })), [first])).toEqual([]);
    expect(run(doc(good({ number: "A/3", date: "2026-11-12" })), [first])).toMatchObject([{ code: "duplicate", level: "caution" }]);
  });
  test("changed bank account", () => {
    const first = doc(good({ bankAccount: "111122223333" }));
    expect(codes(doc(good({ number: "A/2", date: "2026-12-01", bankAccount: "999988887777" })), [first])).toEqual(["bank_changed"]);
    expect(codes(doc(good({ number: "A/3", date: "2026-12-02", bankAccount: "1111 2222 3333" })), [first])).toEqual([]);
  });
});

describe("orders and deliveries", () => {
  const po = (lines: LineData[]) => doc(emptyDoc({ type: "purchase_order", number: "PO-7", supplier: party("Nandi", KA), lines }));
  const challan = (q: number) => doc(emptyDoc({ type: "delivery_note", number: "C1", poNumber: "PO-7", lines: [line({ quantity: q, rate: null, amount: null })] }));
  const bill = (over: Partial<DocData> = {}) => good({ poNumber: "PO/7", ...over });
  test("a clean three-way match", () => expect(codes(doc(bill()), [po([line()]), challan(10)])).toEqual([]));
  test("price above the order", () => expect(run(doc(bill()), [po([line({ rate: 90 })])])).toMatchObject([{ code: "over_rate", amount: 100 }]));
  test("billed for more than arrived", () => expect(run(doc(bill()), [po([line()]), challan(8)])).toMatchObject([{ code: "not_received", amount: 200, message: "Billed 10, received 8" }]));
  test("a short delivery at a raised price is counted once", () => {
    const d = doc(bill()), others = [po([line({ rate: 90 })]), challan(8)];
    const issues = run(d, others);
    expect(issues.map((i) => i.amount)).toEqual([200, 80]);
    expect(atStake(d, issues)).toBe(280);
  });
  test("two part bills passing the order together", () => {
    const first = doc(bill());
    expect(run(doc(bill({ number: "A/2", date: "2026-12-10" })), [po([line({ quantity: 15 })]), first])).toMatchObject([{ code: "over_quantity", amount: 500, message: "Billed 10, but 10 of 15 ordered were already billed" }]);
  });
  test("a line nobody ordered", () => expect(codes(doc(bill({ lines: [line({ description: "Office chair", hsn: "9401", rate: 1000, quantity: 1 })] })), [po([line()])])).toEqual(["not_ordered"]));
  test("similar lines pair by size", () => expect(pairLines([line({ description: "Box 18x12", rate: 1 }), line({ description: "Box 24x12", rate: 2 })], [line({ description: "Box 24x12", rate: 2 }), line({ description: "Box 18x12", rate: 1 })])).toEqual([1, 0]));
});

describe("GSTR-2B", () => {
  const json = (inv: object) => ({ data: { gstin: US, rtnprd: "112026", docdata: { b2b: [{ ctin: KA, trdnm: "Nandi", inv: [{ inum: "A/1", dt: "10-11-2026", val: 1180, itcavl: "Y", ...inv }] }] } } });
  const flat = parseGstr2bJson(json({ txval: 1000, igst: 0, cgst: 90, sgst: 90 }))!;
  test("both published JSON layouts read the same", () => expect(parseGstr2bJson(json({ items: [{ txval: 600, camt: 54, samt: 54 }, { txval: 400, camt: 36, samt: 36 }] }))).toEqual(flat));
  test("matched, different, absent, not yet due", () => {
    expect(codes(doc(good()), [], { gstr2b: [flat] })).toEqual([]);
    expect(codes(doc(good({ lines: [line({ quantity: 20, amount: 2000 })], taxable: 2000, cgst: 180, sgst: 180, total: 2360 })), [], { gstr2b: [flat] })).toEqual(["2b_differs"]);
    expect(codes(doc(good({ number: "A/9" })), [], { gstr2b: [flat] })).toEqual(["2b_missing"]);
    expect(codes(doc(good({ number: "A/9", date: "2026-12-05" })), [], { gstr2b: [flat] })).toEqual([]);
  });
  test("Excel with merged headers and one row per rate", () => {
    const sheet = [["Goods and Services Tax - GSTR-2B"], ["GSTIN of supplier", "Trade/Legal name", "Invoice Details", null, null, null, "Place of supply", "Rate(%)", "Taxable Value (₹)", "Tax Amount"], [null, null, "Invoice number", "Invoice type", "Invoice Date", "Invoice Value(₹)", null, null, null, "Integrated Tax(₹)", "Central Tax(₹)", "State/UT Tax(₹)", "Cess(₹)"],
      [KA, "Nandi", "A/1", "Regular", "10/11/2026", 1180, "Karnataka", 18, 600, 0, 54, 54, 0], [KA, "Nandi", "A/1", "Regular", "10/11/2026", 1180, "Karnataka", 18, 400, 0, 36, 36, 0]];
    expect(parseGstr2bRows(sheet)).toMatchObject({ period: "2026-11", rows: [{ number: "A/1", taxable: 1000, cgst: 90, date: "2026-11-10" }] });
    expect(parseGstr2bRows([["Name", "Qty"], ["x", 1]])).toBeNull();
  });
});

test("e-invoice QR is decoded and compared", () => {
  const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const qr = parseEinvoiceQr(`${enc({})}.${enc({ data: JSON.stringify({ SellerGstin: KA, BuyerGstin: US, DocNo: "A/1", DocDt: "10/11/2026", TotInvVal: 1100 }) })}.sig`)!;
  expect(qr).toMatchObject({ date: "2026-11-10", total: 1100 });
  expect(run(doc(good(), { qr }))).toMatchObject([{ code: "qr", field: "total", amount: 80 }]);
  expect(parseEinvoiceQr("https://upi.example/pay")).toBeNull();
});

test("own GSTIN is inferred from the bills, stake is capped at the bill", () => {
  const docs = [doc(good()), doc(good({ number: "A/2" }))];
  expect(inferOwnGstin(docs)).toBe(US);
  expect(atStake(docs[0]!, [{ code: "x", level: "problem", field: "total", message: "", amount: 9e9 }])).toBe(1180);
});

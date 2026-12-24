// Regenerates public/samples. Every company, GSTIN and account here is invented. Needs Chrome or Edge; run: node scripts/make-samples.mjs
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import QRCode from "qrcode";
import { gstinCheckDigit } from "../src/lib/gstin.ts";

const out = resolve("public/samples");
mkdirSync(out, { recursive: true });
const chrome = [process.env.CHROME, "C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "/usr/bin/google-chrome", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find((p) => p && existsSync(p));
if (!chrome) throw new Error("Set CHROME to a Chrome or Edge executable.");

const gstin = (base) => base + gstinCheckDigit(base);
const us = { name: "Kaveri Homeware Pvt Ltd", address: "14 Lavelle Road, Bengaluru 560001, Karnataka", gstin: gstin("29ZZKCK0001A1Z") };
const nandi = { name: "Nandi Paper Products", address: "Plot 22, Peenya Industrial Area, Bengaluru 560058, Karnataka", gstin: gstin("29ZZNFN0002B1Z") };
const deccan = { name: "Deccan Packaging Co", address: "8-2-120 Balanagar, Hyderabad 500037, Telangana", gstin: gstin("36ZZDFD0003C1Z") };
const balaji = { name: "Shree Balaji Hardware", address: "41 Chickpet Main Road, Bengaluru 560053", gstin: gstin("29ZZBPB0004D1Z") };

const inr = (n) => n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const css = `*{box-sizing:border-box;margin:0}body{font:13px/1.45 Arial,sans-serif;color:#111;padding:44px}table{border-collapse:collapse;width:100%}td,th{padding:7px 8px;text-align:left;vertical-align:top}.n{text-align:right}h1{font-size:22px}`;

const rows = (lines, tax) => lines.map((l, i) => `<tr><td>${i + 1}</td><td>${l.d}</td><td>${l.h}</td><td class=n>${l.q}</td><td>${l.u}</td><td class=n>${inr(l.r)}</td>${tax ? `<td class=n>${l.t}%</td>` : ""}<td class=n>${inr(l.q * l.r)}</td></tr>`).join("");

const boxed = (o) => `<style>${css}table.b td,table.b th{border:1px solid #333}h1{text-align:center;font-size:17px;margin-bottom:10px}.r{display:grid;grid-template-columns:1fr 1fr;border:1px solid #333;border-bottom:0}.r>div{padding:10px}.r>div+div{border-left:1px solid #333}.t{margin-left:auto;width:320px}</style>
<h1>${o.title}</h1><div class=r><div><b style="font-size:16px">${o.from.name}</b><br>${o.from.address}<br>GSTIN: ${o.from.gstin}</div><div>${o.meta.map(([k, v]) => `${k}: <b>${v}</b>`).join("<br>")}${o.qr ? `<br><img src="${o.qr}" width=190 style="margin-top:6px">` : ""}</div></div>
<div class=r><div><b>${o.toLabel ?? "Bill to"}</b><br>${us.name}<br>${us.address}<br>GSTIN: ${us.gstin}</div><div>${(o.right ?? []).join("<br>")}</div></div>
<table class=b><tr><th>#<th>Description<th>HSN<th class=n>Qty<th>Unit<th class=n>Rate<th class=n>GST<th class=n>Amount</tr>${rows(o.lines, true)}</table>
<table class="t">${o.totals.map(([k, v]) => `<tr><td>${k}</td><td class=n>${v}</td></tr>`).join("")}</table>
<p>${o.words ? `Amount in words: ${o.words}` : ""}</p><br><p>${o.bank ?? ""}</p><br><p class=n>For ${o.from.name}<br><br>Authorised signatory</p>`;

const modern = (o) => `<style>${css}body{font-family:Georgia,serif}.h{background:#0b5d4b;color:#fff;margin:-44px -44px 28px;padding:34px 44px;display:flex;justify-content:space-between}th{border-bottom:2px solid #0b5d4b}td{border-bottom:1px solid #ddd}.c{display:grid;grid-template-columns:1fr 1fr;gap:30px;margin-bottom:24px}.t{width:300px;margin:18px 0 18px auto}</style>
<div class=h><div><h1>${o.from.name}</h1>${o.from.address}<br>GSTIN ${o.from.gstin}</div><div class=n><h1>${o.title}</h1>${o.meta.map(([k, v]) => `${k} ${v}`).join("<br>")}</div></div>
<div class=c><div><b>Billed to</b><br>${us.name}<br>${us.address}<br>GSTIN ${us.gstin}</div><div>${(o.right ?? []).join("<br>")}</div></div>
<table><tr><th>#<th>Item<th>HSN<th class=n>Qty<th>Unit<th class=n>Rate<th class=n>GST<th class=n>Amount</tr>${rows(o.lines, true)}</table>
<table class=t>${o.totals.map(([k, v]) => `<tr><td>${k}</td><td class=n>${v}</td></tr>`).join("")}</table><p>${o.words ? `Rupees in words: ${o.words}` : ""}</p><br><p>${o.bank ?? ""}</p>`;

const a4 = { d: "A4 copier paper 75 GSM, 500 sheets", h: "4802", q: 200, u: "Ream", r: 245, t: 18 };
const env = { d: "Kraft envelopes 10 x 12 in", h: "4817", q: 1500, u: "Nos", r: 4.2, t: 18 };
const irn = createHash("sha256").update("milaan sample").digest("hex");
const qrData = { SellerGstin: nandi.gstin, BuyerGstin: us.gstin, DocNo: "NPP/26-27/0412", DocTyp: "INV", DocDt: "18/11/2026", TotInvVal: 65254, ItemCnt: 2, MainHsnCode: "4802", Irn: irn, IrnDt: "2026-11-18 11:42:00" };
const qr = await QRCode.toDataURL(`${b64({ alg: "RS256", typ: "JWT" })}.${b64({ data: JSON.stringify(qrData), iss: "NIC" })}.${"A".repeat(342)}`, { width: 760, margin: 2, errorCorrectionLevel: "L" });
const nandiBank = "Bank: Canara Bank, A/c 0412201000771, IFSC CNRB0000412";
const nandiTotals = [["Taxable value", inr(55300)], ["CGST 9%", inr(4977)], ["SGST 9%", inr(4977)], ["<b>Total INR</b>", `<b>${inr(65254)}</b>`]];
const nandiWords = "Sixty Five Thousand Two Hundred Fifty Four Rupees Only";

const box = (q, r) => ({ d: "Corrugated box 5 ply 18x12x12", h: "4819", q, u: "Nos", r, t: 5 });
const tape = (q) => ({ d: "BOPP tape 48 mm x 65 m", h: "3919", q, u: "Roll", r: 32, t: 18 });

const docs = {
  "nandi-0412.pdf": boxed({ title: "TAX INVOICE", from: nandi, qr, meta: [["Invoice No", "NPP/26-27/0412"], ["Date", "18-Nov-2026"], ["PO No", "KH-PO-118"]], right: ["Place of supply: Karnataka (29)", "Reverse charge: No", `IRN: <span style="font-size:9px">${irn}</span>`], lines: [a4, env], totals: nandiTotals, words: nandiWords, bank: nandiBank }),
  "nandi-0412-resent.pdf": modern({ title: "INVOICE", from: nandi, meta: [["No.", "NPP-26-27-412"], ["Dated", "25/11/2026"]], right: ["Place of supply: Karnataka", "PO KH-PO-118"], lines: [a4, env], totals: nandiTotals, words: nandiWords, bank: nandiBank }),
  "deccan-881.pdf": modern({ title: "TAX INVOICE", from: deccan, meta: [["Invoice", "DPC/881"], ["Date", "28/11/2026"], ["Due", "28/12/2026"]], right: ["Place of supply: 29-Karnataka", "Order ref: KH-PO-121", "Reverse charge: No"], lines: [box(500, 28.5), tape(120)], totals: [["Taxable", inr(18090)], ["IGST 5%", inr(712.5)], ["IGST 18%", inr(691.2)], ["Round off", "0.30"], ["Total", inr(19494)]], words: "Nineteen Thousand Four Hundred Ninety Four Only", bank: "Pay to: HDFC Bank, A/c 50200011223344, IFSC HDFC0000521" }),
  "deccan-894.pdf": modern({ title: "TAX INVOICE", from: deccan, meta: [["Invoice", "DPC/894"], ["Date", "11/12/2026"]], right: ["Place of supply: 29-Karnataka", "Reverse charge: No"], lines: [box(400, 26)], totals: [["Taxable", inr(10400)], ["CGST 2.5%", inr(260)], ["SGST 2.5%", inr(260)], ["Total", inr(10920)]], words: "Ten Thousand Nine Hundred Twenty Only", bank: "Pay to: Axis Bank, A/c 917020099887766, IFSC UTIB0003310" }),
  "lumen-cloud.pdf": `<style>${css}body{font-family:Verdana,sans-serif;font-size:12px}th{border-bottom:1px solid #000}</style><h1>Lumen Cloud Pte. Ltd.</h1><p>71 Ayer Rajah Crescent, Singapore 139951<br>GST Reg No. 209900001Z</p><br><h1>Invoice LC-2026-11-7731</h1><p>Issued November 30, 2026<br>Due December 30, 2026</p><br><p><b>Customer</b><br>${us.name}<br>${us.address}, India</p><br><table><tr><th>Service<th class=n>Hours<th class=n>Rate<th class=n>USD</tr><tr><td>Virtual machine, standard-4<td class=n>720<td class=n>0.19<td class=n>136.80</tr><tr><td>Object storage, 2 TB<td class=n>1<td class=n>46.00<td class=n>46.00</tr></table><br><p class=n>Subtotal 182.80<br>Tax 0.00<br><b>Amount due USD 182.80</b></p>`,
  "po-118.pdf": boxed({ title: "PURCHASE ORDER", from: us, toLabel: "Deliver to", meta: [["PO No", "KH-PO-118"], ["Date", "10-Nov-2026"]], right: [`Supplier: <b>${nandi.name}</b>`, `GSTIN: ${nandi.gstin}`], lines: [a4, env], totals: [["Taxable", inr(55300)], ["GST", inr(9954)], ["Order total", inr(65254)]] }),
  "po-121.pdf": boxed({ title: "PURCHASE ORDER", from: us, toLabel: "Deliver to", meta: [["PO No", "KH-PO-121"], ["Date", "24-Nov-2026"]], right: [`Supplier: <b>${deccan.name}</b>`, `GSTIN: ${deccan.gstin}`], lines: [box(500, 26), tape(120)], totals: [["Taxable", inr(16840)], ["GST", inr(1341.2)], ["Order total", inr(18181.2)]] }),
  "deccan-challan.pdf": `<style>${css}td,th{border:1px solid #888}</style><h1>DELIVERY CHALLAN</h1><p>${deccan.name}, ${deccan.address}<br>GSTIN ${deccan.gstin}</p><br><p>Challan No DC-2207, Date 28/11/2026<br>Against order KH-PO-121<br>Consignee: ${us.name}, ${us.address}, GSTIN ${us.gstin}</p><br><table><tr><th>Item<th>HSN<th>Qty received<th>Unit</tr><tr><td>Corrugated box 5 ply 18x12x12<td>4819<td>440<td>Nos</tr><tr><td>BOPP tape 48 mm x 65 m<td>3919<td>120<td>Roll</tr></table><br><p>Remarks: 60 boxes short. Received by S. Murthy</p>`,
};

const photo = `<style>${css}html{background:#6d5a48}body{padding:0;width:1240px;height:1660px;overflow:hidden}.p{position:absolute;left:90px;top:70px;width:1040px;height:1480px;background:linear-gradient(100deg,#fbf7ea,#ece5d2 70%,#d8cfb8);transform:rotate(-1.6deg);padding:60px;font:26px/1.5 'Courier New',monospace;color:#23233f;box-shadow:0 20px 60px #0008}.p td,.p th{border:2px solid #55557a;padding:10px}</style><div class=p><h1 style="font:bold 46px Georgia">Shree Balaji Hardware</h1>${balaji.address}<br>GSTIN ${balaji.gstin}<br><br>Bill No. 2093 &nbsp;&nbsp;&nbsp;&nbsp; Date 05/12/2026<br>M/s Kaveri Homeware Pvt Ltd, Bengaluru<br><br><table><tr><th>Particulars<th>Qty<th>Rate<th>Amount</tr><tr><td>Steel rack bolts M8 (box)<td class=n>12<td class=n>380.00<td class=n>4560.00</tr><tr><td>Drill bit set HSS<td class=n>3<td class=n>1150.00<td class=n>3450.00</tr><tr><td>Wall anchors 10 mm<td class=n>25<td class=n>18.00<td class=n>450.00</tr></table><br><div class=n>Total 8460.00<br>CGST 9% 761.40<br>SGST 9% 761.40<br><b>Grand Total 10,082.80</b></div><br>Goods once sold will not be taken back.</div>`;

const work = join(tmpdir(), `milaan-samples-${process.pid}`);
mkdirSync(work);
const print = (html, args) => {
  const file = join(work, "page.html");
  writeFileSync(file, `<!doctype html><meta charset=utf-8>${html}`);
  execFileSync(chrome, ["--headless", "--disable-gpu", "--no-first-run", `--user-data-dir=${join(work, "profile")}`, ...args, pathToFileURL(file).href], { stdio: "ignore" });
};
for (const [name, html] of Object.entries(docs)) print(html, ["--no-pdf-header-footer", `--print-to-pdf=${join(out, name)}`]);
if (process.argv.includes("--photo")) print(photo, ["--window-size=1240,1660", "--hide-scrollbars", `--screenshot=${join(out, "balaji-2093.png")}`]); // then save as balaji-2093.jpg
if (process.argv.includes("--fixture")) print(`<style>@page{margin:0}section{break-after:page;padding:44px}</style><section>${docs["deccan-894.pdf"].replaceAll("-44px", "0")}</section><section>${docs["lumen-cloud.pdf"]}</section><img style="width:100%" src="${pathToFileURL(join(out, "balaji-2093.jpg")).href}">`, ["--no-pdf-header-footer", "--allow-file-access-from-files", `--print-to-pdf=${resolve("tests/fixtures/batch.pdf")}`]);
if (process.argv.includes("--specimen")) print(docs["deccan-881.pdf"], ["--window-size=820,600", "--force-device-scale-factor=2", "--hide-scrollbars", `--screenshot=${resolve("specimen.png")}`]); // then save as public/specimen.webp
rmSync(work, { recursive: true, force: true });

const inv = (inum, dt, val, txval, igst, cgst, pos = "29") => ({ inum, dt, val, txval, igst, cgst, sgst: cgst, cess: 0, pos, rev: "N", typ: "R", itcavl: "Y", rsn: "" });
writeFileSync(join(out, "gstr2b-112026.json"), JSON.stringify({ chksum: "sample", data: { gstin: us.gstin, rtnprd: "112026", version: "1.0", gendt: "14-12-2026", docdata: { b2b: [
  { ctin: nandi.gstin, trdnm: nandi.name, supprd: "112026", supfildt: "11-12-2026", inv: [inv("NPP/26-27/0412", "18-11-2026", 65254, 55300, 0, 4977)] },
  { ctin: deccan.gstin, trdnm: deccan.name, supprd: "112026", supfildt: "11-12-2026", inv: [inv("DPC/881", "28-11-2026", 18174, 16840, 1333.7, 0), inv("DPC/859", "14-11-2026", 8190, 7800, 390, 0)] },
] } } }, null, 1));
console.log("Samples written to", out);

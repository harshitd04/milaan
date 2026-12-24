import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { PROVIDERS, PROVIDER_IDS } from "@/lib/providers";
import { emptyDoc } from "@/lib/schema";

// Tests a running production server. Start one first (npm run build, npm start), or set SERVER.
try { process.loadEnvFile(".env"); } catch {}
const base = process.env.SERVER ?? "http://localhost:3000";
const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(base + path, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) });

test("the owner's keys are not offered to visitors", async () => {
  expect(await (await fetch(`${base}/api/config`)).json()).toEqual({ serverProvider: null });
  const file = readFileSync("public/samples/deccan-894.pdf");
  expect((await fetch(`${base}/api/v1/extract`, { method: "POST", body: file })).status).toBe(401);
  expect((await post("/api/ask", { messages: [{ role: "user", content: "hi" }], context: { docs: [] } })).status).toBe(401);
});

test("check needs no key and explains bad input", async () => {
  const response = await post("/api/v1/check", { document: { type: "invoice", number: "A1", date: "2026-11-01", supplier: { name: "X", gstin: "27AAPFU0939F1ZW" }, taxable: 100, igst: 18, total: 128 } });
  const { ok, issues } = await response.json();
  expect(ok).toBe(false);
  expect(issues.map((i: { code: string }) => i.code)).toEqual(expect.arrayContaining(["total_math", "gstin"]));
  expect((await post("/api/v1/check", "{oops")).status).toBe(400);
  const bad = await post("/api/v1/check", { document: { total: "x" } });
  expect(bad.status).toBe(400);
  expect((await bad.json()).error).toMatch(/document\.total/);
});

test("MCP lists and runs tools", async () => {
  const list = await (await post("/api/mcp", { jsonrpc: "2.0", id: 1, method: "tools/list" })).json();
  expect(list.result.tools.map((t: { name: string }) => t.name)).toEqual(["extract_invoice", "check_invoice"]);
  const call = await (await post("/api/mcp", { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "check_invoice", arguments: { document: { number: "A1", total: 5 } } } })).json();
  expect(JSON.parse(call.result.content[0].text).issues.length).toBeGreaterThan(0);
});

describe.concurrent("ask", () => {
  for (const provider of PROVIDER_IDS) {
    const key = process.env[PROVIDERS[provider].env];
    test.skipIf(!key)(provider, async () => {
      const data = emptyDoc({ number: "T-9", date: "2026-12-01", supplier: { name: "Test Papers", address: null, gstin: null, country: "India" }, taxable: 100, cgst: 9, sgst: 9, total: 128 });
      const response = await post("/api/ask", { messages: [{ role: "user", content: "What is wrong with bill T-9, and what is the GST rate for HSN 4819 cartons today? Search for the rate." }], context: { docs: [{ id: "x1", createdAt: 1, data }], gstr2b: [] } }, { [PROVIDERS[provider].header]: key! });
      const events = (await response.text()).trim().split("\n").map((line) => JSON.parse(line));
      const answer = events.reduce((text, e) => (e.clear ? "" : text + (e.text ?? "")), "");
      console.log(provider, events.at(-1), "\n", answer);
      expect(events.at(-1)).toMatchObject({ done: true });
      expect(events.some((e) => e.step?.startsWith("Searching"))).toBe(true);
      expect(answer).toMatch(/bill:x1/);
      expect(answer).toMatch(/https?:\/\//);
      expect(answer).toMatch(/5\s?%/);
    });
  }
});

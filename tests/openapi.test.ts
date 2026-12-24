import { readFileSync, writeFileSync } from "node:fs";
import { expect, test } from "vitest";
import { z } from "zod";
import { DocumentSchema } from "@/lib/schema";
import { CheckInput } from "@/lib/server/agent-api";

/** openapi.json is generated from the schemas. Run with UPDATE_OPENAPI=1 after changing them. */
function build() {
  const json = (schema: z.ZodType) => { const { $schema: _, ...rest } = z.toJSONSchema(schema, { io: "input" }); return rest; };
  const body = (schema: object) => ({ content: { "application/json": { schema } } });
  const errors = Object.fromEntries([["400", "Bad request"], ["401", "Missing or rejected key"], ["402", "Provider account out of credit"], ["415", "Unsupported file"], ["422", "Unreadable file"], ["502", "Provider failed"]].map(([code, description]) => [code, { description, ...body({ $ref: "#/components/schemas/Error" }) }]));
  const pick = (...codes: string[]) => Object.fromEntries(codes.map((c) => [c, errors[c]]));
  return {
    openapi: "3.1.0",
    info: { title: "Milaan", version: "1.0.0", description: "Reads and checks supplier invoices. Nothing sent is stored." },
    paths: {
      "/api/v1/extract": { post: {
        operationId: "extract", summary: "Read a PDF or image into structured documents", security: [{ deepseek: [] }, { openrouter: [] }, { openai: [] }],
        requestBody: { required: true, content: Object.fromEntries(["application/pdf", "image/jpeg", "image/png", "image/webp"].map((t) => [t, { schema: { type: "string", format: "binary" } }])) },
        responses: { "200": { description: "Documents found, with any value that could not be located on the page", ...body({ type: "object", required: ["documents", "cost"], properties: { documents: { type: "array", items: { type: "object", required: ["document", "notFoundOnPage"], properties: { document: { $ref: "#/components/schemas/Document" }, notFoundOnPage: { type: "array", items: { type: "string" }, description: "Dotted field paths" } } } }, cost: { type: "number", description: "US dollars spent with the provider" } } }) }, ...pick("401", "402", "415", "422", "502") },
      } },
      "/api/v1/check": { post: {
        operationId: "check", summary: "Check an invoice with exact rules. No key, no model",
        requestBody: { required: true, ...body(json(CheckInput)) },
        responses: { "200": { description: "ok is false when anything is wrong or missing", ...body({ type: "object", required: ["ok", "issues"], properties: { ok: { type: "boolean" }, issues: { type: "array", items: { $ref: "#/components/schemas/Issue" } } } }) }, ...pick("400") },
      } },
    },
    components: {
      securitySchemes: Object.fromEntries(["deepseek", "openrouter", "openai"].map((p) => [p, { type: "apiKey", in: "header", name: `x-${p}-key` }])),
      schemas: {
        Document: json(DocumentSchema), Error: { type: "object", required: ["error"], properties: { error: { type: "string" } } },
        Issue: { type: "object", required: ["code", "level", "field", "message"], properties: { code: { type: "string" }, level: { enum: ["problem", "missing", "caution"] }, field: { type: "string", description: "Dotted path, such as lines.0.rate" }, also: { type: "array", items: { type: "string" } }, message: { type: "string" }, amount: { type: "number", description: "Money at stake, in the document's currency" }, ref: { type: "string", description: "Which entry of others explains it, such as others[0]" } } },
      },
    },
  };
}

test("openapi.json matches the code", () => {
  const spec = JSON.parse(JSON.stringify(build()));
  if (process.env.UPDATE_OPENAPI) writeFileSync("public/openapi.json", `${JSON.stringify(spec, null, 2)}\n`);
  expect(JSON.parse(readFileSync("public/openapi.json", "utf8"))).toEqual(spec);
});

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import { CheckInput, check } from "@/lib/server/agent-api";
import { requireAccess } from "@/lib/server/llm";
import { readFile } from "@/lib/server/read-file";

export const maxDuration = 300;

const reply = (value: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(value) }] });
const guard = async (work: () => Promise<unknown>) => {
  try { return reply(await work()); } catch (error) { return { ...reply({ error: error instanceof Error ? error.message : "Failed" }), isError: true }; }
};

/** Stateless MCP over HTTP: a fresh server per request, nothing kept. */
async function handle(request: Request) {
  const server = new McpServer({ name: "milaan", version: "1.0.0" });
  server.registerTool("extract_invoice", {
    description: "Read a PDF or image holding invoices, purchase orders or delivery notes into structured JSON. Values that could not be found on the page are listed in notFoundOnPage. Needs a provider key in the x-deepseek-key, x-openrouter-key or x-openai-key header.",
    inputSchema: { file_base64: z.string().describe("The file, base64 encoded, up to about 3 MB") },
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, ({ file_base64 }) => guard(() => readFile(requireAccess(request.headers), new Uint8Array(Buffer.from(file_base64, "base64")), "document")));
  server.registerTool("check_invoice", {
    description: "Check an invoice with exact rules: arithmetic, GSTIN check digit, CGST/SGST against IGST, missing fields, duplicates, changed bank account, purchase order and delivery matching, GSTR-2B, credit and payment deadlines. Free, no key, no model involved.",
    inputSchema: CheckInput.shape,
    annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  }, (input) => guard(() => check(input)));
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  return transport.handleRequest(request);
}

export const POST = handle;
export const GET = () => Response.json({ error: "Use POST" }, { status: 405, headers: { Allow: "POST" } });

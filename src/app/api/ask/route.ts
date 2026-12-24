import { LEDGER_TOOLS, Ledger, PAGE_TOOL, WEB_TOOLS, askPrompt, runLedgerTool } from "@/lib/agent";
import { todayInIndia } from "@/lib/format";
import { ApiError, chat, readPage, requireAccess, webSearch, type ChatMessage } from "@/lib/server/llm";
import { route } from "@/lib/server/http";

export const maxDuration = 300;
const MAX_TURNS = 8;

/** Streams newline-delimited JSON: { text }, { clear }, { step }, { error }, then { done, cost }. */
export const POST = route(async (request) => {
  const access = requireAccess(request.headers);
  const { messages, context, openId } = await request.json();
  if (!Array.isArray(messages) || !messages.length || !Array.isArray(context?.docs)) throw new ApiError(400, "Send messages and context.docs");
  const ledger = new Ledger(context);
  const history: ChatMessage[] = [
    { role: "system", content: askPrompt(todayInIndia(), openId) },
    ...messages.slice(-12).map((m: any) => ({ role: m.role === "assistant" ? ("assistant" as const) : ("user" as const), content: String(m.content).slice(0, 8000) })),
  ];
  const tools = [...LEDGER_TOOLS, ...WEB_TOOLS, ...(access.provider === "deepseek" ? [PAGE_TOOL] : [])];
  const seen = new Set<string>();

  const stream = new ReadableStream({
    async start(controller) {
      const encoder = new TextEncoder();
      const send = (event: object) => { try { controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`)); } catch {} };
      let cost = 0;
      try {
        for (let turn = 0; turn < MAX_TURNS && !request.signal.aborted; turn++) {
          const result = await chat(access, history, turn === MAX_TURNS - 1 ? [] : tools, (text) => send({ text }));
          cost += result.cost;
          history.push(result.message);
          const calls = result.message.tool_calls;
          if (!calls) break;
          // Notes written on the way to a tool call are not part of the answer.
          if (result.message.content) send({ clear: true });
          history.push(...(await Promise.all(calls.map(async (call): Promise<ChatMessage> => {
            const { name } = call.function;
            let output: unknown;
            try {
              const args = JSON.parse(call.function.arguments || "{}");
              if (name === "web_search") {
                send({ step: `Searching: ${args.query}` });
                const found = await webSearch(access, String(args.query));
                cost += found.cost;
                found.hits.forEach((h) => h.url && seen.add(h.url));
                output = found.hits;
              } else if (name === "read_page") {
                // Only pages the search returned, so text planted in an invoice cannot make us call an arbitrary address.
                if (!seen.has(args.url)) output = { error: "Only pages returned by web_search can be read" };
                else {
                  send({ step: `Reading ${new URL(args.url).hostname}` });
                  const page = await readPage(access, args.url);
                  cost += page.cost;
                  output = page.text;
                }
              } else {
                send({ step: "Checking your documents" });
                output = runLedgerTool(ledger, name, args);
              }
            } catch (error) {
              output = { error: error instanceof Error ? error.message : "Failed" };
            }
            return { role: "tool", tool_call_id: call.id, content: JSON.stringify(output) };
          }))));
        }
        send({ done: true, cost });
      } catch (error) {
        if (!(error instanceof ApiError)) console.error(error);
        send({ error: error instanceof ApiError ? error.message : "The answer stopped early. Try again" });
      }
      try { controller.close(); } catch {}
    },
  });
  return new Response(stream, { headers: { "Content-Type": "application/x-ndjson", "Cache-Control": "no-store" } });
});

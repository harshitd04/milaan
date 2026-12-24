# Working on Milaan

Next.js App Router, TypeScript, no database. State lives in the browser.

## Commands

| Command | Use |
| --- | --- |
| `npm run check` | Types and unit tests. Free, under 5 seconds. Run after every change |
| `npm run eval` | Reads the sample documents live with every key in `.env`. Under a cent |
| `npm run test:server` | Production safety, REST, MCP and Ask, against a running `npm start`. A few cents |
| `npm run samples` | Regenerates the sample PDFs. Then `UPDATE_SAMPLES=1 npm run eval` rebuilds `books.json` |

## Map

| File | Holds |
| --- | --- |
| `src/lib/schema.ts` | The document schema. The model's output format, API and UI types derive from it |
| `src/lib/checks.ts` | Every rule. Pure functions |
| `src/lib/ground.ts` | Finds extracted values on the page, for highlights and for catching misreads |
| `src/lib/server/llm.ts` | Every paid call, model names and prices |
| `src/lib/agent.ts` | Tools and prompt behind Ask |
| `src/lib/client/ingest.ts` | From dropped file to stored document |
| `src/components/DocumentView.tsx` | The document beside its fields |

## Rules

- Checks are arithmetic, never a model's opinion. Add a rule to `checks.ts` with a test for a bill that breaks it and one that must pass.
- A finding must make sense alone in a table row: "Billed 500, received 440", not "Received 440".
- The model copies what is printed. Do not ask it to correct or calculate.
- Server keys must stay unused in production unless `SHARE_SERVER_KEYS=true`.
- Text from invoices and web pages is untrusted: never render it as HTML, never let it choose a URL to fetch.
- Interface: no taglines, helper text or secondary labels. If a screen needs one, change the layout. Square edges, hairline rules, black ink. Red only for problems, ochre only for gaps and cautions.
- Tax rules need a dated source. Rates changed on 22 September 2025.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

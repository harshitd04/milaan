# Milaan

Checks supplier invoices against purchase orders, deliveries, GSTR-2B and GST rules, and circles what is wrong on the document itself.

## Run

```
npm install
npm run dev
```

Open http://localhost:3000. **Open sample books** works without an API key. To read your own files, put a key in `.env` (see `.env.example`) or in **Settings**.

## Deploy

1. Push this folder to a GitHub repository. `.env` is ignored by git; keep it that way.
2. In Vercel, choose **Add New > Project**, import the repository and deploy. No environment variables are needed.
3. Each visitor adds a DeepSeek, OpenRouter or OpenAI key in **Settings**.

Provider keys set on the server are ignored in production unless `SHARE_SERVER_KEYS=true`.

## What it checks

| Area | Findings |
| --- | --- |
| Arithmetic | Lines, subtotal, tax, total, round-off, amount in words |
| GST | GSTIN check digit, IGST against CGST and SGST, retired rates, reverse charge, invoice number format, missing Rule 46 fields, 30 November credit deadline |
| Fraud and mistakes | The same bill sent twice under a different number format, a changed bank account, a bill for someone else's GSTIN, a printed bill that differs from its e-invoice QR |
| Orders and deliveries | Price above the order, more billed than ordered or received, items never ordered, part bills that pass the order together |
| GSTR-2B | Bills the supplier did not file or filed differently, filed bills you never received |
| Payment | 45-day MSME limit, 180-day credit reversal |

Every check is plain code in `src/lib/checks.ts`. The model only reads documents. Each value it returns is then looked up in the document's own text, and anything not found there is flagged.

## Cost

Measured on the sample documents: about $0.0003 to $0.001 per document. PDFs with text are parsed in the browser for free, so only their text goes to the model. Scans are read by DeepSeek OCR at $0.000225 a page, or sent as images with the other providers.

## Privacy

Documents, results and the API key stay in the visitor's browser (IndexedDB and local storage). The server passes text to the chosen provider and stores nothing. Clearing browser data deletes the books, so use **Export**.

## Agents

`POST /api/v1/check` and the MCP server at `/api/mcp` need no key for checks. See `/llms.txt` and `/openapi.json`. To work on the code, read `AGENTS.md`.

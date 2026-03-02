# PRD: Stripe Documentation Scraper & Ingestion Pipeline

## Overview

Build a Node.js/TypeScript tool that scrapes Stripe's public documentation, chunks the content, generates embeddings via Azure OpenAI, and uploads everything to Azure AI Search. The output is a fully populated vector search index ready for a RAG-powered customer support chatbot.

This is an internal data pipeline tool — it runs locally via CLI, not a web app.

---

## Goals

1. Scrape 50–70 pages of Stripe public documentation
2. Clean and chunk the content into 400–600 token segments optimized for RAG retrieval
3. Generate vector embeddings using Azure OpenAI (text-embedding-ada-002)
4. Upload all chunks with embeddings to Azure AI Search index (`support-bot-index`)
5. Store original scraped content in Azure Blob Storage as backup
6. Run as a single command: `npx ts-node scripts/scrape-and-ingest.ts`

---

## Tech Stack

| Tool | Purpose |
|------|---------|
| TypeScript | Language |
| cheerio | HTML parsing and content extraction |
| @azure/search-documents | Upload chunks + embeddings to Azure AI Search |
| @azure/openai | Generate embeddings via Azure OpenAI (ada-002) |
| @azure/storage-blob | Store original scraped docs in Blob Storage |
| langchain (text_splitter) | Chunk documents with overlap |

### Dependencies to install

```bash
npm install typescript ts-node @types/node
npm install cheerio @azure/search-documents @azure/openai @azure/storage-blob
npm install langchain
```

---

## Environment Variables

The tool reads from a `.env.local` file in the project root (or `.env`). Use `dotenv` to load them.

```bash
npm install dotenv
```

Required variables:

```
AZURE_OPENAI_ENDPOINT=<your-azure-openai-endpoint>
AZURE_OPENAI_KEY=<your-azure-openai-key>
AZURE_OPENAI_EMBEDDING_DEPLOYMENT=text-embedding-ada-002

AZURE_SEARCH_ENDPOINT=<your-azure-search-endpoint>
AZURE_SEARCH_KEY=<your-azure-search-admin-key>
AZURE_SEARCH_INDEX=<your-index-name>

AZURE_STORAGE_CONNECTION_STRING=<your-azure-storage-connection-string>
```

---

## Target Pages to Scrape

The scraper should have a configurable list of seed URLs. Start with these:

### Core Documentation (docs.stripe.com)

```
https://docs.stripe.com/payments
https://docs.stripe.com/payments/accept-a-payment
https://docs.stripe.com/payments/payment-methods
https://docs.stripe.com/payments/payment-intents
https://docs.stripe.com/payments/checkout
https://docs.stripe.com/billing
https://docs.stripe.com/billing/subscriptions/overview
https://docs.stripe.com/billing/invoices/overview
https://docs.stripe.com/billing/customer-portal
https://docs.stripe.com/invoicing
https://docs.stripe.com/refunds
https://docs.stripe.com/disputes
https://docs.stripe.com/disputes/responding
https://docs.stripe.com/connect
https://docs.stripe.com/connect/accounts
https://docs.stripe.com/connect/payouts
https://docs.stripe.com/security
https://docs.stripe.com/security/guide
https://docs.stripe.com/radar
https://docs.stripe.com/radar/rules
https://docs.stripe.com/terminal
https://docs.stripe.com/tax
https://docs.stripe.com/identity
https://docs.stripe.com/financial-connections
```

### Pricing Page

```
https://stripe.com/pricing
```

### Support Articles (support.stripe.com)

```
https://support.stripe.com/questions/how-to-find-the-api-keys
https://support.stripe.com/questions/how-do-i-create-a-refund
https://support.stripe.com/questions/what-is-stripe
https://support.stripe.com/topics/getting-started
https://support.stripe.com/topics/payments
https://support.stripe.com/topics/payouts
https://support.stripe.com/topics/account-management
https://support.stripe.com/topics/disputes-and-fraud
```

The URL list should be stored in a separate config file (e.g., `config/urls.ts`) so it's easy to add or remove URLs without touching the scraper logic.

---

## Architecture

The pipeline has 4 stages that run sequentially:

```
[1. SCRAPE] → [2. CHUNK] → [3. EMBED] → [4. UPLOAD]
```

### Stage 1: Scrape

- Fetch each URL using `fetch` (native Node.js 18+)
- Parse HTML with `cheerio`
- Extract main content only — remove: `nav`, `footer`, `aside`, `script`, `style`, `.sidebar`, `.nav`, `.header`, `.footer`, cookie banners, breadcrumbs
- Extract:
  - `title`: the first `<h1>` on the page
  - `content`: all text from `<main>`, `<article>`, or `.content` container
  - `url`: the source URL
  - `sections`: if possible, split by `<h2>` and `<h3>` headings to preserve section structure
- Rate limiting: **1 second delay** between requests (be respectful to Stripe's servers)
- Error handling: if a URL returns 404, redirect, or error — log it and skip, don't crash
- Save all scraped data to `data/stripe-docs.json` as an intermediate file

#### Scraped document shape

```typescript
interface ScrapedDocument {
  url: string;
  title: string;
  content: string;
  sections: {
    heading: string;
    content: string;
  }[];
  scrapedAt: string; // ISO timestamp
}
```

### Stage 2: Chunk

- Use LangChain's `RecursiveCharacterTextSplitter`
- Configuration:
  - `chunkSize`: 500 characters (~400 tokens)
  - `chunkOverlap`: 75 characters (~60 tokens)
  - `separators`: `['\n## ', '\n### ', '\n\n', '\n', '. ', ' ']`
- Split by section headings first (preserve topical coherence), then by paragraph
- Each chunk gets metadata:
  - `source`: the original URL
  - `title`: the page title
  - `section`: the section heading this chunk belongs to
  - `clientId`: hardcoded as `"stripe-demo"` (for multi-tenant filtering later)

#### Chunk shape

```typescript
interface DocumentChunk {
  id: string;           // unique ID, e.g. "chunk-0", "chunk-1", ...
  content: string;      // the text content of the chunk
  source: string;       // original URL
  title: string;        // page title
  section: string;      // section heading
  clientId: string;     // "stripe-demo"
}
```

### Stage 3: Embed

- Use Azure OpenAI client to generate embeddings for each chunk's `content` field
- Model: `text-embedding-ada-002` (deployment name from env var)
- Output: 1536-dimension float array per chunk
- Process in batches of 10 to avoid rate limits
- Add a 500ms delay between batches
- If a batch fails, retry once after 2 seconds, then skip and log the error

### Stage 4: Upload

#### Azure AI Search

- Use `@azure/search-documents` `SearchClient`
- Upload documents in batches of 10 using `uploadDocuments()`
- Each document matches the index schema:

```typescript
interface SearchDocument {
  id: string;               // unique chunk ID
  content: string;          // chunk text
  embedding: number[];      // 1536-dim vector from ada-002
  source: string;           // original URL
  title: string;            // page title
  section: string;          // section heading
  clientId: string;         // "stripe-demo"
}
```

#### Azure Blob Storage

- Upload the full `stripe-docs.json` file (all scraped content) to the `documents` container
- Blob name: `stripe/stripe-docs.json`
- This is a backup of the raw scraped data — useful for re-ingesting later without re-scraping

---

## File Structure

```
ai-data-pipeline/
├── scripts/
│   └── scrape-and-ingest.ts    # Main entry point — runs the full pipeline
├── src/
│   ├── scraper.ts              # Stage 1: fetch + parse HTML
│   ├── chunker.ts              # Stage 2: split into chunks
│   ├── embedder.ts             # Stage 3: generate embeddings via Azure OpenAI
│   ├── uploader.ts             # Stage 4: upload to Azure AI Search + Blob Storage
│   └── types.ts                # Shared TypeScript interfaces
├── config/
│   └── urls.ts                 # List of URLs to scrape
├── data/                       # Generated data (gitignored)
│   └── stripe-docs.json        # Intermediate scraped data
├── .env.local                  # Environment variables (gitignored)
├── .gitignore
├── package.json
├── tsconfig.json
└── README.md
```

---

## CLI Output & Logging

The script should log progress clearly so you can see what's happening:

```
🔍 Scraping Stripe documentation...
  [1/35] docs.stripe.com/payments — ✅ "Accept payments" (2,340 chars)
  [2/35] docs.stripe.com/billing — ✅ "Billing overview" (4,120 chars)
  [3/35] docs.stripe.com/xyz — ❌ 404 Not Found (skipped)
  ...
  Scraped 33/35 pages (2 skipped). Saved to data/stripe-docs.json

✂️ Chunking documents...
  Created 287 chunks from 33 documents (avg 430 chars/chunk)

🧮 Generating embeddings...
  [batch 1/29] ✅ 10 embeddings generated
  [batch 2/29] ✅ 10 embeddings generated
  ...
  Generated 287 embeddings

📤 Uploading to Azure AI Search...
  [batch 1/29] ✅ 10 documents uploaded
  [batch 2/29] ✅ 10 documents uploaded
  ...
  Uploaded 287 documents to index "support-bot-index"

📦 Uploading backup to Blob Storage...
  ✅ stripe-docs.json uploaded to documents/stripe/stripe-docs.json

✅ Done! 287 chunks indexed and ready for search.
   Run a test query to verify: npx ts-node scripts/verify.ts
```

---

## Verification Script

Create a separate `scripts/verify.ts` that tests retrieval quality after ingestion:

1. Connect to Azure AI Search
2. Generate an embedding for a test question
3. Run a vector search query
4. Display the top 5 results with scores

Test questions to verify:

```
"What are Stripe's processing fees?"
"How do I issue a refund?"
"What happens when a customer disputes a charge?"
"Does Stripe support Apple Pay?"
"How do I set up recurring billing?"
```

Expected output:

```
🔍 Testing: "What are Stripe's processing fees?"

  #1 (score: 0.92) — stripe.com/pricing
     "Stripe charges 2.9% + 30¢ per successful card charge..."

  #2 (score: 0.87) — docs.stripe.com/payments
     "Processing fees vary by payment method and country..."

  #3 (score: 0.81) — support.stripe.com/topics/payments
     "For standard accounts, the fee structure is..."
```

---

## Error Handling

- If a URL fails to fetch: log the error, skip it, continue with the next URL
- If Azure OpenAI embedding fails: retry once after 2 seconds, then skip the batch and log
- If Azure AI Search upload fails: retry once after 2 seconds, then skip and log
- If Blob Storage upload fails: log warning but don't fail the pipeline (it's just a backup)
- The pipeline should never crash — log errors and continue. Print a summary at the end showing how many succeeded vs failed.

---

## Constraints

- Be respectful to Stripe's servers: 1 second delay between HTTP requests
- Don't scrape more than 100 pages total (cap it)
- Keep chunks between 300–600 characters to stay in the optimal RAG retrieval range
- Process embedding batches of 10 max to stay within Azure OpenAI rate limits
- All Azure credentials come from environment variables — never hardcode them

---

## Success Criteria

1. Running `npx ts-node scripts/scrape-and-ingest.ts` completes without errors
2. Azure AI Search index contains 200–400 chunks with embeddings
3. Running `npx ts-node scripts/verify.ts` returns relevant results for all 5 test questions
4. The verification scores for top results are above 0.80
5. Total runtime is under 10 minutes

end.

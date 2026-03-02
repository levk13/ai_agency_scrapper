# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Stripe Documentation Scraper & Ingestion Pipeline — a Node.js/TypeScript CLI tool that scrapes Stripe's public docs, chunks content, generates embeddings via Azure OpenAI, and uploads to Azure AI Search for a RAG-powered customer support chatbot. Not a web app.

The PRD with full specifications lives in `scraper-prd.md`.

## Commands

```bash
# Install dependencies
npm install

# Run the full scrape-and-ingest pipeline
npx ts-node scripts/scrape-and-ingest.ts

# Verify search index quality
npx ts-node scripts/verify.ts
```

No test framework or linter is configured yet.

## Architecture

Four-stage sequential pipeline:

```
[1. Scrape] → [2. Chunk] → [3. Embed] → [4. Upload]
    scraper.ts    chunker.ts   embedder.ts   uploader.ts
```

- **scraper.ts** — Fetches URLs (from `config/urls.ts`), parses HTML with cheerio, extracts content. 1s delay between requests.
- **chunker.ts** — Splits documents using LangChain's `RecursiveCharacterTextSplitter` (500 chars, 75 overlap).
- **embedder.ts** — Generates 1536-dim embeddings via Azure OpenAI (`text-embedding-ada-002`). Batches of 10, 500ms delay.
- **uploader.ts** — Uploads to Azure AI Search (batches of 10) and Azure Blob Storage (backup).
- **types.ts** — Shared interfaces (`ScrapedDocument`, `DocumentChunk`, `SearchDocument`).

Entry point: `scripts/scrape-and-ingest.ts` orchestrates all stages.

## Key Constraints

- Rate limiting: 1s between HTTP requests to Stripe, 500ms between embedding batches
- Max 100 pages scraping cap
- Chunk size: 300-600 characters for optimal RAG retrieval
- Error handling: log and skip failures, never crash the pipeline
- Environment variables loaded from `.env.local` via dotenv (Azure OpenAI, Search, Storage keys)

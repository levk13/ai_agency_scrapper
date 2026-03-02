import { DocumentChunk, SearchDocument } from "./types";

const BATCH_SIZE = 10;
const BATCH_DELAY_MS = 500;
const RETRY_DELAY_MS = 2000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchEmbeddings(
  texts: string[],
  endpoint: string,
  apiKey: string
): Promise<number[][]> {
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "api-key": apiKey,
    },
    body: JSON.stringify({
      input: texts,
    }),
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Azure OpenAI ${response.status}: ${body}`);
  }

  const data: any = await response.json();
  return data.data.map((item: any) => item.embedding);
}

export async function generateEmbeddings(
  chunks: DocumentChunk[]
): Promise<SearchDocument[]> {
  const endpoint = process.env.AZURE_OPENAI_ENDPOINT!;
  const apiKey = process.env.AZURE_OPENAI_KEY!;

  const totalBatches = Math.ceil(chunks.length / BATCH_SIZE);
  const results: SearchDocument[] = [];
  let failed = 0;

  console.log(`\n🧮 Generating embeddings...`);

  for (let i = 0; i < chunks.length; i += BATCH_SIZE) {
    const batch = chunks.slice(i, i + BATCH_SIZE);
    const batchNum = Math.floor(i / BATCH_SIZE) + 1;
    const texts = batch.map((c) => c.content);

    let embeddings: number[][] | null = null;

    try {
      embeddings = await fetchEmbeddings(texts, endpoint, apiKey);
    } catch (err: any) {
      console.log(
        `  [batch ${batchNum}/${totalBatches}] ⚠️ Failed: ${err.message}. Retrying...`
      );
      await sleep(RETRY_DELAY_MS);
      try {
        embeddings = await fetchEmbeddings(texts, endpoint, apiKey);
      } catch (retryErr: any) {
        console.log(
          `  [batch ${batchNum}/${totalBatches}] ❌ Retry failed: ${retryErr.message} (skipped)`
        );
        failed += batch.length;
        continue;
      }
    }

    if (embeddings) {
      for (let j = 0; j < batch.length; j++) {
        results.push({
          ...batch[j],
          embedding: embeddings[j],
        });
      }
      console.log(
        `  [batch ${batchNum}/${totalBatches}] ✅ ${batch.length} embeddings generated`
      );
    }

    // Delay between batches
    if (i + BATCH_SIZE < chunks.length) {
      await sleep(BATCH_DELAY_MS);
    }
  }

  console.log(
    `  Generated ${results.length} embeddings${failed > 0 ? ` (${failed} failed)` : ""}`
  );

  return results;
}

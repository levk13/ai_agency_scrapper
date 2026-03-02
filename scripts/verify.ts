import * as dotenv from "dotenv";
import * as path from "path";

// Load environment variables
dotenv.config({ path: path.join(__dirname, "..", ".env.local") });
dotenv.config({ path: path.join(__dirname, "..", ".env") });

import {
  SearchClient,
  AzureKeyCredential,
} from "@azure/search-documents";

const TEST_QUESTIONS = [
  "What are Stripe's processing fees?",
  "How do I issue a refund?",
  "What happens when a customer disputes a charge?",
  "Does Stripe support Apple Pay?",
  "How do I set up recurring billing?",
];

async function getEmbedding(text: string): Promise<number[]> {
  const endpoint = process.env.AZURE_OPENAI_ENDPOINT!;
  const apiKey = process.env.AZURE_OPENAI_KEY!;

  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "api-key": apiKey,
    },
    body: JSON.stringify({ input: [text] }),
  });

  if (!response.ok) {
    throw new Error(`Azure OpenAI ${response.status}: ${await response.text()}`);
  }

  const data: any = await response.json();
  return data.data[0].embedding;
}

async function main() {
  const searchEndpoint = process.env.AZURE_SEARCH_ENDPOINT!;
  const searchKey = process.env.AZURE_SEARCH_KEY!;
  const indexName = process.env.AZURE_SEARCH_INDEX!;

  const client = new SearchClient(
    searchEndpoint,
    indexName,
    new AzureKeyCredential(searchKey)
  );

  for (const question of TEST_QUESTIONS) {
    console.log(`\n🔍 Testing: "${question}"\n`);

    try {
      const embedding = await getEmbedding(question);

      const results = await client.search("", {
        vectorSearchOptions: {
          queries: [
            {
              kind: "vector",
              vector: embedding,
              kNearestNeighborsCount: 5,
              fields: ["embedding"],
            },
          ],
        },
        select: ["id", "content", "source", "title", "section", "clientId"],
        top: 5,
      });

      let rank = 1;
      for await (const result of results.results) {
        const doc = result.document as any;
        const score = result.score?.toFixed(2) ?? "N/A";
        const shortSource = doc.source?.replace(/^https?:\/\//, "") ?? "";
        const preview =
          doc.content?.substring(0, 80).replace(/\n/g, " ") + "...";

        console.log(`  #${rank} (score: ${score}) — ${shortSource}`);
        console.log(`     "${preview}"`);
        console.log();
        rank++;
      }

      if (rank === 1) {
        console.log("  No results found.");
      }
    } catch (err: any) {
      console.log(`  ❌ Error: ${err.message}`);
    }
  }
}

main().catch((err) => {
  console.error("Verification failed:", err);
  process.exit(1);
});

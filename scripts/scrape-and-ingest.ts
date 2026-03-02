import * as dotenv from "dotenv";
import * as path from "path";
import * as fs from "fs";

// Load environment variables
dotenv.config({ path: path.join(__dirname, "..", ".env.local") });
dotenv.config({ path: path.join(__dirname, "..", ".env") });

import { URLS } from "../config/urls";
import { scrapeAll } from "../src/scraper";
import { chunkDocuments } from "../src/chunker";
import { generateEmbeddings } from "../src/embedder";
import { uploadToSearch, uploadToBlob } from "../src/uploader";

async function main() {
  const startTime = Date.now();

  // Stage 1: Scrape
  const documents = await scrapeAll(URLS);

  if (documents.length === 0) {
    console.log("\n❌ No documents were scraped. Exiting.");
    process.exit(1);
  }

  // Stage 2: Chunk
  const chunks = await chunkDocuments(documents);

  if (chunks.length === 0) {
    console.log("\n❌ No chunks were created. Exiting.");
    process.exit(1);
  }

  // Stage 3: Embed
  const searchDocs = await generateEmbeddings(chunks);

  if (searchDocs.length === 0) {
    console.log("\n❌ No embeddings were generated. Exiting.");
    process.exit(1);
  }

  // Stage 4: Upload
  await uploadToSearch(searchDocs);

  // Upload backup to Blob Storage
  const dataPath = path.join(process.cwd(), "data", "stripe-docs.json");
  if (fs.existsSync(dataPath)) {
    const jsonData = fs.readFileSync(dataPath, "utf-8");
    await uploadToBlob(jsonData);
  }

  // Summary
  const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
  console.log(
    `\n✅ Done! ${searchDocs.length} chunks indexed and ready for search. (${elapsed}s)`
  );
  console.log(`   Run a test query to verify: npx ts-node scripts/verify.ts`);
}

main().catch((err) => {
  console.error("\n💥 Pipeline failed with unexpected error:", err);
  process.exit(1);
});

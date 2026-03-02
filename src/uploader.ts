import {
  SearchClient,
  AzureKeyCredential,
} from "@azure/search-documents";
import {
  BlobServiceClient,
} from "@azure/storage-blob";
import { SearchDocument } from "./types";

const BATCH_SIZE = 10;
const RETRY_DELAY_MS = 2000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function uploadToSearch(
  docs: SearchDocument[]
): Promise<void> {
  const endpoint = process.env.AZURE_SEARCH_ENDPOINT!;
  const apiKey = process.env.AZURE_SEARCH_KEY!;
  const indexName = process.env.AZURE_SEARCH_INDEX!;

  const client = new SearchClient(
    endpoint,
    indexName,
    new AzureKeyCredential(apiKey)
  );

  const totalBatches = Math.ceil(docs.length / BATCH_SIZE);
  let uploaded = 0;
  let failed = 0;

  console.log(`\n📤 Uploading to Azure AI Search...`);

  for (let i = 0; i < docs.length; i += BATCH_SIZE) {
    const batch = docs.slice(i, i + BATCH_SIZE);
    const batchNum = Math.floor(i / BATCH_SIZE) + 1;

    try {
      await client.uploadDocuments(batch);
      uploaded += batch.length;
      console.log(
        `  [batch ${batchNum}/${totalBatches}] ✅ ${batch.length} documents uploaded`
      );
    } catch (err: any) {
      console.log(
        `  [batch ${batchNum}/${totalBatches}] ⚠️ Failed: ${err.message}. Retrying...`
      );
      await sleep(RETRY_DELAY_MS);
      try {
        await client.uploadDocuments(batch);
        uploaded += batch.length;
        console.log(
          `  [batch ${batchNum}/${totalBatches}] ✅ ${batch.length} documents uploaded (retry)`
        );
      } catch (retryErr: any) {
        failed += batch.length;
        console.log(
          `  [batch ${batchNum}/${totalBatches}] ❌ Retry failed: ${retryErr.message} (skipped)`
        );
      }
    }
  }

  console.log(
    `  Uploaded ${uploaded} documents to index "${indexName}"${failed > 0 ? ` (${failed} failed)` : ""}`
  );
}

export async function uploadToBlob(jsonData: string): Promise<void> {
  const connectionString = process.env.AZURE_STORAGE_CONNECTION_STRING!;

  console.log(`\n📦 Uploading backup to Blob Storage...`);

  try {
    const blobServiceClient =
      BlobServiceClient.fromConnectionString(connectionString);
    const containerClient = blobServiceClient.getContainerClient("documents");

    // Create container if it doesn't exist
    await containerClient.createIfNotExists();

    const blobClient = containerClient.getBlockBlobClient(
      "stripe/stripe-docs.json"
    );
    await blobClient.upload(jsonData, Buffer.byteLength(jsonData), {
      blobHTTPHeaders: { blobContentType: "application/json" },
    });

    console.log(
      `  ✅ stripe-docs.json uploaded to documents/stripe/stripe-docs.json`
    );
  } catch (err: any) {
    console.log(`  ⚠️ Blob Storage upload failed: ${err.message} (non-fatal)`);
  }
}

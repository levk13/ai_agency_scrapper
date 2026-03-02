import { RecursiveCharacterTextSplitter } from "@langchain/textsplitters";
import { ScrapedDocument, DocumentChunk } from "./types";

const CHUNK_SIZE = 500;
const CHUNK_OVERLAP = 75;
const SEPARATORS = ["\n## ", "\n### ", "\n\n", "\n", ". ", " "];
const CLIENT_ID = "stripe-demo";

export async function chunkDocuments(
  docs: ScrapedDocument[]
): Promise<DocumentChunk[]> {
  console.log(`\n✂️ Chunking documents...`);

  const splitter = new RecursiveCharacterTextSplitter({
    chunkSize: CHUNK_SIZE,
    chunkOverlap: CHUNK_OVERLAP,
    separators: SEPARATORS,
  });

  const chunks: DocumentChunk[] = [];
  let chunkIndex = 0;

  for (const doc of docs) {
    // Chunk each section separately to preserve topical coherence
    for (const section of doc.sections) {
      if (!section.content.trim()) continue;

      const splits = await splitter.splitText(section.content);

      for (const text of splits) {
        chunks.push({
          id: `chunk-${chunkIndex}`,
          content: text,
          source: doc.url,
          title: doc.title,
          section: section.heading,
          clientId: CLIENT_ID,
        });
        chunkIndex++;
      }
    }

    // If no sections were extracted, chunk the full content
    if (doc.sections.length === 0 && doc.content.trim()) {
      const splits = await splitter.splitText(doc.content);
      for (const text of splits) {
        chunks.push({
          id: `chunk-${chunkIndex}`,
          content: text,
          source: doc.url,
          title: doc.title,
          section: "General",
          clientId: CLIENT_ID,
        });
        chunkIndex++;
      }
    }
  }

  const avgLen =
    chunks.length > 0
      ? Math.round(
          chunks.reduce((sum, c) => sum + c.content.length, 0) / chunks.length
        )
      : 0;

  console.log(
    `  Created ${chunks.length} chunks from ${docs.length} documents (avg ${avgLen} chars/chunk)`
  );

  return chunks;
}

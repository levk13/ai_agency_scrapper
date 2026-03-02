import * as cheerio from "cheerio";
import * as fs from "fs";
import * as path from "path";
import { ScrapedDocument } from "./types";

const DELAY_MS = 1000;
const MAX_PAGES = 100;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function extractSections(
  $: cheerio.CheerioAPI
): { heading: string; content: string }[] {
  const sections: { heading: string; content: string }[] = [];
  const container = $("main, article, .content").first();
  if (!container.length) return sections;

  let currentHeading = "Introduction";
  let currentContent: string[] = [];

  container.children().each((_, el) => {
    const tag = (el as any).tagName?.toLowerCase();
    if (tag === "h2" || tag === "h3") {
      // Save previous section
      if (currentContent.length > 0) {
        sections.push({
          heading: currentHeading,
          content: currentContent.join("\n").trim(),
        });
      }
      currentHeading = $(el).text().trim();
      currentContent = [];
    } else {
      const text = $(el).text().trim();
      if (text) {
        currentContent.push(text);
      }
    }
  });

  // Save last section
  if (currentContent.length > 0) {
    sections.push({
      heading: currentHeading,
      content: currentContent.join("\n").trim(),
    });
  }

  return sections;
}

async function scrapePage(url: string): Promise<ScrapedDocument | null> {
  const response = await fetch(url, {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (compatible; StripeScraper/1.0; internal-tool)",
    },
  });

  if (!response.ok) {
    throw new Error(`${response.status} ${response.statusText}`);
  }

  const html = await response.text();
  const $ = cheerio.load(html);

  // Remove unwanted elements
  $(
    "nav, footer, aside, script, style, .sidebar, .nav, .header, .footer, [class*='cookie'], [class*='breadcrumb'], [id*='cookie'], [id*='breadcrumb']"
  ).remove();

  // Extract title
  const title = $("h1").first().text().trim() || $("title").text().trim() || url;

  // Extract main content
  const contentEl = $("main, article, .content").first();
  const content = contentEl.length ? contentEl.text().trim() : $("body").text().trim();

  // Extract sections
  const sections = extractSections($);

  return {
    url,
    title,
    content,
    sections,
    scrapedAt: new Date().toISOString(),
  };
}

export async function scrapeAll(urls: string[]): Promise<ScrapedDocument[]> {
  const capped = urls.slice(0, MAX_PAGES);
  const total = capped.length;
  const documents: ScrapedDocument[] = [];
  let skipped = 0;

  console.log(`\n🔍 Scraping Stripe documentation...`);

  for (let i = 0; i < total; i++) {
    const url = capped[i];
    const shortUrl = url.replace(/^https?:\/\//, "");

    try {
      const doc = await scrapePage(url);
      if (doc) {
        documents.push(doc);
        console.log(
          `  [${i + 1}/${total}] ${shortUrl} — ✅ "${doc.title}" (${doc.content.length.toLocaleString()} chars)`
        );
      }
    } catch (err: any) {
      skipped++;
      console.log(
        `  [${i + 1}/${total}] ${shortUrl} — ❌ ${err.message} (skipped)`
      );
    }

    // Rate limit
    if (i < total - 1) {
      await sleep(DELAY_MS);
    }
  }

  // Save intermediate JSON
  const dataDir = path.join(process.cwd(), "data");
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  const outPath = path.join(dataDir, "stripe-docs.json");
  fs.writeFileSync(outPath, JSON.stringify(documents, null, 2));

  console.log(
    `  Scraped ${documents.length}/${total} pages (${skipped} skipped). Saved to data/stripe-docs.json`
  );

  return documents;
}

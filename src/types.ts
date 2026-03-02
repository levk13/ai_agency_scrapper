export interface ScrapedDocument {
  url: string;
  title: string;
  content: string;
  sections: {
    heading: string;
    content: string;
  }[];
  scrapedAt: string;
}

export interface DocumentChunk {
  id: string;
  content: string;
  source: string;
  title: string;
  section: string;
  clientId: string;
}

export interface SearchDocument {
  id: string;
  content: string;
  embedding: number[];
  source: string;
  title: string;
  section: string;
  clientId: string;
}

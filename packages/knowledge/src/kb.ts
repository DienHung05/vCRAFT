import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { documentChunks, indexDocument, parseKbPage } from './index-document';
import type { Embedder, KnowledgeDocument, StoredContent, VectorStore } from './types';

/** The public help pages (`apps/web`), which show these same guides; each guide has an anchor there. */
const guide = (id: string) => ({ vi: `/vi/huong-dan#${id}`, en: `/en/guide#${id}` });

/**
 * The hand-written guides (docs/assistant-kb) and the page each one cites. Most cite their section of the
 * guide page, which everyone can read, rather than a signed-in area a guest cannot open.
 */
export const KB_PAGES = [
  { id: 'user-guide', url: guide('user-guide') },
  { id: 'accounts', url: guide('accounts') },
  {
    id: 'privacy',
    url: { vi: '/vi/chinh-sach-quyen-rieng-tu', en: '/en/privacy-policy' },
  },
  { id: 'browsing', url: guide('browsing') },
  { id: 'ordering', url: guide('ordering') },
  { id: 'quotation', url: guide('quotation') },
  { id: 'order-statuses', url: guide('order-statuses') },
  { id: 'studio', url: guide('studio') },
  { id: 'admin', url: { vi: '/vi/admin', en: '/en/admin' } },
  { id: 'qr-traceability', url: guide('qr-traceability') },
  { id: 'household-registration', url: guide('household-registration') },
  { id: 'bat-trang', url: guide('bat-trang') },
  { id: 'faq', url: { vi: '/vi/hoi-dap', en: '/en/faq' } },
] as const;

async function* kbDocuments(kbDir: string): AsyncGenerator<KnowledgeDocument> {
  for (const page of KB_PAGES) {
    for (const locale of ['vi', 'en'] as const) {
      const markdown = await readFile(join(kbDir, `${page.id}.${locale}.md`), 'utf8');
      yield parseKbPage(markdown, {
        sourceId: page.id,
        locale,
        url: page.url[locale],
        updatedAt: new Date(),
      });
    }
  }
}

/** Indexes the knowledge base pages from `docs/assistant-kb` (both languages); returns the chunk count. */
export async function ingestKnowledgeBase(
  store: VectorStore,
  embedder: Embedder,
  kbDir: string,
): Promise<number> {
  let chunks = 0;
  for await (const doc of kbDocuments(kbDir)) chunks += await indexDocument(store, embedder, doc);
  return chunks;
}

/**
 * Indexes only the guides whose stored text, title or link differs from the files, so a deploy can call it
 * every time and pay for embeddings only when a guide changed. Returns the ids it replaced.
 */
export async function refreshKnowledgeBase(
  store: VectorStore & StoredContent,
  embedder: Embedder,
  kbDir: string,
): Promise<string[]> {
  const replaced: string[] = [];
  for await (const doc of kbDocuments(kbDir)) {
    const stored = await store.storedChunks(doc.sourceType, doc.sourceId);
    const wanted = documentChunks(doc);
    const same =
      stored.length === wanted.length &&
      stored.every(
        (chunk, i) =>
          chunk.content === wanted[i] && chunk.title === doc.title && chunk.url === doc.url,
      );
    if (same) continue;
    await indexDocument(store, embedder, doc);
    replaced.push(doc.sourceId);
  }
  return replaced;
}

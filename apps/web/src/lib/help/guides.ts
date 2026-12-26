import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Locale } from '@vcraft/i18n';

/**
 * The guides in `docs/assistant-kb`, shown as pages. The Fox assistant answers from the same files, so what
 * it says and what a visitor reads never drift apart. The pages render per request (the CSP nonce), and
 * `next.config.ts` ships the files with them; each file is read once per server.
 */
const GUIDES_DIR = join(process.cwd(), '../../docs/assistant-kb');

/** The sections of `/huong-dan`, in reading order; each id is an anchor the Fox cites. */
export const GUIDE_IDS = [
  'user-guide',
  'browsing',
  'ordering',
  'quotation',
  'order-statuses',
  'accounts',
  'qr-traceability',
  'bat-trang',
  'household-registration',
  'studio',
] as const;
export type GuideId = (typeof GUIDE_IDS)[number] | 'faq';

export type GuideBlock =
  | { type: 'heading'; level: 2 | 3; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'list'; ordered: boolean; items: string[] };

export interface Guide {
  id: GuideId;
  title: string;
  blocks: GuideBlock[];
}

/** Parses the small markdown the guides are written in (see `docs/assistant-kb/README.md`). */
export function parseGuide(id: GuideId, markdown: string): Guide {
  const guide: Guide = { id, title: '', blocks: [] };
  for (const chunk of markdown.split(/\n\s*\n/)) {
    const lines = chunk.split('\n').filter((line) => line.trim());
    const [first = ''] = lines;
    const heading = /^(#{1,3})\s+(.+)$/.exec(first);
    if (heading) {
      const [, marks = '', text = ''] = heading;
      if (marks.length === 1) guide.title = text;
      else guide.blocks.push({ type: 'heading', level: marks.length === 2 ? 2 : 3, text });
      continue;
    }
    const item = /^(?:-|\d+\.)\s+(.+)$/;
    if (lines.length > 0 && lines.every((line) => item.test(line))) {
      guide.blocks.push({
        type: 'list',
        ordered: !first.startsWith('-'),
        items: lines.map((line) => item.exec(line)?.[1] ?? ''),
      });
    } else if (lines.length > 0) {
      guide.blocks.push({ type: 'paragraph', text: lines.join(' ') });
    }
  }
  return guide;
}

const cache = new Map<string, Promise<Guide>>();

export function readGuide(id: GuideId, locale: Locale): Promise<Guide> {
  const file = `${id}.${locale}.md`;
  const known = cache.get(file);
  if (known) return known;
  const guide = readFile(join(GUIDES_DIR, file), 'utf8').then((text) => parseGuide(id, text));
  cache.set(file, guide);
  // A failed read is not kept: the next visitor tries again.
  guide.catch(() => cache.delete(file));
  return guide;
}

export interface FaqGroup {
  id: string;
  title: string;
  questions: { title: string; blocks: GuideBlock[] }[];
}

/** The FAQ file as groups (`##`) of questions (`###`). */
export function faqGroups(guide: Guide): FaqGroup[] {
  const groups: FaqGroup[] = [];
  for (const block of guide.blocks) {
    const group = groups.at(-1);
    if (block.type === 'heading' && block.level === 2)
      groups.push({ id: `nhom-${groups.length + 1}`, title: block.text, questions: [] });
    else if (block.type === 'heading') group?.questions.push({ title: block.text, blocks: [] });
    else group?.questions.at(-1)?.blocks.push(block);
  }
  return groups;
}

/** The plain text of a block, for search engines. */
export const plainText = (blocks: readonly GuideBlock[]) =>
  blocks
    .flatMap((block) => (block.type === 'list' ? block.items : [block.text]))
    .join(' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replaceAll('**', '');

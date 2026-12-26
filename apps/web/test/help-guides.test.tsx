import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathnames } from '@vcraft/i18n';
import { describe, expect, it } from 'vitest';
import { GuideText } from '@/features/help/guide-text';
import { faqGroups, GUIDE_IDS, parseGuide, plainText, readGuide } from '@/lib/help/guides';
import { renderVi } from './render';

const DIR = join(process.cwd(), '../../docs/assistant-kb');
const files = readdirSync(DIR).filter((name) => /\.(vi|en)\.md$/.test(name));

/** `/vi/don-hang` or `/en/orders` as the pages are really served; dynamic parts match any value. */
function isRoute(path: string): boolean {
  const [, locale, ...rest] = path.split('/');
  const wanted = `/${rest.join('/')}`;
  return Object.values(pathnames).some((entry) => {
    const pattern = typeof entry === 'string' ? entry : entry[locale as 'vi' | 'en'];
    return new RegExp(`^${pattern.replace(/\[[^\]]+\]/g, '[^/]+')}$`).test(wanted);
  });
}

describe('the guides', () => {
  it.each(files)('%s links only to real pages of its own language', (name) => {
    const locale = name.split('.')[1];
    const text = readFileSync(join(DIR, name), 'utf8');
    for (const [, url = ''] of text.matchAll(/\]\(([^)]+)\)/g)) {
      expect(url.startsWith(`/${locale}`), `${name}: ${url}`).toBe(true);
      expect(isRoute(url.replace(/[?#].*$/, '')), `${name}: ${url}`).toBe(true);
    }
  });

  it('has every section of the guide page in both languages, with the same outline', async () => {
    for (const id of [...GUIDE_IDS, 'faq'] as const) {
      const [vi, en] = await Promise.all([readGuide(id, 'vi'), readGuide(id, 'en')]);
      expect(vi.title).not.toBe('');
      expect(en.title).not.toBe('');
      const outline = (guide: typeof vi) =>
        guide.blocks.flatMap((b) => (b.type === 'heading' ? [b.level] : []));
      expect(outline(en), id).toEqual(outline(vi));
    }
  });

  it('answers every question of the FAQ', async () => {
    const groups = faqGroups(await readGuide('faq', 'vi'));
    expect(groups.length).toBeGreaterThan(3);
    for (const group of groups)
      for (const question of group.questions)
        expect(plainText(question.blocks), question.title).not.toBe('');
  });

  it('are shipped with the server that renders them', () => {
    expect(existsSync(DIR)).toBe(true);
    expect(readFileSync(join(process.cwd(), 'next.config.ts'), 'utf8')).toContain(
      "'../../docs/assistant-kb/*.md'",
    );
  });
});

describe('GuideText', () => {
  it('renders lists, bold text and links, and no raw marks', () => {
    const guide = parseGuide(
      'faq',
      '# Tựa\n\n## Nhóm\n\nBấm **Mua** ở [sản phẩm](/vi/san-pham).\n\n1. Một\n2. Hai\n\n- Ba',
    );
    expect(guide.title).toBe('Tựa');
    const { container } = renderVi(<GuideText blocks={guide.blocks} />);
    expect(container.querySelector('strong')?.textContent).toBe('Mua');
    expect(container.querySelector('a')?.getAttribute('href')).toBe('/vi/san-pham');
    expect(container.querySelectorAll('ol li')).toHaveLength(2);
    expect(container.querySelectorAll('ul li')).toHaveLength(1);
    expect(container.textContent).not.toMatch(/\*\*|\]\(|##/);
  });
});

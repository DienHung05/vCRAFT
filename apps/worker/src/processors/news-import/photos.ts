import type { FeedItem } from './feed';

/** A photo we may republish, with what the credit page needs. */
export interface PhotoChoice {
  url: string;
  title: string;
  author: string;
  license: string;
  licenseUrl: string;
  sourceUrl: string;
  /** Where the choice came from: the story's own image or a picked Commons file. */
  origin: 'feed' | 'commons';
  description: string;
}

/**
 * Licences that let us republish with credit: public domain, CC0, CC BY and CC BY-SA. NC and ND variants,
 * "all rights reserved" and anything unrecognised do not count.
 */
export function isReusableLicense(text: string | null | undefined): boolean {
  if (!text) return false;
  const value = text.toLowerCase();
  if (/(^|[\s/-])(nc|nd)([\s/-]|$)|noncommercial|no-?derivs|all rights reserved/.test(value))
    return false;
  return (
    /creativecommons\.org\/publicdomain\/(zero|mark)/.test(value) ||
    /creativecommons\.org\/licenses\/by(-sa)?\//.test(value) ||
    /^(cc0|public domain|pd\b|cc[ -]by(-sa)?\b)/.test(value.trim())
  );
}

export interface CommonsCandidate {
  title: string;
  url: string;
  mime: string;
  author: string;
  license: string;
  licenseUrl: string;
  sourceUrl: string;
  description: string;
}

/**
 * The photo for a story: its own image only when the feed states a reusable licence; otherwise the first
 * openly licensed Commons candidate (a JPEG, PNG or WebP with a licence URL and an author); otherwise none.
 */
export function choosePhoto(
  item: Pick<FeedItem, 'imageUrl' | 'imageLicense' | 'link' | 'title'>,
  publisher: string,
  candidates: readonly CommonsCandidate[],
): PhotoChoice | null {
  if (item.imageUrl && isReusableLicense(item.imageLicense)) {
    const license = item.imageLicense as string;
    return {
      url: item.imageUrl,
      title: item.title,
      author: publisher,
      license: /^https?:/i.test(license) ? 'Creative Commons' : license,
      licenseUrl: /^https?:/i.test(license) ? license : item.link,
      sourceUrl: item.link,
      origin: 'feed',
      description: item.title,
    };
  }
  const open = candidates.find(
    (c) =>
      /^image\/(jpeg|png|webp)$/.test(c.mime) &&
      isReusableLicense(c.license) &&
      c.author.trim() !== '' &&
      /^https:\/\//.test(c.licenseUrl) &&
      /^https:\/\//.test(c.sourceUrl),
  );
  return open ? { ...open, origin: 'commons' } : null;
}

const COMMONS_API = 'https://commons.wikimedia.org/w/api.php';

const plain = (html: string | undefined) =>
  (html ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();

interface CommonsPage {
  title: string;
  imageinfo?: Array<{
    thumburl?: string;
    url: string;
    mime: string;
    descriptionurl: string;
    extmetadata?: Record<string, { value?: string } | undefined>;
  }>;
}

/** Parse a Commons `query` response into candidates; pure so it can be tested with a fixture. */
export function parseCommonsResponse(body: unknown): CommonsCandidate[] {
  const pages = Object.values(
    ((body as { query?: { pages?: Record<string, CommonsPage> } })?.query?.pages ?? {}) as Record<
      string,
      CommonsPage
    >,
  );
  const out: CommonsCandidate[] = [];
  for (const page of pages) {
    const info = page.imageinfo?.[0];
    if (!info) continue;
    const meta = info.extmetadata ?? {};
    out.push({
      title: page.title,
      url: info.thumburl ?? info.url,
      mime: info.mime,
      author: plain(meta.Artist?.value),
      license: plain(meta.LicenseShortName?.value),
      // Commons gives the CC0 deed as http://, which every open-licence check here would refuse.
      licenseUrl: plain(meta.LicenseUrl?.value).replace(
        /^http:\/\/(?=creativecommons\.org\/)/,
        'https://',
      ),
      sourceUrl: info.descriptionurl,
      description: plain(meta.ImageDescription?.value),
    });
  }
  return out;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * The named Commons files, in the order asked and all in one request: the API answers 429 after a few calls in
 * a row. It is asked once more after the wait it names (at most a minute). Throws when there is no answer, so
 * the caller can log why a story has no photo.
 */
export async function fetchCommonsFiles(
  files: readonly string[],
  fetchImpl: typeof fetch = fetch,
  wait: (ms: number) => Promise<void> = sleep,
): Promise<CommonsCandidate[]> {
  const titles = files.map((file) => `File:${file}`);
  const params = new URLSearchParams({
    action: 'query',
    format: 'json',
    titles: titles.join('|'),
    prop: 'imageinfo',
    iiprop: 'url|mime|extmetadata',
    iiurlwidth: '1280',
    origin: '*',
  });
  const ask = () =>
    fetchImpl(`${COMMONS_API}?${params}`, {
      headers: { 'user-agent': 'vCraftNewsImport/1.0 (village news; contact via site)' },
      signal: AbortSignal.timeout(10_000),
    });
  let res = await ask();
  if (res.status === 429) {
    const seconds = Number(res.headers.get('retry-after')) || 30;
    await wait(Math.min(seconds + 1, 60) * 1000);
    res = await ask();
  }
  if (!res.ok) throw new Error(`Commons answered http ${res.status}`);
  const body = (await res.json()) as { error?: { code?: string } };
  if (body.error) throw new Error(`Commons answered ${body.error.code}`);
  const found = parseCommonsResponse(body);
  return titles.flatMap((title) => found.find((photo) => photo.title === title) ?? []);
}

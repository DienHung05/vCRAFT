import { createHash, randomUUID } from 'node:crypto';
import type { MikroORM } from '@mikro-orm/core';
import { AppUser, MediaAsset, MediaLink, News, queueKnowledgeChange } from '@vcraft/database';
import type { NewsOrigin } from '@vcraft/domain';
import type { ObjectStorage } from '@vcraft/storage';
import { slugify } from '@vcraft/utils';
import { processMediaAsset } from '../media/process-media';
import type { NewsImportConfig } from './config';
import { duplicateOf } from './dedup';
import { type FeedItem, parseFeed } from './feed';
import {
  buildFillerPrompt,
  FILLER_TOPICS,
  type FillerTopic,
  fillerBody,
  needsFiller,
  parseFillerArticle,
  withCurrentAddress,
} from './filler';
import type { NewsLlm } from './llm';
import { type CommonsCandidate, choosePhoto, fetchCommonsFiles, type PhotoChoice } from './photos';
import { relevance } from './relevance';
import { fetchCapped } from './safe-fetch';
import { storyText } from './text';
import { PHOTO_VILLAGE, STORY_PHOTOS, TOPIC_PHOTOS, type VillagePhoto } from './village-photos';

export interface NewsJobLogger {
  log(message: string): void;
  warn(message: string): void;
}

export interface NewsImportDeps {
  orm: MikroORM;
  storage: ObjectStorage;
  llm: NewsLlm | null;
  config: NewsImportConfig;
  logger: NewsJobLogger;
  fetchImpl?: typeof fetch;
  now?: Date;
  /** Looks up named Commons files; replaceable in tests so nothing touches the network. */
  loadPhotos?: (files: readonly string[]) => Promise<CommonsCandidate[]>;
}

export interface NewsImportReport {
  fetched: number;
  imported: number;
  generated: number;
  /** Generated stories that got their cover, or a right one, in this run. */
  covers: number;
  skipped: Record<string, number>;
  feedErrors: number;
}

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_FEED_BYTES = 2 * 1024 * 1024;
const DAY_MS = 24 * 60 * 60 * 1000;

const bump = (counts: Record<string, number>, reason: string) => {
  counts[reason] = (counts[reason] ?? 0) + 1;
};

async function fetchFeed(
  url: string,
  fetchImpl: typeof fetch,
): Promise<{ items: FeedItem[] } | { error: string }> {
  try {
    const res = await fetchCapped(url, {
      accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml',
      maxBytes: MAX_FEED_BYTES,
      timeoutMs: 15_000,
      fetchImpl,
    });
    if (!res.ok) return { error: `http ${res.status}` };
    return { items: parseFeed(res.text()) };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

async function uniqueSlug(orm: MikroORM, title: string): Promise<string> {
  const base = slugify(title, 170) || 'tin';
  for (let suffix = 1; ; suffix++) {
    const candidate = suffix === 1 ? base : `${base}-${suffix}`;
    const taken = await orm.em.fork().findOne(News, { slug: candidate }, { fields: ['id'] });
    if (!taken) return candidate;
  }
}

/** Download a photo, store it through the media pipeline and credit it. Returns the asset id, or null on any failure. */
async function ingestPhoto(
  deps: NewsImportDeps,
  photo: PhotoChoice,
  ownerId: string,
): Promise<string | null> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  try {
    const res = await fetchCapped(photo.url, {
      maxBytes: MAX_IMAGE_BYTES,
      timeoutMs: 20_000,
      fetchImpl,
    });
    const mime = res.contentType.split(';')[0]?.trim() ?? '';
    if (!res.ok || !/^image\/(jpeg|png|webp)$/.test(mime)) return null;
    const bytes = res.bytes;
    if (bytes.byteLength === 0) return null;
    const id = randomUUID();
    const em = deps.orm.em.fork();
    const asset = em.create(MediaAsset, {
      id,
      ownerId,
      purpose: 'PRODUCT',
      visibility: 'PUBLIC',
      status: 'PROCESSING',
      mimeType: mime,
      sizeBytes: bytes.byteLength,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      originalKey: `originals/${ownerId}/${id}`,
      altText: photo.description.slice(0, 500) || null,
      credit: {
        title: photo.title,
        author: photo.author,
        license: photo.license,
        licenseUrl: photo.licenseUrl,
        sourceUrl: photo.sourceUrl,
      },
    });
    await deps.storage.put({
      bucket: 'private',
      key: asset.originalKey,
      body: bytes,
      contentType: mime,
    });
    await em.flush();
    await processMediaAsset({ orm: deps.orm, storage: deps.storage }, id);
    const done = await deps.orm.em.fork().findOne(MediaAsset, id);
    return done?.status === 'READY' ? id : null;
  } catch (error) {
    deps.logger.warn(`photo ${photo.url} not ingested: ${(error as Error).message}`);
    return null;
  }
}

interface StoryPhoto {
  photo: PhotoChoice | null;
  altVi: string;
  altEn: string;
}

interface NewStory {
  title: string;
  summary: string;
  body: string;
  /** Start of the slug; the filler uses its topic key so a topic is not written twice. */
  slugBase?: string;
  category: 'GENERAL' | 'CRAFT_STORY';
  origin: NewsOrigin;
  publishedAt: Date;
  source?: { name: string; url: string; publishedAt: Date | null };
  /** Left out for a generated story: `coverGeneratedStories` adds it. */
  cover?: (StoryPhoto & { photo: PhotoChoice; ownerId: string }) | null;
}

const escapeHtml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Store one story and its cover; the cover is skipped, never fatal, when no photo can be ingested. */
async function saveStory(deps: NewsImportDeps, story: NewStory): Promise<string> {
  const { cover } = story;
  const assetId = cover ? await ingestPhoto(deps, cover.photo, cover.ownerId) : null;
  const em = deps.orm.em.fork();
  const slug = await uniqueSlug(deps.orm, story.slugBase ?? story.title);
  const bodyHtml = story.body
    .split(/\n{2,}/)
    .map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`)
    .join('');
  const news = em.create(News, {
    slug,
    title: story.title.slice(0, 200),
    summary: story.summary.slice(0, 500),
    body: story.body,
    bodyHtml,
    category: story.category,
    status: deps.config.publish ? 'PUBLISHED' : 'DRAFT',
    publishedAt: deps.config.publish ? story.publishedAt : null,
    origin: story.origin,
    sourceName: story.source?.name.slice(0, 120) ?? null,
    sourceUrl: story.source?.url.slice(0, 500) ?? null,
    sourcePublishedAt: story.source?.publishedAt ?? null,
  });
  if (news.status === 'PUBLISHED' && news.publishedAt && news.publishedAt <= new Date())
    news.indexedAt = new Date();
  if (assetId && cover)
    em.create(MediaLink, {
      media: em.getReference(MediaAsset, assetId),
      targetType: 'NEWS',
      targetId: news.id,
      role: 'COVER',
      altText: cover.altVi,
      altEn: cover.altEn,
    });
  queueKnowledgeChange(em, 'NEWS', news.id);
  await em.flush();
  return news.id;
}

const loadPhotos = (deps: NewsImportDeps, picks: readonly VillagePhoto[]) => {
  const files = picks.map((pick) => pick.file);
  return deps.loadPhotos ? deps.loadPhotos(files) : fetchCommonsFiles(files, deps.fetchImpl);
};

/** The cover of every news item that has one, by news id. */
async function newsCovers(deps: NewsImportDeps): Promise<Map<string, MediaLink>> {
  const links = await deps.orm.em
    .fork()
    .find(MediaLink, { targetType: 'NEWS', role: 'COVER' }, { populate: ['media'] });
  return new Map(links.map((link) => [link.targetId, link]));
}

/**
 * The photo of an imported story: its own when the feed licence allows it, otherwise a picked view of the
 * village it is about, one no other story shows while there is one left. A story about another place gets none.
 */
async function storyPhoto(
  deps: NewsImportDeps,
  item: FeedItem,
  publisher: string,
): Promise<StoryPhoto> {
  const own = choosePhoto(item, publisher, []);
  if (own)
    return { photo: own, altVi: `Ảnh của bài “${item.title}”`, altEn: `Photo of “${item.title}”` };
  const none = { photo: null, altVi: '', altEn: '' };
  if (relevance(item, { ...deps.config, villages: [PHOTO_VILLAGE] }) !== 'relevant') return none;
  try {
    const used = new Set([...(await newsCovers(deps)).values()].map((l) => l.media.credit?.title));
    const unused = STORY_PHOTOS.filter((pick) => !used.has(`File:${pick.file}`));
    const picks = unused.length > 0 ? unused : STORY_PHOTOS;
    const photo = choosePhoto(item, publisher, await loadPhotos(deps, picks));
    const pick = picks.find((p) => `File:${p.file}` === photo?.title);
    return photo && pick ? { photo, altVi: pick.altVi, altEn: pick.altEn } : none;
  } catch (error) {
    deps.logger.warn(`news import: no photo for "${item.title}": ${(error as Error).message}`);
    return none;
  }
}

/**
 * Gives each generated story the photo picked for its topic: one that has no cover yet, because Commons did not
 * answer when it was written, or that shows another picture. A story an administrator has saved (its version
 * moved on) is left as they made it.
 */
async function coverGeneratedStories(deps: NewsImportDeps, ownerId: string): Promise<number> {
  const { logger } = deps;
  try {
    const stories = await deps.orm.em
      .fork()
      .find(News, { origin: 'GENERATED', version: 1 }, { fields: ['slug'] });
    if (stories.length === 0) return 0;
    const covers = await newsCovers(deps);
    const wrong = stories.flatMap(({ id, slug }) => {
      const topic = FILLER_TOPICS.find(({ key }) => slug.startsWith(key));
      const pick = topic && TOPIC_PHOTOS[topic.key];
      return pick && covers.get(id)?.media.credit?.title !== `File:${pick.file}`
        ? [{ id, pick }]
        : [];
    });
    if (wrong.length === 0) return 0;
    const found = await loadPhotos(
      deps,
      wrong.map(({ pick }) => pick),
    );
    let done = 0;
    for (const { id, pick } of wrong) {
      const candidates = found.filter((photo) => photo.title === `File:${pick.file}`);
      const photo = choosePhoto(
        { imageUrl: null, imageLicense: null, link: '', title: '' },
        '',
        candidates,
      );
      const assetId = photo && (await ingestPhoto(deps, photo, ownerId));
      if (!assetId) {
        logger.warn(`filler: no usable photo "${pick.file}"`);
        continue;
      }
      const em = deps.orm.em.fork();
      const place = { targetType: 'NEWS', targetId: id, role: 'COVER' } as const;
      const cover = {
        media: em.getReference(MediaAsset, assetId),
        altText: pick.altVi,
        altEn: pick.altEn,
      };
      const link = await em.findOne(MediaLink, place);
      if (link) em.assign(link, cover);
      else em.create(MediaLink, { ...place, ...cover });
      await em.flush();
      done++;
    }
    return done;
  } catch (error) {
    logger.warn(`filler: covers not checked: ${(error as Error).message}`);
    return 0;
  }
}

/**
 * Corrects the old address in generated stories written before `withCurrentAddress`, and tells the Fox to read
 * them again. A story an administrator saved is left alone. Runs after the cover check, which skips a story once
 * this update has moved its version on.
 */
async function correctGeneratedStories({ orm, logger }: NewsImportDeps): Promise<void> {
  try {
    const stories = await orm.em.fork().find(News, { origin: 'GENERATED', version: 1 });
    for (const story of stories) {
      const body = withCurrentAddress(story.body);
      if (body === story.body) continue;
      const bodyHtml = story.bodyHtml ? withCurrentAddress(story.bodyHtml) : null;
      await orm.em.fork().transactional(async (em) => {
        const row = { id: story.id, version: 1 };
        if ((await em.nativeUpdate(News, row, { body, bodyHtml, updatedAt: new Date() })) === 0)
          return;
        queueKnowledgeChange(em, 'NEWS', story.id);
        logger.log(`filler: corrected the village address in "${story.slug}"`);
      });
    }
  } catch (error) {
    logger.warn(`filler: address not checked: ${(error as Error).message}`);
  }
}

/**
 * One run of the automatic import (GH#314). Fetches every configured feed (a bad feed is logged and skipped),
 * keeps stories about a covered village and craft, drops duplicates by canonical URL and near-identical title,
 * and stores at most `maxPerRun` new items with publisher, link and the original date. Then, when few stories
 * were published in the last 30 days, the filler may add evergreen articles. Never throws.
 */
export async function runNewsImport(deps: NewsImportDeps): Promise<NewsImportReport> {
  const report: NewsImportReport = {
    fetched: 0,
    imported: 0,
    generated: 0,
    covers: 0,
    skipped: {},
    feedErrors: 0,
  };
  const { config, logger } = deps;
  const fetchImpl = deps.fetchImpl ?? fetch;
  const now = deps.now ?? new Date();
  try {
    const admin = await deps.orm.em.fork().findOne(AppUser, { role: 'ADMIN' }, { fields: ['id'] });
    if (!admin) {
      logger.warn('news import: no administrator account to own the photos, nothing done');
      return report;
    }
    const known = (
      await deps.orm.em
        .fork()
        .find(
          News,
          {},
          { fields: ['title', 'sourceUrl'], orderBy: { createdAt: 'desc' }, limit: 3000 },
        )
    ).map((n) => ({ url: n.sourceUrl ?? null, title: n.title }));

    const candidates: Array<{ item: FeedItem; publisher: string }> = [];
    for (const feed of config.feeds) {
      const result = await fetchFeed(feed.url, fetchImpl);
      if ('error' in result) {
        report.feedErrors++;
        logger.warn(`news import: feed ${feed.url} failed: ${result.error}`);
        continue;
      }
      report.fetched += result.items.length;
      for (const item of result.items) candidates.push({ item, publisher: feed.publisher });
    }

    for (const { item, publisher } of candidates) {
      if (report.imported >= config.maxPerRun) {
        bump(report.skipped, 'run-limit');
        continue;
      }
      const verdict = relevance(item, config);
      if (verdict !== 'relevant') {
        bump(report.skipped, verdict);
        continue;
      }
      const duplicate = duplicateOf(item, known);
      if (duplicate) {
        bump(report.skipped, duplicate);
        continue;
      }
      try {
        const text = await storyText(deps.llm, item, publisher);
        const { photo, altVi, altEn } = await storyPhoto(deps, item, publisher);
        await saveStory(deps, {
          title: item.title,
          ...text,
          category: 'GENERAL',
          origin: 'IMPORTED',
          publishedAt: item.publishedAt && item.publishedAt <= now ? item.publishedAt : now,
          source: { name: publisher, url: item.link, publishedAt: item.publishedAt },
          cover: photo && { photo, altVi, altEn, ownerId: admin.id },
        });
        known.push({ url: item.link, title: item.title });
        report.imported++;
      } catch (error) {
        bump(report.skipped, 'error');
        logger.warn(`news import: "${item.title}" failed: ${(error as Error).message}`);
      }
    }

    report.generated = await runFiller(deps);
    report.covers = await coverGeneratedStories(deps, admin.id);
    await correctGeneratedStories(deps);
  } catch (error) {
    logger.warn(`news import aborted: ${(error as Error).message}`);
  }
  logger.log(
    `news import: fetched ${report.fetched}, imported ${report.imported}, generated ${report.generated}, covers ${report.covers}, skipped ${JSON.stringify(report.skipped)}, feed errors ${report.feedErrors}`,
  );
  return report;
}

/** Evergreen articles when fewer than the threshold of stories went live in the last 30 days; skipped without an LLM. */
async function runFiller(deps: NewsImportDeps): Promise<number> {
  const { config, llm, logger } = deps;
  const now = deps.now ?? new Date();
  if (!llm) return 0;
  const since = new Date(now.getTime() - 30 * DAY_MS);
  const recent = await deps.orm.em
    .fork()
    .count(News, { status: 'PUBLISHED', publishedAt: { $gte: since, $lte: now } });
  if (!needsFiller(recent, config.fillerThreshold)) return 0;
  const generatedSlugs = (
    await deps.orm.em.fork().find(News, { origin: 'GENERATED' }, { fields: ['slug'] })
  ).map((n) => n.slug);
  let created = 0;
  const missing = config.fillerThreshold - recent;
  for (const topic of FILLER_TOPICS as readonly FillerTopic[]) {
    if (created >= missing) break;
    if (generatedSlugs.some((slug) => slug.startsWith(topic.key))) continue;
    try {
      const article = parseFillerArticle(await llm.completeJson(buildFillerPrompt(topic)));
      if (!article) {
        logger.warn(`filler: unusable answer for "${topic.key}"`);
        continue;
      }
      await saveStory(deps, {
        title: article.title,
        slugBase: topic.key,
        summary: article.summary,
        body: fillerBody(article),
        category: 'CRAFT_STORY',
        origin: 'GENERATED',
        publishedAt: now,
      });
      created++;
    } catch (error) {
      logger.warn(`filler: "${topic.key}" failed: ${(error as Error).message}`);
    }
  }
  return created;
}

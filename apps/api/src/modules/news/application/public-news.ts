import type { FilterQuery } from '@mikro-orm/core';
import type { News } from '@vcraft/database';
import type { NewsVisibility } from '@vcraft/domain';

/** Published, past its scheduled time, and in the given scope. */
export const liveNews = (visibility: NewsVisibility): FilterQuery<News>[] => [
  { status: 'PUBLISHED', visibility, publishedAt: { $lte: new Date() } },
];

/** What the public list shows: live public items, a household's own only while it is approved. */
export const publicNews = (): FilterQuery<News>[] => [
  ...liveNews('PUBLIC'),
  { $or: [{ household: null }, { household: { status: 'APPROVED' } }] },
];

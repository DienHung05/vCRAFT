import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { MikroORM } from '@mikro-orm/core';
import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import type { NewsLiveEvent } from '@vcraft/contracts';
import { News } from '@vcraft/database';
import {
  LIVE_CHECK_MS,
  LIVE_HEARTBEAT_MS,
  LIVE_MAX_MS,
  sleep,
} from '../../../common/http/live-stream';
import { publicNews } from './public-news';

const RETRY_MS = 1_000;

/**
 * Tells open pages that the public news changed. All viewers share one check of the database every few seconds,
 * which runs only while somebody is watching, so the cost does not grow with the audience. It sees stories the
 * worker imports, scheduled ones that come due and writes of other instances; `poke` skips the wait for a write
 * made on this instance.
 */
@Injectable()
export class NewsLive implements OnModuleDestroy {
  private readonly logger = new Logger('NewsLive');
  private readonly changes = new EventEmitter().setMaxListeners(0);
  private viewers = 0;
  private timer: NodeJS.Timeout | null = null;
  private version: string | null = null;
  private checking: Promise<void> | null = null;

  constructor(private readonly orm: MikroORM) {}

  onModuleDestroy(): void {
    this.stop();
  }

  /** Looks at once; for a write that was just committed here. */
  poke(): void {
    if (this.viewers > 0) void this.check(true);
  }

  /** SSE lines: the current version first, then every new one, until the stream recycles (`max`). */
  async *stream(
    signal: AbortSignal,
    timing = { check: LIVE_CHECK_MS, heartbeat: LIVE_HEARTBEAT_MS, max: LIVE_MAX_MS },
  ): AsyncGenerator<string> {
    const until = Date.now() + timing.max;
    let sent: string | null = null;
    this.viewers++;
    try {
      yield `retry: ${RETRY_MS}\n\n`;
      // The version left from an earlier audience may be old.
      if (!this.timer) {
        this.timer = setInterval(() => void this.check(), timing.check);
        this.version = null;
      }
      if (this.version === null) await this.check();
      while (!signal.aborted) {
        if (this.version !== null && this.version !== sent) {
          sent = this.version;
          yield `data: ${JSON.stringify({ version: sent } satisfies NewsLiveEvent)}\n\n`;
          continue;
        }
        const left = until - Date.now();
        if (left <= 0) return;
        await this.changed(Math.min(timing.heartbeat, left), signal);
        if (this.version === sent) yield ': ping\n\n';
      }
    } finally {
      this.viewers--;
      if (this.viewers === 0) this.stop();
    }
  }

  private stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Resolves on the next change, after `ms`, or on abort. */
  private async changed(ms: number, signal: AbortSignal): Promise<void> {
    const woken = new AbortController();
    const wake = () => woken.abort();
    this.changes.once('change', wake);
    try {
      await sleep(ms, AbortSignal.any([signal, woken.signal]));
    } finally {
      this.changes.off('change', wake);
    }
  }

  /** One check at a time. `again` waits for a running one first, since it may have read before the write. */
  private async check(again = false): Promise<void> {
    if (this.checking) {
      await this.checking;
      if (!again) return;
    }
    this.checking ??= this.read().finally(() => {
      this.checking = null;
    });
    await this.checking;
  }

  private async read(): Promise<void> {
    try {
      const em = this.orm.em.fork();
      const where = { $and: publicNews() };
      const [count, newest] = await Promise.all([
        em.count(News, where),
        em.findOne(News, where, { orderBy: { updatedAt: 'desc' }, fields: ['updatedAt'] }),
      ]);
      const version = createHash('sha256')
        .update(`${count}:${newest?.updatedAt.toISOString() ?? ''}`)
        .digest('base64url')
        .slice(0, 16);
      if (version === this.version) return;
      this.version = version;
      this.changes.emit('change');
    } catch (error) {
      this.logger.warn(`news check failed: ${error instanceof Error ? error.message : error}`);
    }
  }
}

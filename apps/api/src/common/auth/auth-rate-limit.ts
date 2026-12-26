import { createHash } from 'node:crypto';
import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { Redis } from 'ioredis';
import { AppError } from '../errors/app-error';

const INCREMENT =
  "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],ARGV[1]); end; return n";

type Operation = 'sign-in' | 'sign-up' | 'availability' | 'checkout' | 'order-access';

/**
 * Attempts per window. An account (or email) keeps a strict limit, which is what stops password guessing. The
 * limit per IP only stops a flood: in production these calls arrive through the web's rewrite, so the address is
 * one of a few Vercel egress addresses shared by every visitor, not the visitor's own.
 */
const LIMITS: Record<Operation, { ttl: number; perIp: number; perAccount: number }> = {
  'sign-in': { ttl: 60, perIp: 300, perAccount: 15 },
  'sign-up': { ttl: 300, perIp: 150, perAccount: 5 },
  availability: { ttl: 60, perIp: 1_200, perAccount: 60 },
  // Retail orders of guests (ADR-0030): per phone number when ordering, per order code when opening a receipt.
  checkout: { ttl: 600, perIp: 600, perAccount: 10 },
  'order-access': { ttl: 60, perIp: 3_000, perAccount: 90 },
};

/** How long one request waits for Redis to come back before it is refused. */
const READY_TIMEOUT_MS = 2_000;

/** Shared limits in production. Redis failure closes the endpoint instead of disabling protection. */
@Injectable()
export class AuthRateLimit implements OnModuleDestroy {
  private readonly redis = process.env.REDIS_URL
    ? new Redis(process.env.REDIS_URL, {
        lazyConnect: true,
        maxRetriesPerRequest: 1,
        enableOfflineQueue: false,
      })
    : null;
  private readonly local = new Map<string, { count: number; expires: number }>();

  /**
   * Resolves once Redis accepts commands. The outcome of an earlier attempt is never reused: ioredis keeps
   * reconnecting by itself, so a request made after Redis came back must work without restarting the API.
   */
  private async ready(redis: Redis): Promise<void> {
    if (redis.status === 'ready') return;
    if (redis.status === 'wait') redis.connect().catch(() => undefined);
    await new Promise<void>((resolve, reject) => {
      const settle = (done: () => void) => {
        clearTimeout(timer);
        redis.off('ready', onReady);
        done();
      };
      const onReady = () => settle(resolve);
      const timer = setTimeout(
        () => settle(() => reject(new Error('Redis is not ready'))),
        READY_TIMEOUT_MS,
      );
      redis.once('ready', onReady);
    });
  }

  async check(ip: string, operation: Operation, identifier?: string) {
    const { ttl, perIp, perAccount } = LIMITS[operation];
    const subjects = [{ subject: `ip:${ip}`, limit: perIp }];
    if (identifier)
      subjects.push({
        subject: `account:${identifier.trim().toLowerCase()}`,
        limit: perAccount,
      });
    for (const { subject, limit } of subjects) {
      const hash = createHash('sha256').update(subject).digest('hex');
      const key = `auth:rate:${operation}:${hash}`;
      let count: number;
      try {
        if (this.redis) {
          await this.ready(this.redis);
          count = Number(await this.redis.eval(INCREMENT, 1, key, ttl));
        } else {
          if (process.env.NODE_ENV === 'production') throw new Error('Redis required');
          const now = Date.now();
          for (const [entryKey, entry] of this.local)
            if (entry.expires <= now) this.local.delete(entryKey);
          const entry = this.local.get(key) ?? { count: 0, expires: now + ttl * 1000 };
          count = ++entry.count;
          this.local.set(key, entry);
        }
      } catch {
        throw new AppError('SERVICE_UNAVAILABLE');
      }
      if (!Number.isFinite(count)) throw new AppError('SERVICE_UNAVAILABLE');
      if (count > limit) throw new AppError('RATE_LIMITED');
    }
  }

  onModuleDestroy() {
    this.redis?.disconnect();
  }
}

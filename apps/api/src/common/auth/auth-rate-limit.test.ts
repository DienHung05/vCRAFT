import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthRateLimit } from './auth-rate-limit';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

/** ioredis as the limiter sees it: the first `connect()` fails, then it reconnects by itself. */
const redis = vi.hoisted(() => ({ clients: [] as { comeBack: () => void }[] }));
vi.mock('ioredis', async () => {
  const { EventEmitter } = await import('node:events');
  class Redis extends EventEmitter {
    status = 'wait';
    private count = 0;
    constructor() {
      super();
      redis.clients.push(this);
    }
    async connect() {
      this.status = 'reconnecting';
      throw new Error('Connection is closed.');
    }
    comeBack() {
      this.status = 'ready';
      this.emit('ready');
    }
    async eval() {
      return ++this.count;
    }
    disconnect() {}
  }
  return { Redis };
});

describe('Password authentication limits', () => {
  it('limits one IP even when the submitted username changes', async () => {
    vi.stubEnv('REDIS_URL', '');
    const limits = new AuthRateLimit();
    for (let attempt = 0; attempt < 300; attempt++)
      await limits.check('192.0.2.1', 'sign-in', `user${attempt}`);
    await expect(limits.check('192.0.2.1', 'sign-in', 'another')).rejects.toMatchObject({
      code: 'RATE_LIMITED',
    });
    await expect(limits.check('192.0.2.2', 'sign-in', 'different')).resolves.toBeUndefined();
  });

  it('limits one account sooner than the address a whole room shares', async () => {
    vi.stubEnv('REDIS_URL', '');
    const limits = new AuthRateLimit();
    for (let attempt = 0; attempt < 15; attempt++)
      await limits.check('192.0.2.1', 'sign-in', 'pottery.buyer');
    await expect(limits.check('192.0.2.9', 'sign-in', 'Pottery.Buyer')).rejects.toMatchObject({
      code: 'RATE_LIMITED',
    });
    await expect(limits.check('192.0.2.1', 'sign-in', 'someone.else')).resolves.toBeUndefined();
  });

  it('works again once Redis is back, without restarting the API', async () => {
    vi.useFakeTimers();
    vi.stubEnv('REDIS_URL', 'redis://redis.test');
    const limits = new AuthRateLimit();
    const refused = expect(limits.check('192.0.2.1', 'sign-in')).rejects.toMatchObject({
      code: 'SERVICE_UNAVAILABLE',
    });
    await vi.advanceTimersByTimeAsync(2_000);
    await refused;
    const waiting = limits.check('192.0.2.1', 'sign-in');
    redis.clients[0]?.comeBack();
    await expect(waiting).resolves.toBeUndefined();
    await expect(limits.check('192.0.2.1', 'sign-in')).resolves.toBeUndefined();
  });

  it('requires the shared Redis store in production', async () => {
    vi.stubEnv('REDIS_URL', '');
    vi.stubEnv('NODE_ENV', 'production');
    const limits = new AuthRateLimit();
    await expect(limits.check('192.0.2.1', 'sign-in')).rejects.toMatchObject({
      code: 'SERVICE_UNAVAILABLE',
    });
  });
});

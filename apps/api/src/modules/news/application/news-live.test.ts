import type { MikroORM } from '@mikro-orm/core';
import { describe, expect, it, vi } from 'vitest';
import { NewsLive } from './news-live';

/** The two reads of a check, over a list the test changes. */
function fakeDb() {
  const state = { count: 1, updatedAt: new Date('2026-12-01T00:00:00Z') };
  const count = vi.fn(async () => state.count);
  const findOne = vi.fn(async () => ({ updatedAt: state.updatedAt }));
  const orm = { em: { fork: () => ({ count, findOne }) } } as unknown as MikroORM;
  return { state, count, live: new NewsLive(orm) };
}
const versions = (lines: string[]) =>
  lines.filter((l) => l.startsWith('data: ')).map((l) => JSON.parse(l.slice(6)).version as string);

async function read(live: NewsLive, timing: { check: number; heartbeat: number; max: number }) {
  const lines: string[] = [];
  for await (const line of live.stream(new AbortController().signal, timing)) lines.push(line);
  return lines;
}

describe('NewsLive', () => {
  it('sends the current version, then a new one when the list changes', async () => {
    const { state, live } = fakeDb();
    const reading = read(live, { check: 5, heartbeat: 20, max: 120 });
    setTimeout(() => {
      state.count = 2;
    }, 40);
    const lines = await reading;
    expect(lines[0]).toBe('retry: 1000\n\n');
    expect(new Set(versions(lines)).size).toBe(2);
    expect(versions(lines)).toHaveLength(2);
    expect(lines).toContain(': ping\n\n');
  });

  it('answers a write on this instance without waiting for the next check', async () => {
    const { state, live } = fakeDb();
    const reading = read(live, { check: 60_000, heartbeat: 60_000, max: 120 });
    setTimeout(() => {
      state.updatedAt = new Date('2026-12-02T00:00:00Z');
      live.poke();
    }, 30);
    expect(versions(await reading)).toHaveLength(2);
  });

  it('shares one check between viewers and stops when the last one leaves', async () => {
    const { count, live } = fakeDb();
    await Promise.all(
      Array.from({ length: 20 }, () => read(live, { check: 25, heartbeat: 200, max: 110 })),
    );
    const checks = count.mock.calls.length;
    expect(checks).toBeLessThanOrEqual(6);
    await new Promise((resolve) => setTimeout(resolve, 80));
    live.poke();
    expect(count).toHaveBeenCalledTimes(checks);
  });
});

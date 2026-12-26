import { describe, expect, it } from 'vitest';
import { InMemoryKeyValueStore } from '../infrastructure/key-value';
import {
  ConversationMemory,
  MEMORY_TTL_SECONDS,
  REMEMBERED_ANSWER_MAX,
} from './conversation-memory';

const user = (content: string) => ({ role: 'user' as const, content });
const fox = (content: string) => ({ role: 'assistant' as const, content });

describe('ConversationMemory', () => {
  it('keeps the last ten answers, shortened, and leaves older questions without one', async () => {
    const memory = new ConversationMemory(new InMemoryKeyValueStore());
    for (let i = 0; i < 11; i++) await memory.remember('c', `q${i}`, 'x'.repeat(5_000));
    expect(await memory.withAnswers('c', [user('q0'), user('q1')])).toEqual([
      user('q0'),
      user('q1'),
      fox('x'.repeat(REMEMBERED_ANSWER_MAX)),
    ]);
  });

  it('replaces the answer of a repeated question', async () => {
    const memory = new ConversationMemory(new InMemoryKeyValueStore());
    await memory.remember('c', 'q', 'old');
    await memory.remember('c', 'q', 'new');
    expect(await memory.withAnswers('c', [user('q')])).toEqual([user('q'), fox('new')]);
  });

  it('forgets a day after the last answer and never stores the question text', async () => {
    let now = 0;
    const kv = new InMemoryKeyValueStore(() => now);
    const memory = new ConversationMemory(kv);
    await memory.remember('c', 'số của tôi là 0912345678', 'answer');
    expect(await kv.get('assistant:memory:c')).not.toContain('0912345678');
    now = MEMORY_TTL_SECONDS * 1000;
    expect(await memory.withAnswers('c', [user('số của tôi là 0912345678')])).toEqual([
      user('số của tôi là 0912345678'),
    ]);
  });
});

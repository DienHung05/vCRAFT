import { createHash } from 'node:crypto';
import { ASSISTANT_HISTORY_MAX } from '@vcraft/contracts';
import type { KeyValueStore } from '../infrastructure/key-value';

/** A conversation is remembered this long after its last answer. */
export const MEMORY_TTL_SECONDS = 24 * 60 * 60;
/** Redis is shared with the job queue and never evicts, so one remembered answer stays small. */
export const REMEMBERED_ANSWER_MAX = 1_500;
const REMEMBERED_ANSWERS = ASSISTANT_HISTORY_MAX / 2;

export interface HistoryTurn {
  role: 'user' | 'assistant';
  content: string;
}
type Remembered = [questionHash: string, answer: string];

const keyOf = (conversationId: string) => `assistant:memory:${conversationId}`;
const hashOf = (question: string) => createHash('sha256').update(question).digest('hex');

/**
 * The Fox's own answers, kept on the server so follow-up questions ("the second one?") have something to
 * refer to. Answers sent by the browser could be forged and are never used; the browser only says which
 * questions are part of the conversation. Questions are stored as hashes, never as text.
 */
export class ConversationMemory {
  constructor(private readonly kv: KeyValueStore) {}

  private async load(conversationId: string): Promise<Remembered[]> {
    const raw = await this.kv.get(keyOf(conversationId));
    return raw ? (JSON.parse(raw) as Remembered[]) : [];
  }

  /** Puts the remembered answer after each screened question; a forgotten one leaves the question alone. */
  async withAnswers(conversationId: string, questions: HistoryTurn[]): Promise<HistoryTurn[]> {
    if (questions.length === 0) return questions;
    const answers = new Map(await this.load(conversationId));
    return questions.flatMap((turn) => {
      const answer = answers.get(hashOf(turn.content));
      return answer ? [turn, { role: 'assistant' as const, content: answer }] : [turn];
    });
  }

  async remember(conversationId: string, question: string, answer: string): Promise<void> {
    if (!answer.trim()) return;
    const hash = hashOf(question);
    const kept = (await this.load(conversationId)).filter(([known]) => known !== hash);
    const next: Remembered[] = [...kept, [hash, answer.slice(0, REMEMBERED_ANSWER_MAX)]];
    await this.kv.set(
      keyOf(conversationId),
      JSON.stringify(next.slice(-REMEMBERED_ANSWERS)),
      MEMORY_TTL_SECONDS,
    );
  }
}

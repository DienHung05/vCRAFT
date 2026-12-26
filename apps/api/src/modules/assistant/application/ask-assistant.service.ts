import { randomBytes } from 'node:crypto';
import { MikroORM } from '@mikro-orm/core';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type {
  AssistantEvent,
  AssistantFeedbackRequest,
  AssistantMessageRequest,
  CitationDto,
} from '@vcraft/contracts';
import { AssistantMessageLog } from '@vcraft/database';
import type { KnowledgeMatch } from '@vcraft/knowledge';
import { maskPii } from '@vcraft/utils';
import { notFound } from '../../../common/errors/app-error';
import {
  EMBEDDER,
  type Embedder,
  VECTOR_STORE,
  type VectorStore,
} from '../../../infrastructure/vector/vector.module';
import { ASSISTANT_KV, type KeyValueStore } from '../infrastructure/key-value';
import {
  type AssistantIntent,
  type ChatMessage,
  LLM_CLIENT,
  type LlmChunk,
  type LlmClient,
} from '../infrastructure/llm-client';
import { CatalogToolsService, type ToolResult } from './catalog-tools.service';
import { ConversationMemory } from './conversation-memory';
import { cannedReply, fastIntent, weatherPlace } from './fast-intents';
import {
  type BlockReason,
  BudgetGuard,
  GuardrailPipeline,
  RateLimiter,
  StreamingOutputFilter,
  sanitizeInput,
  screenHistory,
} from './guardrails';
import { offlineAnswer, offlineList } from './offline-answer';
import { chatMessages, classifierPrompt } from './prompt';
import { guideFits, siteHelpQuery } from './site-help';
import { getCurrentDatetime, getWeather, TOOL_TIMEOUT_MS, weatherFallback } from './tools';

/** Runtime settings of the assistant, read from the environment by `AssistantModule`. */
export interface AssistantConfig {
  /** `ASSISTANT_ENABLED=false` turns the assistant off (FR-AST-07 feature flag). */
  enabled: boolean;
  /** Daily token ceiling across all visitors (`ASSISTANT_DAILY_TOKENS`); 0 means no ceiling. */
  dailyTokens: number;
  /** Messages a minute per IP and per conversation (`ASSISTANT_RATE_LIMIT_PER_MINUTE`); 0 or absent means no limit. */
  rateLimitPerMinute?: number;
  /** Messages a day per IP and per conversation (`ASSISTANT_RATE_LIMIT_PER_DAY`); 0 or absent means no limit. */
  rateLimitPerDay?: number;
  /** Absolute origins answers may link to besides internal paths (`CORS_ORIGINS`, the site itself). */
  allowedOrigins: string[];
  /** `max_tokens` of one answer. */
  maxAnswerTokens: number;
}

export const ASSISTANT_CONFIG = Symbol('ASSISTANT_CONFIG');

const RETRIEVAL_LIMIT = 4;
const MIN_SIMILARITY = 0.3;
/** Source cards under an answer; more than this pushes the answer itself out of the small chat panel. */
const MAX_CITATIONS = 3;
// Room for a complete sentence or two: at 150 some answers stopped in the middle of one.
const SMALL_TALK_TOKENS = 300;
// The model has this long to start answering before the visitor gets a friendly timeout.
const ANSWER_TIMEOUT_MS = 30_000;
// Classification is one short call; past this the visitor gets the offline answer instead of waiting.
const CLASSIFY_TIMEOUT_MS = 12_000;

// A message the heuristic scanner rates at or above this is not answered speculatively.
const SPECULATE_BELOW_SUSPICION = 0.3;

const BLOCKED_INTENTS: Partial<Record<AssistantIntent, BlockReason>> = {
  injection: 'INJECTION',
  abuse: 'ABUSE',
  private_data: 'PRIVATE_DATA',
};

const OUT_OF_SCOPE = {
  vi: 'Câu này nằm ngoài chuyên môn của tớ rồi. Tớ chỉ giúp được về gốm Bát Tràng và cách dùng vCraft thôi, bạn nên hỏi chuyên gia nhé.',
  en: "That's outside what I know. I can only help with Bát Tràng pottery and using vCraft, so please ask an expert.",
};

interface Turn {
  intent: string;
  blocked?: BlockReason;
  /** The turn ended in an error event; stored in `blockReason` of a row that is not blocked. */
  failed?: 'UPSTREAM' | 'TIMEOUT';
  answered: boolean;
  firstTokenMs: number | null;
  tokens: number;
}

/** An answer call already under way: its first chunk is requested, the rest is not read yet. */
interface AnswerStream {
  /** The prompt and token limit it was built from, to tell whether it still matches the final prompt. */
  key: string;
  iterator: AsyncIterator<LlmChunk>;
  first: Promise<IteratorResult<LlmChunk>>;
  timeout: AbortSignal;
  discard: () => void;
}

async function* drain({ iterator, first }: AnswerStream): AsyncGenerator<LlmChunk> {
  let step = await first;
  while (!step.done) {
    yield step.value;
    step = await iterator.next();
  }
}

const EN_PATHS: readonly (readonly [string, string])[] = [
  ['/vi/san-pham/', '/en/products/'],
  ['/vi/nghe-nhan/', '/en/artisans/'],
  ['/vi/tin-tuc/', '/en/news/'],
];

/** Points a Vietnamese-indexed document at its English page, so an English visitor's citation stays in English. */
function localizeMatch(m: KnowledgeMatch): KnowledgeMatch {
  const [from, to] = EN_PATHS.find(([prefix]) => m.url.startsWith(prefix)) ?? [];
  return from && to ? { ...m, url: to + m.url.slice(from.length) } : m;
}

const citationOf = (m: KnowledgeMatch): CitationDto => ({
  title: m.title.slice(0, 200),
  url: m.url,
  type: m.sourceType,
});

/**
 * One assistant turn (FR-AST-02 … 05, PLAN E15): guardrails, intent routing, retrieval and tools, then a
 * streamed answer through the output filter. Yields the SSE events the controller writes; every turn is
 * logged anonymously. Principle: block real attacks, never block real users.
 */
@Injectable()
export class AskAssistantService {
  private readonly logger = new Logger(AskAssistantService.name);
  private readonly rateLimiter: RateLimiter;
  private readonly budget: BudgetGuard;
  private readonly memory: ConversationMemory;

  constructor(
    private readonly orm: MikroORM,
    private readonly tools: CatalogToolsService,
    @Inject(ASSISTANT_KV) private readonly kv: KeyValueStore,
    @Inject(LLM_CLIENT) private readonly llm: LlmClient | null,
    @Inject(VECTOR_STORE) private readonly vectors: VectorStore,
    @Inject(EMBEDDER) private readonly embedder: Embedder,
    @Inject(ASSISTANT_CONFIG) private readonly config: AssistantConfig,
  ) {
    this.rateLimiter = new RateLimiter(kv, config.rateLimitPerMinute, config.rateLimitPerDay);
    this.budget = new BudgetGuard(kv, config.dailyTokens);
    this.memory = new ConversationMemory(kv);
  }

  async *ask(
    input: AssistantMessageRequest,
    ipHash: string,
    signal?: AbortSignal,
  ): AsyncGenerator<AssistantEvent> {
    const started = Date.now();
    yield { type: 'thinking' };
    const current = sanitizeInput(input.message);
    const { message } = current;
    // Client history is untrusted: user turns are screened like the message, assistant turns dropped. The
    // answers put back below are the server's own copies.
    const screened = screenHistory(input.history, message, current.suspicion);
    const suspicion = screened.suspicion;
    const log = (turn: Turn) => this.log(input, message, ipHash, turn);
    const blocked = async function* (reason: BlockReason, intent: string, retryAfter?: number) {
      const id = await log({
        intent,
        blocked: reason,
        answered: false,
        firstTokenMs: null,
        tokens: 0,
      });
      yield {
        type: 'blocked',
        reason,
        ...(retryAfter !== undefined && { retryAfter: Math.max(0, retryAfter) }),
      } satisfies AssistantEvent;
      return id;
    };
    const reply = async function* (text: string, intent: string, citations: CitationDto[] = []) {
      yield { type: 'delta', text } satisfies AssistantEvent;
      if (citations.length) yield { type: 'citations', citations } satisfies AssistantEvent;
      const messageId = await log({
        intent,
        answered: true,
        firstTokenMs: Date.now() - started,
        tokens: 0,
      });
      yield { type: 'done', messageId } satisfies AssistantEvent;
    };

    // The model is unreachable: point to the right page instead of showing an error. The turn is still logged
    // as failed, so the admin statistics keep showing the outage.
    const offline = async function* (
      this: AskAssistantService,
      failed: 'UPSTREAM' | 'TIMEOUT',
      intent: string,
      tokens: number,
    ): AsyncGenerator<AssistantEvent> {
      if (suspicion >= SPECULATE_BELOW_SUSPICION) {
        yield* blocked('INJECTION', intent);
        return;
      }
      const { text, citations } = await this.offlineReply(message, input.locale);
      const firstTokenMs = Date.now() - started;
      yield { type: 'delta', text };
      if (citations.length) yield { type: 'citations', citations };
      const messageId = await log({ intent, failed, answered: false, firstTokenMs, tokens });
      yield { type: 'done', messageId };
    }.bind(this);

    if (!this.config.enabled) return yield* blocked('DISABLED', 'disabled');

    const ctx = { message, suspicion, ipHash, conversationId: input.conversationId };
    if (this.rateLimiter.enabled) {
      const limited = await new GuardrailPipeline([this.rateLimiter]).run(ctx);
      if (!limited.ok) return yield* blocked(limited.reason, 'rate_limited', limited.retryAfter);
    }

    // Fast intents never reach the model, so they cost no budget and answer in well under 100 ms.
    const fast = fastIntent(message);
    if (fast === 'greeting' || fast === 'thanks' || fast === 'bye')
      return yield* reply(cannedReply(fast, input.locale), fast);
    if (fast === 'datetime')
      return yield* reply(getCurrentDatetime(new Date(), input.locale), 'datetime');
    if (fast === 'weather') {
      const weather = await getWeather(
        { place: weatherPlace(message) },
        input.locale,
        this.kv,
        fetch,
        this.logger,
      );
      return yield* reply(weather ?? weatherFallback(input.locale), 'weather');
    }

    const budget = await new GuardrailPipeline([this.budget]).run(ctx);
    if (!budget.ok || !this.llm)
      return yield* blocked(budget.ok ? 'DISABLED' : budget.reason, 'budget');
    const llm = this.llm;
    const history = await this.memory
      .withAnswers(input.conversationId, screened.history)
      .catch((error: unknown) => {
        this.logger.warn(`assistant memory not read: ${String(error)}`);
        return screened.history;
      });
    const safeInput: AssistantMessageRequest = { ...input, history };

    const canary = `vc${randomBytes(9).toString('hex')}`;
    const answer = (messages: ChatMessage[], maxTokens: number): AnswerStream => {
      const controller = new AbortController();
      const timeout = AbortSignal.timeout(ANSWER_TIMEOUT_MS);
      const signals = [controller.signal, timeout, ...(signal ? [signal] : [])];
      const iterator = llm
        .stream(messages, { maxTokens, signal: AbortSignal.any(signals) })
        [Symbol.asyncIterator]();
      // Pulling the first chunk sends the request; nothing is read past it until the answer is committed.
      const first = iterator.next();
      first.catch(() => undefined);
      return {
        key: JSON.stringify([messages, maxTokens]),
        iterator,
        first,
        timeout,
        discard: () => {
          controller.abort();
          iterator.return?.()?.catch(() => undefined);
        },
      };
    };

    // Classification, retrieval and the page lookup run side by side. The answer call also starts now, on
    // the generic context, so its first token does not wait for classification (NFR-PERF-08). Its output
    // is held back: only after the classification passes, and only when the final prompt is the same, is
    // it released through the output filter; otherwise it is aborted and discarded unseen.
    const classifyTimeout = AbortSignal.timeout(CLASSIFY_TIMEOUT_MS);
    const classifying = llm
      .classify(
        [
          { role: 'system', content: classifierPrompt(suspicion) },
          ...history.slice(-6).map((t) => ({ role: t.role, content: t.content })),
          { role: 'user', content: message },
        ],
        signal ? AbortSignal.any([signal, classifyTimeout]) : classifyTimeout,
      )
      .catch((error: unknown) => {
        this.logger.warn(`assistant classification failed: ${String(error)}`);
        return null;
      });
    const retrieving = this.retrieve(message, input.locale);
    const pageNote = this.tools.pageContext(input.pagePath, input.locale).catch(() => null);
    // A suspicious message is not worth a speculative answer; it waits for the classifier.
    let discarded = suspicion >= SPECULATE_BELOW_SUSPICION;
    const speculation: Promise<AnswerStream | null> = Promise.all([retrieving, pageNote]).then(
      ([found, page]) =>
        discarded
          ? null
          : answer(
              chatMessages(safeInput, message, canary, { matches: found, tools: [], page }),
              this.config.maxAnswerTokens,
            ),
    );
    const discardSpeculation = () => {
      discarded = true;
      void speculation.then((s) => s?.discard());
    };

    const [classified, matches, page] = await Promise.all([classifying, retrieving, pageNote]);
    if (!classified) {
      discardSpeculation();
      if (signal?.aborted) return;
      return yield* offline(classifyTimeout.aborted ? 'TIMEOUT' : 'UPSTREAM', 'unknown', 0);
    }
    await this.budget.record(classified.tokens);
    const { intent } = classified;

    const blockedBy = BLOCKED_INTENTS[intent];
    if (blockedBy) {
      discardSpeculation();
      return yield* blocked(blockedBy, intent);
    }
    if (intent === 'out_of_scope') {
      discardSpeculation();
      return yield* reply(OUT_OF_SCOPE[input.locale], intent);
    }

    // A follow-up ("còn cái thứ hai?") names nothing to search for, so lookups use the classifier's
    // self-contained rewrite. The answer model still gets the visitor's own words and the history.
    const standalone = history.length ? (classified.standalone ?? '').trim().slice(0, 300) : '';
    const question = standalone || message;

    const toolResults: ToolResult[] = [];
    // Many households sell pieces with the same name, so an item the Fox linked to is looked up by that link.
    // The path must stand in one of the server's own answers; anything else the classifier returns is ignored.
    const about = (classified.about ?? '').trim();
    const linked = history.some((t) => t.role === 'assistant' && t.content.includes(`](${about})`));
    if (about && linked && intent !== 'chitchat' && intent !== 'off_topic') {
      const item = await this.tools.referencedItem(about, input.locale).catch(() => null);
      if (item) toolResults.push(item);
    }
    if (intent === 'catalog') {
      const found = await this.tools.searchCatalog(
        classified.query || question,
        input.locale,
        question,
      );
      if (found) toolResults.push(found);
    }
    if (intent === 'open_workshops') {
      const open = await this.tools.openWorkshops(new Date(), input.locale);
      if (open) toolResults.push(open);
    }
    // Only expand after classification and blocked-intent checks. A guide question never bypasses guards.
    const guideMatches =
      intent === 'site_help' || intent === 'trace'
        ? (
            await this.retrieve(
              siteHelpQuery(
                question,
                input.pagePath,
                input.locale,
                intent === 'trace' ? 'trace' : null,
              ),
              input.locale,
              true,
            )
          ).filter((m) => guideFits(m.sourceId, question, input.pagePath))
        : [];
    const offTopic = intent === 'off_topic';
    let context: KnowledgeMatch[] = [];
    if (intent !== 'chitchat' && !offTopic) {
      if (guideMatches.length) context = guideMatches;
      else context = standalone ? await this.retrieve(standalone, input.locale) : matches;
    }
    // Records a lookup returned are what the answer is about; the loosely related matches would only add noise.
    const looked = toolResults.flatMap((t) => t.citations);
    const citations = (looked.length ? looked : context.map(citationOf))
      .filter((c, i, all) => all.findIndex((o) => o.url === c.url) === i)
      .slice(0, MAX_CITATIONS);

    const filter = new StreamingOutputFilter(canary, this.config.allowedOrigins);
    const messages = chatMessages(safeInput, message, canary, {
      matches: context,
      tools: toolResults,
      page,
      offTopic,
    });
    const maxTokens =
      intent === 'chitchat' || offTopic ? SMALL_TALK_TOKENS : this.config.maxAnswerTokens;
    // Keep the speculative answer only when it was built from exactly this prompt.
    const early = await speculation;
    const final = early?.key === JSON.stringify([messages, maxTokens]) ? early : null;
    if (!final) discardSpeculation();
    const stream = final ?? answer(messages, maxTokens);
    const { timeout } = stream;
    let firstTokenMs: number | null = null;
    let tokens = 0;
    let shown = '';
    try {
      for await (const chunk of drain(stream)) {
        if (chunk.type === 'usage') {
          tokens = chunk.tokens;
          continue;
        }
        const text = filter.push(chunk.text);
        if (filter.leaked) break;
        if (text) {
          firstTokenMs ??= Date.now() - started;
          shown += text;
          yield { type: 'delta', text };
        }
      }
    } catch (error) {
      await this.budget.record(tokens);
      if (signal?.aborted) return;
      this.logger.warn(`assistant answer failed: ${String(error)}`);
      const failed = timeout.aborted ? 'TIMEOUT' : 'UPSTREAM';
      // Nothing shown yet: the offline answer can still stand in. A half-written answer ends in an error.
      if (firstTokenMs === null) return yield* offline(failed, intent, classified.tokens + tokens);
      yield { type: 'error', code: failed };
      await log({
        intent,
        failed,
        answered: false,
        firstTokenMs,
        tokens: classified.tokens + tokens,
      });
      return;
    }
    await this.budget.record(tokens);
    const rest = filter.end();
    if (filter.leaked) {
      this.logger.warn('assistant canary leaked: answer withheld');
      return yield* blocked('INJECTION', intent);
    }
    if (rest) {
      firstTokenMs ??= Date.now() - started;
      shown += rest;
      yield { type: 'delta', text: rest };
    }
    await this.memory
      .remember(input.conversationId, message, shown)
      .catch((error: unknown) => this.logger.warn(`assistant memory not saved: ${String(error)}`));
    if (citations.length) yield { type: 'citations', citations };
    const messageId = await log({
      intent,
      answered: citations.length > 0 || intent === 'chitchat' || offTopic,
      firstTokenMs,
      tokens: classified.tokens + tokens,
    });
    yield { type: 'done', messageId };
  }

  /** The model-free reply; a failed lookup falls back to the plain page link. */
  private async offlineReply(
    message: string,
    locale: 'vi' | 'en',
  ): Promise<{ text: string; citations: CitationDto[] }> {
    const plan = offlineAnswer(message, locale);
    if (plan.kind === 'text') return { text: plan.text, citations: [] };
    const lookup =
      plan.kind === 'catalog'
        ? this.tools.searchCatalog(plan.query, locale, message)
        : this.tools.openWorkshops(new Date(), locale);
    const citations = (await lookup.catch(() => null))?.citations.slice(0, MAX_CITATIONS) ?? [];
    return { text: offlineList(plan.kind, citations, locale), citations };
  }

  async feedback(messageId: string, { rating }: AssistantFeedbackRequest): Promise<void> {
    const em = this.orm.em.fork();
    const row = await em.findOne(AssistantMessageLog, { id: messageId });
    if (!row) throw notFound('Assistant message not found');
    row.feedback = rating;
    await em.flush();
  }

  private async retrieve(
    message: string,
    locale: 'vi' | 'en',
    guidesOnly = false,
  ): Promise<KnowledgeMatch[]> {
    try {
      const work = (async () => {
        const [embedding] = await this.embedder.embed([message]);
        if (!embedding) return [];
        // Products, households and news are indexed in Vietnamese only (ADR-19), so English visitors search
        // both languages; Vietnamese guides are dropped below because English ones cover the same topics.
        const found = await this.vectors.search(embedding, {
          locales: locale === 'en' ? ['en', 'vi'] : ['vi'],
          limit: locale === 'en' ? RETRIEVAL_LIMIT * 2 : RETRIEVAL_LIMIT,
          minSimilarity: MIN_SIMILARITY,
          ...(guidesOnly && { sourceType: 'FAQ' as const }),
        });
        return locale === 'en'
          ? found
              .filter((m) => m.sourceType !== 'FAQ' || !m.sourceId.endsWith('.vi'))
              .map(localizeMatch)
              .slice(0, RETRIEVAL_LIMIT)
          : found;
      })();
      const timeout = new Promise<KnowledgeMatch[]>((resolve) =>
        setTimeout(() => resolve([]), TOOL_TIMEOUT_MS).unref(),
      );
      return await Promise.race([work, timeout]);
    } catch (error) {
      this.logger.warn(`assistant retrieval failed: ${String(error)}`);
      return [];
    }
  }

  private async log(
    input: AssistantMessageRequest,
    message: string,
    ipHash: string,
    turn: Turn,
  ): Promise<string> {
    const em = this.orm.em.fork();
    const row = em.create(AssistantMessageLog, {
      ipHash,
      locale: input.locale,
      question: maskPii(message).slice(0, 300),
      intent: turn.intent,
      blocked: turn.blocked !== undefined,
      blockReason: turn.blocked ?? turn.failed ?? null,
      answered: turn.answered,
      firstTokenMs: turn.firstTokenMs,
      tokens: turn.tokens,
    });
    await em.flush();
    return row.id;
  }
}

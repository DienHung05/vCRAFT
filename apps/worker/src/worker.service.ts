import { MikroORM } from '@mikro-orm/core';
import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { notifyDueImportantNews, queueNewlyLiveNews } from '@vcraft/database';
import type { ObjectStorage } from '@vcraft/storage';
import { type ConnectionOptions, Queue, Worker } from 'bullmq';
import { createTransport } from 'nodemailer';
import { logConnectionErrors } from './connection-errors';
import {
  type AssistantIngestJob,
  ingestSource,
  knowledgeFromEnv,
} from './processors/assistant/ingest';
import { createMailClaim } from './processors/mail/claim-mail';
import { createNoticeClaim } from './processors/mail/claim-notice';
import { createNoticeLoader } from './processors/mail/load-notice';
import { type HouseholdMailJob, sendHouseholdMail } from './processors/mail/send-household-mail';
import { sendNoticeMail } from './processors/mail/send-notice-mail';
import { sendRetailReceipt } from './processors/mail/send-retail-receipt';
import { failMediaAsset, processMediaAsset } from './processors/media/process-media';
import { newsImportConfigFromEnv, newsImportEnabled } from './processors/news-import/config';
import { runNewsImport } from './processors/news-import/import-news';
import { llmFromEnv } from './processors/news-import/llm';
import { createOutboxDispatcher } from './processors/outbox/dispatch';
import { relayOutbox } from './processors/outbox/relay-outbox';
import { createWebRevalidator, webRevalidateFromEnv } from './processors/outbox/revalidate-web';
import { generateQrLabels, type QrLabelsJob } from './processors/qr-labels/generate-qr-labels';
import {
  ASSISTANT_LOG_PURGE_EVERY_MS,
  ASSISTANT_LOG_PURGE_JOB,
  COORDINATION_CHECK_EVERY_MS,
  DATA_RETENTION_PURGE_EVERY_MS,
  IDEMPOTENCY_PURGE_EVERY_MS,
  IDEMPOTENCY_PURGE_JOB,
  LOGIN_EVENT_PURGE_JOB,
  MEDIA_ORPHAN_SWEEP_EVERY_MS,
  MEDIA_ORPHAN_SWEEP_JOB,
  NEWS_IMPORT_JOB,
  OUTBOX_PRUNE_EVERY_MS,
  OUTBOX_PRUNE_JOB,
  PAYMENT_EXPIRE_EVERY_MS,
  PAYMENT_EXPIRE_SWEEP_JOB,
  RETAIL_CONTACT_SCRUB_JOB,
  RFQ_COORDINATION_CHECK_JOB,
  RFQ_EXPIRE_SWEEP_JOB,
  RFQ_SWEEP_EVERY_MS,
  runSchedulerJob,
  TRACE_SCAN_PURGE_JOB,
} from './processors/scheduler/rfq-jobs';
import { DEFAULT_JOB_OPTIONS, OUTBOX_JOB_OPTIONS, trimFinishedJobs } from './queue-retention';
import {
  ASSISTANT_QUEUE,
  MAIL_QUEUE,
  type MailJob,
  MEDIA_QUEUE,
  type MediaJob,
  NEWS_IMPORT_QUEUE,
  OUTBOX_QUEUE,
  OUTBOX_RELAY_EVERY_MS,
  QR_LABELS_QUEUE,
  SCHEDULER_QUEUE,
} from './queues';

export const OBJECT_STORAGE = Symbol('OBJECT_STORAGE');

function redisConnection(): ConnectionOptions {
  const url = new URL(process.env.REDIS_URL ?? 'redis://localhost:6379');
  return {
    host: url.hostname,
    port: Number(url.port || 6379),
    ...(url.password && { password: decodeURIComponent(url.password) }),
    ...(url.protocol === 'rediss:' && { tls: {} }),
    maxRetriesPerRequest: null,
  };
}

/** Dựng hàng đợi và worker BullMQ khi tiến trình khởi động; đóng gọn khi nhận tín hiệu dừng. */
@Injectable()
export class WorkerService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(WorkerService.name);
  private readonly closables: Array<{ close(): Promise<void> }> = [];

  constructor(
    private readonly orm: MikroORM,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    const connection = redisConnection();
    const media = new Queue<MediaJob>(MEDIA_QUEUE, {
      connection,
      defaultJobOptions: DEFAULT_JOB_OPTIONS,
    });
    const mail = new Queue<MailJob>(MAIL_QUEUE, {
      connection,
      defaultJobOptions: DEFAULT_JOB_OPTIONS,
    });
    const qrLabels = new Queue<QrLabelsJob>(QR_LABELS_QUEUE, {
      connection,
      defaultJobOptions: DEFAULT_JOB_OPTIONS,
    });
    const scheduler = new Queue(SCHEDULER_QUEUE, {
      connection,
      defaultJobOptions: DEFAULT_JOB_OPTIONS,
    });
    const assistant = new Queue<AssistantIngestJob>(ASSISTANT_QUEUE, {
      connection,
      defaultJobOptions: DEFAULT_JOB_OPTIONS,
    });
    const newsImport = new Queue(NEWS_IMPORT_QUEUE, {
      connection,
      defaultJobOptions: DEFAULT_JOB_OPTIONS,
    });
    const knowledge = { orm: this.orm, ...knowledgeFromEnv() };
    const outbox = new Queue(OUTBOX_QUEUE, { connection, defaultJobOptions: OUTBOX_JOB_OPTIONS });
    // A Redis hiccup must be logged, not crash the process as an unhandled 'error' event (GH#429).
    logConnectionErrors(
      [media, mail, qrLabels, scheduler, assistant, newsImport, outbox],
      this.logger,
    );
    // Free space first: a full Redis refuses the writes below (issue #153).
    await trimFinishedJobs(
      [media, mail, qrLabels, scheduler, assistant, newsImport, outbox],
      this.logger,
    );
    const webRevalidate = webRevalidateFromEnv();
    if (!webRevalidate) {
      this.logger.log(
        'web revalidation off: WEB_REVALIDATE_URL or REVALIDATE_SECRET is unset (cached pages expire after 60 s)',
      );
    }
    const dispatch = createOutboxDispatcher(
      { media, mail, qrLabels, scheduler, assistant },
      Date.now,
      createWebRevalidator(webRevalidate),
    );
    const mailDeps = {
      loadNotice: createNoticeLoader(this.orm),
      ...createNoticeClaim(this.orm),
      transport: createTransport(process.env.SMTP_URL ?? 'smtp://localhost:1025'),
      from: process.env.MAIL_FROM ?? 'vCraft <no-reply@vcraft.local>',
      appUrl: process.env.APP_URL ?? 'http://localhost:8080',
    };
    const directMailDeps = {
      orm: this.orm,
      transport: mailDeps.transport,
      from: mailDeps.from,
      appUrl: mailDeps.appUrl,
      claim: createMailClaim(this.orm),
    };

    const newsImportConfig = newsImportConfigFromEnv();
    const workers = [
      new Worker<MediaJob>(
        MEDIA_QUEUE,
        (job) => processMediaAsset({ orm: this.orm, storage: this.storage }, job.data.assetId),
        { connection, concurrency: 2 },
      ),
      new Worker<MailJob | HouseholdMailJob | { orderId: string }>(
        MAIL_QUEUE,
        (job) =>
          // The job id comes from the outbox event id (`mail-household-<id>`, `mail-retail-<id>`).
          job.name === 'household-decision'
            ? sendHouseholdMail(directMailDeps, job.data as HouseholdMailJob, String(job.id))
            : job.name === 'retail-receipt'
              ? sendRetailReceipt(
                  directMailDeps,
                  String((job.data as { orderId: string }).orderId),
                  String(job.id),
                )
              : sendNoticeMail(mailDeps, (job.data as MailJob).noticeId),
        {
          connection,
          concurrency: 2,
        },
      ),
      new Worker<QrLabelsJob>(
        QR_LABELS_QUEUE,
        (job) =>
          generateQrLabels(
            {
              storage: this.storage,
              // The labels must encode the public site, as the web's own QR does (`traceShortUrl`).
              origin: process.env.NEXT_PUBLIC_SITE_URL ?? mailDeps.appUrl,
            },
            job.data,
          ),
        { connection, concurrency: 1 },
      ),
      new Worker<AssistantIngestJob>(ASSISTANT_QUEUE, (job) => ingestSource(knowledge, job.data), {
        connection,
        concurrency: 1,
      }),
      new Worker(
        SCHEDULER_QUEUE,
        (job) => runSchedulerJob(this.orm, job.name, job.data, new Date(), this.storage),
        {
          connection,
          concurrency: 1,
        },
      ),
      new Worker(
        NEWS_IMPORT_QUEUE,
        () =>
          runNewsImport({
            orm: this.orm,
            storage: this.storage,
            llm: llmFromEnv(),
            config: newsImportConfig,
            logger: this.logger,
          }),
        { connection, concurrency: 1 },
      ),
      new Worker(
        OUTBOX_QUEUE,
        async () => {
          await notifyDueImportantNews(this.orm);
          await queueNewlyLiveNews(this.orm);
          return relayOutbox(this.orm, dispatch);
        },
        { connection },
      ),
    ];
    logConnectionErrors(workers, this.logger);
    for (const worker of workers)
      worker.on('failed', (job, error) => {
        this.logger.warn(`${worker.name} job ${job?.id} failed: ${error.message}`);
        // Last attempt of a media job: stop the asset from staying PROCESSING forever (GH#345).
        if (worker.name === MEDIA_QUEUE && job && job.attemptsMade >= (job.opts.attempts ?? 1))
          failMediaAsset({ orm: this.orm }, (job.data as MediaJob).assetId, error).catch(
            (e: unknown) => this.logger.error(`could not mark media asset failed: ${String(e)}`),
          );
      });
    await outbox.upsertJobScheduler('relay', { every: OUTBOX_RELAY_EVERY_MS });
    await scheduler.upsertJobScheduler(
      RFQ_EXPIRE_SWEEP_JOB,
      { every: RFQ_SWEEP_EVERY_MS },
      { name: RFQ_EXPIRE_SWEEP_JOB },
    );
    await scheduler.upsertJobScheduler(
      RFQ_COORDINATION_CHECK_JOB,
      { every: COORDINATION_CHECK_EVERY_MS },
      { name: RFQ_COORDINATION_CHECK_JOB },
    );
    await scheduler.upsertJobScheduler(
      ASSISTANT_LOG_PURGE_JOB,
      { every: ASSISTANT_LOG_PURGE_EVERY_MS },
      { name: ASSISTANT_LOG_PURGE_JOB },
    );
    await scheduler.upsertJobScheduler(
      IDEMPOTENCY_PURGE_JOB,
      { every: IDEMPOTENCY_PURGE_EVERY_MS },
      { name: IDEMPOTENCY_PURGE_JOB },
    );
    await scheduler.upsertJobScheduler(
      OUTBOX_PRUNE_JOB,
      { every: OUTBOX_PRUNE_EVERY_MS },
      { name: OUTBOX_PRUNE_JOB },
    );
    for (const name of [LOGIN_EVENT_PURGE_JOB, TRACE_SCAN_PURGE_JOB, RETAIL_CONTACT_SCRUB_JOB]) {
      await scheduler.upsertJobScheduler(name, { every: DATA_RETENTION_PURGE_EVERY_MS }, { name });
    }
    await scheduler.upsertJobScheduler(
      MEDIA_ORPHAN_SWEEP_JOB,
      { every: MEDIA_ORPHAN_SWEEP_EVERY_MS },
      { name: MEDIA_ORPHAN_SWEEP_JOB },
    );
    await scheduler.upsertJobScheduler(
      PAYMENT_EXPIRE_SWEEP_JOB,
      { every: PAYMENT_EXPIRE_EVERY_MS },
      { name: PAYMENT_EXPIRE_SWEEP_JOB },
    );
    // The import used to be scheduled on the shared `scheduler` queue; drop that old repeat.
    await scheduler.removeJobScheduler(NEWS_IMPORT_JOB);
    if (newsImportEnabled(newsImportConfig)) {
      await newsImport.upsertJobScheduler(
        NEWS_IMPORT_JOB,
        { every: newsImportConfig.everyMinutes * 60_000 },
        { name: NEWS_IMPORT_JOB },
      );
      this.logger.log(
        `news import on: ${newsImportConfig.feeds.length} feed(s), every ${newsImportConfig.everyMinutes} min`,
      );
    } else {
      // A schedule left over from an earlier configuration must not keep running.
      await newsImport.removeJobScheduler(NEWS_IMPORT_JOB);
      this.logger.log('news import off: NEWS_IMPORT_FEEDS has no valid feed');
    }
    this.closables.push(
      ...workers,
      media,
      mail,
      qrLabels,
      scheduler,
      assistant,
      newsImport,
      outbox,
      {
        close: async () => mailDeps.transport.close(),
      },
    );
    this.logger.log(
      'queues ready: media, mail, qr-labels, scheduler, assistant, news-import, outbox',
    );
  }

  async onApplicationShutdown(): Promise<void> {
    await Promise.all(this.closables.map((closable) => closable.close()));
    await this.orm.close();
  }
}

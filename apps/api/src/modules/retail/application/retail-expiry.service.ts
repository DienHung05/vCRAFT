import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { RetailSettlementService } from '../../payments/application/retail-settlement.service';

const EVERY_MS = 60_000;

/**
 * Frees the pieces of orders whose online payment never came (ADR-0030). It runs in the API, not the worker, so
 * a deployment without a worker does not keep pieces off sale; the row lock makes several instances harmless.
 * Off under `NODE_ENV=test`.
 */
@Injectable()
export class RetailExpiryService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('RetailOrders');
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(private readonly settlement: RetailSettlementService) {}

  onModuleInit(): void {
    if (process.env.NODE_ENV === 'test') return;
    this.timer = setInterval(() => void this.runOnce(), EVERY_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  async runOnce(now = new Date()): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    try {
      const expired = await this.settlement.expireDue(now);
      if (expired > 0) this.logger.log(`expired ${expired} unpaid order(s)`);
      return expired;
    } catch (error) {
      this.logger.warn(`expiry sweep failed: ${error instanceof Error ? error.message : error}`);
      return 0;
    } finally {
      this.running = false;
    }
  }
}

import { type EntityManager, LockMode, MikroORM } from '@mikro-orm/core';
import { Injectable, Logger } from '@nestjs/common';
import {
  AppUser,
  OutboxEvent,
  Product,
  queueExhibitionChange,
  queueKnowledgeChange,
  RetailOrder,
  RetailOrderItem,
  RetailParcel,
  RetailPayment,
  UnappliedPayment,
} from '@vcraft/database';
import { paymentTransition, type UnappliedPaymentReason } from '@vcraft/domain';
import { EXHIBITION_TAG, productTag, traceTag } from '@vcraft/utils';
import { unwrap } from '../../../common/domain/unwrap';
import { NotificationPublisher } from '../../notifications/application/notification-publisher';
import type { VerifiedPaymentEvent } from '../gateways/payment-gateway';

/** Outbox event the worker turns into the receipt mail of an order (when the buyer left an address). */
export const RETAIL_ORDER_PLACED_EVENT = 'retail.order.placed';

const SYSTEM_ACTOR = 'system';

export type RetailReconcileOutcome =
  | 'PAID'
  | 'FAILED'
  | 'DUPLICATE'
  | 'UNKNOWN_REFERENCE'
  | 'AMOUNT_MISMATCH'
  | 'NOT_APPLIED'
  | 'ALREADY_SETTLED';

/**
 * What happens to a retail order when money arrives or time runs out (ADR-0030). It lives next to the other
 * payments because provider events, the demo confirm page and the provider sweep reach both kinds of order
 * through one door. Every method runs in the caller's transaction and locks the order before anything else.
 */
@Injectable()
export class RetailSettlementService {
  private readonly logger = new Logger('RetailOrders');

  constructor(
    private readonly orm: MikroORM,
    private readonly publisher: NotificationPublisher,
  ) {}

  /** Applies a verified provider event to the retail payment it names; same rules as the order payments. */
  async reconcile(
    em: EntityManager,
    event: VerifiedPaymentEvent,
    now: Date,
  ): Promise<{ outcome: RetailReconcileOutcome; paymentId: string | null }> {
    const found = await em.findOne(RetailPayment, { referenceCode: event.referenceCode });
    if (!found || found.provider !== event.provider) {
      return { outcome: 'UNKNOWN_REFERENCE', paymentId: null };
    }
    const order = await this.lockOrder(em, found.order.id);
    const payment = await em.findOneOrFail(
      RetailPayment,
      { id: found.id },
      { lockMode: LockMode.PESSIMISTIC_WRITE, refresh: true },
    );
    const same = { provider: event.provider, providerTxnId: event.providerTxnId };
    if (
      event.outcome === 'PAID' &&
      ((await em.count(RetailPayment, same)) > 0 || (await em.count(UnappliedPayment, same)) > 0)
    ) {
      return { outcome: 'DUPLICATE', paymentId: payment.id };
    }
    payment.rawLastEvent = { ...event.raw, receivedAt: now.toISOString() };

    if (event.outcome === 'FAILED') {
      if (payment.status !== 'PENDING') return { outcome: 'NOT_APPLIED', paymentId: payment.id };
      payment.status = unwrap(paymentTransition('PENDING', 'FAIL', { actor: 'SYSTEM' }));
      return { outcome: 'FAILED', paymentId: payment.id };
    }
    if (payment.status === 'PAID' || payment.status === 'REFUNDED') {
      await this.keepUnapplied(em, payment, event, 'ALREADY_PAID', now);
      return { outcome: 'ALREADY_SETTLED', paymentId: payment.id };
    }
    const open = payment.status === 'PENDING' || payment.status === 'EXPIRED';
    // Once the order is placed another way, or its pieces went back on sale, late money is to be given back.
    if (!open || order.status !== 'AWAITING_PAYMENT') {
      await this.keepUnapplied(em, payment, event, 'PAYMENT_NOT_PENDING', now);
      return { outcome: 'NOT_APPLIED', paymentId: payment.id };
    }
    const confirmed = paymentTransition(payment.status, 'CONFIRM', {
      actor: 'SYSTEM',
      expectedAmountVnd: payment.amountVnd,
      receivedAmountVnd: event.amountVnd,
    });
    if (!confirmed.ok) {
      this.logger.warn(
        `payment ${payment.referenceCode}: received ${event.amountVnd}, expected ${payment.amountVnd}`,
      );
      await this.keepUnapplied(em, payment, event, 'AMOUNT_MISMATCH', now);
      return { outcome: 'AMOUNT_MISMATCH', paymentId: payment.id };
    }
    payment.status = confirmed.value;
    payment.paidAt = now;
    payment.providerTxnId = event.providerTxnId;
    await this.place(em, order, now);
    return { outcome: 'PAID', paymentId: payment.id };
  }

  /** The order is firm: single pieces are marked sold, the households are told, the receipt mail is queued. */
  async place(em: EntityManager, order: RetailOrder, now: Date): Promise<void> {
    order.status = 'PLACED';
    order.placedAt = now;
    order.expiresAt = null;
    const parcels = await em.find(
      RetailParcel,
      { order },
      { populate: ['household', 'household.representative'] },
    );
    const items = await em.find(RetailOrderItem, { parcel: { $in: parcels } });
    for (const product of await this.lockProducts(em, items)) {
      if (product.kind === 'OBJECT' && product.stock === 0 && product.status === 'PUBLISHED') {
        product.status = 'SOLD';
        touch(em, product);
      }
    }
    this.publisher.publish(em, {
      type: 'RETAIL_ORDER_PLACED',
      subjectId: order.id,
      actorId: order.buyerId ?? SYSTEM_ACTOR,
      recipientIds: parcels.map((parcel) => parcel.household.representative.id),
    });
    if (order.contactEmail) {
      em.create(OutboxEvent, { type: RETAIL_ORDER_PLACED_EVENT, payload: { orderId: order.id } });
    }
  }

  /**
   * Puts the pieces of cancelled or expired parcels back on sale. `wasPlaced` says the sale had marked a single
   * piece sold; otherwise a `SOLD` status is the household's own doing and stays.
   */
  async release(
    em: EntityManager,
    parcels: readonly RetailParcel[],
    wasPlaced: boolean,
  ): Promise<void> {
    if (parcels.length === 0) return;
    const items = await em.find(RetailOrderItem, { parcel: { $in: [...parcels] } });
    const products = new Map((await this.lockProducts(em, items)).map((p) => [p.id, p]));
    for (const item of items) {
      const product = products.get(item.product.id);
      if (!product) continue;
      if (product.kind === 'BATCH') {
        product.stock += item.quantity;
      } else if (product.status !== 'SOLD') {
        product.stock = Math.max(product.stock, item.quantity);
      } else if (wasPlaced) {
        product.status = 'PUBLISHED';
        product.stock = Math.max(product.stock, item.quantity);
      }
      touch(em, product);
    }
  }

  /** The products of the items, locked in id order so two orders never wait for each other in a circle. */
  async lockProducts(
    em: EntityManager,
    items: readonly { product: { id: string } }[],
  ): Promise<Product[]> {
    const ids = [...new Set(items.map((item) => item.product.id))];
    if (ids.length === 0) return [];
    return em.find(
      Product,
      { id: { $in: ids } },
      { lockMode: LockMode.PESSIMISTIC_WRITE, orderBy: { id: 'asc' }, refresh: true },
    );
  }

  async lockOrder(em: EntityManager, id: string): Promise<RetailOrder> {
    return em.findOneOrFail(
      RetailOrder,
      { id },
      { lockMode: LockMode.PESSIMISTIC_WRITE, refresh: true },
    );
  }

  /** Every active administrator: a retail order has no coordinator. */
  async board(em: EntityManager): Promise<string[]> {
    const admins = await em.find(AppUser, { role: 'ADMIN', status: 'ACTIVE' }, { fields: ['id'] });
    return admins.map((admin) => admin.id);
  }

  /** Expires one unpaid order whose time is up and frees its pieces. Idempotent under the row lock. */
  async expire(orderId: string, now = new Date()): Promise<boolean> {
    return this.orm.em.fork().transactional(async (em) => {
      const order = await this.lockOrder(em, orderId);
      if (order.status !== 'AWAITING_PAYMENT') return false;
      if (!order.expiresAt || order.expiresAt.getTime() > now.getTime()) return false;
      order.status = 'EXPIRED';
      for (const payment of await em.find(
        RetailPayment,
        { order, status: 'PENDING' },
        { lockMode: LockMode.PESSIMISTIC_WRITE },
      )) {
        payment.status = 'EXPIRED';
      }
      const parcels = await em.find(RetailParcel, { order });
      for (const parcel of parcels) {
        parcel.status = 'CANCELLED';
        parcel.cancelledAt = now;
      }
      await this.release(em, parcels, false);
      return true;
    });
  }

  /** Expires every order that is due; returns how many. */
  async expireDue(now = new Date(), limit = 50): Promise<number> {
    const due = await this.orm.em
      .fork()
      .find(
        RetailOrder,
        { status: 'AWAITING_PAYMENT', expiresAt: { $lte: now } },
        { fields: ['id'], orderBy: { expiresAt: 'asc' }, limit },
      );
    let expired = 0;
    for (const order of due) if (await this.expire(order.id, now)) expired += 1;
    return expired;
  }

  private async keepUnapplied(
    em: EntityManager,
    payment: RetailPayment,
    event: VerifiedPaymentEvent,
    reason: UnappliedPaymentReason,
    now: Date,
  ): Promise<void> {
    em.create(UnappliedPayment, {
      payment: null,
      provider: event.provider,
      providerTxnId: event.providerTxnId,
      referenceCode: event.referenceCode,
      amountVnd: event.amountVnd,
      expectedAmountVnd: reason === 'AMOUNT_MISMATCH' ? payment.amountVnd : null,
      reason,
      raw: { ...event.raw, receivedAt: now.toISOString() },
    });
    this.publisher.publish(em, {
      type: 'PAYMENT_UNAPPLIED',
      subjectId: payment.order.id,
      actorId: SYSTEM_ACTOR,
      recipientIds: await this.board(em),
    });
  }
}

/** Stock or status changed: the public pages and the assistant's index are out of date. */
export function touch(em: EntityManager, product: Product): void {
  queueExhibitionChange(em, [
    EXHIBITION_TAG,
    productTag(product.slug),
    traceTag(product.traceCode),
  ]);
  queueKnowledgeChange(em, 'PRODUCT', product.id);
}

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  type EntityManager,
  LockMode,
  MikroORM,
  UniqueConstraintViolationException,
} from '@mikro-orm/core';
import { Injectable, Logger } from '@nestjs/common';
import {
  type AdminRetailOrderListQuery,
  type AdminRetailOrderPageDto,
  type CreateRetailOrderInput,
  type FieldError,
  normalizePhone,
  type RetailOptionsDto,
  type RetailOrderDto,
  type RetailOrderListQuery,
  type RetailOrderPageDto,
} from '@vcraft/contracts';
import {
  AuditLog,
  Payment,
  Product,
  RetailOrder,
  RetailOrderItem,
  RetailParcel,
  RetailPayment,
} from '@vcraft/database';
import {
  buyerCanCancel,
  isCurrentPolicyVersion,
  newReferenceCode,
  newRetailOrderCode,
  type OnlinePaymentMethod,
  type PaymentProvider,
  paymentTransition,
  providerOf,
  RETAIL_MAX_OPEN_ORDERS,
  type RetailPaymentMethod,
  retailParcelTransition,
} from '@vcraft/domain';
import type { Actor } from '../../../common/auth/auth.guard';
import { unwrap } from '../../../common/domain/unwrap';
import { AppError, forbidden, notFound } from '../../../common/errors/app-error';
import { MediaService } from '../../media/application/media.service';
import { NotificationPublisher } from '../../notifications/application/notification-publisher';
import { PaymentsService } from '../../payments/application/payments.service';
import {
  RetailSettlementService,
  touch,
} from '../../payments/application/retail-settlement.service';
import type { PaymentSnapshot } from '../../payments/gateways/payment-gateway';
import { availableMethods, methodLimits, paymentsConfig } from '../../payments/payments.config';
import { type CursorValue, decodeCursor, encodeCursor } from './cursor';
import { toRetailOrderDtos } from './retail-view';

/** The pieces stay held this much longer than the payment, so a confirmation on its way still counts. */
const EXPIRY_GRACE_MS = 2 * 60_000;
/** Paying again never holds the pieces longer than this after the order was made. */
const MAX_HOLD_MS = 2 * 60 * 60_000;

const randomSource = (length: number) => new Uint8Array(randomBytes(length));
const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
const sameText = (a: string, b: string) =>
  timingSafeEqual(Buffer.from(sha256(a)), Buffer.from(sha256(b)));

/**
 * Retail orders from the cart (ADR-0030). Prices, stock and totals are always the server's. Creating an order
 * holds its pieces at once: cash on delivery places it, an online payment gets a limited time to arrive.
 */
@Injectable()
export class RetailOrdersService {
  private readonly logger = new Logger('RetailOrders');

  constructor(
    private readonly orm: MikroORM,
    private readonly media: MediaService,
    private readonly payments: PaymentsService,
    private readonly settlement: RetailSettlementService,
    private readonly publisher: NotificationPublisher,
  ) {}

  options(): RetailOptionsDto {
    const config = paymentsConfig();
    return {
      methods: [
        { method: 'COD', sandbox: false, minAmountVnd: 0, maxAmountVnd: null },
        ...this.payments.methodOptions(config),
      ],
      demo: config.demo,
      holdMinutes: Math.max(1, Math.round(config.walletExpiryMs / 60_000)),
    };
  }

  async create(
    actor: Actor | null,
    input: CreateRetailOrderInput,
    clientIp: string,
  ): Promise<RetailOrderDto> {
    if (actor?.locked) throw forbidden();
    if (!isCurrentPolicyVersion(input.consentPolicyVersion)) throw new AppError('CONSENT_REQUIRED');
    const accessKeyHash = sha256(input.accessKey);
    const repeated = await this.byKeyHash(accessKeyHash);
    if (repeated) return repeated;

    let started: { code: string; snapshot: PaymentSnapshot | null };
    try {
      started = await this.orm.em
        .fork()
        .transactional((em) => this.record(em, actor, input, accessKeyHash, clientIp));
    } catch (error) {
      // The same request twice at the same moment: the other one won, its order is the answer.
      const winner =
        error instanceof UniqueConstraintViolationException
          ? await this.byKeyHash(accessKeyHash)
          : null;
      if (winner) return winner;
      throw error;
    }
    if (started.snapshot) await this.startCheckout(input.method, started.snapshot);
    return this.dtoByCode(started.code);
  }

  /** The receipt. Opened by the account that ordered, the browser's secret, or the phone number of the order. */
  async view(actor: Actor | null, code: string, key: string | null): Promise<RetailOrderDto> {
    const order = await this.authorised(this.orm.em.fork(), actor, code, key);
    if (order.status === 'AWAITING_PAYMENT') {
      if (order.expiresAt && order.expiresAt.getTime() <= Date.now()) {
        await this.settlement.expire(order.id);
      } else {
        this.nudgeProvider(order.id);
      }
    }
    return this.dtoByCode(code);
  }

  /** Pays again or switches method while the order awaits its payment. */
  async pay(
    actor: Actor | null,
    code: string,
    key: string | null,
    method: RetailPaymentMethod,
    clientIp: string,
  ): Promise<RetailOrderDto> {
    const { id } = await this.authorised(this.orm.em.fork(), actor, code, key);
    const snapshot = await this.orm.em.fork().transactional(async (em) => {
      const order = await this.settlement.lockOrder(em, id);
      const now = new Date();
      const lastExpiry = order.createdAt.getTime() + MAX_HOLD_MS;
      if (
        order.status !== 'AWAITING_PAYMENT' ||
        (order.expiresAt?.getTime() ?? 0) <= now.getTime() ||
        lastExpiry <= now.getTime()
      ) {
        throw new AppError('RETAIL_ORDER_CLOSED');
      }
      this.assertMethod(method, order.totalVnd);
      const pending = await em.find(
        RetailPayment,
        { order, status: 'PENDING' },
        { lockMode: LockMode.PESSIMISTIC_WRITE },
      );
      for (const payment of pending) {
        if (
          payment.method === method &&
          payment.checkout &&
          payment.expiresAt.getTime() > now.getTime()
        ) {
          return null;
        }
        payment.status = unwrap(paymentTransition('PENDING', 'CANCEL', { actor: 'BUYER_OWNER' }));
      }
      order.method = method;
      if (method === 'COD') {
        await this.settlement.place(em, order, now);
        return null;
      }
      return this.addPayment(em, order, method, now, lastExpiry, clientIp);
    });
    if (snapshot) await this.startCheckout(method, snapshot);
    return this.dtoByCode(code);
  }

  /** The buyer calls the order off; possible until a household starts packing. */
  async cancel(actor: Actor | null, code: string, key: string | null): Promise<RetailOrderDto> {
    const { id } = await this.authorised(this.orm.em.fork(), actor, code, key);
    await this.orm.em.fork().transactional(async (em) => {
      const order = await this.settlement.lockOrder(em, id);
      const parcels = await em.find(
        RetailParcel,
        { order },
        {
          lockMode: LockMode.PESSIMISTIC_WRITE,
          populate: ['household', 'household.representative'],
        },
      );
      if (
        !buyerCanCancel(
          order.status,
          parcels.map((parcel) => parcel.status),
        )
      ) {
        throw new AppError('RETAIL_ORDER_CLOSED');
      }
      const now = new Date();
      const wasPlaced = order.status === 'PLACED';
      const open = parcels.filter((parcel) => parcel.status === 'NEW');
      for (const parcel of open) {
        parcel.status = unwrap(retailParcelTransition(parcel.status, 'CANCEL', { actor: 'BUYER' }));
        parcel.cancelledAt = now;
      }
      order.status = 'CANCELLED';
      order.cancelledAt = now;
      order.expiresAt = null;
      for (const payment of await em.find(
        RetailPayment,
        { order, status: 'PENDING' },
        { lockMode: LockMode.PESSIMISTIC_WRITE },
      )) {
        payment.status = unwrap(paymentTransition('PENDING', 'CANCEL', { actor: 'BUYER_OWNER' }));
      }
      await this.settlement.release(em, open, wasPlaced);
      if (!wasPlaced) return;
      await this.oweBack(em, order, open);
      this.publisher.publish(em, {
        type: 'RETAIL_ORDER_CANCELLED',
        subjectId: order.id,
        actorId: actor?.id ?? 'guest',
        recipientIds: open.map((parcel) => parcel.household.representative.id),
      });
    });
    return this.dtoByCode(code);
  }

  /** The signed-in account's own orders, newest first. */
  async mine(actor: Actor, query: RetailOrderListQuery): Promise<RetailOrderPageDto> {
    const em = this.orm.em.fork();
    const { page, nextCursor } = await this.page(em, [{ buyerId: actor.id }], query);
    return { data: await toRetailOrderDtos(em, this.media, page), nextCursor };
  }

  async adminList(query: AdminRetailOrderListQuery): Promise<AdminRetailOrderPageDto> {
    const em = this.orm.em.fork();
    const where: Record<string, unknown>[] = [];
    if (query.status) where.push({ status: query.status });
    if (query.refundDue) {
      const owed = await em.find(
        RetailPayment,
        { refundDueVnd: { $gt: 0 } },
        { fields: ['order'] },
      );
      where.push({ id: { $in: owed.map((payment) => payment.order.id) } });
    }
    const { page, nextCursor } = await this.page(em, where, query);
    const dtos = await toRetailOrderDtos(em, this.media, page);
    return {
      data: dtos.map((dto, index) => ({ ...dto, id: (page[index] as RetailOrder).id })),
      nextCursor,
    };
  }

  /** An administrator records that the money owed back was returned by hand. Audit-logged; no gateway is called. */
  async refund(actor: Actor, orderId: string, note: string): Promise<void> {
    await this.orm.em.fork().transactional(async (em) => {
      const order = await em.findOne(RetailOrder, orderId, {
        lockMode: LockMode.PESSIMISTIC_WRITE,
      });
      if (!order) throw notFound();
      const payment = await em.findOne(
        RetailPayment,
        { order, refundDueVnd: { $gt: 0 } },
        { lockMode: LockMode.PESSIMISTIC_WRITE },
      );
      if (!payment) throw new AppError('INVALID_TRANSITION');
      const amountVnd = payment.refundDueVnd;
      payment.refundedVnd += amountVnd;
      payment.refundDueVnd = 0;
      payment.refundedAt = new Date();
      payment.refundedBy = actor.id;
      payment.refundNote = note;
      if (payment.refundedVnd >= payment.amountVnd) {
        payment.status = unwrap(
          paymentTransition(payment.status, 'REFUND', { actor: 'ADMIN', reason: note }),
        );
      }
      em.create(AuditLog, {
        actorId: actor.id,
        action: 'retail_order.refund',
        entity: 'retail_order',
        entityId: order.id,
        before: { refundDueVnd: amountVnd },
        after: { refundedVnd: payment.refundedVnd, note },
      });
    });
  }

  /** Paid money of parcels that will not be delivered: flagged on the payment, and the board is told. */
  async oweBack(
    em: EntityManager,
    order: RetailOrder,
    parcels: readonly RetailParcel[],
  ): Promise<void> {
    const payment = await em.findOne(
      RetailPayment,
      { order, status: 'PAID' },
      { lockMode: LockMode.PESSIMISTIC_WRITE },
    );
    if (!payment || parcels.length === 0) return;
    payment.refundDueVnd += parcels.reduce((sum, parcel) => sum + parcel.subtotalVnd, 0);
    this.publisher.publish(em, {
      type: 'RETAIL_REFUND_DUE',
      subjectId: order.id,
      actorId: 'system',
      recipientIds: await this.settlement.board(em),
    });
  }

  // --- helpers ---

  /** Checks price and stock under the product locks, holds the pieces and writes the order. */
  private async record(
    em: EntityManager,
    actor: Actor | null,
    input: CreateRetailOrderInput,
    accessKeyHash: string,
    clientIp: string,
  ): Promise<{ code: string; snapshot: PaymentSnapshot | null }> {
    const phone = normalizePhone(input.contact.phone);
    const products = new Map(
      (
        await em.find(
          Product,
          { id: { $in: input.lines.map((line) => line.productId) } },
          { lockMode: LockMode.PESSIMISTIC_WRITE, orderBy: { id: 'asc' } },
        )
      ).map((product) => [product.id, product]),
    );
    await em.populate([...products.values()], ['household']);

    const soldOut: FieldError[] = [];
    const repriced: FieldError[] = [];
    for (const line of input.lines) {
      const product = products.get(line.productId);
      const onSale =
        product?.status === 'PUBLISHED' &&
        product.household.status === 'APPROVED' &&
        product.priceVnd > 0;
      const left = onSale ? product.stock : 0;
      if (left < line.quantity) {
        soldOut.push({ path: line.productId, message: String(left), code: 'stock' });
      } else if (product && product.priceVnd !== line.unitPriceVnd) {
        repriced.push({ path: line.productId, message: String(product.priceVnd), code: 'price' });
      }
    }
    if (soldOut.length > 0) throw new AppError('RETAIL_OUT_OF_STOCK', undefined, soldOut);
    if (repriced.length > 0) throw new AppError('RETAIL_PRICE_CHANGED', undefined, repriced);
    await this.assertNotFlooding(em, phone);

    const lines = input.lines.map((line) => ({
      product: products.get(line.productId) as Product,
      quantity: line.quantity,
    }));
    const totalVnd = lines.reduce((sum, l) => sum + l.product.priceVnd * l.quantity, 0);
    this.assertMethod(input.method, totalVnd);

    const now = new Date();
    const order = em.create(RetailOrder, {
      code: await this.freshCode(em),
      accessKeyHash,
      buyerId: actor?.id ?? null,
      status: 'AWAITING_PAYMENT',
      method: input.method,
      totalVnd,
      contactName: input.contact.name,
      contactPhone: phone,
      contactEmail: input.contact.email || null,
      addressLine: input.contact.addressLine,
      ward: input.contact.ward,
      province: input.contact.province,
      note: input.contact.note || null,
      locale: input.locale,
      consentPolicyVersion: input.consentPolicyVersion,
    });
    const parcels = new Map<string, RetailParcel>();
    for (const { product, quantity } of lines) {
      let parcel = parcels.get(product.household.id);
      if (!parcel) {
        parcel = em.create(RetailParcel, {
          order,
          household: product.household,
          subtotalVnd: 0,
        });
        parcels.set(product.household.id, parcel);
      }
      parcel.subtotalVnd += product.priceVnd * quantity;
      em.create(RetailOrderItem, {
        parcel,
        product,
        name: product.name,
        nameEn: product.nameEn ?? null,
        unitPriceVnd: product.priceVnd,
        quantity,
      });
      product.stock -= quantity;
      touch(em, product);
    }
    await em.flush();

    if (input.method === 'COD') {
      await this.settlement.place(em, order, now);
      return { code: order.code, snapshot: null };
    }
    const snapshot = await this.addPayment(
      em,
      order,
      input.method,
      now,
      now.getTime() + MAX_HOLD_MS,
      clientIp,
    );
    return { code: order.code, snapshot };
  }

  private async addPayment(
    em: EntityManager,
    order: RetailOrder,
    method: OnlinePaymentMethod,
    now: Date,
    lastExpiry: number,
    clientIp: string,
  ): Promise<PaymentSnapshot> {
    const expiresAt = new Date(
      Math.min(now.getTime() + paymentsConfig().walletExpiryMs, lastExpiry),
    );
    const payment = em.create(RetailPayment, {
      order,
      method,
      provider: providerOf(method) as PaymentProvider,
      amountVnd: order.totalVnd,
      referenceCode: await this.freshReference(em),
      expiresAt,
    });
    order.expiresAt = new Date(expiresAt.getTime() + EXPIRY_GRACE_MS);
    await em.flush();
    return {
      id: payment.id,
      referenceCode: payment.referenceCode,
      kind: 'RETAIL',
      amountVnd: payment.amountVnd,
      expiresAt,
      description: `vCraft ${order.code}`,
      clientIp,
    };
  }

  /**
   * Asks the provider how to pay, outside any transaction. When it does not answer, the attempt is marked failed
   * and the order keeps waiting, so the buyer can pick another method without filling the form again.
   */
  private async startCheckout(
    method: RetailPaymentMethod,
    snapshot: PaymentSnapshot,
  ): Promise<void> {
    if (method === 'COD') return;
    let checkout: RetailPayment['checkout'] = null;
    try {
      checkout = await this.payments.startCheckout(method, snapshot);
    } catch (error) {
      this.logger.warn(
        `retail payment ${snapshot.referenceCode} (${method}) could not be started: ${error instanceof Error ? error.message : error}`,
      );
    }
    await this.orm.em.fork().transactional(async (em) => {
      const payment = await em.findOneOrFail(
        RetailPayment,
        { id: snapshot.id },
        { lockMode: LockMode.PESSIMISTIC_WRITE },
      );
      if (payment.status !== 'PENDING') return;
      if (checkout) payment.checkout = checkout;
      else payment.status = unwrap(paymentTransition('PENDING', 'FAIL', { actor: 'SYSTEM' }));
    });
  }

  /** The buyer is waiting on a wallet: ask the provider if its call has not come (throttled, not awaited). */
  private nudgeProvider(orderId: string): void {
    void (async () => {
      const payment = await this.orm.em
        .fork()
        .findOne(RetailPayment, { order: orderId, status: 'PENDING' });
      if (payment && Date.now() - payment.createdAt.getTime() > 30_000) {
        await this.payments.syncWithProvider(payment.referenceCode);
      }
    })().catch((error: unknown) => this.logger.warn(`provider nudge failed: ${String(error)}`));
  }

  private assertMethod(method: RetailPaymentMethod, totalVnd: number): void {
    if (method === 'COD') return;
    const config = paymentsConfig();
    if (!availableMethods(config).includes(method)) {
      throw new AppError('PAYMENT_METHOD_UNAVAILABLE', method);
    }
    const limit = methodLimits(config)[method];
    if (totalVnd < limit.minVnd || (limit.maxVnd !== null && totalVnd > limit.maxVnd)) {
      throw new AppError('PAYMENT_AMOUNT_OUT_OF_RANGE', method);
    }
  }

  /** A phone number with several orders nobody has accepted yet cannot hold more stock. */
  private async assertNotFlooding(em: EntityManager, phone: string): Promise<void> {
    const waiting = await em.count(RetailOrder, {
      contactPhone: phone,
      status: 'AWAITING_PAYMENT',
    });
    const placed = await em.find(
      RetailParcel,
      { status: 'NEW', order: { contactPhone: phone, status: 'PLACED' } },
      { fields: ['order'] },
    );
    const open = waiting + new Set(placed.map((parcel) => parcel.order.id)).size;
    if (open >= RETAIL_MAX_OPEN_ORDERS) throw new AppError('RETAIL_TOO_MANY_OPEN_ORDERS');
  }

  /** An order the caller may see; anything else answers 404, so codes cannot be probed. */
  private async authorised(
    em: EntityManager,
    actor: Actor | null,
    code: string,
    key: string | null,
  ): Promise<RetailOrder> {
    const order = await em.findOne(RetailOrder, { code });
    if (!order) throw notFound();
    if (actor && (order.buyerId === actor.id || actor.role === 'ADMIN')) return order;
    if (key) {
      if (sameText(sha256(key), order.accessKeyHash)) return order;
      if (order.contactPhone && sameText(normalizePhone(key), order.contactPhone)) return order;
    }
    throw notFound();
  }

  private async byKeyHash(accessKeyHash: string): Promise<RetailOrderDto | null> {
    const em = this.orm.em.fork();
    const order = await em.findOne(RetailOrder, { accessKeyHash });
    return order ? ((await toRetailOrderDtos(em, this.media, [order]))[0] ?? null) : null;
  }

  private async dtoByCode(code: string): Promise<RetailOrderDto> {
    const em = this.orm.em.fork();
    const order = await em.findOneOrFail(RetailOrder, { code });
    const [dto] = await toRetailOrderDtos(em, this.media, [order]);
    if (!dto) throw notFound();
    return dto;
  }

  private async page(
    em: EntityManager,
    where: Record<string, unknown>[],
    query: { cursor?: string | undefined; limit: number },
  ): Promise<{ page: RetailOrder[]; nextCursor: string | null }> {
    const cursor: CursorValue | null = query.cursor ? decodeCursor(query.cursor) : null;
    if (cursor) {
      const at = new Date(cursor.t);
      where.push({ $or: [{ createdAt: { $lt: at } }, { createdAt: at, id: { $lt: cursor.id } }] });
    }
    const rows = await em.find(
      RetailOrder,
      { $and: where },
      { orderBy: { createdAt: 'desc', id: 'desc' }, limit: query.limit + 1 },
    );
    const page = rows.slice(0, query.limit);
    return { page, nextCursor: rows.length > query.limit ? encodeCursor(page.at(-1)) : null };
  }

  private async freshCode(em: EntityManager): Promise<string> {
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = newRetailOrderCode(randomSource);
      if ((await em.count(RetailOrder, { code })) === 0) return code;
    }
    throw new Error('could not generate a unique order code');
  }

  private async freshReference(em: EntityManager): Promise<string> {
    for (let attempt = 0; attempt < 5; attempt++) {
      const referenceCode = newReferenceCode(randomSource);
      const taken =
        (await em.count(RetailPayment, { referenceCode })) +
        (await em.count(Payment, { referenceCode }));
      if (taken === 0) return referenceCode;
    }
    throw new Error('could not generate a unique payment reference');
  }
}

import { BigIntType, type Opt } from '@mikro-orm/core';
import { Entity, Index, ManyToOne, Property, Unique } from '@mikro-orm/decorators/legacy';
import type {
  PaymentProvider,
  PaymentStatus,
  RetailOrderStatus,
  RetailParcelStatus,
  RetailPaymentMethod,
} from '@vcraft/domain';
import { BaseEntity } from './base.entity.js';
import { Household } from './household.entity.js';
import type { PaymentCheckoutData } from './payment.entity.js';
import { Product } from './product.entity.js';

/**
 * A retail order (ADR-0030): one checkout of listed pieces, by a guest or a signed-in account. Prices are the
 * server's at the time of ordering. The pieces are held in stock from this row's creation; a cancelled or
 * expired order gives them back. `accessKeyHash` is the SHA-256 of a secret made by the buyer's browser: it
 * opens the receipt of a guest, and being unique it also makes a repeated checkout request harmless.
 */
@Entity({ tableName: 'retail_order' })
@Unique({ properties: ['code'] })
@Unique({ properties: ['accessKeyHash'] })
@Index({ properties: ['buyerId', 'createdAt'] })
@Index({ properties: ['status', 'expiresAt'] })
@Index({ properties: ['contactPhone', 'status'] })
@Index({ properties: ['createdAt'] })
export class RetailOrder extends BaseEntity {
  @Property({ type: 'string', length: 20 })
  code!: string;

  @Property({ type: 'string', length: 64 })
  accessKeyHash!: string;

  /** The signed-in account that ordered; null for a guest. */
  @Property({ type: 'uuid', nullable: true })
  buyerId?: string | null;

  @Property({ type: 'string', length: 20 })
  status!: RetailOrderStatus;

  @Property({ type: 'string', length: 20 })
  method!: RetailPaymentMethod;

  @Property({ type: new BigIntType('number') })
  totalVnd!: number;

  @Property({ type: 'string', length: 120 })
  contactName!: string;

  /** Digits only, starting with 0. */
  @Property({ type: 'string', length: 20 })
  contactPhone!: string;

  @Property({ type: 'string', length: 254, nullable: true })
  contactEmail?: string | null;

  /** House number and street, hamlet. */
  @Property({ type: 'string', length: 200 })
  addressLine!: string;

  @Property({ type: 'string', length: 100 })
  ward!: string;

  @Property({ type: 'string', length: 100 })
  province!: string;

  @Property({ type: 'string', length: 500, nullable: true })
  note?: string | null;

  /** The language the buyer ordered in, for the receipt and the way back from a wallet. */
  @Property({ type: 'string', length: 5 })
  locale: Opt<'vi' | 'en'> = 'vi';

  /** The privacy policy version the buyer agreed to when giving the delivery details (NFR-SEC-07). */
  @Property({ type: 'string', length: 20 })
  consentPolicyVersion!: string;

  /** While the order awaits an online payment: when the held pieces go back on sale. */
  @Property({ type: 'datetime', length: 3, nullable: true })
  expiresAt?: Date | null;

  @Property({ type: 'datetime', length: 3, nullable: true })
  placedAt?: Date | null;

  @Property({ type: 'datetime', length: 3, nullable: true })
  cancelledAt?: Date | null;

  @Property({ type: 'string', length: 500, nullable: true })
  cancelReason?: string | null;
}

/** The part of a retail order one household packs and ships. */
@Entity({ tableName: 'retail_parcel' })
@Unique({ properties: ['order', 'household'] })
@Index({ properties: ['household', 'status', 'createdAt'] })
export class RetailParcel extends BaseEntity {
  @ManyToOne({ entity: () => RetailOrder, deleteRule: 'cascade' })
  order!: RetailOrder;

  @ManyToOne({ entity: () => Household })
  household!: Household;

  @Property({ type: 'string', length: 20 })
  status: Opt<RetailParcelStatus> = 'NEW';

  @Property({ type: new BigIntType('number') })
  subtotalVnd!: number;

  /** Carrier and tracking number, as the household wrote it. */
  @Property({ type: 'string', length: 300, nullable: true })
  shippingNote?: string | null;

  @Property({ type: 'datetime', length: 3, nullable: true })
  acceptedAt?: Date | null;

  @Property({ type: 'datetime', length: 3, nullable: true })
  shippedAt?: Date | null;

  @Property({ type: 'datetime', length: 3, nullable: true })
  deliveredAt?: Date | null;

  @Property({ type: 'datetime', length: 3, nullable: true })
  cancelledAt?: Date | null;

  @Property({ type: 'string', length: 500, nullable: true })
  cancelReason?: string | null;
}

/** One product of a parcel, with the name and price it was sold at. */
@Entity({ tableName: 'retail_order_item' })
@Index({ properties: ['parcel'] })
@Index({ properties: ['product'] })
export class RetailOrderItem extends BaseEntity {
  @ManyToOne({ entity: () => RetailParcel, deleteRule: 'cascade' })
  parcel!: RetailParcel;

  @ManyToOne({ entity: () => Product })
  product!: Product;

  @Property({ type: 'string', length: 200 })
  name!: string;

  @Property({ type: 'string', length: 200, nullable: true })
  nameEn?: string | null;

  @Property({ type: new BigIntType('number') })
  unitPriceVnd!: number;

  @Property({ type: 'integer' })
  quantity!: number;
}

/**
 * One attempt to pay a retail order online. It follows the payment state machine of ADR-0021; a buyer who picks
 * another method starts a new row, so a late transfer still finds the attempt it was made for.
 */
@Entity({ tableName: 'retail_payment' })
@Unique({ properties: ['referenceCode'] })
@Unique({ properties: ['provider', 'providerTxnId'] })
@Index({ properties: ['order', 'status'] })
@Index({ properties: ['status', 'createdAt'] })
export class RetailPayment extends BaseEntity {
  @ManyToOne({ entity: () => RetailOrder, deleteRule: 'cascade' })
  order!: RetailOrder;

  @Property({ type: 'string', length: 20 })
  method!: Exclude<RetailPaymentMethod, 'COD'>;

  @Property({ type: 'string', length: 20 })
  provider!: PaymentProvider;

  @Property({ type: new BigIntType('number') })
  amountVnd!: number;

  @Property({ type: 'string', length: 40 })
  referenceCode!: string;

  @Property({ type: 'string', length: 100, nullable: true })
  providerTxnId?: string | null;

  @Property({ type: 'string', length: 20 })
  status: Opt<PaymentStatus> = 'PENDING';

  @Property({ type: 'datetime', length: 3 })
  expiresAt!: Date;

  @Property({ type: 'datetime', length: 3, nullable: true })
  paidAt?: Date | null;

  /** The last provider event as received, for diagnosis. Never shown to buyers. */
  @Property({ type: 'json', nullable: true })
  rawLastEvent?: Record<string, unknown> | null;

  @Property({ type: 'json', nullable: true })
  checkout?: PaymentCheckoutData | null;

  /** Paid money of cancelled parcels that still has to be given back. */
  @Property({ type: new BigIntType('number'), ignoreSchemaChanges: ['default'] })
  refundDueVnd: Opt<number> = 0;

  @Property({ type: new BigIntType('number'), ignoreSchemaChanges: ['default'] })
  refundedVnd: Opt<number> = 0;

  @Property({ type: 'datetime', length: 3, nullable: true })
  refundedAt?: Date | null;

  @Property({ type: 'uuid', nullable: true })
  refundedBy?: string | null;

  @Property({ type: 'string', length: 500, nullable: true })
  refundNote?: string | null;
}

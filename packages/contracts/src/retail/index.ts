import {
  isRetailOrderCode,
  RETAIL_MAX_LINES,
  RETAIL_MAX_QUANTITY,
  RETAIL_ORDER_STATUSES,
  RETAIL_PARCEL_STATUSES,
  RETAIL_PAYMENT_METHODS,
} from '@vcraft/domain';
import { z } from 'zod';
import {
  CursorPageQuerySchema,
  compactPhone,
  cursorPageSchema,
  IdSchema,
  IsoDateTimeSchema,
  LocaleSchema,
  SlugSchema,
  VersionSchema,
  VietnamPhoneSchema,
  VndSchema,
} from '../common';
import { PublicImageVariantsSchema } from '../media';
import { OnlinePaymentMethodSchema, PaymentCheckoutSchema, PaymentStatusSchema } from '../payments';

/**
 * Retail orders (ADR-0030): listed pieces bought from the cart in a four-step checkout, by a guest or a
 * signed-in account. The quotation flow stays for bulk and custom orders.
 */
export const RetailOrderStatusSchema = z.enum(RETAIL_ORDER_STATUSES);
export const RetailParcelStatusSchema = z.enum(RETAIL_PARCEL_STATUSES);
export const RetailPaymentMethodSchema = z.enum(RETAIL_PAYMENT_METHODS);
export type RetailPaymentMethodDto = z.infer<typeof RetailPaymentMethodSchema>;

export const RetailOrderCodeSchema = z.string().refine(isRetailOrderCode, 'Not an order code');

/** A phone number reduced to its digits with a leading 0, so `+84 912…` and `0912…` are the same buyer. */
export function normalizePhone(value: string): string {
  return compactPhone(value.trim()).replace(/^\+84/, '0');
}

/** Who receives the pieces and where. The same schema checks the form in the browser. */
export const RetailContactSchema = z.strictObject({
  name: z.string().trim().min(2, 'Họ tên cần ít nhất 2 ký tự').max(120),
  phone: VietnamPhoneSchema,
  /** Optional: a copy of the receipt goes here. */
  email: z.union([z.literal(''), z.email().max(254)]).optional(),
  province: z.string().trim().min(2, 'Chọn tỉnh hoặc thành phố').max(100),
  ward: z.string().trim().min(2, 'Chọn phường hoặc xã').max(100),
  addressLine: z.string().trim().min(5, 'Ghi rõ số nhà, tên đường hoặc thôn').max(200),
  note: z.string().trim().max(500).optional(),
});
export type RetailContact = z.infer<typeof RetailContactSchema>;

export const RetailLineSchema = z.strictObject({
  productId: IdSchema,
  quantity: z.int().min(1).max(RETAIL_MAX_QUANTITY),
  /** The price the buyer saw; the order is refused with `RETAIL_PRICE_CHANGED` when it is no longer the price. */
  unitPriceVnd: VndSchema,
});
export type RetailLine = z.infer<typeof RetailLineSchema>;

/** `POST /retail-orders`. The server prices the order; the client's prices are only compared. */
export const CreateRetailOrderRequestSchema = z.strictObject({
  /**
   * A random secret made by the browser (base64url, 32 bytes or more). It opens the receipt afterwards, and a
   * repeated request with the same secret answers the order that already exists.
   */
  accessKey: z.string().regex(/^[A-Za-z0-9_-]{43,86}$/),
  lines: z
    .array(RetailLineSchema)
    .min(1)
    .max(RETAIL_MAX_LINES)
    .refine(
      (lines) => new Set(lines.map((line) => line.productId)).size === lines.length,
      'Each product appears once',
    ),
  contact: RetailContactSchema,
  method: RetailPaymentMethodSchema,
  locale: LocaleSchema.default('vi'),
  /** The privacy policy version the buyer ticked (NFR-SEC-07). */
  consentPolicyVersion: z.string().min(1).max(20),
});
export type CreateRetailOrderRequest = z.input<typeof CreateRetailOrderRequestSchema>;
export type CreateRetailOrderInput = z.output<typeof CreateRetailOrderRequestSchema>;

/** `POST /retail-orders/{code}/pay`: pay again, or switch to another method, while the order awaits payment. */
export const PayRetailOrderRequestSchema = z.strictObject({ method: RetailPaymentMethodSchema });
export type PayRetailOrderRequest = z.infer<typeof PayRetailOrderRequestSchema>;

/** `GET /retail-orders/options`: what the payment step offers in this deployment. */
export const RetailOptionsResponseSchema = z.strictObject({
  methods: z.array(
    z.strictObject({
      method: RetailPaymentMethodSchema,
      /** The gateway runs in its provider's sandbox: no real money moves. */
      sandbox: z.boolean(),
      minAmountVnd: VndSchema,
      maxAmountVnd: VndSchema.nullable(),
    }),
  ),
  /** Demo payment mode is on (ADR-0025): online methods are a rehearsal, no real money moves. */
  demo: z.boolean(),
  /** How long the pieces are held while an online payment is awaited. */
  holdMinutes: z.int().positive(),
});
export type RetailOptionsDto = z.infer<typeof RetailOptionsResponseSchema>;

export const RetailOrderItemSchema = z.strictObject({
  id: IdSchema,
  productId: IdSchema,
  name: z.string(),
  nameEn: z.string().nullable(),
  slug: SlugSchema,
  traceCode: z.string(),
  coverUrl: z.string().nullable(),
  coverVariants: PublicImageVariantsSchema,
  unitPriceVnd: VndSchema,
  quantity: z.int().positive(),
});
export type RetailOrderItemDto = z.infer<typeof RetailOrderItemSchema>;

export const RetailParcelSchema = z.strictObject({
  id: IdSchema,
  version: VersionSchema,
  household: z.strictObject({ name: z.string(), slug: SlugSchema }),
  status: RetailParcelStatusSchema,
  subtotalVnd: VndSchema,
  shippingNote: z.string().nullable(),
  acceptedAt: IsoDateTimeSchema.nullable(),
  shippedAt: IsoDateTimeSchema.nullable(),
  deliveredAt: IsoDateTimeSchema.nullable(),
  cancelledAt: IsoDateTimeSchema.nullable(),
  cancelReason: z.string().nullable(),
  items: z.array(RetailOrderItemSchema),
});
export type RetailParcelDto = z.infer<typeof RetailParcelSchema>;

/** The latest online payment of the order; `null` for cash on delivery. */
export const RetailPaymentSchema = z.strictObject({
  method: OnlinePaymentMethodSchema,
  status: PaymentStatusSchema,
  amountVnd: VndSchema,
  referenceCode: z.string(),
  expiresAt: IsoDateTimeSchema,
  paidAt: IsoDateTimeSchema.nullable(),
  /** How to pay; present only while the payment is `PENDING`. */
  checkout: PaymentCheckoutSchema.nullable(),
  refundDueVnd: VndSchema,
  refundedVnd: VndSchema,
});
export type RetailPaymentDto = z.infer<typeof RetailPaymentSchema>;

export const RetailContactViewSchema = z.strictObject({
  name: z.string(),
  phone: z.string(),
  email: z.string().nullable(),
  addressLine: z.string(),
  ward: z.string(),
  province: z.string(),
  note: z.string().nullable(),
});

/** The order as the buyer sees it: the receipt. */
export const RetailOrderResponseSchema = z.strictObject({
  code: RetailOrderCodeSchema,
  status: RetailOrderStatusSchema,
  method: RetailPaymentMethodSchema,
  totalVnd: VndSchema,
  contact: RetailContactViewSchema,
  parcels: z.array(RetailParcelSchema),
  payment: RetailPaymentSchema.nullable(),
  /** The buyer may still call the order off: nothing is being packed. */
  canCancel: z.boolean(),
  /** Demo payment mode (ADR-0025): the payment is a rehearsal. */
  demo: z.boolean(),
  createdAt: IsoDateTimeSchema,
  placedAt: IsoDateTimeSchema.nullable(),
  expiresAt: IsoDateTimeSchema.nullable(),
  cancelledAt: IsoDateTimeSchema.nullable(),
  cancelReason: z.string().nullable(),
});
export type RetailOrderDto = z.infer<typeof RetailOrderResponseSchema>;

/** `GET /me/retail-orders`: the signed-in account's own orders, newest first. */
export const RetailOrderPageSchema = cursorPageSchema(RetailOrderResponseSchema);
export type RetailOrderPageDto = z.infer<typeof RetailOrderPageSchema>;
export const RetailOrderListQuerySchema = CursorPageQuerySchema;
export type RetailOrderListQuery = z.infer<typeof RetailOrderListQuerySchema>;

/** One parcel as its household sees it: what to pack, for whom, and whether it is paid. */
export const HouseholdParcelSchema = RetailParcelSchema.omit({ household: true }).extend({
  orderCode: RetailOrderCodeSchema,
  placedAt: IsoDateTimeSchema.nullable(),
  method: RetailPaymentMethodSchema,
  /** Paid online already; `false` means the household collects `subtotalVnd` on delivery. */
  paid: z.boolean(),
  /** `null` for a cancelled parcel: the household has no more use for the personal details. */
  contact: RetailContactViewSchema.nullable(),
});
export type HouseholdParcelDto = z.infer<typeof HouseholdParcelSchema>;

/** `GET /me/household/retail-parcels`: `open` keeps the ones that still need work. */
export const HouseholdParcelListQuerySchema = CursorPageQuerySchema.extend({
  state: z.enum(['open', 'closed']).default('open'),
});
export type HouseholdParcelListQuery = z.infer<typeof HouseholdParcelListQuerySchema>;
export const HouseholdParcelPageSchema = cursorPageSchema(HouseholdParcelSchema);
export type HouseholdParcelPageDto = z.infer<typeof HouseholdParcelPageSchema>;

/** `POST /me/household/retail-parcels/{id}/advance`: the household's next step, with `If-Match`. */
export const AdvanceParcelRequestSchema = z.discriminatedUnion('event', [
  z.strictObject({ event: z.literal('ACCEPT') }),
  z.strictObject({
    event: z.literal('SHIP'),
    /** Carrier and tracking number, or "tự giao". */
    shippingNote: z.string().trim().max(300).optional(),
  }),
  z.strictObject({ event: z.literal('DELIVER') }),
  z.strictObject({
    event: z.literal('CANCEL'),
    reason: z.string().trim().min(3, 'Lý do cần ít nhất 3 ký tự').max(500),
  }),
]);
export type AdvanceParcelRequest = z.infer<typeof AdvanceParcelRequestSchema>;

/** `GET /admin/retail-orders`: newest first; `refundDue=true` keeps orders with money to give back. */
export const AdminRetailOrderListQuerySchema = CursorPageQuerySchema.extend({
  status: RetailOrderStatusSchema.optional(),
  refundDue: z.literal('true').optional(),
});
export type AdminRetailOrderListQuery = z.infer<typeof AdminRetailOrderListQuerySchema>;
export const AdminRetailOrderSchema = RetailOrderResponseSchema.extend({ id: IdSchema });
export type AdminRetailOrderDto = z.infer<typeof AdminRetailOrderSchema>;
export const AdminRetailOrderPageSchema = cursorPageSchema(AdminRetailOrderSchema);
export type AdminRetailOrderPageDto = z.infer<typeof AdminRetailOrderPageSchema>;

/** `POST /admin/retail-orders/{id}/refund`: records that the money owed back was returned by hand. */
export const RefundRetailOrderRequestSchema = z.strictObject({
  note: z.string().trim().min(3, 'Ghi chú cần ít nhất 3 ký tự').max(500),
});
export type RefundRetailOrderRequest = z.infer<typeof RefundRetailOrderRequestSchema>;

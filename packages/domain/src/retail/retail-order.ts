import type { RandomBytes } from '../payment/payment-reference';
import { ONLINE_PAYMENT_METHODS, type OnlinePaymentMethod } from '../payment/payment-types';
import { DomainError } from '../shared/domain-error';
import { createStateMachine, type Guard, type TransitionTable } from '../shared/state-machine';

/**
 * Retail orders (ADR-0030): pieces with a listed price bought straight from the cart, without a quotation. One
 * order is one checkout; it is split into one parcel per household, because each household packs and ships its
 * own pieces.
 */

/**
 * - `AWAITING_PAYMENT`: an online payment was chosen and has not arrived; the pieces are held for a short time.
 * - `PLACED`: paid online, or cash on delivery; the households can see it.
 * - `CANCELLED`: called off by the buyer, or every parcel was cancelled.
 * - `EXPIRED`: the online payment did not arrive in time; the pieces are back on sale.
 */
export const RETAIL_ORDER_STATUSES = [
  'AWAITING_PAYMENT',
  'PLACED',
  'CANCELLED',
  'EXPIRED',
] as const;
export type RetailOrderStatus = (typeof RETAIL_ORDER_STATUSES)[number];

/** How a retail order is paid: cash on delivery, or any online method of ADR-0021. */
export const RETAIL_PAYMENT_METHODS = ['COD', ...ONLINE_PAYMENT_METHODS] as const;
export type RetailPaymentMethod = 'COD' | OnlinePaymentMethod;

export const RETAIL_PARCEL_STATUSES = [
  'NEW',
  'PREPARING',
  'SHIPPED',
  'DELIVERED',
  'CANCELLED',
] as const;
export type RetailParcelStatus = (typeof RETAIL_PARCEL_STATUSES)[number];

export const RETAIL_PARCEL_EVENTS = ['ACCEPT', 'SHIP', 'DELIVER', 'CANCEL'] as const;
export type RetailParcelEvent = (typeof RETAIL_PARCEL_EVENTS)[number];

export const RETAIL_ACTORS = ['BUYER', 'HOUSEHOLD'] as const;
export type RetailActor = (typeof RETAIL_ACTORS)[number];

/** More than this of one product is a bulk order: the quotation request gets a better price for it. */
export const RETAIL_MAX_QUANTITY = 20;
/** Distinct products in one cart or order. */
export const RETAIL_MAX_LINES = 20;
/** Orders of one phone number that no household has accepted yet; keeps a prankster from holding the stock. */
export const RETAIL_MAX_OPEN_ORDERS = 5;

export type RetailGuardCode = 'ACTOR_NOT_ALLOWED' | 'REASON_REQUIRED';

export interface RetailParcelContext {
  readonly actor: RetailActor;
  /** Why the parcel is called off; a household must say. */
  readonly reason?: string | undefined;
}

type ParcelGuard = Guard<RetailParcelContext, RetailGuardCode>;

const by =
  (...allowed: readonly RetailActor[]): ParcelGuard =>
  (ctx) =>
    allowed.includes(ctx.actor)
      ? undefined
      : new DomainError('ACTOR_NOT_ALLOWED', `Actor ${ctx.actor} cannot perform this event`);

const reasonGiven: ParcelGuard = (ctx) =>
  ctx.actor === 'BUYER' || (ctx.reason !== undefined && ctx.reason.trim().length > 0)
    ? undefined
    : new DomainError('REASON_REQUIRED', 'Say why the parcel is cancelled');

/** The buyer can call an order off until the household starts packing; a refused delivery ends as cancelled too. */
export const RETAIL_PARCEL_TRANSITIONS = {
  NEW: {
    ACCEPT: { to: 'PREPARING', guards: [by('HOUSEHOLD')] },
    CANCEL: {
      to: 'CANCELLED',
      guards: [by('BUYER', 'HOUSEHOLD')],
      inputGuards: [reasonGiven],
    },
  },
  PREPARING: {
    SHIP: { to: 'SHIPPED', guards: [by('HOUSEHOLD')] },
    CANCEL: { to: 'CANCELLED', guards: [by('HOUSEHOLD')], inputGuards: [reasonGiven] },
  },
  SHIPPED: {
    DELIVER: { to: 'DELIVERED', guards: [by('HOUSEHOLD')] },
    CANCEL: { to: 'CANCELLED', guards: [by('HOUSEHOLD')], inputGuards: [reasonGiven] },
  },
  DELIVERED: {},
  CANCELLED: {},
} as const satisfies TransitionTable<
  RetailParcelStatus,
  RetailParcelEvent,
  RetailParcelContext,
  RetailGuardCode
>;

const parcelMachine = createStateMachine<
  RetailParcelStatus,
  RetailParcelEvent,
  RetailParcelContext,
  RetailGuardCode
>({
  name: 'RetailParcel',
  states: RETAIL_PARCEL_STATUSES,
  events: RETAIL_PARCEL_EVENTS,
  table: RETAIL_PARCEL_TRANSITIONS,
});

export const retailParcelTransition = parcelMachine.transition;

/** Whether the buyer may still call the order off: nothing is being packed yet. */
export function buyerCanCancel(
  status: RetailOrderStatus,
  parcels: readonly RetailParcelStatus[],
): boolean {
  if (status === 'AWAITING_PAYMENT') return true;
  return (
    status === 'PLACED' &&
    parcels.includes('NEW') &&
    parcels.every((parcel) => parcel === 'NEW' || parcel === 'CANCELLED')
  );
}

export const RETAIL_ORDER_CODE_PREFIX = 'VCM';
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const SUFFIX_LENGTH = 9;
const CODE = new RegExp(`^${RETAIL_ORDER_CODE_PREFIX}[${ALPHABET}]{${SUFFIX_LENGTH}}$`);

/** A fresh order code, read aloud on the phone: no look-alike characters, and too long to guess. */
export function newRetailOrderCode(random: RandomBytes): string {
  let suffix = '';
  const limit = 256 - (256 % ALPHABET.length);
  while (suffix.length < SUFFIX_LENGTH) {
    for (const byte of random(SUFFIX_LENGTH * 2)) {
      if (byte < limit && suffix.length < SUFFIX_LENGTH) suffix += ALPHABET[byte % ALPHABET.length];
    }
  }
  return `${RETAIL_ORDER_CODE_PREFIX}${suffix}`;
}

export function isRetailOrderCode(value: string): boolean {
  return CODE.test(value);
}

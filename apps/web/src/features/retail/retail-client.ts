'use client';

import { ApiError, createRetailClient, type RetailClient } from '@vcraft/api-client';
import type { RetailOrderDto } from '@vcraft/contracts';
import { hasAuthCookie } from '@/lib/auth/session-cookie';

let shared: RetailClient | null = null;

/**
 * Retail calls for guests and signed-in visitors alike. The Supabase SDK is loaded only when this browser holds
 * a session, so a guest checks out without it.
 */
export function retailClient(): RetailClient {
  shared ??= createRetailClient({
    getAccessToken: async () => {
      if (!hasAuthCookie(document.cookie)) return null;
      const { browserAccessToken } = await import('@/lib/api/live-session');
      return (await browserAccessToken()?.()) ?? null;
    },
  });
  return shared;
}

const KNOWN_ERRORS = [
  'RETAIL_OUT_OF_STOCK',
  'RETAIL_PRICE_CHANGED',
  'RETAIL_TOO_MANY_OPEN_ORDERS',
  'RETAIL_ORDER_CLOSED',
  'PAYMENT_METHOD_UNAVAILABLE',
  'PAYMENT_AMOUNT_OUT_OF_RANGE',
  'SERVICE_UNAVAILABLE',
  'RATE_LIMITED',
] as const;
export type RetailErrorKey = (typeof KNOWN_ERRORS)[number] | 'default';

/** The `retail.errors` message for a failed call. */
export function retailErrorKey(error: unknown): RetailErrorKey {
  const code = error instanceof ApiError ? error.code : null;
  return KNOWN_ERRORS.find((known) => known === code) ?? 'default';
}

/** The API answers "not yours" and "no such order" alike, so a stranger learns nothing from a guess. */
export const isLockedOut = (error: unknown) =>
  error instanceof ApiError && [401, 403, 404].includes(error.status);

/** An order just received from the server, so the next page shows it without loading it again. */
let primed: RetailOrderDto | null = null;
export function primeOrder(order: RetailOrderDto): void {
  primed = order;
}
export const primedOrder = (code: string) => (primed?.code === code ? primed : null);

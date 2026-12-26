import {
  type AdminRetailOrderListQuery,
  AdminRetailOrderPageSchema,
  type AdvanceParcelRequest,
  type CreateRetailOrderRequest,
  HouseholdParcelPageSchema,
  HouseholdParcelSchema,
  IdSchema,
  type RetailOptionsDto,
  RetailOptionsResponseSchema,
  RetailOrderPageSchema,
  RetailOrderResponseSchema,
  type RetailPaymentMethodDto,
} from '@vcraft/contracts';
import { type AuthedClientOptions, createAuthedRequest } from './http/authed-request';

/** Header carrying the receipt's secret or the order's phone number; never a URL, so it stays out of logs. */
const keyHeader = (key: string | null): Record<string, string> =>
  key ? { 'x-order-key': key } : {};
const nothing = { parse: () => undefined };

/**
 * Retail orders (ADR-0030). The buyer's calls work for guests and signed-in accounts alike; the household's
 * and the administration's need their session.
 */
export function createRetailClient(options: AuthedClientOptions) {
  const open = createAuthedRequest({ ...options, guests: true });
  const signedIn = createAuthedRequest(options);
  const order = (code: string) => `/retail-orders/${encodeURIComponent(code)}`;
  return {
    options: (): Promise<RetailOptionsDto> =>
      open('/retail-orders/options', RetailOptionsResponseSchema),
    create: (body: CreateRetailOrderRequest) =>
      open('/retail-orders', RetailOrderResponseSchema, { method: 'POST', body }),
    get: (code: string, key: string | null) =>
      open(order(code), RetailOrderResponseSchema, { headers: keyHeader(key) }),
    pay: (code: string, key: string | null, method: RetailPaymentMethodDto) =>
      open(`${order(code)}/pay`, RetailOrderResponseSchema, {
        method: 'POST',
        body: { method },
        headers: keyHeader(key),
      }),
    cancel: (code: string, key: string | null) =>
      open(`${order(code)}/cancel`, RetailOrderResponseSchema, {
        method: 'POST',
        body: {},
        headers: keyHeader(key),
      }),
    mine: (cursor?: string) =>
      signedIn(
        `/me/retail-orders${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`,
        RetailOrderPageSchema,
      ),
    householdParcels: (state: 'open' | 'closed', cursor?: string) =>
      signedIn(
        `/me/household/retail-parcels?${new URLSearchParams({ state, ...(cursor && { cursor }) })}`,
        HouseholdParcelPageSchema,
      ),
    advanceParcel: (id: string, version: number, body: AdvanceParcelRequest) =>
      signedIn(
        `/me/household/retail-parcels/${IdSchema.parse(id)}/advance`,
        HouseholdParcelSchema,
        { method: 'POST', version, body },
      ),
    adminOrders: (filters: Partial<AdminRetailOrderListQuery> = {}) => {
      const query = new URLSearchParams();
      for (const [name, value] of Object.entries(filters))
        if (value !== undefined && value !== '') query.set(name, String(value));
      return signedIn(
        `/admin/retail-orders${query.size > 0 ? `?${query}` : ''}`,
        AdminRetailOrderPageSchema,
      );
    },
    adminRefund: (id: string, note: string) =>
      signedIn(`/admin/retail-orders/${IdSchema.parse(id)}/refund`, nothing, {
        method: 'POST',
        body: { note },
      }),
  };
}

export type RetailClient = ReturnType<typeof createRetailClient>;

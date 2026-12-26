/**
 * Orders placed on this device, so a guest finds them again: the code and the secret that opens the receipt.
 * Orders opened with a phone number are remembered for this tab only.
 */
export const SAVED_ORDERS_KEY = 'vcraft.orders.v1';
const OPENED_KEY = 'vcraft.orders.opened';
const FRESH_KEY = 'vcraft.orders.fresh';
export const CONTACT_DRAFT_KEY = 'vcraft.checkout.contact';
const MAX_SAVED = 30;

export interface SavedOrder {
  code: string;
  key: string;
}

const isSaved = (value: unknown): value is SavedOrder =>
  typeof value === 'object' &&
  value !== null &&
  'code' in value &&
  typeof value.code === 'string' &&
  'key' in value &&
  typeof value.key === 'string';

function read(storage: () => Storage, name: string): SavedOrder[] {
  try {
    const parsed: unknown = JSON.parse(storage().getItem(name) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter(isSaved) : [];
  } catch {
    return [];
  }
}

function keep(storage: () => Storage, name: string, order: SavedOrder): void {
  try {
    const others = read(storage, name).filter((saved) => saved.code !== order.code);
    storage().setItem(name, JSON.stringify([order, ...others].slice(0, MAX_SAVED)));
  } catch {
    // Storage is blocked: the order still opens with its link or the phone number.
  }
}

const local = () => window.localStorage;
const session = () => window.sessionStorage;

/** Newest first. */
export const savedOrders = () => read(local, SAVED_ORDERS_KEY);
export const saveOrder = (order: SavedOrder) => keep(local, SAVED_ORDERS_KEY, order);
/** Remembers the phone number that opened an order until the tab closes. */
export const saveOpenedOrder = (order: SavedOrder) => keep(session, OPENED_KEY, order);

/** What opens this order here: the secret kept on this device, else the phone number typed in this tab. */
export function orderKey(code: string): string | null {
  const match = (saved: SavedOrder) => saved.code === code;
  return (savedOrders().find(match) ?? read(session, OPENED_KEY).find(match))?.key ?? null;
}

/** The secret of the order when this device holds it; a phone number is never put in a link. */
export const orderSecret = (code: string) =>
  savedOrders().find((saved) => saved.code === code)?.key ?? null;

/** A secret for one order: it opens the receipt and makes a repeated request harmless (ADR-0030). */
export function newOrderSecret(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
}

/** The order was placed in this tab just now: its page then closes the four steps with a thank-you. */
export function markFresh(code: string): void {
  try {
    session().setItem(FRESH_KEY, code);
  } catch {
    // Without it the receipt simply opens without the steps.
  }
}
export function isFresh(code: string): boolean {
  try {
    return session().getItem(FRESH_KEY) === code;
  } catch {
    return false;
  }
}

/** Forgets every order and delivery address kept in this browser; called on sign-out. */
export function clearSavedOrders(): void {
  try {
    local().removeItem(SAVED_ORDERS_KEY);
    for (const name of [OPENED_KEY, FRESH_KEY, CONTACT_DRAFT_KEY]) session().removeItem(name);
  } catch {
    // Storage can be unavailable; then nothing was kept either.
  }
}

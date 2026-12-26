import { RETAIL_MAX_LINES, RETAIL_MAX_QUANTITY } from '@vcraft/domain';

/** The cart of this browser: which products and how many. Prices and stock always come from the server. */
export const CART_STORAGE_KEY = 'vcraft.cart.v1';

export interface CartLine {
  readonly productId: string;
  readonly quantity: number;
}

export interface CartSnapshot {
  readonly lines: readonly CartLine[];
  /** False on the server and until the browser's list has been read. */
  readonly ready: boolean;
}

const INITIAL: CartSnapshot = { lines: [], ready: false };

const isLine = (value: unknown): value is CartLine =>
  typeof value === 'object' &&
  value !== null &&
  'productId' in value &&
  typeof value.productId === 'string' &&
  'quantity' in value &&
  Number.isInteger(value.quantity) &&
  (value.quantity as number) >= 1;

function read(): CartLine[] {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(CART_STORAGE_KEY) ?? '[]');
    if (!Array.isArray(parsed)) return [];
    const lines = new Map<string, CartLine>();
    for (const line of parsed.filter(isLine))
      lines.set(line.productId, {
        productId: line.productId,
        quantity: Math.min(line.quantity, RETAIL_MAX_QUANTITY),
      });
    return [...lines.values()].slice(0, RETAIL_MAX_LINES);
  } catch {
    return [];
  }
}

function write(lines: readonly CartLine[]): boolean {
  try {
    if (lines.length === 0) window.localStorage.removeItem(CART_STORAGE_KEY);
    else window.localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(lines));
    return true;
  } catch {
    return false;
  }
}

/** One cart shared by the header icon, the product buttons and the cart page, and by every open tab. */
export class CartStore {
  private snapshot: CartSnapshot = INITIAL;
  private readonly listeners = new Set<() => void>();

  subscribe = (listener: () => void) => {
    if (this.listeners.size === 0) window.addEventListener('storage', this.onStorage);
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) window.removeEventListener('storage', this.onStorage);
    };
  };

  getSnapshot = () => this.snapshot;
  getServerSnapshot = () => INITIAL;

  /** Reads the browser's list once; called by every component that shows the cart. */
  ensure = () => {
    if (!this.snapshot.ready) this.publish(read());
  };

  /** Another tab changed the cart (`key` is null when it cleared the whole storage). */
  private onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === CART_STORAGE_KEY) this.publish(read());
  };

  private publish(lines: readonly CartLine[]) {
    this.snapshot = { lines, ready: true };
    for (const listener of this.listeners) listener();
  }

  /** False when the browser refused to keep the list; the cart then stays as it was. */
  private save(lines: readonly CartLine[]): boolean {
    if (!write(lines)) return false;
    this.publish(lines);
    return true;
  }

  /** Adds up to `stock` pieces. `full`: the cart already holds all that can be bought. */
  add = (productId: string, quantity: number, stock: number): 'added' | 'full' | 'failed' => {
    const lines = read();
    const existing = lines.find((line) => line.productId === productId);
    const limit = Math.min(stock, RETAIL_MAX_QUANTITY);
    const next = Math.min((existing?.quantity ?? 0) + quantity, limit);
    if (next <= (existing?.quantity ?? 0)) return 'full';
    if (!existing && lines.length >= RETAIL_MAX_LINES) return 'full';
    const saved = this.save(
      existing
        ? lines.map((line) => (line === existing ? { productId, quantity: next } : line))
        : [...lines, { productId, quantity: next }],
    );
    return saved ? 'added' : 'failed';
  };

  setQuantity = (productId: string, quantity: number) => {
    this.save(
      read().map((line) => (line.productId === productId ? { productId, quantity } : line)),
    );
  };

  remove = (productIds: readonly string[]) => {
    this.save(read().filter((line) => !productIds.includes(line.productId)));
  };

  /** Puts a removed line back where it was. */
  restore = (line: CartLine, index: number) => {
    const lines = read().filter((other) => other.productId !== line.productId);
    this.save([...lines.slice(0, index), line, ...lines.slice(index)]);
  };

  /** Back to the start; for tests. */
  reset() {
    this.snapshot = INITIAL;
    for (const listener of this.listeners) listener();
  }
}

export const cartStore = new CartStore();

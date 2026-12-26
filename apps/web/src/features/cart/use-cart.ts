'use client';

import type { ProductCardDto } from '@vcraft/contracts';
import { RETAIL_MAX_QUANTITY } from '@vcraft/domain';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { type CartLine, cartStore } from './cart-store';

export function useCart() {
  const snapshot = useSyncExternalStore(
    cartStore.subscribe,
    cartStore.getSnapshot,
    cartStore.getServerSnapshot,
  );
  useEffect(() => cartStore.ensure(), []);
  return snapshot;
}

/** A line joined with what the server says about the product now. */
export interface PricedLine {
  productId: string;
  product: ProductCardDto;
  /** Never more than what is left. */
  quantity: number;
  /** The most that can be bought. */
  max: number;
}

export interface PricedCart {
  status: 'loading' | 'ready' | 'failed';
  lines: PricedLine[];
  /** Products that can no longer be bought: sold out, taken down or without a price. */
  gone: { productId: string; product: ProductCardDto | null }[];
  totalVnd: number;
  pieces: number;
  reload: () => Promise<void>;
}

/** Same-origin API with its own contract: no schema parse, which would put zod in the bundle. */
async function fetchCards(ids: readonly string[]): Promise<Map<string, ProductCardDto>> {
  if (ids.length === 0) return new Map();
  const response = await fetch(`/api/v1/products?limit=${ids.length}&ids=${ids.join(',')}`);
  if (!response.ok) throw new Error(String(response.status));
  const body = (await response.json()) as { data?: ProductCardDto[] };
  if (!Array.isArray(body.data)) throw new Error('Unexpected product list');
  return new Map(body.data.map((card) => [card.id, card]));
}

const canBuy = (product: ProductCardDto) =>
  product.status !== 'SOLD' && product.stock > 0 && product.priceVnd > 0;

/** Current price, stock and photo of the lines. Removing a line needs no new request; adding one does. */
export function usePricedLines(lines: readonly CartLine[], ready = true): PricedCart {
  const [known, setKnown] = useState<{
    asked: ReadonlySet<string>;
    cards: ReadonlyMap<string, ProductCardDto>;
  }>({ asked: new Set(), cards: new Map() });
  const [failed, setFailed] = useState(false);
  const ids = lines.map((line) => line.productId);
  const missing = ready && ids.some((id) => !known.asked.has(id));
  const wanted = ids.join(',');

  const reload = async () => {
    try {
      const cards = await fetchCards(ids);
      setKnown({ asked: new Set(ids), cards });
      setFailed(false);
    } catch {
      setFailed(true);
    }
  };

  useEffect(() => {
    if (!missing) return;
    let active = true;
    const asked = wanted.split(',');
    fetchCards(asked).then(
      (cards) => {
        if (!active) return;
        setKnown({ asked: new Set(asked), cards });
        setFailed(false);
      },
      () => active && setFailed(true),
    );
    return () => {
      active = false;
    };
  }, [missing, wanted]);

  const priced = useMemo(() => {
    const available: PricedLine[] = [];
    const gone: PricedCart['gone'] = [];
    for (const { productId, quantity } of lines) {
      const product = known.cards.get(productId);
      if (product && canBuy(product)) {
        const max = Math.min(product.stock, RETAIL_MAX_QUANTITY);
        available.push({ productId, product, max, quantity: Math.min(quantity, max) });
      } else if (known.asked.has(productId)) {
        gone.push({ productId, product: product ?? null });
      }
    }
    return {
      lines: available,
      gone,
      totalVnd: available.reduce((sum, l) => sum + l.quantity * l.product.priceVnd, 0),
      pieces: available.reduce((sum, l) => sum + l.quantity, 0),
    };
  }, [lines, known]);

  return {
    status: !ready || (missing && !failed) ? 'loading' : missing ? 'failed' : 'ready',
    ...priced,
    reload,
  };
}

/** The lines grouped by household, in cart order: each household packs and sends its own parcel. */
export function byHousehold(lines: readonly PricedLine[]) {
  const groups = new Map<string, { household: ProductCardDto['household']; lines: PricedLine[] }>();
  for (const line of lines) {
    const { household } = line.product;
    const group = groups.get(household.slug) ?? { household, lines: [] };
    group.lines.push(line);
    groups.set(household.slug, group);
  }
  return [...groups.values()];
}

import type { RetailClient } from '@vcraft/api-client';
import type { ProductCardDto, RetailOptionsDto, RetailOrderDto } from '@vcraft/contracts';
import { vi } from 'vitest';

export const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

export const card = (n: number, over: Partial<ProductCardDto> = {}): ProductCardDto =>
  ({
    id: id(n),
    name: `Bát số ${n}`,
    nameEn: `Bowl ${n}`,
    slug: `bat-so-${n}`,
    traceCode: 'DNENZF4C',
    kind: 'OBJECT',
    category: 'TABLEWARE',
    priceVnd: 100_000 * n,
    stock: 5,
    status: 'PUBLISHED',
    tags: [],
    coverUrl: null,
    coverVariants: [],
    coverAlt: null,
    coverAltEn: null,
    publishedAt: '2026-08-26T08:00:00.000Z',
    household: { name: 'Gốm Kim Liên', slug: 'gom-kim-lien' },
    ...over,
  }) as ProductCardDto;

/** Answers `GET /products?ids=…` from a list of cards. */
export function stubProducts(...cards: ProductCardDto[]) {
  const fetchMock = vi.fn(async (input: string | URL | Request) => {
    const ids = new URL(String(input), 'http://x').searchParams.get('ids')?.split(',') ?? [];
    return Response.json({ data: cards.filter((c) => ids.includes(c.id)), nextCursor: null });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

export const CODE = 'VCMB82M49HFU';
export const NOW = '2026-12-26T03:00:00.000Z';

export const retailOrder = (over: Partial<RetailOrderDto> = {}): RetailOrderDto => ({
  code: CODE,
  status: 'PLACED',
  method: 'COD',
  totalVnd: 200_000,
  contact: {
    name: 'Nguyễn Thị Mai',
    phone: '0912345678',
    email: 'mai@example.com',
    addressLine: 'Số 12, ngõ 5',
    ward: 'Phường Giảng Võ',
    province: 'Thành phố Hà Nội',
    note: null,
  },
  parcels: [
    {
      id: id(50),
      version: 1,
      household: { name: 'Gốm Kim Liên', slug: 'gom-kim-lien' },
      status: 'NEW',
      subtotalVnd: 200_000,
      shippingNote: null,
      acceptedAt: null,
      shippedAt: null,
      deliveredAt: null,
      cancelledAt: null,
      cancelReason: null,
      items: [
        {
          id: id(60),
          productId: id(1),
          name: 'Bát số 1',
          nameEn: null,
          slug: 'bat-so-1',
          traceCode: 'DNENZF4C',
          coverUrl: null,
          coverVariants: [],
          unitPriceVnd: 100_000,
          quantity: 2,
        },
      ],
    },
  ],
  payment: null,
  canCancel: true,
  demo: false,
  createdAt: NOW,
  placedAt: NOW,
  expiresAt: null,
  cancelledAt: null,
  cancelReason: null,
  ...over,
});

export const OPTIONS: RetailOptionsDto = {
  methods: [
    { method: 'COD', sandbox: false, minAmountVnd: 0, maxAmountVnd: null },
    { method: 'SEPAY_TRANSFER', sandbox: false, minAmountVnd: 1, maxAmountVnd: null },
    { method: 'VNPAY', sandbox: false, minAmountVnd: 5_000_000, maxAmountVnd: null },
  ],
  demo: false,
  holdMinutes: 30,
};

export const retailClientStub = (over: Partial<RetailClient> = {}): RetailClient => ({
  options: vi.fn(async () => OPTIONS),
  create: vi.fn(async () => retailOrder()),
  get: vi.fn(async () => retailOrder()),
  pay: vi.fn(async () => retailOrder()),
  cancel: vi.fn(async () => retailOrder({ status: 'CANCELLED', canCancel: false })),
  mine: vi.fn(async () => ({ data: [], nextCursor: null })),
  householdParcels: vi.fn(async () => ({ data: [], nextCursor: null })),
  advanceParcel: vi.fn(),
  adminOrders: vi.fn(async () => ({ data: [], nextCursor: null })),
  adminRefund: vi.fn(async () => undefined),
  ...over,
});

import { randomBytes } from 'node:crypto';
import type { RetailOrderDto } from '@vcraft/contracts';
import { RetailOptionsResponseSchema, RetailOrderResponseSchema } from '@vcraft/contracts';
import {
  Notification,
  OutboxEvent,
  Product,
  RetailOrder,
  RetailPayment,
  UnappliedPayment,
} from '@vcraft/database';
import {
  PRIVACY_POLICY_VERSION,
  RETAIL_MAX_OPEN_ORDERS,
  type RetailPaymentMethod,
} from '@vcraft/domain';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  PAYMENT_HTTP,
  type PaymentHttp,
} from '../../src/modules/payments/gateways/payment-gateway.js';
import { RetailExpiryService } from '../../src/modules/retail/application/retail-expiry.service.js';
import { startTestApp, type TestApp } from './support/test-app.js';
import { startTestDatabase, type TestDatabase } from './support/test-database.js';

const SEPAY_KEY = 'sepay-retail-key';
const ACCOUNT = '0123456789';
const momo = { fail: false };
const fakeHttp: PaymentHttp = async (_url, init) => {
  if (momo.fail) throw new Error('MoMo is down');
  const body = JSON.parse(init.body) as Record<string, unknown>;
  return {
    ok: true,
    status: 200,
    json: async () => ({
      resultCode: 0,
      payUrl: `https://test-payment.momo.vn/pay/${body.orderId}`,
    }),
  };
};

const newKey = () => randomBytes(32).toString('base64url');
let phoneSeed = 10_000_000;
const newPhone = () => `09${String(++phoneSeed)}`;

describe('retail orders from the cart (ADR-0030)', () => {
  let db: TestDatabase;
  let t: TestApp;
  let admin: { id: string; auth: string };
  const households: Array<{ id: string; slug: string; auth: string; userId: string }> = [];

  beforeAll(async () => {
    vi.stubEnv('APP_ENV', 'development');
    vi.stubEnv('APP_URL', 'https://vcraft.test');
    vi.stubEnv('SEPAY_WEBHOOK_API_KEY', SEPAY_KEY);
    vi.stubEnv('SEPAY_BANK_NAME', 'MB Bank');
    vi.stubEnv('SEPAY_BANK_CODE', 'MBBank');
    vi.stubEnv('SEPAY_BANK_BIN', '970422');
    vi.stubEnv('SEPAY_BANK_ACCOUNT_NUMBER', ACCOUNT);
    vi.stubEnv('SEPAY_BANK_ACCOUNT_NAME', 'BAN QUAN LY LANG NGHE BAT TRANG');
    vi.stubEnv('PAYMENTS_SANDBOX_GATEWAYS', 'true');
    vi.stubEnv('MOMO_PARTNER_CODE', 'MOMOTEST');
    vi.stubEnv('MOMO_ACCESS_KEY', 'access');
    vi.stubEnv('MOMO_SECRET_KEY', 'secret');
    db = await startTestDatabase();
    await db.migrate();
    t = await startTestApp(db, (b) => b.overrideProvider(PAYMENT_HTTP).useValue(fakeHttp));
    admin = await t.createUser('ADMIN');
    for (const slug of ['ho-mot', 'ho-hai']) {
      const rep = await t.createUser('BUYER');
      const applied = await t.request({
        method: 'POST',
        url: '/me/household',
        auth: rep.auth,
        body: { name: slug, slug, history: '' },
      });
      await t.request({
        method: 'POST',
        url: `/admin/households/${applied.body.id}/approve`,
        auth: admin.auth,
        headers: { 'if-match': String(applied.body.version) },
      });
      households.push({ id: applied.body.id, slug, auth: rep.auth, userId: rep.id });
    }
  });

  afterAll(async () => {
    vi.unstubAllEnvs();
    await t?.close();
    await db?.stop();
  });

  async function product(over: Partial<Product> = {}, household = 0): Promise<Product> {
    const em = db.orm.em.fork();
    const suffix = randomBytes(5).toString('hex');
    const created = em.create(Product, {
      household: (households[household] as { id: string }).id as never,
      name: 'Bát men rạn',
      slug: `bat-${suffix}`,
      traceCode: suffix.slice(0, 8).toUpperCase(),
      description: 'Bát',
      kind: 'BATCH',
      priceVnd: 120_000,
      stock: 10,
      status: 'PUBLISHED',
      publishedAt: new Date(),
      ...over,
    } as never);
    await em.flush();
    return created;
  }
  const reload = (p: Product) => db.orm.em.fork().findOneOrFail(Product, p.id);

  const contact = (over: Record<string, unknown> = {}) => ({
    name: 'Trần Thị Bình',
    phone: newPhone(),
    province: 'Thành phố Hà Nội',
    ward: 'Xã Bát Tràng',
    addressLine: 'Số 5, xóm 3',
    ...over,
  });

  async function order(
    lines: Array<{ p: Product; quantity?: number; unitPriceVnd?: number }>,
    over: {
      method?: RetailPaymentMethod;
      key?: string;
      contact?: Record<string, unknown>;
      auth?: string;
      consent?: string;
    } = {},
  ) {
    const key = over.key ?? newKey();
    const res = await t.request({
      method: 'POST',
      url: '/retail-orders',
      ...(over.auth && { auth: over.auth }),
      body: {
        accessKey: key,
        lines: lines.map(({ p, quantity = 1, unitPriceVnd = p.priceVnd }) => ({
          productId: p.id,
          quantity,
          unitPriceVnd,
        })),
        contact: over.contact ?? contact(),
        method: over.method ?? 'COD',
        locale: 'vi',
        consentPolicyVersion: over.consent ?? PRIVACY_POLICY_VERSION,
      },
    });
    return { ...res, key, dto: res.body as RetailOrderDto };
  }
  const act = (code: string, key: string | null, path = '', body?: unknown) =>
    t.request({
      method: path ? 'POST' : 'GET',
      url: `/retail-orders/${code}${path}`,
      headers: key ? { 'x-order-key': key } : {},
      ...(body !== undefined && { body }),
    });
  const transfer = (reference: string, amount: number, id = Math.floor(Math.random() * 1e9)) =>
    t.request({
      method: 'POST',
      url: '/payments/webhooks/sepay',
      headers: { authorization: `Apikey ${SEPAY_KEY}` },
      body: {
        id,
        gateway: 'MBBank',
        accountNumber: ACCOUNT,
        content: `CK ${reference}`,
        transferType: 'in',
        transferAmount: amount,
      },
    });
  const parcelsOf = async (index: number, state = 'open') =>
    (
      await t.request({
        method: 'GET',
        url: `/me/household/retail-parcels?state=${state}`,
        auth: households[index]?.auth as string,
      })
    ).body.data as Array<{
      id: string;
      version: number;
      orderCode: string;
      status: string;
      paid: boolean;
      contact: unknown;
      subtotalVnd: number;
    }>;
  const advance = async (index: number, code: string, body: unknown) => {
    const parcel = (await parcelsOf(index)).find((p) => p.orderCode === code);
    return t.request({
      method: 'POST',
      url: `/me/household/retail-parcels/${parcel?.id}/advance`,
      auth: households[index]?.auth as string,
      headers: { 'if-match': String(parcel?.version) },
      body,
    });
  };

  it('offers cash on delivery and the configured online methods', async () => {
    const res = await t.request({ method: 'GET', url: '/retail-orders/options' });
    expect(res.status).toBe(200);
    const options = RetailOptionsResponseSchema.parse(res.body);
    expect(options.methods.map((m) => m.method)).toEqual(['COD', 'SEPAY_TRANSFER', 'MOMO']);
    expect(options.holdMinutes).toBe(30);
  });

  it('places a guest order with cash on delivery, split per household', async () => {
    const a = await product();
    const vase = await product({ kind: 'OBJECT', stock: 1, priceVnd: 900_000 }, 1);
    const placed = await order([{ p: a, quantity: 3 }, { p: vase }], {
      contact: contact({ email: 'binh@example.com' }),
    });
    expect(placed.status).toBe(201);
    const dto = RetailOrderResponseSchema.parse(placed.body);
    expect(dto).toMatchObject({
      status: 'PLACED',
      totalVnd: 1_260_000,
      payment: null,
      canCancel: true,
    });
    expect(dto.parcels.map((p) => p.subtotalVnd).sort()).toEqual([360_000, 900_000]);
    expect((await reload(a)).stock).toBe(7);
    // A single piece is marked sold, a batch only counts down.
    expect(await reload(vase)).toMatchObject({ stock: 0, status: 'SOLD' });

    const em = db.orm.em.fork();
    for (const household of households) {
      expect(
        await em.count(Notification, {
          recipientId: household.userId,
          type: 'RETAIL_ORDER_PLACED',
        }),
      ).toBeGreaterThan(0);
    }
    const mails = await em.find(OutboxEvent, { type: 'retail.order.placed' });
    const stored = await em.findOneOrFail(RetailOrder, { code: dto.code });
    expect(mails.some((mail) => mail.payload.orderId === stored.id)).toBe(true);
  });

  it('answers a repeated request with the order that exists', async () => {
    const p = await product();
    const key = newKey();
    const who = contact();
    const [first, second] = await Promise.all([
      order([{ p }], { key, contact: who }),
      order([{ p }], { key, contact: who }),
    ]);
    const third = await order([{ p }], { key, contact: who });
    expect(new Set([first.dto.code, second.dto.code, third.dto.code]).size).toBe(1);
    expect((await reload(p)).stock).toBe(9);
  });

  it('never sells the same piece twice', async () => {
    const p = await product({ kind: 'OBJECT', stock: 1 });
    const results = await Promise.all([order([{ p }]), order([{ p }]), order([{ p }])]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409]);
    const refused = results.find((r) => r.status === 409);
    expect(refused?.body).toMatchObject({
      code: 'RETAIL_OUT_OF_STOCK',
      errors: [{ path: p.id, message: '0', code: 'stock' }],
    });
  });

  it('refuses a stale price, a withdrawn or unpriced product and a missing consent', async () => {
    const p = await product();
    const stale = await order([{ p, unitPriceVnd: 1_000 }]);
    expect(stale.status).toBe(409);
    expect(stale.body).toMatchObject({
      code: 'RETAIL_PRICE_CHANGED',
      errors: [{ path: p.id, message: '120000' }],
    });
    for (const hidden of [
      await product({ status: 'WITHDRAWN' }),
      await product({ status: 'DRAFT' }),
      await product({ priceVnd: 0 }),
    ]) {
      expect((await order([{ p: hidden }])).body.code).toBe('RETAIL_OUT_OF_STOCK');
    }
    expect((await order([{ p }], { consent: '2020-01-01' })).body.code).toBe('CONSENT_REQUIRED');
    expect((await order([{ p }], { contact: contact({ phone: '123' }) })).status).toBe(422);
    expect((await order([{ p, quantity: 21 }])).status).toBe(422);
    expect((await reload(p)).stock).toBe(10);
  });

  it('opens the receipt only with the secret, the phone number or the account', async () => {
    const buyer = await t.createUser('BUYER');
    const stranger = await t.createUser('BUYER');
    const who = contact({ phone: '+84 912 345 678' });
    const placed = await order([{ p: await product() }], { auth: buyer.auth, contact: who });
    const { code } = placed.dto;
    expect((await act(code, null)).status).toBe(404);
    expect((await act(code, newKey())).status).toBe(404);
    expect((await act(code, '0912345679')).status).toBe(404);
    expect((await act(code, placed.key)).status).toBe(200);
    expect((await act(code, '0912 345 678')).status).toBe(200);
    const own = (auth: string) => t.request({ method: 'GET', url: `/retail-orders/${code}`, auth });
    expect((await own(buyer.auth)).status).toBe(200);
    expect((await own(stranger.auth)).status).toBe(404);
    const mine = await t.request({ method: 'GET', url: '/me/retail-orders', auth: buyer.auth });
    expect(mine.body.data.map((o: RetailOrderDto) => o.code)).toEqual([code]);
    // The stored row never holds the secret itself.
    const row = await db.orm.em.fork().findOneOrFail(RetailOrder, { code });
    expect(JSON.stringify(row)).not.toContain(placed.key);
  });

  it('limits how many unaccepted orders one phone number can hold', async () => {
    const p = await product({ stock: 50 });
    const who = contact();
    for (let i = 0; i < RETAIL_MAX_OPEN_ORDERS; i++) {
      expect((await order([{ p }], { contact: who })).status).toBe(201);
    }
    const refused = await order([{ p }], { contact: who });
    expect(refused.body.code).toBe('RETAIL_TOO_MANY_OPEN_ORDERS');
  });

  it('places an order when the exact transfer arrives, once', async () => {
    const p = await product({ kind: 'OBJECT', stock: 1 });
    const pending = await order([{ p }], { method: 'SEPAY_TRANSFER' });
    expect(pending.dto).toMatchObject({
      status: 'AWAITING_PAYMENT',
      payment: { status: 'PENDING', checkout: { type: 'BANK_TRANSFER' } },
    });
    // Held, but not announced as sold and not shown to the household yet.
    expect(await reload(p)).toMatchObject({ stock: 0, status: 'PUBLISHED' });
    expect((await parcelsOf(0)).some((x) => x.orderCode === pending.dto.code)).toBe(false);

    const reference = pending.dto.payment?.referenceCode as string;
    expect((await transfer(reference, 1_000)).status).toBe(200);
    expect((await act(pending.dto.code, pending.key)).body.status).toBe('AWAITING_PAYMENT');
    await transfer(reference, 120_000, 777);
    await transfer(reference, 120_000, 777);
    const paid = (await act(pending.dto.code, pending.key)).body as RetailOrderDto;
    expect(paid).toMatchObject({ status: 'PLACED', payment: { status: 'PAID', checkout: null } });
    expect((await reload(p)).status).toBe('SOLD');
    expect((await parcelsOf(0)).find((x) => x.orderCode === paid.code)).toMatchObject({
      paid: true,
      status: 'NEW',
    });
    const kept = await db.orm.em
      .fork()
      .find(UnappliedPayment, { referenceCode: reference }, { orderBy: { createdAt: 'asc' } });
    expect(kept.map((k) => k.reason)).toEqual(['AMOUNT_MISMATCH']);
    const board = await t.request({
      method: 'GET',
      url: '/admin/payments/unapplied',
      auth: admin.auth,
    });
    expect(board.body.data[0]).toMatchObject({ referenceCode: reference, orderId: null });
  });

  it('lets the buyer switch method, and gives back money sent for the old one', async () => {
    const p = await product();
    const pending = await order([{ p }], { method: 'SEPAY_TRANSFER' });
    const old = pending.dto.payment?.referenceCode as string;
    const same = await act(pending.dto.code, pending.key, '/pay', { method: 'SEPAY_TRANSFER' });
    expect(same.body.payment.referenceCode).toBe(old);

    momo.fail = true;
    const down = await act(pending.dto.code, pending.key, '/pay', { method: 'MOMO' });
    expect(down.body).toMatchObject({
      status: 'AWAITING_PAYMENT',
      method: 'MOMO',
      payment: { status: 'FAILED' },
    });
    momo.fail = false;
    const cod = await act(pending.dto.code, pending.key, '/pay', { method: 'COD' });
    expect(cod.body).toMatchObject({ status: 'PLACED', method: 'COD', payment: null });
    await transfer(old, 120_000);
    const kept = await db.orm.em.fork().findOneOrFail(UnappliedPayment, { referenceCode: old });
    expect(kept.reason).toBe('PAYMENT_NOT_PENDING');
    expect((await act(pending.dto.code, pending.key, '/pay', { method: 'MOMO' })).body.code).toBe(
      'RETAIL_ORDER_CLOSED',
    );
    expect((await reload(p)).stock).toBe(9);
  });

  it('puts the pieces back on sale when the payment never comes', async () => {
    const vase = await product({ kind: 'OBJECT', stock: 1 });
    const bowls = await product({ stock: 5 });
    const pending = await order([{ p: vase }, { p: bowls, quantity: 5 }], {
      method: 'SEPAY_TRANSFER',
    });
    const sweep = t.app.get(RetailExpiryService);
    expect(await sweep.runOnce(new Date())).toBe(0);
    const later = new Date(Date.now() + 33 * 60_000);
    expect(await sweep.runOnce(later)).toBeGreaterThanOrEqual(1);
    expect(await sweep.runOnce(later)).toBe(0);
    expect(await reload(vase)).toMatchObject({ stock: 1, status: 'PUBLISHED' });
    expect((await reload(bowls)).stock).toBe(5);
    const expired = (await act(pending.dto.code, pending.key)).body as RetailOrderDto;
    expect(expired).toMatchObject({ status: 'EXPIRED', payment: { status: 'EXPIRED' } });
    // Money that comes after the pieces were released is kept for the board to give back.
    await transfer(pending.dto.payment?.referenceCode as string, expired.totalVnd);
    expect((await act(pending.dto.code, pending.key)).body.status).toBe('EXPIRED');
  });

  it('lets the buyer cancel until a household starts packing', async () => {
    const vase = await product({ kind: 'OBJECT', stock: 1 });
    const first = await order([{ p: vase }]);
    const cancelled = await act(first.dto.code, first.key, '/cancel', {});
    expect(cancelled.body).toMatchObject({ status: 'CANCELLED', canCancel: false });
    expect(await reload(vase)).toMatchObject({ stock: 1, status: 'PUBLISHED' });

    const second = await order([{ p: vase }]);
    expect((await advance(0, second.dto.code, { event: 'ACCEPT' })).status).toBe(200);
    const refused = await act(second.dto.code, second.key, '/cancel', {});
    expect(refused.body.code).toBe('RETAIL_ORDER_CLOSED');
    expect((await reload(vase)).status).toBe('SOLD');
  });

  it('walks a parcel from acceptance to delivery and tells the signed-in buyer', async () => {
    const buyer = await t.createUser('BUYER');
    const placed = await order([{ p: await product() }], { auth: buyer.auth });
    const { code } = placed.dto;
    expect((await advance(0, code, { event: 'DELIVER' })).body.code).toBe('INVALID_TRANSITION');
    expect((await advance(0, code, { event: 'ACCEPT' })).body.status).toBe('PREPARING');
    const shipped = await advance(0, code, { event: 'SHIP', shippingNote: 'GHTK 12345' });
    expect(shipped.body).toMatchObject({ status: 'SHIPPED', shippingNote: 'GHTK 12345' });
    expect((await advance(0, code, { event: 'DELIVER' })).body.status).toBe('DELIVERED');
    expect((await parcelsOf(0, 'closed')).some((x) => x.orderCode === code)).toBe(true);
    const inbox = await t.request({ method: 'GET', url: '/me/notifications', auth: buyer.auth });
    expect(
      inbox.body.data.filter((n: { type: string }) => n.type === 'RETAIL_PARCEL_UPDATED'),
    ).toHaveLength(3);
    expect(inbox.body.data[0].target).toEqual({ page: 'BUYER_RETAIL_ORDERS', id: null });

    // Another household cannot touch it, and a stale version is refused.
    const other = await order([{ p: await product() }]);
    const parcel = (await parcelsOf(0)).find((x) => x.orderCode === other.dto.code);
    const url = `/me/household/retail-parcels/${parcel?.id}/advance`;
    const body = { event: 'ACCEPT' };
    const foreign = await t.request({
      method: 'POST',
      url,
      auth: households[1]?.auth as string,
      headers: { 'if-match': '1' },
      body,
    });
    expect(foreign.status).toBe(404);
    const stale = await t.request({
      method: 'POST',
      url,
      auth: households[0]?.auth as string,
      headers: { 'if-match': '99' },
      body,
    });
    expect(stale.body.code).toBe('STALE_VERSION');
  });

  it('owes back the paid money of a cancelled parcel until the board records the refund', async () => {
    const a = await product();
    const b = await product({ priceVnd: 200_000 }, 1);
    const pending = await order([{ p: a }, { p: b }], { method: 'SEPAY_TRANSFER' });
    const { code } = pending.dto;
    await transfer(pending.dto.payment?.referenceCode as string, 320_000);
    const refused = await advance(0, code, { event: 'CANCEL', reason: '' });
    expect(refused.status).toBe(422);
    const dropped = await advance(0, code, { event: 'CANCEL', reason: 'Bát bị nứt' });
    // The household no longer needs the buyer's address.
    expect(dropped.body).toMatchObject({ status: 'CANCELLED', contact: null });
    expect((await reload(a)).stock).toBe(10);
    let dto = (await act(code, pending.key)).body as RetailOrderDto;
    expect(dto).toMatchObject({ status: 'PLACED', payment: { refundDueVnd: 120_000 } });
    await act(code, pending.key, '/cancel', {});
    dto = (await act(code, pending.key)).body as RetailOrderDto;
    expect(dto).toMatchObject({ status: 'CANCELLED', payment: { refundDueVnd: 320_000 } });

    const due = await t.request({
      method: 'GET',
      url: '/admin/retail-orders?refundDue=true',
      auth: admin.auth,
    });
    const row = due.body.data.find((o: RetailOrderDto) => o.code === code);
    const refund = () =>
      t.request({
        method: 'POST',
        url: `/admin/retail-orders/${row.id}/refund`,
        auth: admin.auth,
        body: { note: 'Đã chuyển khoản lại' },
      });
    expect((await refund()).status).toBe(204);
    expect((await refund()).status).toBe(409);
    const stored = await db.orm.em
      .fork()
      .findOneOrFail(RetailPayment, { referenceCode: dto.payment?.referenceCode as string });
    expect(stored).toMatchObject({ status: 'REFUNDED', refundedVnd: 320_000, refundDueVnd: 0 });
  });

  it('is settled by the demo confirm page in demo mode', async () => {
    vi.stubEnv('PAYMENTS_DEMO_MODE', 'true');
    try {
      const pending = await order([{ p: await product() }], { method: 'MOMO' });
      const checkout = pending.dto.payment?.checkout;
      if (checkout?.type !== 'DEMO') throw new Error('expected a demo checkout');
      expect(pending.dto.demo).toBe(true);
      const link = new URL(checkout.confirmUrl);
      const ref = link.pathname.split('/').at(-1) as string;
      const token = link.searchParams.get('k') as string;
      const view = await t.request({ method: 'GET', url: `/payments/demo/${ref}?k=${token}` });
      expect(view.body).toMatchObject({ kind: 'RETAIL', status: 'PENDING', amountVnd: 120_000 });
      const confirmed = await t.request({
        method: 'POST',
        url: `/payments/demo/${ref}/confirm`,
        body: { token, outcome: 'PAID' },
      });
      expect(confirmed.body.status).toBe('PAID');
      const paid = (await act(pending.dto.code, pending.key)).body;
      expect(paid).toMatchObject({ status: 'PLACED', demo: true });
    } finally {
      vi.stubEnv('PAYMENTS_DEMO_MODE', '');
    }
  });
});

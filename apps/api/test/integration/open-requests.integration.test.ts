import { Household, Product, QuotationRequest } from '@vcraft/database';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestApp, type TestApp } from './support/test-app.js';
import { startTestDatabase, type TestDatabase } from './support/test-database.js';

/** BR-05a, ADR-0029: every request that takes offers is open to approved households; fitting ones are marked. */
describe('open requests', () => {
  let db: TestDatabase;
  let t: TestApp;
  let buyer: { auth: string };
  let admin: { auth: string };

  type Rep = { auth: string; householdId: string };
  let capable: Rep;
  let seller: Rep;
  let otherCraft: Rep;
  let noCapacity: Rep;
  let suspended: Rep;

  const day = 86_400_000;
  const completionDate = new Date(Date.now() + 10 * day).toISOString();
  const SECRET_TITLE = 'Confidential wedding gift order';

  const household = async (name: string, capacityByCategory?: Record<string, number>) => {
    const rep = await t.createUser('BUYER');
    const applied = await t.request({
      method: 'POST',
      url: '/me/household',
      auth: rep.auth,
      body: { name, slug: name, history: '' },
    });
    expect(applied.status).toBe(201);
    const approved = await t.request({
      method: 'POST',
      url: `/admin/households/${applied.body.id}/approve`,
      auth: admin.auth,
      headers: { 'if-match': String(applied.body.version) },
    });
    expect(approved.status).toBe(200);
    if (capacityByCategory) {
      const patched = await t.request({
        method: 'PATCH',
        url: '/me/household',
        auth: rep.auth,
        headers: { 'if-match': String(approved.body.version) },
        body: { capacityByCategory },
      });
      expect(patched.status).toBe(200);
    }
    return { auth: rep.auth, householdId: applied.body.id as string };
  };

  /** A sent request, coordinated and claimed by an administrator unless the options say otherwise. */
  const send = async (options: {
    category?: string | null;
    coordinated?: boolean;
    invited?: string[];
    claim?: boolean;
    closesInDays?: number;
  }) => {
    const created = await t.request({
      method: 'POST',
      url: '/rfqs',
      auth: buyer.auth,
      body: {
        title: SECRET_TITLE,
        ...(options.category === null ? {} : { category: options.category ?? 'TABLEWARE' }),
        design: 'Private design notes for the buyer',
        budgetMinVnd: 1_000_000,
        budgetMaxVnd: 2_000_000,
        quantity: 500,
        unit: 'cup',
        destination: 'Hanoi',
        requiredBy: new Date(Date.now() + 20 * day).toISOString(),
        biddingClosesAt: new Date(Date.now() + (options.closesInDays ?? 5) * day).toISOString(),
        invitedHouseholdIds: options.invited ?? [],
        coordinationOptIn: options.coordinated !== false,
      },
    });
    expect(created.status).toBe(201);
    const sent = await t.request({
      method: 'POST',
      url: `/rfqs/${created.body.id}/submit`,
      auth: buyer.auth,
      headers: { 'if-match': String(created.body.version) },
    });
    expect(sent.status).toBe(200);
    let body = sent.body as { id: string; version: number };
    if (options.claim !== false && options.coordinated !== false) {
      const claimed = await t.request({
        method: 'POST',
        url: `/rfqs/${body.id}/coordinate`,
        auth: admin.auth,
        headers: { 'if-match': String(body.version) },
      });
      expect(claimed.status).toBe(200);
      body = claimed.body;
    }
    return body;
  };

  const open = (rep: Rep) => t.request({ method: 'GET', url: '/me/open-requests', auth: rep.auth });
  const ids = (res: { body: Array<{ id: string }> }) => res.body.map((row) => row.id);
  const offer = (requestId: string, rep: Rep, maxQuantity = 100) =>
    t.request({
      method: 'POST',
      url: `/rfqs/${requestId}/contributions`,
      auth: rep.auth,
      body: { maxQuantity, unitPriceVnd: 30_000, completionDate },
    });
  const quote = (requestId: string, rep: Rep) =>
    t.request({
      method: 'POST',
      url: `/rfqs/${requestId}/direct-quotations`,
      auth: rep.auth,
      body: { unitPriceVnd: 30_000, completionDate },
    });
  const rowOf = (res: { body: Array<{ id: string }> }, id: string) =>
    res.body.find((entry) => entry.id === id);
  const expire = (id: string) =>
    db.orm.em
      .fork()
      .nativeUpdate(QuotationRequest, { id }, { biddingClosesAt: new Date(Date.now() - 1000) });

  beforeAll(async () => {
    db = await startTestDatabase();
    await db.migrate();
    t = await startTestApp(db);
    buyer = await t.createUser('BUYER');
    admin = await t.createUser('ADMIN');
    capable = await household('open-capable', { TABLEWARE: 1000 });
    seller = await household('open-seller');
    otherCraft = await household('open-other-craft', { VASE: 500 });
    noCapacity = await household('open-no-capacity', { TABLEWARE: 0 });
    suspended = await household('open-suspended', { TABLEWARE: 1000 });
    const created = await t.request({
      method: 'POST',
      url: '/me/household/products',
      auth: seller.auth,
      body: { name: 'Seller cup', category: 'TABLEWARE', priceVnd: 100_000, stock: 1 },
    });
    expect(created.status).toBe(201);
    await db.orm.em
      .fork()
      .nativeUpdate(
        Product,
        { id: created.body.id },
        { status: 'PUBLISHED', publishedAt: new Date() },
      );
  }, 240_000);

  afterAll(async () => {
    await t?.close();
    await db?.stop();
  });

  it('lists every open request to every approved household and marks the ones that fit', async () => {
    const coordinated = await send({});
    const unclaimed = await send({ claim: false });
    const direct = await send({ coordinated: false, invited: [seller.householdId] });
    const noCategory = await send({ category: null });
    const all = [coordinated.id, unclaimed.id, direct.id, noCategory.id];
    for (const [rep, fits] of [
      [capable, true],
      [seller, true],
      [otherCraft, false],
      [noCapacity, false],
    ] as const) {
      const res = await open(rep);
      expect(res.status).toBe(200);
      expect(ids(res)).toEqual(expect.arrayContaining(all));
      expect(rowOf(res, coordinated.id)).toMatchObject({ recommended: fits, coordinated: true });
      expect(rowOf(res, unclaimed.id)).toMatchObject({ recommended: fits });
      expect(rowOf(res, direct.id)).toMatchObject({ recommended: fits, coordinated: false });
      expect(rowOf(res, noCategory.id)).toMatchObject({ category: null, recommended: false });
      const flags = res.body.map((row: { recommended: boolean }) => row.recommended);
      expect(flags).toEqual([...flags].sort((a, b) => Number(b) - Number(a)));
    }
  });

  it('shows only a redacted summary', async () => {
    const request = await send({});
    const res = await open(otherCraft);
    const row = rowOf(res, request.id) as object;
    expect(Object.keys(row).sort()).toEqual([
      'biddingClosesAt',
      'category',
      'coordinated',
      'id',
      'invited',
      'quantity',
      'recommended',
      'requiredBy',
      'unit',
    ]);
    expect(row).toMatchObject({ category: 'TABLEWARE', quantity: 500, unit: 'cup' });
    const text = JSON.stringify(res.body);
    for (const secret of [SECRET_TITLE, 'Private design', 'Hanoi', '1000000', '2000000'])
      expect(text).not.toContain(secret);
    // The full request stays closed until the household is invited or sends an offer.
    const full = await t.request({
      method: 'GET',
      url: `/rfqs/${request.id}`,
      auth: otherCraft.auth,
    });
    expect(full.status).toBe(404);
  });

  it('shows nothing to a suspended household and refuses its offers', async () => {
    const request = await send({});
    const direct = await send({ coordinated: false, invited: [capable.householdId] });
    await db.orm.em
      .fork()
      .nativeUpdate(Household, { id: suspended.householdId }, { status: 'SUSPENDED' });
    expect((await open(suspended)).body).toEqual([]);
    for (const refused of [await offer(request.id, suspended), await quote(direct.id, suspended)]) {
      expect(refused.status).toBe(403);
      expect(refused.body.code).toBe('RFQ_ARTISAN_NOT_ELIGIBLE');
    }
  });

  it('leaves out past deadlines and marks requests the household is invited to', async () => {
    const expired = await send({});
    await expire(expired.id);
    const invited = await send({ invited: [capable.householdId] });
    const res = await open(capable);
    expect(ids(res)).not.toContain(expired.id);
    expect(rowOf(res, invited.id)).toMatchObject({ invited: true });
    expect(rowOf(await open(seller), invited.id)).toMatchObject({ invited: false });
  });

  it('never offers a household its own request', async () => {
    const own = await send({});
    const rep = await db.orm.em
      .fork()
      .findOneOrFail(Household, capable.householdId, { populate: ['representative'] });
    await db.orm.em
      .fork()
      .nativeUpdate(QuotationRequest, { id: own.id }, { buyer: rep.representative });
    expect(ids(await open(capable))).not.toContain(own.id);
    expect((await offer(own.id, capable)).status).toBe(403);
  });

  it('lets any approved household quote an uncoordinated request directly', async () => {
    const request = await send({ coordinated: false, invited: [seller.householdId] });
    expect((await quote(request.id, otherCraft)).status).toBe(201);
    const stored = await db.orm.em.fork().findOneOrFail(QuotationRequest, request.id);
    expect(stored.invitedHouseholdIds).toEqual([seller.householdId, otherCraft.householdId]);
    expect(stored.status).toBe('BIDDING');
    expect(rowOf(await open(otherCraft), request.id)).toMatchObject({ invited: true });
    expect((await quote(request.id, otherCraft)).status).toBe(409);
    // The buyer compares it like any other quotation.
    const quotations = await t.request({
      method: 'GET',
      url: `/rfqs/${request.id}/quotations`,
      auth: buyer.auth,
    });
    expect(quotations.status).toBe(200);
    expect(quotations.body).toHaveLength(1);
  });

  it('lets a household offer without an invitation and then treats it as invited', async () => {
    const request = await send({});
    const first = await offer(request.id, capable, 200);
    expect(first.status).toBe(201);
    const stored = await db.orm.em.fork().findOneOrFail(QuotationRequest, request.id);
    expect(stored.invitedHouseholdIds).toEqual([capable.householdId]);
    // It is among the invitations now, with its offer.
    expect(rowOf(await open(capable), request.id)).toMatchObject({ invited: true });
    const mine = await t.request({ method: 'GET', url: '/me/invitations', auth: capable.auth });
    const row = mine.body.find(
      (entry: { request: { id: string } }) => entry.request.id === request.id,
    );
    expect(row.contribution).toMatchObject({ maxQuantity: 200, status: 'ACTIVE' });
    // The administrator sees the self-offered household like an invited one.
    const coordination = await t.request({
      method: 'GET',
      url: `/rfqs/${request.id}/coordination`,
      auth: admin.auth,
    });
    expect(coordination.status).toBe(200);
    expect(
      coordination.body.contributions.map((c: { householdId: string }) => c.householdId),
    ).toEqual([capable.householdId]);
    // A second offer is refused as for any invited household and does not add the household twice.
    expect((await offer(request.id, capable, 150)).status).toBe(409);
    const again = await db.orm.em.fork().findOneOrFail(QuotationRequest, request.id);
    expect(again.invitedHouseholdIds).toEqual([capable.householdId]);
  });

  it('replays an identical offer with the same idempotency key', async () => {
    const request = await send({});
    const post = () =>
      t.request({
        method: 'POST',
        url: `/rfqs/${request.id}/contributions`,
        auth: seller.auth,
        headers: { 'idempotency-key': 'a3f1c2d4-5b6e-4f70-8a9b-0c1d2e3f4a5b' },
        body: { maxQuantity: 50, unitPriceVnd: 25_000, completionDate },
      });
    const first = await post();
    const second = await post();
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(second.body.id).toBe(first.body.id);
    const stored = await db.orm.em.fork().findOneOrFail(QuotationRequest, request.id);
    expect(stored.invitedHouseholdIds).toEqual([seller.householdId]);
  });

  it('takes offers from outside the craft and before anyone claimed, but not after the deadline', async () => {
    const unclaimed = await send({ claim: false });
    expect((await offer(unclaimed.id, otherCraft)).status).toBe(201);
    const stored = await db.orm.em.fork().findOneOrFail(QuotationRequest, unclaimed.id);
    expect(stored.invitedHouseholdIds).toEqual([otherCraft.householdId]);

    const expired = await send({});
    await expire(expired.id);
    const late = await offer(expired.id, capable);
    expect(late.status).toBe(409);
    expect(late.body.code).toBe('RFQ_BIDDING_CLOSED');
  });

  it('still applies the household capacity to the offered quantity', async () => {
    const request = await send({});
    const over = await offer(request.id, capable, 5000);
    expect(over.status).toBe(422);
    expect(over.body.code).toBe('RFQ_CAPACITY_EXCEEDED');
    const stored = await db.orm.em.fork().findOneOrFail(QuotationRequest, request.id);
    expect(stored.invitedHouseholdIds).toEqual([]);
  });
});

import { describe, expect, it } from 'vitest';
import {
  buyerCanCancel,
  isRetailOrderCode,
  newRetailOrderCode,
  type RetailParcelStatus,
  retailParcelTransition,
} from '../src';

const household = { actor: 'HOUSEHOLD' } as const;

describe('retail parcel state machine (ADR-0030)', () => {
  it('goes from new to delivered in the hands of the household only', () => {
    const steps = [
      ['NEW', 'ACCEPT', 'PREPARING'],
      ['PREPARING', 'SHIP', 'SHIPPED'],
      ['SHIPPED', 'DELIVER', 'DELIVERED'],
    ] as const;
    for (const [from, event, to] of steps) {
      expect(retailParcelTransition(from, event, household)).toEqual({ ok: true, value: to });
      expect(retailParcelTransition(from, event, { actor: 'BUYER' })).toMatchObject({
        ok: false,
        error: { code: 'ACTOR_NOT_ALLOWED' },
      });
    }
    expect(retailParcelTransition('NEW', 'SHIP', household).ok).toBe(false);
    expect(retailParcelTransition('DELIVERED', 'CANCEL', { ...household, reason: 'x' }).ok).toBe(
      false,
    );
  });

  it('asks the household, not the buyer, why a parcel is cancelled', () => {
    expect(retailParcelTransition('NEW', 'CANCEL', { actor: 'BUYER' }).ok).toBe(true);
    expect(retailParcelTransition('PREPARING', 'CANCEL', { actor: 'BUYER' }).ok).toBe(false);
    expect(retailParcelTransition('SHIPPED', 'CANCEL', household)).toMatchObject({
      error: { code: 'REASON_REQUIRED' },
    });
    expect(
      retailParcelTransition('SHIPPED', 'CANCEL', { ...household, reason: 'Khách không nhận' }).ok,
    ).toBe(true);
  });
});

describe('buyerCanCancel', () => {
  const cases: Array<[Parameters<typeof buyerCanCancel>[0], RetailParcelStatus[], boolean]> = [
    ['AWAITING_PAYMENT', ['NEW'], true],
    ['PLACED', ['NEW', 'NEW'], true],
    ['PLACED', ['NEW', 'CANCELLED'], true],
    ['PLACED', ['NEW', 'PREPARING'], false],
    ['PLACED', ['SHIPPED'], false],
    ['CANCELLED', ['CANCELLED'], false],
    ['EXPIRED', ['CANCELLED'], false],
  ];
  it.each(cases)('%s with parcels %j: %s', (status, parcels, expected) => {
    expect(buyerCanCancel(status, parcels)).toBe(expected);
  });
});

describe('retail order codes', () => {
  it('are made of unmistakable characters and recognised again', () => {
    let seed = 0;
    const code = newRetailOrderCode((n) => Uint8Array.from({ length: n }, () => seed++ % 256));
    expect(code).toMatch(/^VCM[2-9A-HJKMNP-Z]{9}$/);
    expect(isRetailOrderCode(code)).toBe(true);
    expect(isRetailOrderCode(code.toLowerCase())).toBe(false);
    expect(isRetailOrderCode('VCP2345678999')).toBe(false);
  });
});

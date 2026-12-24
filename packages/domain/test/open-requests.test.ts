import { describe, expect, it } from 'vitest';
import { isRecommendedRequest } from '../src';

const base = {
  requestCategory: 'CERAMICS',
  declaredCapacity: 100,
  committed: 0,
  publishedProducts: 0,
} as const;

describe('isRecommendedRequest (BR-05a)', () => {
  it('recommends a request in a category the household has capacity for', () => {
    expect(isRecommendedRequest(base)).toBe(true);
    expect(isRecommendedRequest({ ...base, committed: 99 })).toBe(true);
  });

  it('recommends a request in a category the household sells in without a declared capacity', () => {
    expect(
      isRecommendedRequest({ ...base, declaredCapacity: undefined, publishedProducts: 2 }),
    ).toBe(true);
  });

  it('does not recommend work outside its craft, or a category it opted out of with zero capacity', () => {
    expect(isRecommendedRequest({ ...base, declaredCapacity: undefined })).toBe(false);
    expect(isRecommendedRequest({ ...base, declaredCapacity: 0, publishedProducts: 3 })).toBe(
      false,
    );
  });

  it('does not recommend when the declared capacity is fully committed', () => {
    expect(isRecommendedRequest({ ...base, committed: 100 })).toBe(false);
  });

  it('does not recommend a request without a category', () => {
    expect(isRecommendedRequest({ ...base, requestCategory: null })).toBe(false);
  });
});

import { ApiError } from '@vcraft/api-client';
import { describe, expect, it } from 'vitest';
import { isTransientFailure } from '@/lib/api/is-transient-failure';

describe('isTransientFailure', () => {
  it.each([408, 429, 500, 503])('keeps the screen for %i', (status) => {
    expect(isTransientFailure(new ApiError('INTERNAL_ERROR', status))).toBe(true);
  });

  it('keeps the screen when no answer came', () => {
    expect(isTransientFailure(new TypeError('Failed to fetch'))).toBe(true);
  });

  it.each([401, 403, 404])('lets a definite refusal through for %i', (status) => {
    expect(isTransientFailure(new ApiError('AUTH_FORBIDDEN', status))).toBe(false);
  });
});

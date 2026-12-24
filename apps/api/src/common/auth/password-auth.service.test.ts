import { describe, expect, it } from 'vitest';
import { failureDelay } from './password-auth.service';

describe('failureDelay', () => {
  it('releases a missing account and a checked password at the same moment', () => {
    for (const elapsed of [0, 5, 60, 400, 1_499])
      expect(elapsed + failureDelay(elapsed)).toBe(1_500);
  });

  it('moves a slow provider to the next slot instead of answering at once', () => {
    expect(1_501 + failureDelay(1_501)).toBe(3_000);
    expect(10_050 + failureDelay(10_050)).toBe(10_500);
  });
});

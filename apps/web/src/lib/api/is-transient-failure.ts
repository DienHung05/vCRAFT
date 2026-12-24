import { ApiError } from '@vcraft/api-client';

/**
 * Whether a failed read may succeed when tried again: no answer, a time-out, a rate limit or a server error.
 * Screens that refresh themselves keep what they show (and what is being typed) on such a failure; the next
 * refresh catches up. A definite refusal (signed out, forbidden, gone) still replaces the screen.
 */
export function isTransientFailure(error: unknown): boolean {
  const status = error instanceof ApiError ? error.status : 0;
  return status < 400 || status === 408 || status === 429 || status >= 500;
}

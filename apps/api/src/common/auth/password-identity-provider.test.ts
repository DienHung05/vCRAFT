import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SupabasePasswordIdentityProvider } from './password-identity-provider';

const credentials = { email: 'buyer@example.com', password: 'Password123' };
const answer = (status: number, body: unknown) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async () =>
        new Response(JSON.stringify(body), {
          status,
          headers: { 'content-type': 'application/json' },
        }),
    ),
  );

beforeEach(() => {
  vi.stubEnv('SUPABASE_URL', 'http://supabase.test');
  vi.stubEnv('SUPABASE_PUBLISHABLE_KEY', 'publishable');
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('Supabase password sign-in', () => {
  const provider = new SupabasePasswordIdentityProvider();

  it('returns nothing for a wrong password', async () => {
    answer(400, { code: 'invalid_credentials', msg: 'Invalid login credentials' });
    await expect(provider.signIn(credentials)).resolves.toBeNull();
  });

  it('reports a provider limit as a limit, not as a wrong password', async () => {
    answer(429, { code: 'over_request_rate_limit', msg: 'Request rate limit reached' });
    await expect(provider.signIn(credentials)).rejects.toMatchObject({ code: 'RATE_LIMITED' });
  });

  it.each([500, 503])('reports a provider outage (%i) as an outage', async (status) => {
    answer(status, { msg: 'upstream' });
    await expect(provider.signIn(credentials)).rejects.toMatchObject({
      code: 'SERVICE_UNAVAILABLE',
    });
  });

  it('reports an unreachable provider as an outage', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')));
    await expect(provider.signIn(credentials)).rejects.toMatchObject({
      code: 'SERVICE_UNAVAILABLE',
    });
  });
});

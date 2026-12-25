'use client';

import { Turnstile, type TurnstileInstance, type TurnstileProps } from '@marsidev/react-turnstile';
import { useLocale } from 'next-intl';
import { type ReactNode, type Ref, useCallback, useRef } from 'react';
import { useTheme } from '@/lib/use-theme';

/**
 * Cloudflare Turnstile site key (FR-AUTH-07). Empty turns the CAPTCHA off, as in local development, unit
 * tests and the CI build; Cloudflare's test key `1x00000000000000000000AA` always passes.
 */
export function turnstileSiteKey(): string {
  return process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim() ?? '';
}

/** The part of the auth call's `options` the check adds; empty when Turnstile is off. */
export type CaptchaOptions = { captchaToken?: string };

/** How long a submit waits for a check that is still running before it asks the person to look at it. */
export const CAPTCHA_WAIT_MS = 10_000;

export interface Captcha {
  /** The widget to place above the submit button, or `null` when Turnstile is off. */
  widget: ReactNode;
  /**
   * The options to spread into the auth call. Waits for a check that is still running, so a password filled in
   * by the browser and submitted at once works on a slow phone. `null` when the person has to act on the widget.
   */
  solve: () => Promise<CaptchaOptions | null>;
  /** A token is single-use: call after every attempt so the next one gets a fresh token. */
  reset: () => void;
}

/** The widget in the theme on screen: its own 'auto' follows the system, not the viewer's light/dark choice. */
function ThemedTurnstile({
  options,
  ...props
}: TurnstileProps & { ref?: Ref<TurnstileInstance | undefined> }) {
  const theme = useTheme() ?? 'auto';
  return <Turnstile {...props} options={{ ...options, theme }} />;
}

/**
 * Turnstile for a Supabase Auth form. Supabase checks the token server-side when CAPTCHA protection is on
 * in the project (`[auth.captcha]`), so the browser only passes it along.
 */
export function useCaptcha(): Captcha {
  const locale = useLocale();
  const ref = useRef<TurnstileInstance>(undefined);
  const token = useRef<string | null>(null);
  const needsPerson = useRef(false);
  const waiting = useRef(new Set<(options: CaptchaOptions | null) => void>());
  const siteKey = turnstileSiteKey();

  const settle = useCallback((next: string | null) => {
    token.current = next;
    needsPerson.current = next === null;
    for (const resolve of waiting.current) resolve(next ? { captchaToken: next } : null);
    waiting.current.clear();
  }, []);
  const reset = useCallback(() => {
    token.current = null;
    needsPerson.current = false;
    ref.current?.reset();
  }, []);
  const solve = useCallback(async (): Promise<CaptchaOptions | null> => {
    if (!siteKey) return {};
    if (token.current) return { captchaToken: token.current };
    if (needsPerson.current) return null;
    return new Promise((resolve) => {
      const done = (options: CaptchaOptions | null) => {
        clearTimeout(timer);
        waiting.current.delete(done);
        resolve(options);
      };
      const timer = setTimeout(() => done(null), CAPTCHA_WAIT_MS);
      waiting.current.add(done);
    });
  }, [siteKey]);

  return {
    widget: siteKey ? (
      <ThemedTurnstile
        ref={ref}
        siteKey={siteKey}
        options={{ language: locale, size: 'flexible' }}
        onSuccess={settle}
        // The widget shows its checkbox: only the person can go on from here.
        onBeforeInteractive={() => settle(null)}
        // Turnstile retries and renews by itself, so a submit in the meantime waits for the next token.
        onError={() => {
          token.current = null;
        }}
        onExpire={() => {
          token.current = null;
        }}
        className="min-h-[65px]"
      />
    ) : null,
    solve,
    reset,
  };
}

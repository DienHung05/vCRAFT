'use client';

import type { RetailClient } from '@vcraft/api-client';
import type { RetailContact, RetailOptionsDto, RetailPaymentMethodDto } from '@vcraft/contracts';
import { RetailContactSchema } from '@vcraft/contracts';
import { PRIVACY_POLICY_VERSION } from '@vcraft/domain';
import { Button, buttonVariants } from '@vcraft/ui';
import { ArrowLeft } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useEffect, useRef, useState } from 'react';
import { EmptyState } from '@/components/states/empty-state';
import { ErrorState } from '@/components/states/error-state';
import { ListSkeleton } from '@/components/states/skeletons';
import { FormAlert } from '@/features/auth/fields';
import { type CartLine, cartStore } from '@/features/cart/cart-store';
import { useCart, usePricedLines } from '@/features/cart/use-cart';
import {
  primeOrder,
  type RetailErrorKey,
  retailClient,
  retailErrorKey,
} from '@/features/retail/retail-client';
import {
  CONTACT_DRAFT_KEY,
  markFresh,
  newOrderSecret,
  saveOrder,
} from '@/features/retail/saved-orders';
import { Link, useRouter } from '@/i18n/navigation';
import { useAccount } from '@/lib/auth/use-account';
import { ConfirmStep } from './confirm-step';
import { ContactStep } from './contact-step';
import { MethodOptions, methodFits } from './method-options';
import { OrderSummary, type Summary } from './order-summary';
import { CheckoutSteps } from './steps';

const EMPTY: RetailContact = {
  name: '',
  phone: '',
  email: '',
  province: '',
  ward: '',
  addressLine: '',
  note: '',
};

/** The delivery details typed in this tab, so a reload or a step back loses nothing. */
function readDraft(): RetailContact | null {
  try {
    const parsed = RetailContactSchema.safeParse(
      JSON.parse(window.sessionStorage.getItem(CONTACT_DRAFT_KEY) ?? 'null'),
    );
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function writeDraft(contact: RetailContact): void {
  try {
    window.sessionStorage.setItem(CONTACT_DRAFT_KEY, JSON.stringify(contact));
  } catch {
    // Storage is blocked: the details last until the page is left.
  }
}

type FormStep = 'contact' | 'method' | 'confirm';

/**
 * The checkout (ADR-0030): delivery details, payment method, confirmation. Placing the order leads to its own
 * page, which waits for an online payment and then is the receipt, the fourth step. The step is in the URL, so
 * the browser's back button goes back one step instead of leaving.
 */
export function CheckoutPage({ single, client }: { single?: CartLine; client?: RetailClient }) {
  const t = useTranslations('checkout');
  const errors = useTranslations('retail.errors');
  const locale = useLocale();
  const router = useRouter();
  const account = useAccount();
  const api = client ?? retailClient();

  const [singleLines] = useState(() => (single ? [single] : null));
  const cart = useCart();
  const priced = usePricedLines(singleLines ?? cart.lines, singleLines !== null || cart.ready);

  // `undefined` until the browser's draft has been read (never on the server).
  const [contact, setContact] = useState<RetailContact | null | undefined>(undefined);
  useEffect(() => setContact(readDraft()), []);
  const [method, setMethod] = useState<RetailPaymentMethodDto>('COD');
  const [options, setOptions] = useState<RetailOptionsDto | 'failed' | null>(null);
  const [error, setError] = useState<RetailErrorKey | null>(null);
  /** What was ordered, kept on screen while the browser moves to the receipt. */
  const [placing, setPlacing] = useState<Summary | null>(null);
  const secret = useRef<string | null>(null);

  const loadOptions = useCallback(() => {
    setOptions(null);
    api.options().then(setOptions, () => setOptions('failed'));
  }, [api]);
  useEffect(loadOptions, [loadOptions]);

  const wanted = useSearchParams().get('step');
  const step: FormStep =
    contact && (wanted === 'method' || wanted === 'confirm') ? wanted : 'contact';
  const heading = useRef<HTMLHeadingElement>(null);
  const shown = useRef(step);
  useEffect(() => {
    if (shown.current === step) return;
    shown.current = step;
    window.scrollTo({ top: 0 });
    heading.current?.focus({ preventScroll: true });
  }, [step]);

  const go = (next: FormStep) => {
    const url = new URL(window.location.href);
    if (next === 'contact') url.searchParams.delete('step');
    else url.searchParams.set('step', next);
    window.history.pushState(null, '', url);
  };

  if (!placing && priced.status === 'failed')
    return (
      <div className="mx-auto max-w-editorial px-gutter pt-10 pb-section">
        <ErrorState onRetry={() => void priced.reload()} />
      </div>
    );
  if (!placing && (priced.status === 'loading' || contact === undefined))
    return <ListSkeleton rows={3} />;
  if (!placing && priced.lines.length === 0)
    return (
      <EmptyState
        illustration="bowl"
        className="py-section"
        title={t('nothing')}
        description={t('nothingHint')}
        action={
          <Link href="/gio-hang" className={buttonVariants({ variant: 'secondary' })}>
            {t('toCart')}
          </Link>
        }
      />
    );

  const summary: Summary = placing ?? priced;
  const loaded = options !== 'failed' ? options : null;
  const chosen = loaded?.methods.find((option) => option.method === method);
  const usable = chosen !== undefined && methodFits(chosen, summary.totalVnd);

  const submit = async () => {
    if (!contact) return;
    setError(null);
    setPlacing(summary);
    // One secret per checkout: when the answer is lost and the buyer tries again, the server answers the order
    // it already made instead of making a second one.
    secret.current ??= newOrderSecret();
    try {
      const order = await api.create({
        accessKey: secret.current,
        lines: summary.lines.map(({ productId, quantity, product }) => ({
          productId,
          quantity,
          unitPriceVnd: product.priceVnd,
        })),
        contact,
        method,
        locale: locale === 'en' ? 'en' : 'vi',
        consentPolicyVersion: PRIVACY_POLICY_VERSION,
      });
      saveOrder({ code: order.code, key: secret.current });
      markFresh(order.code);
      primeOrder(order);
      if (!singleLines) cartStore.remove(summary.lines.map((line) => line.productId));
      router.replace({ pathname: '/don-hang/[code]', params: { code: order.code } });
    } catch (cause) {
      const key = retailErrorKey(cause);
      if (key === 'RETAIL_OUT_OF_STOCK' || key === 'RETAIL_PRICE_CHANGED') await priced.reload();
      setPlacing(null);
      setError(key);
      if (key.startsWith('PAYMENT_')) go('method');
    }
  };

  const signedIn = account.status === 'signed-in' ? account : null;

  return (
    <div className="mx-auto max-w-editorial px-gutter pt-8 pb-section">
      <h1 className="text-h1">{t('title')}</h1>
      <CheckoutSteps current={step} className="mt-6 mb-8" />
      <div className="grid items-start gap-6 lg:grid-cols-12 lg:gap-12">
        <aside aria-label={t('summary')} className="lg:sticky lg:top-24 lg:order-2 lg:col-span-5">
          <OrderSummary summary={summary} />
        </aside>
        <section aria-labelledby="checkout-step" className="lg:order-1 lg:col-span-7">
          {step === 'contact' ? null : (
            <button
              type="button"
              disabled={placing !== null}
              onClick={() => go(step === 'confirm' ? 'method' : 'contact')}
              className="-ml-1 mb-2 inline-flex min-h-11 items-center gap-1.5 rounded-input px-1 text-small text-ash hover:text-ink"
            >
              <ArrowLeft aria-hidden className="size-4" />
              {t('back')}
            </button>
          )}
          <h2 id="checkout-step" ref={heading} tabIndex={-1} className="mb-4 text-h2 outline-none">
            {t(`steps.${step}`)}
          </h2>
          {error ? (
            <FormAlert tone="error" className="mb-5">
              {errors(error)}
            </FormAlert>
          ) : null}

          {step === 'contact' ? (
            <ContactStep
              initial={contact ?? EMPTY}
              profile={{ name: signedIn?.me?.fullName ?? '', email: signedIn?.email ?? '' }}
              onDone={(next) => {
                setContact(next);
                writeDraft(next);
                setError(null);
                go('method');
              }}
            />
          ) : null}

          {step === 'method' ? (
            <div className="flex flex-col gap-5">
              <p className="text-ash">{t('method.lead')}</p>
              {options === null ? (
                <ListSkeleton
                  label={t('method.loading')}
                  className=""
                  rows={2}
                  withHeader={false}
                />
              ) : options === 'failed' ? (
                <ErrorState message={t('method.loadFailed')} onRetry={loadOptions} />
              ) : (
                <>
                  <MethodOptions
                    legend={t('steps.method')}
                    options={options}
                    totalVnd={summary.totalVnd}
                    value={usable ? method : null}
                    onChange={setMethod}
                  />
                  {options.methods.length > 1 ? (
                    <p className="text-small text-ash">
                      {t('method.hold', { minutes: options.holdMinutes })}{' '}
                      {options.demo ? t('method.demo') : null}
                    </p>
                  ) : null}
                  <Button
                    size="lg"
                    disabled={!usable}
                    onClick={() => {
                      setError(null);
                      go('confirm');
                    }}
                    className="self-stretch sm:self-start"
                  >
                    {t('method.next')}
                  </Button>
                </>
              )}
            </div>
          ) : null}

          {step === 'confirm' && contact ? (
            <ConfirmStep
              contact={contact}
              method={method}
              busy={placing !== null}
              onEdit={go}
              onSubmit={() => void submit()}
            />
          ) : null}
        </section>
      </div>
    </div>
  );
}

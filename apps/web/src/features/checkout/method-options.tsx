'use client';

import type { RetailOptionsDto, RetailPaymentMethodDto } from '@vcraft/contracts';
import { Badge, cn } from '@vcraft/ui';
import { Banknote, CreditCard, Landmark, Wallet } from 'lucide-react';
import { useFormatter, useTranslations } from 'next-intl';

const ICONS = { COD: Banknote, SEPAY_TRANSFER: Landmark, VNPAY: CreditCard, MOMO: Wallet } as const;

export const methodFits = (option: RetailOptionsDto['methods'][number], totalVnd: number) =>
  totalVnd >= option.minAmountVnd &&
  (option.maxAmountVnd === null || totalVnd <= option.maxAmountVnd);

/** The payment methods as one radio group; a method that cannot take this amount says why. */
export function MethodOptions({
  options,
  totalVnd,
  value,
  onChange,
  legend,
}: {
  options: RetailOptionsDto;
  totalVnd: number;
  value: RetailPaymentMethodDto | null;
  onChange: (method: RetailPaymentMethodDto) => void;
  legend: string;
}) {
  const t = useTranslations('checkout.method');
  const names = useTranslations('retail.method');
  const format = useFormatter();
  return (
    <fieldset>
      <legend className="sr-only">{legend}</legend>
      <div className="divide-y divide-ink/10 overflow-hidden rounded-card ring-1 ring-ink/15">
        {options.methods.map((option) => {
          const { method } = option;
          const Icon = ICONS[method];
          const fits = methodFits(option, totalVnd);
          const rehearsal = method !== 'COD' && (options.demo || option.sandbox);
          return (
            <label
              key={method}
              className={cn(
                'flex cursor-pointer items-start gap-4 px-4 py-4 transition-colors sm:px-5',
                'has-focus-visible:outline-2 has-focus-visible:-outline-offset-2 has-focus-visible:outline-glaze',
                value === method ? 'bg-clay/8' : 'hover:bg-ink/4',
                !fits && 'cursor-not-allowed opacity-60 hover:bg-transparent',
              )}
            >
              <input
                type="radio"
                name="retail-method"
                value={method}
                checked={value === method}
                disabled={!fits}
                onChange={() => onChange(method)}
                className="mt-1 size-5 shrink-0 accent-clay outline-none"
              />
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-x-3 gap-y-1 font-medium">
                  {names(method)}
                  {rehearsal ? <Badge tone="outline">{t('demoBadge')}</Badge> : null}
                </span>
                <span className="mt-0.5 block text-small text-ash">
                  {fits
                    ? t(`hint.${method}`)
                    : totalVnd < option.minAmountVnd
                      ? t('below', { min: format.number(option.minAmountVnd, 'vnd') })
                      : t('above', { max: format.number(option.maxAmountVnd ?? 0, 'vnd') })}
                </span>
              </span>
              <Icon aria-hidden className="mt-0.5 size-6 shrink-0 text-clay" />
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

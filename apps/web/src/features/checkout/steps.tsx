'use client';

import { Stepper } from '@vcraft/ui';
import { useTranslations } from 'next-intl';

const STEPS = ['contact', 'method', 'confirm', 'receipt'] as const;
export type CheckoutStep = (typeof STEPS)[number];

/** The four steps of a purchase; the last one is the receipt page itself. */
export function CheckoutSteps({
  current,
  className,
}: {
  current: CheckoutStep;
  className?: string;
}) {
  const t = useTranslations('checkout');
  const index = STEPS.indexOf(current);
  return (
    <Stepper
      label={t('stepsLabel')}
      steps={STEPS.map((id) => ({ id, label: t(`steps.${id}`) }))}
      current={index}
      compactLabel={t('stepOf', {
        current: index + 1,
        total: STEPS.length,
        label: t(`steps.${current}`),
      })}
      {...(className && { className })}
    />
  );
}

'use client';

import { cn } from '@vcraft/ui';
import { Minus, Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';

const STEP_BUTTON =
  'grid size-11 place-items-center text-ink transition-colors hover:bg-ink/6 disabled:pointer-events-none disabled:text-ink/30';

/** One less, how many, one more. The number is announced when it changes. */
export function QuantityStepper({
  name,
  value,
  max,
  onChange,
  className,
}: {
  /** Product name, so screen readers know which piece the buttons change. */
  name: string;
  value: number;
  max: number;
  onChange: (value: number) => void;
  className?: string;
}) {
  const t = useTranslations('cart');
  return (
    <div
      className={cn(
        'inline-flex w-fit items-center overflow-hidden rounded-input border border-ink/20',
        className,
      )}
    >
      <button
        type="button"
        aria-label={t('decrease', { name })}
        disabled={value <= 1}
        onClick={() => onChange(value - 1)}
        className={STEP_BUTTON}
      >
        <Minus aria-hidden className="size-4" />
      </button>
      <output aria-live="polite" className="min-w-8 text-center font-medium tabular-nums">
        {value}
      </output>
      <button
        type="button"
        aria-label={t('increase', { name })}
        disabled={value >= max}
        onClick={() => onChange(value + 1)}
        className={STEP_BUTTON}
      >
        <Plus aria-hidden className="size-4" />
      </button>
    </div>
  );
}

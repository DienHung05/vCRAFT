'use client';

import type { RetailContact, RetailPaymentMethodDto } from '@vcraft/contracts';
import { Button } from '@vcraft/ui';
import { useTranslations } from 'next-intl';
import { type ReactNode, useState } from 'react';
import { ConsentCheckbox } from '@/components/consent-checkbox';

/** Step 3: everything once more, the consent, and the button that places the order. */
export function ConfirmStep({
  contact,
  method,
  busy,
  onEdit,
  onSubmit,
}: {
  contact: RetailContact;
  method: RetailPaymentMethodDto;
  busy: boolean;
  onEdit: (step: 'contact' | 'method') => void;
  onSubmit: () => void;
}) {
  const t = useTranslations('checkout.confirm');
  const names = useTranslations('retail.method');
  const hints = useTranslations('checkout.method.hint');
  const consent = useTranslations('privacy.consent');
  const [agreed, setAgreed] = useState(false);
  const [missing, setMissing] = useState(false);

  return (
    <form
      noValidate
      className="flex flex-col gap-6"
      onSubmit={(event) => {
        event.preventDefault();
        if (!agreed) {
          setMissing(true);
          document.getElementById('retail-consent')?.focus();
          return;
        }
        onSubmit();
      }}
    >
      <p className="text-ash">{t('lead')}</p>
      <div className="divide-y divide-ink/10 rounded-card px-5 ring-1 ring-ink/15">
        <Review
          title={t('shipTo')}
          edit={t('edit')}
          editLabel={t('editContact')}
          onEdit={() => onEdit('contact')}
        >
          <p className="font-medium">
            {contact.name} · {contact.phone}
          </p>
          <p>{[contact.addressLine, contact.ward, contact.province].join(', ')}</p>
          {contact.email ? <p className="break-all text-ash">{contact.email}</p> : null}
          {contact.note ? <p className="text-ash">“{contact.note}”</p> : null}
        </Review>
        <Review
          title={t('payBy')}
          edit={t('edit')}
          editLabel={t('editMethod')}
          onEdit={() => onEdit('method')}
        >
          <p className="font-medium">{names(method)}</p>
          <p className="text-small text-ash">{hints(method)}</p>
        </Review>
      </div>
      <ConsentCheckbox
        id="retail-consent"
        purpose="retail"
        checked={agreed}
        error={missing && !agreed ? consent('required') : undefined}
        onChange={(event) => setAgreed(event.target.checked)}
      />
      <Button type="submit" size="lg" disabled={busy} className="self-stretch sm:self-start">
        {busy ? t('submitting') : method === 'COD' ? t('submitCod') : t('submitOnline')}
      </Button>
    </form>
  );
}

function Review({
  title,
  edit,
  editLabel,
  onEdit,
  children,
}: {
  title: string;
  edit: string;
  editLabel: string;
  onEdit: () => void;
  children: ReactNode;
}) {
  return (
    <section className="flex items-start justify-between gap-4 py-4">
      <div className="min-w-0">
        <h3 className="mb-1 font-sans text-small font-normal text-ash">{title}</h3>
        {children}
      </div>
      <button
        type="button"
        aria-label={editLabel}
        onClick={onEdit}
        className="-my-2 min-h-11 shrink-0 text-small text-clay underline underline-offset-4 hover:text-ink"
      >
        {edit}
      </button>
    </section>
  );
}

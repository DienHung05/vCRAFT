'use client';

import { QuotationApiError, type QuotationClient } from '@vcraft/api-client';
import { Button } from '@vcraft/ui';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { useRouter } from '@/i18n/navigation';
import { useIdempotentAction } from '@/lib/use-idempotent-action';

export function DuplicateRequestButton({
  requestId,
  client,
}: {
  requestId: string;
  client: QuotationClient;
}) {
  const t = useTranslations('rfq.duplicate');
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<'failed' | 'consentRequired' | null>(null);
  const duplicateRequest = useIdempotentAction();
  async function duplicate() {
    setBusy(true);
    setFailed(null);
    try {
      const draft = await duplicateRequest(requestId, (options) =>
        client.duplicateRequest(requestId, options),
      );
      router.push({ pathname: '/yeu-cau-bao-gia/[code]', params: { code: draft.id } });
    } catch (error) {
      // The policy changed since the buyer last agreed; only the request form can ask for consent again.
      const consent = error instanceof QuotationApiError && error.code === 'CONSENT_REQUIRED';
      setFailed(consent ? 'consentRequired' : 'failed');
      setBusy(false);
    }
  }
  return (
    <div className="flex flex-col gap-2">
      <Button
        variant="secondary"
        className="self-start"
        disabled={busy}
        onClick={() => void duplicate()}
      >
        {t('action')}
      </Button>
      <p className="text-small text-ash">{t('hint')}</p>
      {failed ? <p role="alert">{t(failed)}</p> : null}
    </div>
  );
}

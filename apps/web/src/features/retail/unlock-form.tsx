'use client';

import type { RetailClient } from '@vcraft/api-client';
import { normalizePhone, type RetailOrderDto, VietnamPhoneSchema } from '@vcraft/contracts';
import { isRetailOrderCode } from '@vcraft/domain';
import { Button } from '@vcraft/ui';
import { useTranslations } from 'next-intl';
import { type FormEvent, useState } from 'react';
import { FormAlert, TextField } from '@/features/auth/fields';
import { isLockedOut, retailErrorKey } from './retail-client';
import { saveOpenedOrder } from './saved-orders';

/** Opens an order with the phone number it was placed with; asks for the code too when it is not known. */
export function UnlockForm({
  code: known,
  client,
  onOpen,
}: {
  code?: string;
  client: RetailClient;
  onOpen: (order: RetailOrderDto, phone: string) => void;
}) {
  const t = useTranslations('retail.order');
  const list = useTranslations('retail.list');
  const contact = useTranslations('checkout.contact.errors');
  const errors = useTranslations('retail.errors');
  const [code, setCode] = useState(known ?? '');
  const [phone, setPhone] = useState('');
  const [wrong, setWrong] = useState<{ code?: string; phone?: string; form?: string }>({});
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const order = code.replace(/\s/g, '').toUpperCase();
    const codeOk = isRetailOrderCode(order);
    const phoneOk = VietnamPhoneSchema.safeParse(phone).success;
    setWrong({
      ...(!codeOk && { code: list('codeWrong') }),
      ...(!phoneOk && { phone: contact('phone') }),
    });
    if (!codeOk || !phoneOk) return;
    setBusy(true);
    const key = normalizePhone(phone);
    try {
      const found = await client.get(order, key);
      saveOpenedOrder({ code: order, key });
      onOpen(found, key);
    } catch (cause) {
      setWrong({ form: isLockedOut(cause) ? t('unlockWrong') : errors(retailErrorKey(cause)) });
      setBusy(false);
    }
  };

  return (
    <form noValidate onSubmit={(event) => void submit(event)} className="flex flex-col gap-4">
      {wrong.form ? <FormAlert tone="error">{wrong.form}</FormAlert> : null}
      {known ? null : (
        <TextField
          label={list('code')}
          hint={list('codeHint')}
          value={code}
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          className="h-11 font-mono uppercase"
          error={wrong.code}
          onChange={(event) => setCode(event.target.value)}
        />
      )}
      <TextField
        label={t('phone')}
        type="tel"
        inputMode="tel"
        autoComplete="tel"
        className="h-11"
        value={phone}
        error={wrong.phone}
        onChange={(event) => setPhone(event.target.value)}
      />
      <Button type="submit" disabled={busy} className="self-stretch sm:self-start">
        {busy ? t('unlocking') : known ? t('unlock') : list('find')}
      </Button>
    </form>
  );
}

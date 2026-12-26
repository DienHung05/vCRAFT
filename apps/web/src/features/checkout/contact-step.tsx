'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { type RetailContact, RetailContactSchema } from '@vcraft/contracts';
import { Button } from '@vcraft/ui';
import type { AdministrativeUnit } from '@vcraft/utils';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { SelectField, TextAreaField, TextField } from '@/features/auth/fields';
import { loadUnits } from '@/lib/address/use-address-suggestions';

const CONTROL = 'h-11';

/** Provinces with their wards; `null` while loading, `[]` when the list could not be loaded. */
function useUnits(): readonly AdministrativeUnit[] | null {
  const [units, setUnits] = useState<readonly AdministrativeUnit[] | null>(null);
  useEffect(() => {
    let active = true;
    loadUnits().then(
      (list) => active && setUnits(list),
      () => active && setUnits([]),
    );
    return () => {
      active = false;
    };
  }, []);
  return units;
}

/** Step 1: who receives the pieces and where. The same schema checks it here and on the server. */
export function ContactStep({
  initial,
  profile,
  onDone,
}: {
  initial: RetailContact;
  /** The signed-in account's details; they may arrive after the form opened. */
  profile: { name: string; email: string };
  onDone: (contact: RetailContact) => void;
}) {
  const t = useTranslations('checkout.contact');
  const units = useUnits();
  const {
    register,
    handleSubmit,
    control,
    setValue,
    getValues,
    formState: { errors },
  } = useForm<RetailContact>({
    resolver: zodResolver(RetailContactSchema),
    mode: 'onTouched',
    defaultValues: initial,
  });
  // Fills only what the buyer has not typed.
  const { name, email } = profile;
  useEffect(() => {
    if (name && !getValues('name')) setValue('name', name);
    if (email && !getValues('email')) setValue('email', email);
  }, [name, email, getValues, setValue]);
  const [province, ward] = useWatch({ control, name: ['province', 'ward'] });
  const wards = units?.find(([, name]) => name === province)?.[2] ?? [];
  const error = (field: keyof RetailContact) => (errors[field] ? t(`errors.${field}`) : undefined);
  // Without the list (offline, blocked) both fields take plain text, so nobody is stuck.
  const typed = units !== null && units.length === 0;

  return (
    <form noValidate onSubmit={handleSubmit(onDone)} className="flex flex-col gap-5">
      <p className="text-ash">{t('lead')}</p>
      <div className="grid gap-5 sm:grid-cols-2">
        <TextField
          label={t('name')}
          autoComplete="name"
          className={CONTROL}
          error={error('name')}
          {...register('name')}
        />
        <TextField
          label={t('phone')}
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          className={CONTROL}
          hint={t('phoneHint')}
          error={error('phone')}
          {...register('phone')}
        />
      </div>
      <TextField
        label={t('email')}
        type="email"
        inputMode="email"
        autoComplete="email"
        optionalLabel={t('optional')}
        className={CONTROL}
        hint={t('emailHint')}
        error={error('email')}
        {...register('email')}
      />
      <div className="grid gap-5 sm:grid-cols-2">
        {typed ? (
          <>
            <TextField
              label={t('province')}
              autoComplete="address-level1"
              className={CONTROL}
              error={error('province')}
              {...register('province')}
            />
            <TextField
              label={t('ward')}
              autoComplete="address-level2"
              className={CONTROL}
              error={error('ward')}
              {...register('ward')}
            />
          </>
        ) : (
          <>
            <SelectField
              label={t('province')}
              autoComplete="address-level1"
              className={CONTROL}
              error={error('province')}
              {...register('province', { onChange: () => setValue('ward', '') })}
              // Controlled, so a restored choice survives the list arriving after it.
              value={province}
            >
              <option value="">{t('provincePick')}</option>
              {/* The saved choice stays selected while the list loads. */}
              {units ? null : province ? <option value={province}>{province}</option> : null}
              {units?.map(([code, name]) => (
                <option key={code} value={name}>
                  {name}
                </option>
              ))}
            </SelectField>
            <SelectField
              label={t('ward')}
              autoComplete="address-level2"
              className={CONTROL}
              disabled={!province}
              error={error('ward')}
              {...register('ward')}
              value={ward}
            >
              <option value="">{t(province ? 'wardPick' : 'wardFirst')}</option>
              {units ? null : ward ? <option value={ward}>{ward}</option> : null}
              {wards.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </SelectField>
          </>
        )}
      </div>
      <TextField
        label={t('addressLine')}
        autoComplete="street-address"
        className={CONTROL}
        placeholder={t('addressPlaceholder')}
        error={error('addressLine')}
        {...register('addressLine')}
      />
      <TextAreaField
        label={t('note')}
        optionalLabel={t('optional')}
        rows={2}
        maxLength={500}
        className="h-auto min-h-20"
        placeholder={t('notePlaceholder')}
        error={error('note')}
        {...register('note')}
      />
      <Button type="submit" size="lg" className="self-stretch sm:self-start">
        {t('next')}
      </Button>
    </form>
  );
}

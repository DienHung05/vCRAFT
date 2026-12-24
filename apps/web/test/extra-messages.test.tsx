import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider, useFormatter, useLocale, useTranslations } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { ExtraMessages } from '@/components/extra-messages';

function Probe() {
  const nav = useTranslations('nav');
  const trace = useTranslations('trace');
  const format = useFormatter();
  const day = format.dateTime(new Date('2026-12-24T20:00:00Z'), { day: 'numeric' });
  return <p>{`${useLocale()} ${nav('home')} ${trace('home')} ${day}`}</p>;
}

describe('ExtraMessages', () => {
  it('adds texts and keeps the locale, the time zone and the texts already there', () => {
    render(
      <NextIntlClientProvider
        locale="vi"
        timeZone="Asia/Ho_Chi_Minh"
        messages={{ nav: { home: 'Trang chủ' } }}
      >
        <ExtraMessages messages={{ trace: { home: 'Truy xuất' } }}>
          <Probe />
        </ExtraMessages>
      </NextIntlClientProvider>,
    );
    expect(screen.getByText('vi Trang chủ Truy xuất 25')).toBeTruthy();
  });
});

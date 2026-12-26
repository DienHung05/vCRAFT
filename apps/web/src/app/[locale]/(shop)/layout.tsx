import type { AbstractIntlMessages } from 'next-intl';
import { getMessages } from 'next-intl/server';
import { ExtraMessages } from '@/components/extra-messages';
import { PublicShell } from '@/components/shell/public-shell';
import { resolveLocale } from '@/lib/locale';
import { pickMessages, SHOP_MESSAGE_PATHS } from '@/lib/public-messages';

/** Cart, checkout and receipts (ADR-0030): open to guests, in the public shell. */
export default async function Layout({ children, params }: LayoutProps<'/[locale]'>) {
  await resolveLocale(params);
  const extra = pickMessages(await getMessages(), SHOP_MESSAGE_PATHS) as AbstractIntlMessages;
  return (
    <PublicShell>
      <ExtraMessages messages={extra}>{children}</ExtraMessages>
    </PublicShell>
  );
}

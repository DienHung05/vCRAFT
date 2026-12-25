import type { AbstractIntlMessages } from 'next-intl';
import { getMessages } from 'next-intl/server';
import { ExtraMessages } from '@/components/extra-messages';
import { PublicShell } from '@/components/shell/public-shell';
import { KilnStage } from '@/features/auth/kiln/kiln-stage';
import { resolveLocale } from '@/lib/locale';
import { AUTH_MESSAGE_PATHS, pickMessages } from '@/lib/public-messages';

// Trang tài khoản dùng khung công khai (header có menu tài khoản). Layout tự khóa locale như các nhóm khác.
// The kiln scene is rendered here, once, so it persists across soft navigations between the account pages
// and while `loading.tsx` swaps for the page; each page brings only its seal column and card (AuthShell).
export default async function Layout({ children, params }: LayoutProps<'/[locale]'>) {
  await resolveLocale(params);
  const extra = pickMessages(await getMessages(), AUTH_MESSAGE_PATHS) as AbstractIntlMessages;
  return (
    <ExtraMessages messages={extra}>
      <PublicShell ornaments={false}>
        <KilnStage>{children}</KilnStage>
      </PublicShell>
    </ExtraMessages>
  );
}

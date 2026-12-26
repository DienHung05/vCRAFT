import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { CartPage } from '@/features/cart/cart-page';
import { resolveLocale } from '@/lib/locale';

export async function generateMetadata({
  params,
}: PageProps<'/[locale]/gio-hang'>): Promise<Metadata> {
  await resolveLocale(params);
  const t = await getTranslations('cart');
  return { title: t('title'), robots: { index: false } };
}

export default async function Page({ params }: PageProps<'/[locale]/gio-hang'>) {
  await resolveLocale(params);
  const t = await getTranslations('cart');
  return (
    <div className="mx-auto max-w-editorial px-gutter pt-10 pb-section-tail">
      <header className="mb-8 flex max-w-prose-vn flex-col gap-2">
        <h1 className="text-h1">{t('title')}</h1>
        <p className="text-ash">{t('lead')}</p>
      </header>
      <CartPage />
    </div>
  );
}

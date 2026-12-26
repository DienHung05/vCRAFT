import { isRetailOrderCode } from '@vcraft/domain';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { OrderPage } from '@/features/retail/order-page';
import { resolveLocale } from '@/lib/locale';

export async function generateMetadata({
  params,
}: PageProps<'/[locale]/don-hang/[code]'>): Promise<Metadata> {
  await resolveLocale(params);
  const t = await getTranslations('retail.order');
  // The private link must not travel to other sites in the Referer header.
  return { title: t('title'), robots: { index: false }, referrer: 'same-origin' };
}

export default async function Page({ params }: PageProps<'/[locale]/don-hang/[code]'>) {
  await resolveLocale(params);
  const code = (await params).code.toUpperCase();
  if (!isRetailOrderCode(code)) notFound();
  return <OrderPage code={code} />;
}

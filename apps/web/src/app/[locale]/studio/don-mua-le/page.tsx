import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { StudioRetail } from '@/features/studio/studio-retail';
import { resolveLocale } from '@/lib/locale';

export async function generateMetadata({
  params,
}: PageProps<'/[locale]/studio/don-mua-le'>): Promise<Metadata> {
  await resolveLocale(params);
  const t = await getTranslations('studio.retail');
  return { title: t('title'), robots: { index: false } };
}

export default async function Page({ params }: PageProps<'/[locale]/studio/don-mua-le'>) {
  await resolveLocale(params);
  return <StudioRetail />;
}

import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { AdminRetail } from '@/features/admin/admin-retail';
import { resolveLocale } from '@/lib/locale';

export async function generateMetadata({
  params,
}: PageProps<'/[locale]/admin/don-mua-le'>): Promise<Metadata> {
  await resolveLocale(params);
  const t = await getTranslations('admin.retail');
  return { title: t('title'), robots: { index: false } };
}

export default async function Page({ params }: PageProps<'/[locale]/admin/don-mua-le'>) {
  await resolveLocale(params);
  return <AdminRetail />;
}

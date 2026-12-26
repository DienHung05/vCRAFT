import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { CheckoutPage } from '@/features/checkout/checkout-page';
import { firstParam } from '@/lib/auth/return-to';
import { resolveLocale } from '@/lib/locale';

export async function generateMetadata({
  params,
}: PageProps<'/[locale]/dat-hang'>): Promise<Metadata> {
  await resolveLocale(params);
  const t = await getTranslations('checkout');
  return { title: t('title'), robots: { index: false } };
}

/** Checkout of the cart, or of the one product named by `?product=<id>&quantity=<n>` ("Buy now"). */
export default async function Page({ params, searchParams }: PageProps<'/[locale]/dat-hang'>) {
  await resolveLocale(params);
  const query = await searchParams;
  const productId = firstParam(query.product);
  const quantity = Number.parseInt(firstParam(query.quantity) ?? '1', 10);
  return (
    <CheckoutPage
      {...(productId && {
        single: { productId, quantity: Number.isInteger(quantity) ? Math.max(quantity, 1) : 1 },
      })}
    />
  );
}

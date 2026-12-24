import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';

/** Without a title here the browser tab falls back to the home page title once the page hydrates. */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('notFound');
  return { title: t('title') };
}

/**
 * Catches every URL no page matches so the 404 renders inside the locale layout (with `<html lang>`,
 * header and footer). Without it Next falls back to its bare built-in 404 page.
 */
export default function UnmatchedPage() {
  notFound();
}

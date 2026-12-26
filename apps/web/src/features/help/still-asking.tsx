import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { siteContact } from '@/lib/contact';

/** The end of both help pages: the other page, the Fox, and the board's phone. */
export async function StillAsking({ other }: { other: 'guide' | 'faq' }) {
  const t = await getTranslations('help');
  const { phone } = siteContact();
  return (
    <section
      aria-labelledby="still-title"
      className="flex flex-col gap-3 border-ink/10 border-t pt-8"
    >
      <h2 id="still-title" className="text-h3">
        {t('stillTitle')}
      </h2>
      <p>
        {t.rich('stillText', {
          phone: () => (
            <a href={phone.href} className="text-clay underline underline-offset-4">
              {phone.display}
            </a>
          ),
        })}
      </p>
      <Link
        href={other === 'faq' ? '/hoi-dap' : '/huong-dan'}
        className="inline-flex min-h-11 items-center self-start text-clay underline underline-offset-4 hover:text-ink"
      >
        {t(other === 'faq' ? 'toFaq' : 'toGuide')}
      </Link>
    </section>
  );
}

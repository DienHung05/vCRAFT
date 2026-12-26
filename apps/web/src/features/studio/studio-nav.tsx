'use client';

import { cn } from '@vcraft/ui';
import { useTranslations } from 'next-intl';
import { TabBrush } from '@/experience/motion/tab-brush';
import { Link, usePathname } from '@/i18n/navigation';

/** `also`: another page that belongs to the same tab. */
const ITEMS: readonly {
  key: 'home' | 'products' | 'quotations' | 'orders' | 'profile';
  href: '/studio' | '/studio/san-pham' | '/studio/bao-gia' | '/studio/don-hang' | '/studio/ho-so';
  also?: string;
}[] = [
  { key: 'home', href: '/studio' },
  { key: 'products', href: '/studio/san-pham' },
  { key: 'quotations', href: '/studio/bao-gia' },
  { key: 'orders', href: '/studio/don-hang', also: '/studio/don-mua-le' },
  { key: 'profile', href: '/studio/ho-so' },
];

/**
 * Điều hướng Studio (FR-ART), ưu tiên điện thoại: thanh dưới đáy màn hình trên màn hẹp, hàng ngang
 * đầu nội dung trên màn rộng.
 */
export function StudioNav() {
  const t = useTranslations('studio.nav');
  const pathname = usePathname();
  const itemClass =
    'flex min-h-11 min-w-0 flex-1 items-center justify-center rounded-input px-1 text-center text-small leading-tight md:flex-none md:px-3 md:whitespace-nowrap';
  return (
    <nav
      aria-label={t('label')}
      className="fixed inset-x-0 bottom-0 z-30 border-ink/10 border-t bg-paper/95 backdrop-blur-md md:relative md:mx-auto md:max-w-editorial md:border-t-0 md:border-b md:bg-transparent md:px-gutter md:pt-4 md:backdrop-blur-none"
    >
      <ul className="flex gap-1 p-1 md:p-0 md:pb-2">
        {ITEMS.map(({ key, href, also }) => (
          <li key={key} className="flex min-w-0 flex-1 md:flex-none">
            <Link
              href={href}
              aria-current={pathname === href ? 'page' : pathname === also ? 'true' : undefined}
              className={cn(
                itemClass,
                pathname === href || pathname === also
                  ? 'bg-clay/12 font-medium text-clay-ink'
                  : 'text-ink/80 hover:bg-ink/6',
              )}
            >
              {t(key)}
            </Link>
          </li>
        ))}
      </ul>
      <TabBrush activeKey={pathname} className="hidden md:block" />
    </nav>
  );
}

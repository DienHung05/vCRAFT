import type { AbstractIntlMessages } from 'next-intl';
import { getMessages } from 'next-intl/server';
import type { ReactNode } from 'react';
import { ExtraMessages } from '@/components/extra-messages';
import { SideOrnaments } from '@/components/shell/side-ornaments';
import { LazyAssistantWidget } from '@/features/assistant/assistant-widget-lazy';
import { pickMessages, TRACE_MESSAGE_PATHS } from '@/lib/public-messages';

/**
 * The QR trace page draws its own header and footer-less landing, so it does not use `PublicShell`;
 * this layout only adds the floating Fox launcher (FR-AST-01) and the texts no other public page needs.
 */
export default async function TraceLayout({ children }: { children: ReactNode }) {
  const extra = pickMessages(await getMessages(), TRACE_MESSAGE_PATHS) as AbstractIntlMessages;
  return (
    <>
      <div className="relative">
        <SideOrnaments measure="sheet" />
        <ExtraMessages messages={extra}>{children}</ExtraMessages>
      </div>
      <LazyAssistantWidget />
    </>
  );
}

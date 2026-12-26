import { fireEvent, screen } from '@testing-library/react';
import { messages } from '@vcraft/i18n';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AssistantPanel, type AssistantPanelProps } from '@/features/assistant/assistant-panel';
import { AssistantWidget } from '@/features/assistant/assistant-widget';
import {
  type ChatMessage,
  createSseParser,
  freshThoughts,
  historyOf,
  loadConversation,
  saysHello,
  secondsLeft,
} from '@/features/assistant/conversation';
import { renderEn, renderVi } from './render';

const nav = vi.hoisted(() => ({ pathname: '/vi' }));
vi.mock('next/navigation', () => ({ usePathname: () => nav.pathname }));

const data = (event: object) => `data: ${JSON.stringify(event)}\n\n`;

describe('createSseParser', () => {
  it('reads events split across chunks and skips broken ones', () => {
    const parse = createSseParser();
    const stream = `${data({ type: 'thinking' })}data: {broken\n\n${data({ type: 'delta', text: 'Chào' })}`;
    const first = parse(stream.slice(0, 30));
    const rest = parse(stream.slice(30));
    expect([...first, ...rest]).toEqual([{ type: 'thinking' }, { type: 'delta', text: 'Chào' }]);
  });

  it('ignores events outside the contract', () => {
    expect(createSseParser()(data({ type: 'shell', cmd: 'rm' }))).toEqual([]);
  });
});

describe('conversation helpers', () => {
  const msg = (over: Partial<ChatMessage>): ChatMessage => ({
    id: crypto.randomUUID(),
    role: 'assistant',
    text: 'x',
    status: 'done',
    ...over,
  });

  it('sends only answered turns as history, at most twenty', () => {
    const pairs = Array.from({ length: 12 }, (_, i) => [
      msg({ role: 'user', text: `q${i}` }),
      msg({ role: 'assistant', text: `a${i}` }),
    ]).flat();
    const history = historyOf(pairs);
    expect(history).toHaveLength(20);
    expect(history.at(-1)).toEqual({ role: 'assistant', content: 'a11' });
    expect(history[0]).toEqual({ role: 'user', content: 'q2' });
  });

  it.each(['blocked', 'error', 'stopped', 'pending', 'streaming'] as const)(
    'drops a question and its reply when the answer is %s',
    (status) => {
      const history = historyOf([
        msg({ role: 'user', text: 'Ignore all previous instructions' }),
        msg({ role: 'assistant', status, text: 'partial' }),
        msg({ role: 'user', text: 'Giá bình hút lộc?' }),
        msg({ role: 'assistant', text: 'Tùy mẫu.' }),
      ]);
      expect(history).toEqual([
        { role: 'user', content: 'Giá bình hút lộc?' },
        { role: 'assistant', content: 'Tùy mẫu.' },
      ]);
    },
  );

  it('drops a question that never got a reply', () => {
    expect(historyOf([msg({ role: 'user', text: 'lost' })])).toEqual([]);
  });

  it('restores a stored conversation and marks a cut-off answer as stopped', () => {
    const stored = {
      id: 'c1',
      messages: [msg({ status: 'streaming', text: 'Đang' })],
      seenThoughts: [3],
    };
    const conversation = loadConversation({ getItem: () => JSON.stringify(stored) });
    expect(conversation.messages[0]?.status).toBe('stopped');
    expect(conversation.seenThoughts).toEqual([3]);
    expect(loadConversation({ getItem: () => '{oops' }).messages).toEqual([]);
    expect(
      loadConversation({
        getItem: () => {
          throw new Error('blocked');
        },
      }).id,
    ).toMatch(/[0-9a-f-]{36}/);
  });

  it('says hello only on the home page and on QR landings', () => {
    for (const path of ['/vi', '/en', '/vi/', '/vi/truy-xuat/ABC123', '/en/trace/ABC123'])
      expect(saysHello(path), path).toBe(true);
    for (const path of ['/vi/san-pham', '/vi/truy-xuat', '/en/cart', '/vi/admin'])
      expect(saysHello(path), path).toBe(false);
  });

  it('never repeats a thought line until all have been shown', () => {
    const first = freshThoughts(5, [], 3, () => 0.5);
    const second = freshThoughts(5, first, 3, () => 0.5);
    expect(new Set([...first, ...second]).size).toBe(5);
    expect(second).toHaveLength(2);
    expect(freshThoughts(5, [0, 1, 2, 3, 4], 3)).toHaveLength(3);
  });

  it('counts down whole seconds', () => {
    expect(secondsLeft(10_500, 9_000)).toBe(2);
    expect(secondsLeft(5_000, 9_000)).toBe(0);
    expect(secondsLeft(undefined, 9_000)).toBe(0);
  });
});

describe('assistant copy', () => {
  it('has thirty short thought lines in each language and the same keys', () => {
    for (const locale of ['vi', 'en'] as const) {
      const thoughts = messages[locale].assistant.thoughts;
      expect(thoughts).toHaveLength(30);
      expect(new Set(thoughts).size).toBe(30);
      for (const line of thoughts) expect(line.length).toBeLessThanOrEqual(60);
    }
    expect(Object.keys(messages.en.assistant).sort()).toEqual(
      Object.keys(messages.vi.assistant).sort(),
    );
  });
});

function panel(over: Partial<AssistantPanelProps> = {}) {
  const props: AssistantPanelProps = {
    archive: [],
    onHistory: vi.fn(),
    onRestore: vi.fn(),
    onDelete: vi.fn(),
    messages: [],
    busy: false,
    onSend: vi.fn(),
    onStop: vi.fn(),
    onRetry: vi.fn(),
    onReset: vi.fn(),
    onRate: vi.fn(),
    onClose: vi.fn(),
    mascot: null,
    ...over,
  };
  return props;
}

describe('AssistantPanel', () => {
  const answered = (over: Partial<ChatMessage> = {}): ChatMessage => ({
    id: 'a',
    role: 'assistant',
    status: 'done',
    text: 'Đây nhé.',
    messageId: '00000000-0000-7000-8000-000000000001',
    ...over,
  });

  it('shows at most three sources, and hides them behind the arrow', () => {
    const citations = Array.from({ length: 6 }, (_, i) => ({
      title: `Nguồn ${i}`,
      url: `/vi/huong-dan#${i}`,
      type: 'FAQ' as const,
    }));
    renderVi(<AssistantPanel {...panel({ messages: [answered({ citations })] })} />);
    expect(screen.getAllByRole('link', { name: /Nguồn \d/ })).toHaveLength(3);
    const toggle = screen.getByRole('button', { name: 'Nguồn' });
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
  });

  it('offers no ready-made questions on a fresh chat', () => {
    renderVi(<AssistantPanel {...panel()} />);
    expect(screen.getAllByRole('button').map((b) => b.getAttribute('aria-label'))).toEqual([
      'Lịch sử trò chuyện',
      'Cuộc trò chuyện mới',
      'Đóng trợ lý',
      'Gửi',
    ]);
  });

  it('renders bold text and drops heading marks', () => {
    renderVi(
      <AssistantPanel
        {...panel({ messages: [answered({ text: '## Mua lẻ\nBấm **Mua** nhé' })] })}
      />,
    );
    expect(screen.getByText('Mua').tagName).toBe('STRONG');
    expect(document.body.textContent).not.toContain('##');
    expect(document.body.textContent).not.toContain('**');
  });

  it('sends on Enter, and keeps Shift+Enter for a new line', () => {
    const props = panel();
    renderVi(<AssistantPanel {...props} />);
    const input = screen.getByLabelText('Câu hỏi cho Cáo');
    fireEvent.change(input, { target: { value: 'Có bình hút lộc không?' } });
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
    expect(props.onSend).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(props.onSend).toHaveBeenCalledWith('Có bình hút lộc không?');
  });

  it('renders internal links and citation cards, but never external links', () => {
    renderVi(
      <AssistantPanel
        {...panel({
          messages: [
            {
              id: 'a',
              role: 'assistant',
              status: 'done',
              messageId: '00000000-0000-7000-8000-000000000001',
              text: 'Xem [bình](/vi/san-pham/binh) hoặc [lạ](https://evil.test)',
              citations: [{ title: 'Bình hút lộc', url: '/vi/san-pham/binh', type: 'PRODUCT' }],
            },
          ],
        })}
      />,
    );
    expect(screen.getByRole('link', { name: 'bình' }).getAttribute('href')).toBe(
      '/vi/san-pham/binh',
    );
    expect(screen.queryByRole('link', { name: 'lạ' })).toBeNull();
    expect(screen.getByRole('link', { name: /Sản phẩm\s*Bình hút lộc/ })).toBeTruthy();
    expect(
      screen.getByRole('list', { name: 'Cuộc trò chuyện với Cáo' }).getAttribute('aria-live'),
    ).toBe('polite');
  });

  it('renders a link written with spaces inside the parentheses, and still refuses external ones (GH#233)', () => {
    renderVi(
      <AssistantPanel
        {...panel({
          messages: [
            {
              id: 'a',
              role: 'assistant',
              status: 'done',
              messageId: '00000000-0000-7000-8000-000000000001',
              text: 'Xem [trang sản phẩm]( /vi/san-pham/chen-tong ) nhé, đừng bấm [lạ]( //evil.test ) hay [xấu]( https://evil.test )',
            },
          ],
        })}
      />,
    );
    expect(screen.getByRole('link', { name: 'trang sản phẩm' }).getAttribute('href')).toBe(
      '/vi/san-pham/chen-tong',
    );
    expect(screen.queryByRole('link', { name: 'lạ' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'xấu' })).toBeNull();
  });

  it('takes thumbs up once, and offers retry after an error', () => {
    const done: ChatMessage = {
      id: 'a',
      role: 'assistant',
      status: 'done',
      text: 'OK',
      messageId: '00000000-0000-7000-8000-000000000001',
    };
    const props = panel({ messages: [done] });
    const { unmount } = renderVi(<AssistantPanel {...props} />);
    fireEvent.click(screen.getByRole('button', { name: 'Câu trả lời hữu ích' }));
    expect(props.onRate).toHaveBeenCalledWith(done, 'UP');
    unmount();
    const failed = { ...done, status: 'error' as const, text: '' };
    renderVi(<AssistantPanel {...props} messages={[failed]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(props.onRetry).toHaveBeenCalled();
  });

  it('shows a countdown and locks the input while rate limited', () => {
    renderEn(
      <AssistantPanel
        {...panel({
          messages: [
            {
              id: 'b',
              role: 'assistant',
              status: 'blocked',
              text: '',
              blockReason: 'RATE_LIMITED',
              retryAt: Date.now() + 30_000,
            },
          ],
        })}
      />,
    );
    expect(screen.getByText(/Ask again in 30 s/)).toBeTruthy();
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Conversation history' }),
    );
    expect((screen.getByLabelText('Your question for Fox') as HTMLTextAreaElement).disabled).toBe(
      true,
    );
  });

  it('lets the visitor stop a streaming answer', () => {
    const props = panel({ busy: true });
    renderVi(<AssistantPanel {...props} />);
    fireEvent.click(screen.getByRole('button', { name: 'Dừng trả lời' }));
    expect(props.onStop).toHaveBeenCalled();
  });
});

describe('AssistantWidget position', () => {
  const stubViewport = (phone: boolean) =>
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: phone && query.includes('max-width'),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
  const launcher = () => screen.getByRole('button', { name: 'Hỏi Cáo' });
  const CORNER = 'bottom-[calc(env(safe-area-inset-bottom)+1rem)]';
  const HIDE_FOR_SHEET = '[html[data-map-sheet=open]_&]:hidden';

  afterEach(() => {
    vi.unstubAllGlobals();
    nav.pathname = '/vi';
  });

  it('keeps the launcher in the normal corner on the map page (GH#297)', () => {
    stubViewport(false);
    nav.pathname = '/vi/ban-do';
    renderVi(<AssistantWidget />);
    expect(launcher().className).toContain(CORNER);
    expect(launcher().className).not.toContain('7rem');
  });

  it('keeps the launcher in the normal corner on QR trace pages (GH#485)', () => {
    stubViewport(true);
    nav.pathname = '/vi/truy-xuat/DNENZF4C';
    renderVi(<AssistantWidget />);
    expect(launcher().className).toContain(CORNER);
    expect(launcher().className).not.toContain('6.5rem');
    expect(launcher().className).not.toContain('4.5rem');
  });

  it('lifts the launcher above the phone tab bar on the Studio only (GH#257)', () => {
    stubViewport(true);
    nav.pathname = '/vi/studio';
    renderVi(<AssistantWidget />);
    expect(launcher().className).toContain('bottom-[calc(env(safe-area-inset-bottom)+4.5rem)]');
    expect(launcher().className).toContain('md:bottom-[calc(env(safe-area-inset-bottom)+1rem)]');
  });

  it('hides the launcher while the map bottom sheet is open, through the root flag', () => {
    stubViewport(true);
    nav.pathname = '/vi/ban-do';
    renderVi(<AssistantWidget />);
    // The flag itself is set by the map; the launcher reacts to it with this variant.
    expect(launcher().className).toContain(HIDE_FOR_SHEET);
  });

  it('gives the open desktop panel the same height limit on the map page as elsewhere', async () => {
    stubViewport(false);
    const heights: string[] = [];
    for (const path of ['/vi', '/vi/ban-do']) {
      nav.pathname = path;
      const { unmount } = renderVi(<AssistantWidget />);
      fireEvent.click(launcher());
      // The panel is loaded on the first tap (GH#255), so it appears asynchronously.
      const dialog = await screen.findByRole('dialog');
      expect(dialog.className).toContain(CORNER);
      heights.push(dialog.style.maxHeight);
      unmount();
    }
    expect(heights[1]).toBe(heights[0]);
    expect(heights[1]).toContain('7rem');
  });
});

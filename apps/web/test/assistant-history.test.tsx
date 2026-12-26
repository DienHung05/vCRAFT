import { fireEvent, screen, waitFor } from '@testing-library/react';
import { messages } from '@vcraft/i18n';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AssistantPanel } from '@/features/assistant/assistant-panel';
import { CONVERSATION_KEY } from '@/features/assistant/conversation';
import { archiveStorage, loadArchive } from '@/features/assistant/conversation-archive';
import { useAssistant } from '@/features/assistant/use-assistant';
import { renderEn, renderVi } from './render';

function Chat() {
  const assistant = useAssistant({ locale: 'en', pagePath: '/en' });
  return (
    <AssistantPanel
      {...assistant}
      page="home"
      mascot={null}
      onSend={assistant.send}
      onStop={assistant.stop}
      onRetry={assistant.retry}
      onReset={assistant.reset}
      onRate={assistant.rate}
      onClose={() => {}}
      onRestore={assistant.restore}
      onDelete={assistant.removeFromArchive}
      onHistory={assistant.refreshArchive}
    />
  );
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  sessionStorage.setItem(
    CONVERSATION_KEY,
    JSON.stringify({
      id: 'saved-chat',
      seenThoughts: [],
      messages: [
        { id: 'q1', role: 'user', text: 'Where can I visit a workshop?', status: 'done' },
        { id: 'a1', role: 'assistant', text: 'Open the village map.', status: 'done' },
      ],
    }),
  );
});
afterEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  vi.unstubAllGlobals();
});

describe('assistant history', () => {
  it('opens archived messages from a fresh tab session', () => {
    const first = renderEn(<Chat />);
    fireEvent.click(screen.getByRole('button', { name: 'New conversation' }));
    first.unmount();
    sessionStorage.clear();
    renderEn(<Chat />);
    fireEvent.click(screen.getByRole('button', { name: 'Conversation history' }));
    fireEvent.click(screen.getByRole('button', { name: 'Where can I visit a workshop?' }));
    expect(screen.getByText('Open the village map.')).toBeTruthy();
  });

  it('saves the conversation as each answer ends, and leaves a deleted one deleted on reload', async () => {
    const id = '00000000-0000-7000-8000-000000000001';
    const sse = [
      { type: 'delta', text: 'Yes, on Saturdays.' },
      { type: 'done', messageId: id },
    ]
      .map((event) => `data: ${JSON.stringify(event)}\n\n`)
      .join('');
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => new Response(sse));
    vi.stubGlobal('fetch', fetchMock);
    const first = renderEn(<Chat />);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Is it open at weekends?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(loadArchive(archiveStorage())).toHaveLength(1));
    expect(loadArchive(archiveStorage())[0]).toMatchObject({ id: 'saved-chat' });
    expect(loadArchive(archiveStorage())[0]?.messages.at(-1)?.text).toBe('Yes, on Saturdays.');
    // A resumed conversation keeps its id, which is how the server finds its own earlier answers.
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1].body))).toMatchObject({
      conversationId: 'saved-chat',
      history: [{ content: 'Where can I visit a workshop?' }, { content: 'Open the village map.' }],
    });
    fireEvent.click(screen.getByRole('button', { name: 'Conversation history' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete conversation' }));
    first.unmount();
    renderEn(<Chat />);
    expect(loadArchive(archiveStorage())).toHaveLength(0);
  });

  it.each(['vi', 'en'] as const)(
    'archives, restores and deletes a conversation with %s controls',
    (locale) => {
      const t = messages[locale].assistant;
      const render = locale === 'vi' ? renderVi : renderEn;
      render(<Chat />);
      fireEvent.click(screen.getByRole('button', { name: t.newChat }));
      expect(screen.queryByText('Open the village map.')).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: t.history }));
      const row = screen.getByRole('button', { name: 'Where can I visit a workshop?' });
      expect(screen.queryByRole('textbox')).toBeNull();
      fireEvent.click(row);
      expect(screen.getByText('Open the village map.')).toBeTruthy();
      expect(document.activeElement).toBe(screen.getByRole('textbox'));
      fireEvent.click(screen.getByRole('button', { name: t.history }));
      fireEvent.click(screen.getByRole('button', { name: t.deleteConversation }));
      expect(screen.getByText(t.historyEmpty)).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: t.backToChat }));
      expect(screen.getByText('Open the village map.')).toBeTruthy();
    },
  );
});

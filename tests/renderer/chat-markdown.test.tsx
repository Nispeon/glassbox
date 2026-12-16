// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ChatMessage, WalkthroughPlan, WalkthroughSessionState } from '../../src/core/types.js';
import type { GlassboxApi } from '../../src/renderer/ipc-types.js';
import { App } from '../../src/renderer/App.js';

function makePlan(): WalkthroughPlan {
  return {
    title: 'Markdown Chat PR',
    summary: 'Verifies Markdown rendering and copy controls in Agent Chat.',
    baseUrl: 'http://localhost:3000',
    steps: [
      {
        id: 'step-1',
        title: 'Inspect step',
        headline: 'Opens the app and waits for user questions.',
        action: { type: 'goto', url: '/' },
      },
    ],
  };
}

function makeSession(chat: ChatMessage[]): WalkthroughSessionState {
  const plan = makePlan();
  return {
    sessionId: 'sess-md-1',
    plan,
    steps: plan.steps.map((spec) => ({ spec, status: 'pending' })),
    currentStepIndex: 0,
    viewingSnapshotIndex: null,
    agentState: 'connected',
    chat,
    liveUrl: plan.baseUrl,
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
  };
}

function createFakeApi(session: WalkthroughSessionState): GlassboxApi {
  return {
    getActiveSession: vi.fn(async () => session),
    onSessionUpdate: vi.fn(() => () => undefined),
    runNextStep: vi.fn(async () => session),
    runStep: vi.fn(async () => session),
    replayFromStart: vi.fn(async () => session),
    selectSnapshot: vi.fn(async () => session),
    returnToLive: vi.fn(async () => session),
    selectCodeStop: vi.fn(async () => session),
    toggleCodeStopReviewed: vi.fn(async () => session),
    exportCodeWalkthrough: vi.fn(async () => ({ filename: 'out.md', content: '' })),
    postUserMessage: vi.fn(async (_sid, text) => ({
      id: 'msg-posted',
      sender: 'user' as const,
      text,
      timestamp: Date.now(),
    })),
    sendStepErrorToAgent: vi.fn(async () => ({
      id: 'msg-err',
      sender: 'user' as const,
      text: 'err',
      timestamp: Date.now(),
    })),
    endSession: vi.fn(async () => session),
    resetBrowserSession: vi.fn(async () => undefined),
    navigateBrowser: vi.fn(async () => undefined),
    setBrowserBounds: vi.fn(async () => undefined),
  };
}

describe('Agent Chat Markdown & Copy', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('renders headings, emphasis, inline code, fenced code blocks, lists, blockquotes, and safe http(s) links', async () => {
    const markdown = [
      '# Overview',
      '## Key Change',
      '### Edge Case',
      '',
      'Use **atomic updates** with *careful* retries and _bounded_ backoff for snake_case_token.',
      'Call `reservePromo()` on line 12.',
      'First line',
      'Second line',
      '',
      '> Note: Always verify expiration before applying.',
      '',
      '- Check `promo.active`',
      '* Verify `promo.expiresAt`',
      '',
      '1. Validate input',
      '2. Commit transaction',
      '',
      '```ts',
      'const ok = await reservePromo(code);',
      '```',
      '',
      'See [API Docs](https://example.com/docs?v=1) or [Local App](http://localhost:3000/promo).',
    ].join('\n');

    const api = createFakeApi(
      makeSession([
        {
          id: 'm-md',
          sender: 'agent',
          text: markdown,
          timestamp: 1_700_000_000_100,
        },
      ]),
    );

    const { container } = render(<App api={api} />);

    const log = await screen.findByRole('log');
    expect(within(log).getByText('Overview')).toHaveClass('gb-md-heading', 'gb-md-h1');
    expect(within(log).getByText('Key Change')).toHaveClass('gb-md-heading', 'gb-md-h2');
    expect(within(log).getByText('Edge Case')).toHaveClass('gb-md-heading', 'gb-md-h3');

    const strong = within(log).getByText('atomic updates');
    expect(strong.tagName).toBe('STRONG');
    expect(within(log).getByText('careful').tagName).toBe('EM');
    expect(within(log).getByText('bounded').tagName).toBe('EM');
    // snake_case identifiers must remain untouched plain text
    expect(within(log).getByText(/snake_case_token/)).toBeInTheDocument();

    const inlineCode = within(log).getByText('reservePromo()');
    expect(inlineCode.tagName).toBe('CODE');
    expect(inlineCode).toHaveClass('gb-md-inline-code');

    // Line break inside paragraph
    expect(container.querySelector('.gb-md-p br')).toBeInTheDocument();

    // Blockquote
    const quote = container.querySelector('blockquote.gb-md-quote');
    expect(quote).toBeInTheDocument();
    expect(quote).toHaveTextContent('Note: Always verify expiration before applying.');

    // Unordered and ordered lists
    const ul = container.querySelector('ul.gb-md-ul');
    expect(ul?.querySelectorAll('li')).toHaveLength(2);
    const ol = container.querySelector('ol.gb-md-ol');
    expect(ol?.querySelectorAll('li')).toHaveLength(2);
    expect(within(ol as HTMLElement).getByText('Validate input')).toBeInTheDocument();

    // Fenced code block with language header and Copy code button
    const pre = container.querySelector('pre.gb-md-pre');
    expect(pre).toBeInTheDocument();
    expect(pre?.querySelector('code.language-ts')).toHaveTextContent(
      'const ok = await reservePromo(code);',
    );
    expect(container.querySelector('.gb-md-codeblock-lang')).toHaveTextContent('ts');
    expect(within(log).getByRole('button', { name: 'Copy code' })).toBeInTheDocument();

    // Safe https and http links
    const docsLink = within(log).getByRole('link', { name: 'API Docs' });
    expect(docsLink).toHaveAttribute('href', 'https://example.com/docs?v=1');
    expect(docsLink).toHaveAttribute('target', '_blank');
    expect(docsLink).toHaveAttribute('rel', 'noopener noreferrer');

    const localLink = within(log).getByRole('link', { name: 'Local App' });
    expect(localLink).toHaveAttribute('href', 'http://localhost:3000/promo');
  });

  it('neutralizes unsafe link schemes and raw HTML tags without injecting executable HTML', async () => {
    const xssPayload = [
      'Try [evil js](javascript:alert(1)) and [evil data](data:text/html,<script>alert(1)</script>).',
      'Raw HTML: <script>alert(1)</script> and <img src=x onerror=alert(1)>',
    ].join('\n');

    const api = createFakeApi(
      makeSession([
        {
          id: 'm-xss',
          sender: 'agent',
          text: xssPayload,
          timestamp: 1_700_000_000_200,
        },
      ]),
    );

    const { container } = render(<App api={api} />);

    const log = await screen.findByRole('log');
    expect(within(log).queryByRole('link')).not.toBeInTheDocument();
    expect(container.querySelector('a')).not.toBeInTheDocument();
    expect(container.querySelector('script')).not.toBeInTheDocument();
    expect(container.querySelector('img')).not.toBeInTheDocument();

    expect(within(log).getByText(/javascript:alert\(1\)/)).toBeInTheDocument();
    expect(within(log).getByText(/<script>alert\(1\)<\/script>/)).toBeInTheDocument();
    expect(within(log).getByText(/<img src=x onerror=alert\(1\)>/)).toBeInTheDocument();
  });

  it('copies raw Markdown text to clipboard and shows temporary Copied confirmation', async () => {
    const rawMarkdown = '**Bold** answer:\n```ts\nreturn true;\n```';
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    const api = createFakeApi(
      makeSession([
        {
          id: 'm-copy',
          sender: 'agent',
          text: rawMarkdown,
          timestamp: 1_700_000_000_300,
        },
      ]),
    );

    vi.useFakeTimers();
    render(<App api={api} />);

    // Flush initial async getActiveSession load
    await act(async () => {
      await Promise.resolve();
    });

    const copyMsgBtn = screen.getByRole('button', { name: 'Copy message' });
    expect(copyMsgBtn).toHaveClass('gb-chat-copy-btn');
    expect(copyMsgBtn).toHaveTextContent('Copy');

    await act(async () => {
      fireEvent.click(copyMsgBtn);
      await Promise.resolve();
    });

    expect(writeText).toHaveBeenCalledWith(rawMarkdown);
    expect(copyMsgBtn).toHaveTextContent('Copied');

    act(() => {
      vi.advanceTimersByTime(1600);
    });
    expect(copyMsgBtn).toHaveTextContent('Copy');

    // Code block copy button copies just the snippet
    const copyCodeBtn = screen.getByRole('button', { name: 'Copy code' });
    await act(async () => {
      fireEvent.click(copyCodeBtn);
      await Promise.resolve();
    });
    expect(writeText).toHaveBeenLastCalledWith('return true;');
    expect(copyCodeBtn).toHaveTextContent('Copied');
  });

  it('handles unavailable navigator.clipboard gracefully without throwing', async () => {
    const user = userEvent.setup();
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: undefined,
    });

    const api = createFakeApi(
      makeSession([
        {
          id: 'm-fallback',
          sender: 'user',
          text: 'Plain user question',
          timestamp: 1_700_000_000_400,
        },
      ]),
    );

    render(<App api={api} />);

    const copyMsgBtn = await screen.findByRole('button', { name: 'Copy message' });
    await user.click(copyMsgBtn);
    expect(copyMsgBtn).toHaveTextContent('Copied');
  });
});

// @vitest-environment jsdom
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { App } from '../../src/renderer/App.js';
import { createWebDemoApi } from '../../src/web-demo/create-web-demo-api.js';
import { WebDemoApp } from '../../src/web-demo/WebDemoApp.js';

const FAST_DEMO_OPTIONS = {
  telegraphMs: 0,
  fulfillmentDelayMs: 20,
  fetchDelayMs: 5,
  captureSettleMs: 20,
  replyDelayMs: 20,
};

describe('GitHub Pages Web Demo', () => {
  beforeEach(() => {
    window.localStorage?.clear?.();
    localStorage?.clear?.();
  });

  it('boots a paired 5-step Live + 3-stop Code session, runs Step 1 with spotlights and captures HTTP/WS traffic', async () => {
    const user = userEvent.setup();
    render(<WebDemoApp demoOptions={FAST_DEMO_OPTIONS} autoStartTour={false} />);

    // Demo ribbon & paired plan title
    expect(screen.getByText(/Glassbox — Interactive Browser Demo/i)).toBeInTheDocument();
    expect(
      await screen.findByText('Acme Cloud Express Checkout & Live WebSocket Fulfillment'),
    ).toBeInTheDocument();

    // Step 1 runs automatically once the iframe mounts
    const iframe = screen.getByTestId('demo-app-iframe') as HTMLIFrameElement;
    await waitFor(() => {
      const doc = iframe.contentDocument;
      expect(doc).toBeTruthy();
      expect(doc?.getElementById('ws-label')?.textContent).toContain('Connected');
    });

    // Multi-target Ocean Blue spotlights rendered inside the iframe
    await waitFor(() => {
      const spotlights = iframe.contentDocument?.querySelectorAll('[data-glassbox-spotlight="true"]');
      expect(spotlights?.length).toBe(2);
      const badgeTexts = Array.from(
        iframe.contentDocument?.querySelectorAll('[data-glassbox-spotlight-label="true"]') ?? [],
      ).map((el) => el.textContent);
      expect(badgeTexts.some((t) => t?.includes('Workspace sign-in'))).toBe(true);
      expect(badgeTexts.some((t) => t?.includes('Live /ws status'))).toBe(true);
    });

    // Backend & Network drawer shows captured GET /, GET /api/me, and WS /ws connected frame
    const networkBtn = screen.getByRole('button', { name: /backend & network/i });
    await user.click(networkBtn);

    expect(
      await screen.findByRole('button', {
        name: /GET 200 https:\/\/checkout\.acmecloud\.demo\/api\/me/i,
      }),
    ).toBeInTheDocument();
    expect(screen.getByText(/wss:\/\/checkout\.acmecloud\.demo\/ws/i)).toBeInTheDocument();
  });

  it('steps through all 5 Live steps, captures order 201 + WS fulfillment frames, and preserves iframe on Snapshot Review', async () => {
    const user = userEvent.setup();
    render(<WebDemoApp demoOptions={FAST_DEMO_OPTIONS} autoStartTour={false} />);

    const iframe = screen.getByTestId('demo-app-iframe') as HTMLIFrameElement;
    const runNextBtn = () => screen.getByRole('button', { name: /run next step/i });
    await waitFor(() => {
      expect(iframe.contentDocument?.getElementById('ws-label')?.textContent).toContain('Connected');
      expect(runNextBtn()).toBeEnabled();
    });

    // Step 2: Sign in
    await user.click(runNextBtn());
    await waitFor(() => {
      expect(iframe.contentDocument?.getElementById('user-email-label')?.textContent).toBe(
        'alex@acme.dev',
      );
      expect(runNextBtn()).toBeEnabled();
    });

    // Step 3: Fill SAVE20
    await user.click(runNextBtn());
    await waitFor(() => {
      const input = iframe.contentDocument?.getElementById('promo-code') as HTMLInputElement | null;
      expect(input?.value).toBe('SAVE20');
      expect(runNextBtn()).toBeEnabled();
    });

    // Step 4: Apply promo -> $96.00
    await user.click(runNextBtn());
    await waitFor(() => {
      expect(iframe.contentDocument?.getElementById('total-price')?.textContent).toBe('$96.00');
      expect(runNextBtn()).toBeEnabled();
    });

    // Step 5: Place Order -> 201 + payment_captured + dispatched WS stages
    await user.click(runNextBtn());
    await waitFor(() => {
      expect(iframe.contentDocument?.getElementById('confirm-order-id')?.textContent).toMatch(
        /^ord_/,
      );
      const dispatchedItem = iframe.contentDocument?.querySelector(
        '[data-stage="dispatched"]',
      );
      expect(dispatchedItem?.getAttribute('data-complete')).toBe('true');
    });

    // Verify Backend & Network drawer captured POST /api/orders 201 and WS fulfillment frames
    const networkBtn = screen.getByRole('button', { name: /backend & network/i });
    await user.click(networkBtn);
    expect(
      await screen.findByRole('button', {
        name: /POST 201 https:\/\/checkout\.acmecloud\.demo\/api\/orders/i,
      }),
    ).toBeInTheDocument();

    // Snapshot review hides live iframe via CSS and Return to Live restores it with DOM intact
    const step2Pill = screen.getByRole('button', { name: /2\.\s*sign in & mint session cookie/i });
    await user.click(step2Pill);
    expect(await screen.findByText('Viewing Step 2 snapshot')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /return to live/i }));
    expect(screen.queryByText('Viewing Step 2 snapshot')).not.toBeInTheDocument();
    expect(iframe.contentDocument?.getElementById('total-price')?.textContent).toBe('$96.00');
    expect(iframe.contentDocument?.getElementById('confirm-order-id')?.textContent).toMatch(
      /^ord_/,
    );
  });

  it('switches to Code Walkthrough, renders side-by-side diffs & line selection, and runs live chat commands', async () => {
    const user = userEvent.setup();
    render(<WebDemoApp demoOptions={FAST_DEMO_OPTIONS} autoStartTour={false} />);

    const iframe = screen.getByTestId('demo-app-iframe') as HTMLIFrameElement;
    await waitFor(() => {
      expect(iframe.contentDocument?.getElementById('ws-label')?.textContent).toContain('Connected');
    });

    // Switch to Code Walkthrough tab
    await user.click(screen.getByRole('tab', { name: /code walkthrough/i }));

    expect(
      await screen.findByRole('heading', { name: 'Mint HttpOnly session cookie on sign-in' }),
    ).toBeInTheDocument();

    // Select Stop 2 (SAVE20 promo validation, 2 files)
    const rail = screen.getByTestId('code-stops-rail');
    await user.click(within(rail).getByText(/case-insensitive save20 promo validation/i));

    const serverDiffTable = await screen.findByRole('table', {
      name: /examples\/demo-app\/server\.mjs/i,
    });
    expect(serverDiffTable).toBeInTheDocument();
    expect(
      screen.getByRole('table', { name: /examples\/demo-app\/public\/index\.html/i }),
    ).toBeInTheDocument();

    // Line selection + Ask agent opens Diagram & Chat drawer with prefilled line reference
    const addLineBtn = within(serverDiffTable).getByRole('button', {
      name: /^select line 160$/i,
    });
    await user.click(addLineBtn);
    await user.click(screen.getByRole('button', { name: /ask agent about l160/i }));

    const cwChatInput = await screen.findByRole('textbox', { name: /message agent/i });
    expect((cwChatInput as HTMLTextAreaElement).value).toContain(
      'Regarding examples/demo-app/server.mjs:L160:',
    );

    // Switch back to Live Walkthrough and run off-script chat command "test invalid promo"
    await user.click(screen.getByRole('tab', { name: /live walkthrough/i }));
    const liveChatInput = await screen.findByRole('textbox', { name: /message agent/i });
    await user.type(liveChatInput, 'test invalid promo{Enter}');

    await waitFor(() => {
      const promoBanner = iframe.contentDocument?.getElementById('promo-feedback');
      expect(promoBanner?.getAttribute('role')).toBe('alert');
      expect(promoBanner?.textContent).toContain('EXPIRED99');
    });

    expect(
      await screen.findByText(/filled "EXPIRED99" and clicked "Apply promo"/i),
    ).toBeInTheDocument();
  });

  it('exports real Markdown and HTML code walkthroughs via createWebDemoApi', async () => {
    let iframeEl: HTMLIFrameElement | null = null;
    const api = createWebDemoApi({
      getIframe: () => iframeEl,
      ...FAST_DEMO_OPTIONS,
    });

    render(
      <App
        api={api}
        liveViewport={
          <iframe
            ref={(el) => {
              iframeEl = el;
            }}
            title="Demo test iframe"
          />
        }
      />,
    );

    const session = await api.whenReady();
    expect(
      await screen.findByText('Acme Cloud Express Checkout & Live WebSocket Fulfillment'),
    ).toBeInTheDocument();
    expect(session.steps).toHaveLength(5);
    expect(session.codeWalkthrough?.stops).toHaveLength(3);

    const mdExport = await api.exportCodeWalkthrough(session.sessionId, 'markdown');
    expect(mdExport.filename).toBe('acme-cloud-express-checkout-code-walkthrough.md');
    expect(mdExport.content).toContain('# Acme Cloud Express Checkout — Code Walkthrough');
    expect(mdExport.content).toContain('Mint HttpOnly session cookie on sign-in');
    expect(mdExport.content).toContain('```diff');

    const htmlExport = await api.exportCodeWalkthrough(session.sessionId, 'html');
    expect(htmlExport.filename).toBe('acme-cloud-express-checkout-code-walkthrough.html');
    expect(htmlExport.content).toContain('<!DOCTYPE html>');
    expect(htmlExport.content).toContain('Acme Cloud Express Checkout — Code Walkthrough');
    expect(htmlExport.content).toContain('examples/demo-app/server.mjs');
  });

  it('auto-starts the guided tour on first visit, persists seen flag, and re-opens from the ribbon button', async () => {
    const store = new Map<string, string>();
    const memoryStorage: Storage = {
      get length() {
        return store.size;
      },
      clear: () => store.clear(),
      getItem: (key: string) => store.get(key) ?? null,
      key: (index: number) => Array.from(store.keys())[index] ?? null,
      removeItem: (key: string) => {
        store.delete(key);
      },
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
    };
    const originalDescriptor = Object.getOwnPropertyDescriptor(window, 'localStorage');
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: memoryStorage,
    });

    try {
      const user = userEvent.setup();

      const { unmount } = render(<WebDemoApp demoOptions={FAST_DEMO_OPTIONS} />);

      const dialog = await screen.findByRole(
        'dialog',
        { name: /glassbox guided tour/i },
        { timeout: 3000 },
      );
      expect(within(dialog).getByText('Choose your language')).toBeInTheDocument();
      expect(within(dialog).getByText('GUIDED TOUR · STEP 1 OF 7')).toBeInTheDocument();

      // Skipping saves the seen flag in localStorage
      await user.click(within(dialog).getByRole('button', { name: /skip tour/i }));
      await waitFor(() => {
        expect(screen.queryByRole('dialog', { name: /glassbox guided tour/i })).not.toBeInTheDocument();
      });
      expect(window.localStorage.getItem('glassbox_demo_tour_seen')).toBe('1');

      unmount();

      // Subsequent visit does not auto-open the tour
      render(<WebDemoApp demoOptions={FAST_DEMO_OPTIONS} />);
      const iframe = screen.getByTestId('demo-app-iframe') as HTMLIFrameElement;
      await waitFor(() => {
        expect(iframe.contentDocument?.getElementById('ws-label')?.textContent).toContain('Connected');
      });
      await new Promise((resolve) => setTimeout(resolve, 500));
      expect(screen.queryByRole('dialog', { name: /glassbox guided tour/i })).not.toBeInTheDocument();

      // Ribbon Guided Tour button re-opens the tour on demand
      const ribbon = screen.getByText('Browser Demo').closest('.gb-demo-ribbon') as HTMLElement;
      expect(ribbon).not.toBeNull();
      await user.click(within(ribbon).getByRole('button', { name: /guided tour/i }));
      const reopened = await screen.findByRole('dialog', { name: /glassbox guided tour/i });
      expect(within(reopened).getByText('GUIDED TOUR · STEP 1 OF 7')).toBeInTheDocument();
    } finally {
      if (originalDescriptor) {
        Object.defineProperty(window, 'localStorage', originalDescriptor);
      } else {
        Reflect.deleteProperty(window, 'localStorage');
      }
    }
  });

  it('tracks navigation history and supports Back, Forward, and Reload in the web demo API', async () => {
    let iframeEl: HTMLIFrameElement | null = null;
    const api = createWebDemoApi({
      getIframe: () => iframeEl,
      ...FAST_DEMO_OPTIONS,
    });

    const updates: Array<{ url: string; canGoBack: boolean; canGoForward: boolean }> = [];
    const unsubscribe = api.onBrowserNavigationUpdate?.((state) => {
      updates.push({
        url: state.url,
        canGoBack: state.canGoBack,
        canGoForward: state.canGoForward,
      });
    });

    render(
      <App
        api={api}
        liveViewport={
          <iframe
            ref={(el) => {
              iframeEl = el;
            }}
            title="Nav test iframe"
          />
        }
      />,
    );

    await api.whenReady();
    await api.navigateBrowser('https://checkout.acmecloud.demo/');
    await api.navigateBrowser('https://checkout.acmecloud.demo/orders');

    const state1 = await api.getBrowserNavigationState?.();
    expect(state1).toEqual({
      url: 'https://checkout.acmecloud.demo/orders',
      canGoBack: true,
      canGoForward: false,
      isLoading: false,
    });

    await api.browserGoBack?.();
    const state2 = await api.getBrowserNavigationState?.();
    expect(state2).toEqual({
      url: 'https://checkout.acmecloud.demo/',
      canGoBack: false,
      canGoForward: true,
      isLoading: false,
    });

    await api.browserGoForward?.();
    const state3 = await api.getBrowserNavigationState?.();
    expect(state3?.url).toBe('https://checkout.acmecloud.demo/orders');
    expect(state3?.canGoBack).toBe(true);
    expect(state3?.canGoForward).toBe(false);

    await api.browserReload?.();
    const state4 = await api.getBrowserNavigationState?.();
    expect(state4?.url).toBe('https://checkout.acmecloud.demo/orders');
    expect(state4?.isLoading).toBe(false);
    expect(updates.length).toBeGreaterThan(0);

    unsubscribe?.();
  });

  it('provides browser-only Web Speech voice status/settings persistence and rejects desktop-only voice IPCs', async () => {
    let iframeEl: HTMLIFrameElement | null = null;
    const api = createWebDemoApi({
      getIframe: () => iframeEl,
      ...FAST_DEMO_OPTIONS,
    });

    const initialStatus = await api.getVoiceStatus?.();
    expect(initialStatus?.isDesktop).toBe(false);
    expect(initialStatus?.config.enabled).toBe(false);
    expect(initialStatus?.config.provider).toBe('web-speech');
    expect(initialStatus?.providers['web-speech'].available).toBe(true);
    expect(initialStatus?.providers['local-neural'].available).toBe(false);
    expect(initialStatus?.providers['cloud-byok'].available).toBe(false);

    const updatedStatus = await api.updateVoiceConfig?.({
      enabled: true,
      rate: 1.4,
      muted: true,
      readRepliesAloud: false,
      provider: 'cloud-byok',
      openAiApiKey: 'sk-should-not-persist',
    });
    expect(updatedStatus?.config.enabled).toBe(true);
    expect(updatedStatus?.config.rate).toBe(1.4);
    expect(updatedStatus?.config.muted).toBe(true);
    expect(updatedStatus?.config.readRepliesAloud).toBe(false);
    expect(updatedStatus?.config.provider).toBe('web-speech');
    expect(updatedStatus?.config.hasOpenAiKey).toBe(false);

    await expect(
      api.synthesizeSpeech?.({ text: 'Hello', locale: 'en' }),
    ).rejects.toThrow(/desktop app/i);
    await expect(
      api.transcribeSpeech?.({
        audioBase64: 'AAAA',
        mimeType: 'audio/wav',
        locale: 'en',
      }),
    ).rejects.toThrow(/desktop app/i);
    await expect(api.installLocalVoice?.('en')).rejects.toThrow(/desktop app/i);
    await expect(api.uninstallLocalVoices?.()).rejects.toThrow(/desktop app/i);
  });

  it('renders single opt-in Voice button in WebDemoApp by default and shows Master Toggle + Desktop-only badges in VoiceSettingsModal', async () => {
    const user = userEvent.setup();
    render(<WebDemoApp demoOptions={FAST_DEMO_OPTIONS} autoStartTour={false} />);

    expect(await screen.findByTestId('voice-controls')).toBeInTheDocument();
    expect(screen.queryByTestId('voice-autoplay-btn')).not.toBeInTheDocument();
    expect(screen.queryByTestId('voice-speak-btn')).not.toBeInTheDocument();
    expect(screen.queryByTestId('voice-ptt-btn')).not.toBeInTheDocument();

    await user.click(screen.getByTestId('voice-settings-btn'));

    const dialog = await screen.findByRole('dialog', { name: /voice settings/i });
    const masterToggle = within(dialog).getByTestId('voice-master-toggle') as HTMLInputElement;
    expect(masterToggle.checked).toBe(false);
    expect(within(dialog).getByText('Ready')).toBeInTheDocument();
    expect(within(dialog).getAllByText('Desktop only')).toHaveLength(2);
  });
});

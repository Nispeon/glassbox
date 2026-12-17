import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { App } from '../renderer/App.js';
import { I18nProvider, useI18n } from '../renderer/i18n/context.js';
import { createWebDemoApi, type WebDemoApiOptions } from './create-web-demo-api.js';

export interface WebDemoAppProps {
  demoOptions?: Omit<WebDemoApiOptions, 'getIframe'>;
  autoStartTour?: boolean;
  tourAutoAdvanceDelayMs?: number;
}

const TOUR_SEEN_STORAGE_KEY = 'glassbox_demo_tour_seen';

function hasSeenDemoTour(): boolean {
  try {
    return (
      typeof window !== 'undefined' &&
      window.localStorage?.getItem(TOUR_SEEN_STORAGE_KEY) === '1'
    );
  } catch {
    return false;
  }
}

function markDemoTourSeen(): void {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage?.setItem(TOUR_SEEN_STORAGE_KEY, '1');
    }
  } catch {
    // Ignore restricted storage errors.
  }
}

/**
 * Zero-install browser demo wrapper mounting Glassbox with an embedded interactive
 * Acme Cloud Express Checkout iframe and simulated backend/WebSocket capture.
 */
function WebDemoAppInner({
  demoOptions,
  autoStartTour = true,
  tourAutoAdvanceDelayMs,
}: WebDemoAppProps) {
  const { t } = useI18n();
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const demoOptionsRef = useRef(demoOptions);
  demoOptionsRef.current = demoOptions;
  const [tourOpen, setTourOpen] = useState(false);
  const tourTriggeredRef = useRef(false);

  const api = useMemo(
    () =>
      createWebDemoApi({
        getIframe: () => iframeRef.current,
        ...demoOptionsRef.current,
      }),
    [],
  );

  useEffect(() => {
    let mounted = true;
    let settleTimer: ReturnType<typeof setTimeout> | undefined;

    void api.start().then(() => {
      if (!mounted || !autoStartTour || tourTriggeredRef.current || hasSeenDemoTour()) {
        return;
      }
      settleTimer = setTimeout(() => {
        if (!mounted || tourTriggeredRef.current) return;
        tourTriggeredRef.current = true;
        setTourOpen(true);
      }, 400);
    });

    return () => {
      mounted = false;
      if (settleTimer !== undefined) {
        clearTimeout(settleTimer);
      }
    };
  }, [api, autoStartTour]);

  const handleTourOpenChange = useCallback((nextOpen: boolean) => {
    setTourOpen(nextOpen);
    if (!nextOpen) {
      markDemoTourSeen();
    }
  }, []);

  const liveViewport = (
    <iframe
      ref={iframeRef}
      title={t.webDemo.iframeTitle}
      className="gb-demo-iframe"
      data-testid="demo-app-iframe"
    />
  );

  return (
    <div className="gb-demo-root">
      <div className="gb-demo-ribbon" role="banner">
        <div className="gb-demo-ribbon-left">
          <span className="gb-demo-ribbon-pill">{t.webDemo.ribbonPill}</span>
          <span className="gb-demo-ribbon-text">
            {t.webDemo.ribbonText}
          </span>
        </div>
        <div className="gb-demo-ribbon-links">
          <button
            type="button"
            className="gb-demo-ribbon-tour-btn"
            onClick={() => handleTourOpenChange(true)}
          >
            {t.webDemo.guidedTourButton}
          </button>
          <a
            className="gb-demo-ribbon-link"
            href="https://github.com/Nispeon/glassbox"
            target="_blank"
            rel="noreferrer"
          >
            {t.webDemo.githubLink}
          </a>
        </div>
      </div>
      <div className="gb-demo-app-frame">
        <App
          api={api}
          liveViewport={liveViewport}
          tourOpen={tourOpen}
          onTourOpenChange={handleTourOpenChange}
          {...(tourAutoAdvanceDelayMs !== undefined ? { tourAutoAdvanceDelayMs } : {})}
        />
      </div>
    </div>
  );
}

/**
 * Zero-install browser demo wrapper mounting Glassbox with an embedded interactive
 * Acme Cloud Express Checkout iframe and simulated backend/WebSocket capture.
 */
export function WebDemoApp(props: WebDemoAppProps) {
  return (
    <I18nProvider>
      <WebDemoAppInner {...props} />
    </I18nProvider>
  );
}

import { useEffect, useMemo, useRef } from 'react';
import { App } from '../renderer/App.js';
import { createWebDemoApi, type WebDemoApiOptions } from './create-web-demo-api.js';

export interface WebDemoAppProps {
  demoOptions?: Omit<WebDemoApiOptions, 'getIframe'>;
}

/**
 * Zero-install browser demo wrapper mounting Glassbox with an embedded interactive
 * Acme Cloud Express Checkout iframe and simulated backend/WebSocket capture.
 */
export function WebDemoApp({ demoOptions }: WebDemoAppProps) {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const demoOptionsRef = useRef(demoOptions);
  demoOptionsRef.current = demoOptions;

  const api = useMemo(
    () =>
      createWebDemoApi({
        getIframe: () => iframeRef.current,
        ...demoOptionsRef.current,
      }),
    [],
  );

  useEffect(() => {
    void api.start();
  }, [api]);

  const liveViewport = (
    <iframe
      ref={iframeRef}
      title="Acme Cloud Express Checkout Demo"
      className="gb-demo-iframe"
      data-testid="demo-app-iframe"
    />
  );

  return (
    <div className="gb-demo-root">
      <div className="gb-demo-ribbon" role="banner">
        <div className="gb-demo-ribbon-left">
          <span className="gb-demo-ribbon-pill">Browser Demo</span>
          <span className="gb-demo-ribbon-text">
            Glassbox — Interactive Browser Demo (simulated Acme Cloud APIs &amp; /ws fulfillment)
          </span>
        </div>
        <div className="gb-demo-ribbon-links">
          <a
            className="gb-demo-ribbon-link"
            href="https://github.com/Nispeon/glassbox"
            target="_blank"
            rel="noreferrer"
          >
            GitHub
          </a>
        </div>
      </div>
      <div className="gb-demo-app-frame">
        <App api={api} liveViewport={liveViewport} />
      </div>
    </div>
  );
}

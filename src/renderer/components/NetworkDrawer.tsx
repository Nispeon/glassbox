import { useEffect, useRef, useState } from 'react';
import type { StepRuntimeState } from '../../core/types.js';
import { useI18n } from '../i18n/context.js';
import { ChevronRightIcon } from './Icons.js';

export interface NetworkDrawerProps {
  step: StepRuntimeState;
  forceOpen?: boolean;
}

function formatPayload(raw: string): string {
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
}

function isErrorStatus(status?: number, errorText?: string): boolean {
  if (errorText) return true;
  return status !== undefined && status >= 400;
}

export function NetworkDrawer({ step, forceOpen = false }: NetworkDrawerProps) {
  const { t } = useI18n();
  const drawerRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(forceOpen);
  const [expandedRequests, setExpandedRequests] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!forceOpen) return;
    setOpen(true);
  }, [forceOpen]);

  useEffect(() => {
    if (!forceOpen || !open) return;
    const el = drawerRef.current;
    if (!el || typeof el.scrollIntoView !== 'function') return;

    if (typeof requestAnimationFrame === 'function') {
      const rafId = requestAnimationFrame(() => {
        el.scrollIntoView({ block: 'start', inline: 'nearest' });
      });
      return () => cancelAnimationFrame(rafId);
    }

    el.scrollIntoView({ block: 'start', inline: 'nearest' });
    return undefined;
  }, [forceOpen, open]);

  const network = step.snapshot?.network ?? [];
  const webSockets = step.snapshot?.webSockets ?? [];
  const consoleLogs = step.snapshot?.consoleLogs ?? [];
  const codePointers = step.spec.codePointers ?? [];
  const totalCount =
    network.length + webSockets.length + consoleLogs.length + codePointers.length;

  const toggleRequest = (id: string) => {
    setExpandedRequests((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div ref={drawerRef} className="gb-drawer" data-tour="network-drawer">
      <button
        type="button"
        className="gb-drawer-toggle"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
      >
        <span className="gb-drawer-title-group">
          <span>{t.networkDrawer.title}</span>
          <span className="gb-count-badge">{totalCount}</span>
        </span>
        <ChevronRightIcon size={14} open={open} />
      </button>

      {open ? (
        <div className="gb-drawer-body">
          {step.spec.backendSummary ? (
            <div className="gb-network-section">
              <div className="gb-section-label">{t.networkDrawer.summaryLabel}</div>
              <p className="gb-explanation-text">{step.spec.backendSummary}</p>
            </div>
          ) : null}

          <div className="gb-network-section">
            <div className="gb-section-label">{t.networkDrawer.httpGraphqlLabel(network.length)}</div>
            {network.length === 0 ? (
              <div className="gb-explanation-text">{t.networkDrawer.noRequestsCaptured}</div>
            ) : (
              network.map((req) => {
                const isExpanded = Boolean(expandedRequests[req.id]);
                const hasError = isErrorStatus(req.status, req.errorText);
                return (
                  <div key={req.id} className="gb-network-item">
                    <button
                      type="button"
                      className="gb-network-row"
                      aria-expanded={isExpanded}
                      onClick={() => toggleRequest(req.id)}
                    >
                      <span className="gb-method-badge">{req.method}</span>
                      <span
                        className={`gb-status-pill ${
                          hasError ? 'gb-status-pill--err' : 'gb-status-pill--ok'
                        }`}
                      >
                        {req.status !== undefined ? String(req.status) : t.networkDrawer.errorStatusFallback}
                      </span>
                      <span className="gb-network-url" title={req.url}>
                        {req.url}
                      </span>
                      {req.durationMs !== undefined ? (
                        <span className="gb-network-duration">{req.durationMs}ms</span>
                      ) : null}
                    </button>

                    {isExpanded ? (
                      <div className="gb-network-payload">
                        {req.errorText ? (
                          <div>
                            <div className="gb-section-label">{t.networkDrawer.errorLabel}</div>
                            <pre className="gb-pre">{req.errorText}</pre>
                          </div>
                        ) : null}
                        {req.requestBody ? (
                          <div>
                            <div className="gb-section-label">{t.networkDrawer.requestBodyLabel}</div>
                            <pre className="gb-pre">{formatPayload(req.requestBody)}</pre>
                          </div>
                        ) : null}
                        {req.responseBody ? (
                          <div>
                            <div className="gb-section-label">{t.networkDrawer.responseBodyLabel}</div>
                            <pre className="gb-pre">{formatPayload(req.responseBody)}</pre>
                          </div>
                        ) : null}
                        {!req.errorText && !req.requestBody && !req.responseBody ? (
                          <div className="gb-explanation-text">{t.networkDrawer.noBodyCaptured}</div>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                );
              })
            )}
          </div>

          {webSockets.length > 0 ? (
            <div className="gb-network-section">
              <div className="gb-section-label">{t.networkDrawer.webSocketsLabel(webSockets.length)}</div>
              {webSockets.map((ws) => (
                <div key={ws.id} className="gb-code-pointer">
                  <div className="gb-code-pointer-header">
                    [{ws.direction}] {ws.url}
                  </div>
                  <pre className="gb-pre">{formatPayload(ws.payload)}</pre>
                </div>
              ))}
            </div>
          ) : null}

          {consoleLogs.length > 0 ? (
            <div className="gb-network-section">
              <div className="gb-section-label">{t.networkDrawer.consoleLabel(consoleLogs.length)}</div>
              {consoleLogs.map((entry, idx) => (
                <div key={`${entry.timestamp}-${idx}`} className="gb-code-pointer">
                  <div className="gb-code-pointer-header">[{entry.level}]</div>
                  <div className="gb-explanation-text">{entry.text}</div>
                </div>
              ))}
            </div>
          ) : null}

          {codePointers.length > 0 ? (
            <div className="gb-network-section">
              <div className="gb-section-label">{t.networkDrawer.codePointersLabel(codePointers.length)}</div>
              {codePointers.map((ptr, idx) => (
                <div key={`${ptr.file}-${idx}`} className="gb-code-pointer">
                  <div className="gb-code-pointer-header">
                    {ptr.file}
                    {ptr.lines ? `:${ptr.lines}` : ''}
                  </div>
                  <div className="gb-explanation-text">{ptr.summary}</div>
                  {ptr.snippet ? (
                    <pre className="gb-pre">
                      <code>{ptr.snippet}</code>
                    </pre>
                  ) : null}
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

import { useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../i18n/context.js';
import type { LinkPreviewData } from '../ipc-types.js';
import { isSafeHttpUrl } from './ChatMarkdown.js';
import { useCopyFeedback } from './clipboard.js';
import { CloseIcon } from './Icons.js';

export interface LinkPreviewModalProps {
  url: string;
  label?: string;
  onFetchPreview?: (url: string) => Promise<LinkPreviewData>;
  onOpenInGlassbox: (url: string) => void;
  onOpenExternal: (url: string) => void;
  onClose: () => void;
}

function parseFallbackUrlMeta(rawUrl: string): {
  url: string;
  hostname: string;
  protocol: 'http:' | 'https:';
} {
  try {
    const parsed = new URL(rawUrl);
    const protocol = parsed.protocol === 'http:' ? 'http:' : 'https:';
    return {
      url: parsed.toString(),
      hostname: parsed.hostname || rawUrl,
      protocol,
    };
  } catch {
    return {
      url: rawUrl,
      hostname: rawUrl,
      protocol: 'https:',
    };
  }
}

export function LinkPreviewModal({
  url,
  label,
  onFetchPreview,
  onOpenInGlassbox,
  onOpenExternal,
  onClose,
}: LinkPreviewModalProps) {
  const { t } = useI18n();
  const fallback = useMemo(() => parseFallbackUrlMeta(url), [url]);
  const hasFetcher = Boolean(onFetchPreview);
  const onFetchPreviewRef = useRef(onFetchPreview);
  onFetchPreviewRef.current = onFetchPreview;

  const [loading, setLoading] = useState(hasFetcher);
  const [preview, setPreview] = useState<LinkPreviewData | null>(null);
  const [imageFailed, setImageFailed] = useState(false);
  const [faviconFailed, setFaviconFailed] = useState(false);
  const { copied, copy } = useCopyFeedback();

  useEffect(() => {
    setImageFailed(false);
    setFaviconFailed(false);

    if (!hasFetcher || !onFetchPreviewRef.current) {
      setPreview(null);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setPreview(null);
    setLoading(true);

    void onFetchPreviewRef
      .current(url)
      .then((data) => {
        if (cancelled) return;
        setPreview(data);
        setLoading(false);
      })
      .catch(() => {
        if (cancelled) return;
        setPreview(null);
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [url, hasFetcher]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const displayUrl = preview?.url || fallback.url;
  const displayHostname = preview?.hostname || fallback.hostname;
  const displayProtocol = preview?.protocol || fallback.protocol;
  const isHttps = displayProtocol === 'https:';
  const displayTitle =
    preview?.fetched && preview.title
      ? preview.title
      : label?.trim() || preview?.title || displayHostname;

  const safeFaviconUrl =
    !faviconFailed && preview?.faviconUrl && isSafeHttpUrl(preview.faviconUrl)
      ? preview.faviconUrl
      : undefined;
  const safeImageUrl =
    !imageFailed && preview?.imageUrl && isSafeHttpUrl(preview.imageUrl)
      ? preview.imageUrl
      : undefined;

  return (
    <div
      className="gb-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={t.linkPreview.dialogAriaLabel}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="gb-link-preview-modal">
        <div className="gb-link-preview-header">
          <div className="gb-link-preview-origin">
            {safeFaviconUrl ? (
              <img
                className="gb-link-preview-favicon"
                src={safeFaviconUrl}
                alt=""
                referrerPolicy="no-referrer"
                onError={() => setFaviconFailed(true)}
              />
            ) : null}
            <span className="gb-link-preview-domain">{displayHostname}</span>
            <span
              className={`gb-link-preview-scheme ${
                isHttps ? 'gb-link-preview-scheme--https' : 'gb-link-preview-scheme--http'
              }`}
            >
              {isHttps ? 'HTTPS' : 'HTTP'}
            </span>
            {preview?.siteName ? (
              <span className="gb-link-preview-sitename">{preview.siteName}</span>
            ) : null}
          </div>

          <button
            type="button"
            className="gb-link-preview-close"
            aria-label={t.linkPreview.closeAriaLabel}
            onClick={onClose}
          >
            <CloseIcon size={14} />
          </button>
        </div>

        <div className="gb-link-preview-body">
          {safeImageUrl ? (
            <div className="gb-link-preview-banner">
              <img
                className="gb-link-preview-image"
                src={safeImageUrl}
                alt={displayTitle}
                referrerPolicy="no-referrer"
                onError={() => setImageFailed(true)}
              />
            </div>
          ) : null}

          {loading ? (
            <div className="gb-link-preview-loading" role="status">
              {t.linkPreview.fetchingPreview}
            </div>
          ) : null}

          <h2 className="gb-link-preview-title">{displayTitle}</h2>

          {preview?.description ? (
            <p className="gb-link-preview-description">{preview.description}</p>
          ) : !loading ? (
            <p className="gb-link-preview-fallback">
              {preview && !preview.fetched
                ? t.linkPreview.unavailableFallback
                : t.linkPreview.noDescriptionFallback}
            </p>
          ) : null}

          <div className="gb-link-preview-url-box">
            <span className="gb-link-preview-url-label">{t.linkPreview.destinationUrlLabel}</span>
            <code className="gb-link-preview-url-code">{displayUrl}</code>
          </div>
        </div>

        <div className="gb-link-preview-actions">
          <button
            type="button"
            className="gb-btn gb-btn--primary"
            onClick={() => onOpenInGlassbox(displayUrl)}
          >
            {t.linkPreview.openInGlassboxButton}
          </button>
          <button
            type="button"
            className="gb-btn"
            onClick={() => onOpenExternal(displayUrl)}
          >
            {t.linkPreview.openExternallyButton}
          </button>
          <button
            type="button"
            className={`gb-btn${copied ? ' gb-link-preview-copy--copied' : ''}`}
            onClick={() => void copy(displayUrl)}
          >
            {copied ? t.linkPreview.copiedButton : t.linkPreview.copyLinkButton}
          </button>
          <div className="gb-link-preview-actions-spacer" />
          <button type="button" className="gb-btn" onClick={onClose}>
            {t.linkPreview.closeButton}
          </button>
        </div>
      </div>
    </div>
  );
}

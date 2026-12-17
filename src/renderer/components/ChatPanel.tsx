import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ChatMessage } from '../../core/types.js';
import { useI18n } from '../i18n/context.js';
import { ChatMarkdown } from './ChatMarkdown.js';
import { useCopyFeedback } from './clipboard.js';

export interface ChatPanelProps {
  messages: ChatMessage[];
  disabled?: boolean;
  height?: number;
  dataTour?: string;
  prefill?: { key: number; text: string } | null;
  onPrefillApplied?: (key: number) => void;
  onSendMessage: (text: string) => void | Promise<void>;
  onLinkClick?: (url: string, label: string) => void;
}

const MIN_COMPOSER_HEIGHT_PX = 34;
const MAX_COMPOSER_HEIGHT_PX = 120;

function ChatMessageBubble({
  msg,
  onLinkClick,
}: {
  msg: ChatMessage;
  onLinkClick?: (url: string, label: string) => void;
}) {
  const { t } = useI18n();
  const { copied, copy } = useCopyFeedback();

  return (
    <div className={`gb-chat-bubble gb-chat-bubble--${msg.sender}`}>
      <div className="gb-chat-bubble-header">
        <span className="gb-chat-sender">{t.chat.senders[msg.sender]}</span>
        <button
          type="button"
          className={`gb-chat-copy-btn${copied ? ' gb-chat-copy-btn--copied' : ''}`}
          aria-label={t.chat.copyMessageAriaLabel}
          onClick={() => void copy(msg.text)}
        >
          {copied ? t.chat.copiedButton : t.chat.copyButton}
        </button>
      </div>
      <ChatMarkdown text={msg.text} {...(onLinkClick ? { onLinkClick } : {})} />
    </div>
  );
}

export function ChatPanel({
  messages,
  disabled = false,
  height,
  dataTour,
  prefill,
  onPrefillApplied,
  onSendMessage,
  onLinkClick,
}: ChatPanelProps) {
  const { t } = useI18n();
  const [draft, setDraft] = useState('');
  const [focusSeq, setFocusSeq] = useState(0);
  const messagesRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const lastPrefillKeyRef = useRef<number | null>(null);
  const onPrefillAppliedRef = useRef(onPrefillApplied);
  onPrefillAppliedRef.current = onPrefillApplied;
  const lastMessageId = messages[messages.length - 1]?.id;

  useEffect(() => {
    const el = messagesRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [messages.length, lastMessageId]);

  useEffect(() => {
    if (!prefill) return;
    if (lastPrefillKeyRef.current === prefill.key) return;
    lastPrefillKeyRef.current = prefill.key;
    setDraft(prefill.text);
    setFocusSeq((seq) => seq + 1);
    onPrefillAppliedRef.current?.(prefill.key);
  }, [prefill]);

  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const nextHeight = Math.min(
      Math.max(el.scrollHeight, MIN_COMPOSER_HEIGHT_PX),
      MAX_COMPOSER_HEIGHT_PX,
    );
    el.style.height = `${nextHeight}px`;
  }, [draft]);

  useLayoutEffect(() => {
    if (focusSeq === 0 || disabled) return;
    const el = inputRef.current;
    if (!el) return;

    const end = el.value.length;
    el.focus();
    el.setSelectionRange(end, end);
    el.scrollTop = el.scrollHeight;
    el.scrollLeft = el.scrollWidth;
    if (typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'nearest' });
    }

    if (typeof requestAnimationFrame !== 'function') return;
    const rafId = requestAnimationFrame(() => {
      if (inputRef.current !== el || document.activeElement !== el) return;
      el.scrollTop = el.scrollHeight;
      el.scrollLeft = el.scrollWidth;
    });
    return () => cancelAnimationFrame(rafId);
  }, [focusSeq, disabled]);

  const submitDraft = () => {
    const trimmed = draft.trim();
    if (!trimmed || disabled) return;
    setDraft('');
    void onSendMessage(trimmed);
  };

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    submitDraft();
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submitDraft();
    }
  };

  return (
    <section
      className="gb-chat"
      aria-label={t.chat.sectionAriaLabel}
      data-tour={dataTour}
      style={height !== undefined ? { height: `${height}px` } : undefined}
    >
      <div className="gb-chat-header">{t.chat.header}</div>

      <div ref={messagesRef} className="gb-chat-messages" role="log" aria-live="polite">
        {messages.length === 0 ? (
          <div className="gb-chat-bubble gb-chat-bubble--system">
            {t.chat.emptyPrompt}
          </div>
        ) : (
          messages.map((msg) => (
            <ChatMessageBubble
              key={msg.id}
              msg={msg}
              {...(onLinkClick ? { onLinkClick } : {})}
            />
          ))
        )}
      </div>

      <form className="gb-chat-form" onSubmit={handleSubmit}>
        <textarea
          ref={inputRef}
          rows={1}
          aria-label={t.chat.inputAriaLabel}
          className="gb-chat-input"
          placeholder={disabled ? t.chat.placeholderEnded : t.chat.placeholderActive}
          value={draft}
          disabled={disabled}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={handleKeyDown}
        />
        <button
          type="submit"
          className="gb-btn gb-btn--primary"
          disabled={disabled || draft.trim().length === 0}
        >
          {t.chat.sendButton}
        </button>
      </form>
    </section>
  );
}

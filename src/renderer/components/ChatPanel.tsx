import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ChatMessage } from '../../core/types.js';
import { ChatMarkdown } from './ChatMarkdown.js';
import { useCopyFeedback } from './clipboard.js';

export interface ChatPanelProps {
  messages: ChatMessage[];
  disabled?: boolean;
  height?: number;
  prefill?: { key: number; text: string } | null;
  onPrefillApplied?: (key: number) => void;
  onSendMessage: (text: string) => void | Promise<void>;
  onLinkClick?: (url: string, label: string) => void;
}

const SENDER_LABELS: Record<ChatMessage['sender'], string> = {
  user: 'You',
  agent: 'Agent',
  system: 'System',
};

const MIN_COMPOSER_HEIGHT_PX = 34;
const MAX_COMPOSER_HEIGHT_PX = 120;

function ChatMessageBubble({
  msg,
  onLinkClick,
}: {
  msg: ChatMessage;
  onLinkClick?: (url: string, label: string) => void;
}) {
  const { copied, copy } = useCopyFeedback();

  return (
    <div className={`gb-chat-bubble gb-chat-bubble--${msg.sender}`}>
      <div className="gb-chat-bubble-header">
        <span className="gb-chat-sender">{SENDER_LABELS[msg.sender]}</span>
        <button
          type="button"
          className={`gb-chat-copy-btn${copied ? ' gb-chat-copy-btn--copied' : ''}`}
          aria-label="Copy message"
          onClick={() => void copy(msg.text)}
        >
          {copied ? 'Copied' : 'Copy'}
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
  prefill,
  onPrefillApplied,
  onSendMessage,
  onLinkClick,
}: ChatPanelProps) {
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
      aria-label="Agent chat"
      style={height !== undefined ? { height: `${height}px` } : undefined}
    >
      <div className="gb-chat-header">Agent Chat</div>

      <div ref={messagesRef} className="gb-chat-messages" role="log" aria-live="polite">
        {messages.length === 0 ? (
          <div className="gb-chat-bubble gb-chat-bubble--system">
            Ask a question about this step or request a plan edit.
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
          aria-label="Message agent"
          className="gb-chat-input"
          placeholder={disabled ? 'Walkthrough ended' : 'Ask the agent about this step…'}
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
          Send
        </button>
      </form>
    </section>
  );
}

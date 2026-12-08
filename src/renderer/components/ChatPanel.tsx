import { useEffect, useRef, useState } from 'react';
import type { ChatMessage } from '../../core/types.js';

export interface ChatPanelProps {
  messages: ChatMessage[];
  disabled?: boolean;
  height?: number;
  onSendMessage: (text: string) => void | Promise<void>;
}

const SENDER_LABELS: Record<ChatMessage['sender'], string> = {
  user: 'You',
  agent: 'Agent',
  system: 'System',
};

export function ChatPanel({ messages, disabled = false, height, onSendMessage }: ChatPanelProps) {
  const [draft, setDraft] = useState('');
  const messagesRef = useRef<HTMLDivElement | null>(null);
  const lastMessageId = messages[messages.length - 1]?.id;

  useEffect(() => {
    const el = messagesRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [messages.length, lastMessageId]);

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || disabled) return;
    setDraft('');
    void onSendMessage(trimmed);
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
            <div key={msg.id} className={`gb-chat-bubble gb-chat-bubble--${msg.sender}`}>
              <div className="gb-chat-sender">{SENDER_LABELS[msg.sender]}</div>
              <div>{msg.text}</div>
            </div>
          ))
        )}
      </div>

      <form className="gb-chat-form" onSubmit={handleSubmit}>
        <input
          type="text"
          aria-label="Message agent"
          className="gb-chat-input"
          placeholder={disabled ? 'Walkthrough ended' : 'Ask the agent about this step…'}
          value={draft}
          disabled={disabled}
          onChange={(e) => setDraft(e.target.value)}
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

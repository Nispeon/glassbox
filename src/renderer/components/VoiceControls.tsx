import type { VoiceControllerSnapshot } from '../../core/voice.js';
import { useI18n } from '../i18n/context.js';

export interface VoiceControlsProps {
  enabled: boolean;
  snapshot: VoiceControllerSnapshot;
  canNarrate: boolean;
  canAutoPlay: boolean;
  canTalk: boolean;
  onToggleAutoPlay: () => void;
  onSpeakOrStop: () => void;
  onTogglePushToTalk: () => void;
  onOpenSettings: () => void;
  onDismissError: () => void;
}

export function VoiceControls({
  enabled,
  snapshot,
  canNarrate,
  canAutoPlay,
  canTalk,
  onToggleAutoPlay,
  onSpeakOrStop,
  onTogglePushToTalk,
  onOpenSettings,
  onDismissError,
}: VoiceControlsProps) {
  const { t } = useI18n();

  if (!enabled) {
    return (
      <div
        className="gb-voice-cluster gb-voice-cluster--optin"
        data-testid="voice-controls"
      >
        <button
          type="button"
          className="gb-btn gb-btn--sm gb-voice-btn gb-voice-optin-btn"
          data-testid="voice-settings-btn"
          aria-label={t.voice.optInAriaLabel}
          title={t.voice.optInTitle}
          onClick={onOpenSettings}
        >
          <svg
            width="13"
            height="13"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M2.5 9.5V8a5.5 5.5 0 0 1 11 0v1.5" />
            <rect x="2" y="9" width="2.5" height="4.5" rx="1" />
            <rect x="11.5" y="9" width="2.5" height="4.5" rx="1" />
          </svg>
          <span>{t.voice.optInButton}</span>
        </button>
      </div>
    );
  }

  const isSpeaking = snapshot.state === 'speaking';
  const isListening = snapshot.state === 'listening';
  const isTranscribing = snapshot.state === 'transcribing';
  const isWaitingAgent = snapshot.state === 'waiting_agent';
  const isMuted = !isSpeaking && snapshot.muted;

  const talkLabel = isListening
    ? t.voice.listeningButton
    : isTranscribing
      ? t.voice.transcribingButton
      : isWaitingAgent
        ? t.voice.waitingAgentButton
        : t.voice.talkButton;

  return (
    <div
      className="gb-voice-cluster"
      role="group"
      aria-label={t.voice.controlsAriaLabel}
      data-testid="voice-controls"
    >
      <div className="gb-voice-controls">
        <button
          type="button"
          className={`gb-btn gb-btn--sm gb-voice-btn ${
            snapshot.autoPlayActive ? 'gb-voice-btn--active' : ''
          }`}
          data-testid="voice-autoplay-btn"
          aria-pressed={snapshot.autoPlayActive}
          title={
            snapshot.autoPlayActive ? t.voice.autoPlayPauseTitle : t.voice.autoPlayStartTitle
          }
          disabled={!canAutoPlay && !snapshot.autoPlayActive}
          onClick={onToggleAutoPlay}
        >
          {snapshot.autoPlayActive ? (
            <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
              <rect x="2" y="1.5" width="3" height="9" rx="0.7" />
              <rect x="7" y="1.5" width="3" height="9" rx="0.7" />
            </svg>
          ) : (
            <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
              <path d="M2.5 1.8a.6.6 0 0 1 .92-.5l6.8 4.2a.6.6 0 0 1 0 1l-6.8 4.2a.6.6 0 0 1-.92-.5V1.8z" />
            </svg>
          )}
          <span>
            {snapshot.autoPlayActive
              ? t.voice.autoPlayPauseButton
              : t.voice.autoPlayStartButton}
          </span>
        </button>

        <button
          type="button"
          className={`gb-btn gb-btn--sm gb-voice-btn ${
            isSpeaking ? 'gb-voice-btn--speaking' : isMuted ? 'gb-voice-btn--muted' : ''
          }`}
          data-testid="voice-speak-btn"
          aria-pressed={isSpeaking}
          title={
            isSpeaking
              ? t.voice.stopSpeakingTitle
              : isMuted
                ? t.voice.mutedBadgeTitle
                : t.voice.speakTitle
          }
          disabled={!isSpeaking && !canNarrate}
          onClick={onSpeakOrStop}
        >
          {isSpeaking ? (
            <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
              <rect x="2.2" y="2.2" width="7.6" height="7.6" rx="1.2" />
            </svg>
          ) : (
            <svg
              width="12"
              height="12"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M3 6.2H5.8L9.5 3v10L5.8 9.8H3z" fill="currentColor" stroke="none" />
              {isMuted ? (
                <path d="M11.5 5.5l3 5m0-5l-3 5" />
              ) : (
                <>
                  <path d="M11.5 5.5a3.5 3.5 0 0 1 0 5" />
                  <path d="M13.5 3.8a6 6 0 0 1 0 8.4" />
                </>
              )}
            </svg>
          )}
          <span>{isSpeaking ? t.voice.stopSpeakingButton : t.voice.speakButton}</span>
        </button>

        <button
          type="button"
          className={`gb-btn gb-btn--sm gb-voice-btn ${
            isListening
              ? 'gb-voice-btn--listening'
              : isTranscribing || isWaitingAgent
                ? 'gb-voice-btn--transcribing'
                : ''
          }`}
          data-testid="voice-ptt-btn"
          aria-pressed={isListening}
          title={isListening ? t.voice.stopListeningTitle : t.voice.talkTitle}
          disabled={(!isListening && !canTalk) || isTranscribing || isWaitingAgent}
          onClick={onTogglePushToTalk}
        >
          <svg
            width="12"
            height="12"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <rect x="5.5" y="1.5" width="5" height="8" rx="2.5" />
            <path d="M3.2 7.8a4.8 4.8 0 0 0 9.6 0" />
            <path d="M8 12.6v2.2M5.5 14.8h5" />
          </svg>
          <span>{talkLabel}</span>
        </button>

        <button
          type="button"
          className="gb-btn gb-btn--sm gb-voice-btn gb-voice-settings-btn"
          data-testid="voice-settings-btn"
          aria-label={t.voice.settingsButton}
          title={t.voice.settingsTitle}
          onClick={onOpenSettings}
        >
          <svg
            width="13"
            height="13"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M2.5 4h11M2.5 8h11M2.5 12h11" />
            <circle cx="5.5" cy="4" r="1.4" fill="currentColor" />
            <circle cx="10.5" cy="8" r="1.4" fill="currentColor" />
            <circle cx="6.5" cy="12" r="1.4" fill="currentColor" />
          </svg>
        </button>
      </div>

      {snapshot.error ? (
        <div className="gb-voice-error-pill" role="alert" data-testid="voice-error-pill">
          <span className="gb-voice-error-text" title={snapshot.error}>
            {snapshot.error}
          </span>
          <button
            type="button"
            className="gb-voice-error-action"
            onClick={onOpenSettings}
          >
            {t.voice.errorSettingsButton}
          </button>
          <button
            type="button"
            className="gb-voice-error-dismiss"
            aria-label={t.voice.dismissErrorAriaLabel}
            onClick={onDismissError}
          >
            ×
          </button>
        </div>
      ) : null}
    </div>
  );
}

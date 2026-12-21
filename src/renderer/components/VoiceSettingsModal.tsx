import { useEffect, useMemo, useState } from 'react';
import {
  VOICE_LOCALES,
  VOICE_PROVIDER_IDS,
  VOICE_RATE_MAX,
  VOICE_RATE_MIN,
  type VoiceCloudVendor,
  type VoiceLocale,
  type VoiceOption,
  type VoiceProviderId,
  type VoiceRuntimeStatus,
  type VoiceUpdateConfigInput,
} from '../../core/voice.js';
import { useI18n } from '../i18n/context.js';

export interface VoiceSettingsModalProps {
  open: boolean;
  status: VoiceRuntimeStatus | null;
  browserVoices: VoiceOption[];
  activeLocale: VoiceLocale;
  isTestingVoice: boolean;
  onUpdateConfig: (patch: VoiceUpdateConfigInput) => Promise<void> | void;
  onInstallLocalVoice: (locale: VoiceLocale) => Promise<void> | void;
  onUninstallLocalVoices?: () => Promise<void> | void;
  onTestVoice: () => void;
  onClose: () => void;
}

export function VoiceSettingsModal({
  open,
  status,
  browserVoices,
  activeLocale,
  isTestingVoice,
  onUpdateConfig,
  onInstallLocalVoice,
  onUninstallLocalVoices,
  onTestVoice,
  onClose,
}: VoiceSettingsModalProps) {
  const { t } = useI18n();
  const [localEndpointDraft, setLocalEndpointDraft] = useState('');
  const [localTtsModelDraft, setLocalTtsModelDraft] = useState('');
  const [localSttModelDraft, setLocalSttModelDraft] = useState('');
  const [openAiKeyDraft, setOpenAiKeyDraft] = useState('');
  const [elevenLabsKeyDraft, setElevenLabsKeyDraft] = useState('');
  const [installingLocale, setInstallingLocale] = useState<VoiceLocale | null>(null);
  const [uninstallingLocal, setUninstallingLocal] = useState(false);
  const [savingPatch, setSavingPatch] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const isDesktop = status?.isDesktop ?? false;
  const config = status?.config;
  const enabled = config?.enabled ?? false;
  const selectedProvider: VoiceProviderId = config?.provider ?? 'web-speech';
  const rate = config?.rate ?? 1;
  const readRepliesAloud = config?.readRepliesAloud ?? true;
  const muted = config?.muted ?? false;
  const cloudVendor: VoiceCloudVendor = config?.cloudVendor ?? 'openai';

  useEffect(() => {
    if (!open) return;
    setLocalEndpointDraft(config?.localEndpointUrl ?? '');
    setLocalTtsModelDraft(config?.localTtsModel ?? '');
    setLocalSttModelDraft(config?.localSttModel ?? '');
    setOpenAiKeyDraft('');
    setElevenLabsKeyDraft('');
    setFormError(null);
  }, [open, config?.localEndpointUrl, config?.localTtsModel, config?.localSttModel]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, onClose]);

  const voiceOptions = useMemo(() => {
    const serverVoices = (status?.voices ?? []).filter(
      (voice) => voice.provider === selectedProvider && voice.locale === activeLocale,
    );
    if (selectedProvider !== 'web-speech') {
      return serverVoices;
    }

    const merged: VoiceOption[] = [...serverVoices];
    const seenIds = new Set(merged.map((v) => v.id));
    for (const browserVoice of browserVoices) {
      if (browserVoice.locale !== activeLocale || seenIds.has(browserVoice.id)) continue;
      seenIds.add(browserVoice.id);
      merged.push(browserVoice);
    }
    return merged;
  }, [status?.voices, selectedProvider, activeLocale, browserVoices]);

  if (!open) {
    return null;
  }

  const runUpdate = async (patch: VoiceUpdateConfigInput): Promise<boolean> => {
    setFormError(null);
    setSavingPatch(true);
    try {
      await onUpdateConfig(patch);
      return true;
    } catch (err) {
      setFormError(err instanceof Error ? err.message : String(err));
      return false;
    } finally {
      setSavingPatch(false);
    }
  };

  const handleInstallLocale = async (locale: VoiceLocale) => {
    setFormError(null);
    setInstallingLocale(locale);
    try {
      await onInstallLocalVoice(locale);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : String(err));
    } finally {
      setInstallingLocale(null);
    }
  };

  const handleUninstallLocal = async () => {
    if (!onUninstallLocalVoices) return;
    setFormError(null);
    setUninstallingLocal(true);
    try {
      await onUninstallLocalVoices();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : String(err));
    } finally {
      setUninstallingLocal(false);
    }
  };

  const localHealth = status?.providers['local-neural'];
  const installedLocalesSet = new Set(localHealth?.installedLocales ?? []);
  const currentVoiceId = config?.voiceByLocale[activeLocale] ?? '';

  return (
    <div
      className="gb-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={t.voice.settingsDialogAriaLabel}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="gb-voice-modal">
        <div className="gb-link-preview-header">
          <div className="gb-voice-modal-title-group">
            <h2 className="gb-voice-modal-title">{t.voice.settingsTitleHeading}</h2>
            <span className="gb-voice-modal-locale-pill">{activeLocale.toUpperCase()}</span>
          </div>
          <button
            type="button"
            className="gb-link-preview-close"
            aria-label={t.voice.closeSettingsAriaLabel}
            onClick={onClose}
          >
            ×
          </button>
        </div>

        <div className="gb-voice-modal-body">
          {formError ? (
            <div className="gb-voice-modal-error" role="alert">
              {formError}
            </div>
          ) : null}

          <section className="gb-voice-section gb-voice-master-panel">
            <label className="gb-voice-master-toggle">
              <input
                type="checkbox"
                data-testid="voice-master-toggle"
                checked={enabled}
                disabled={savingPatch}
                onChange={(e) => void runUpdate({ enabled: e.target.checked })}
              />
              <div className="gb-voice-master-copy">
                <span className="gb-voice-master-title">{t.voice.masterToggleLabel}</span>
                <span className="gb-voice-master-subtitle">{t.voice.masterToggleSubtitle}</span>
              </div>
            </label>
          </section>

          <section className="gb-voice-section">
            <div className="gb-voice-section-label">{t.voice.providerSectionLabel}</div>
            <div className="gb-voice-provider-grid" role="radiogroup" aria-label={t.voice.providerSectionLabel}>
              {VOICE_PROVIDER_IDS.map((providerId) => {
                const isSelected = selectedProvider === providerId;
                const providerHealth = status?.providers[providerId];
                const desktopOnlyDisabled = !isDesktop && providerId !== 'web-speech';
                const badgeText = desktopOnlyDisabled
                  ? t.voice.statusDesktopOnly
                  : providerHealth?.available
                    ? t.voice.statusReady
                    : t.voice.statusSetupRequired;
                const badgeVariant = desktopOnlyDisabled
                  ? 'desktop-only'
                  : providerHealth?.available
                    ? 'ready'
                    : 'setup';
                const copy = t.voice.providers[providerId];

                return (
                  <button
                    key={providerId}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    disabled={desktopOnlyDisabled || savingPatch}
                    className={`gb-voice-provider-card ${
                      isSelected ? 'gb-voice-provider-card--selected' : ''
                    }`}
                    onClick={() => void runUpdate({ provider: providerId })}
                  >
                    <div className="gb-voice-provider-top">
                      <span className="gb-voice-provider-name">{copy.title}</span>
                      <span className={`gb-voice-badge gb-voice-badge--${badgeVariant}`}>
                        {badgeText}
                      </span>
                    </div>
                    <p className="gb-voice-provider-desc">{copy.description}</p>
                    {!providerHealth?.available && providerHealth?.reason ? (
                      <p className="gb-voice-provider-reason">{providerHealth.reason}</p>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </section>

          {selectedProvider === 'local-neural' && isDesktop ? (
            <section className="gb-voice-section gb-voice-card-panel">
              <div className="gb-voice-section-label">{t.voice.localSectionHeading}</div>

              <div className="gb-voice-status-rows">
                <div className="gb-voice-status-row">
                  <span>{t.voice.piperStatusLabel}</span>
                  <span
                    className={`gb-voice-badge ${
                      localHealth?.hasPiperBinary ? 'gb-voice-badge--ready' : 'gb-voice-badge--setup'
                    }`}
                  >
                    {localHealth?.hasPiperBinary
                      ? t.voice.statusInstalled
                      : t.voice.statusNotInstalled}
                  </span>
                </div>
                <div className="gb-voice-status-row">
                  <span>{t.voice.whisperStatusLabel}</span>
                  <span
                    className={`gb-voice-badge ${
                      localHealth?.hasWhisperBinary ? 'gb-voice-badge--ready' : 'gb-voice-badge--setup'
                    }`}
                  >
                    {localHealth?.hasWhisperBinary
                      ? t.voice.statusInstalled
                      : t.voice.statusNotInstalled}
                  </span>
                </div>
              </div>

              <div className="gb-voice-field">
                <span className="gb-voice-field-label">{t.voice.piperVoicesLabel}</span>
                <div className="gb-voice-install-grid">
                  {VOICE_LOCALES.map((loc) => {
                    const installed = installedLocalesSet.has(loc);
                    const isInstalling = installingLocale === loc;
                    return (
                      <div key={loc} className="gb-voice-install-item">
                        <div className="gb-voice-install-meta">
                          <strong>{loc.toUpperCase()}</strong>
                          <span
                            className={`gb-voice-badge ${
                              installed ? 'gb-voice-badge--ready' : 'gb-voice-badge--setup'
                            }`}
                          >
                            {installed ? t.voice.statusInstalled : t.voice.statusNotInstalled}
                          </span>
                        </div>
                        <button
                          type="button"
                          className="gb-btn gb-btn--sm"
                          disabled={installingLocale !== null}
                          onClick={() => void handleInstallLocale(loc)}
                        >
                          {isInstalling
                            ? t.voice.installingVoiceButton(loc)
                            : t.voice.installVoiceButton(loc)}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="gb-voice-field">
                <label className="gb-voice-field-label" htmlFor="gb-voice-local-endpoint">
                  {t.voice.localEndpointLabel}
                </label>
                <input
                  id="gb-voice-local-endpoint"
                  type="url"
                  className="gb-voice-input"
                  placeholder={t.voice.localEndpointPlaceholder}
                  value={localEndpointDraft}
                  onChange={(e) => setLocalEndpointDraft(e.target.value)}
                />
              </div>

              <div className="gb-voice-two-col">
                <div className="gb-voice-field">
                  <label className="gb-voice-field-label" htmlFor="gb-voice-local-tts-model">
                    {t.voice.localTtsModelLabel}
                  </label>
                  <input
                    id="gb-voice-local-tts-model"
                    type="text"
                    className="gb-voice-input"
                    placeholder={t.voice.localTtsModelPlaceholder}
                    value={localTtsModelDraft}
                    onChange={(e) => setLocalTtsModelDraft(e.target.value)}
                  />
                </div>
                <div className="gb-voice-field">
                  <label className="gb-voice-field-label" htmlFor="gb-voice-local-stt-model">
                    {t.voice.localSttModelLabel}
                  </label>
                  <input
                    id="gb-voice-local-stt-model"
                    type="text"
                    className="gb-voice-input"
                    placeholder={t.voice.localSttModelPlaceholder}
                    value={localSttModelDraft}
                    onChange={(e) => setLocalSttModelDraft(e.target.value)}
                  />
                </div>
              </div>

              <div className="gb-voice-inline-actions">
                <button
                  type="button"
                  className="gb-btn gb-btn--sm"
                  disabled={savingPatch}
                  onClick={() =>
                    void runUpdate({
                      localEndpointUrl: localEndpointDraft,
                      localTtsModel: localTtsModelDraft,
                      localSttModel: localSttModelDraft,
                    })
                  }
                >
                  {t.voice.saveLocalEndpointButton}
                </button>
              </div>

              {localHealth?.hasCachedLocalFiles ? (
                <div className="gb-voice-uninstall-box" data-testid="voice-local-uninstall-box">
                  <span className="gb-voice-note">{t.voice.uninstallLocalDescription}</span>
                  <button
                    type="button"
                    className="gb-btn gb-btn--sm gb-btn--danger"
                    data-testid="voice-uninstall-local-btn"
                    disabled={uninstallingLocal || installingLocale !== null || savingPatch}
                    onClick={() => void handleUninstallLocal()}
                  >
                    {uninstallingLocal
                      ? t.voice.uninstallingLocalButton
                      : t.voice.uninstallLocalButton}
                  </button>
                </div>
              ) : null}
            </section>
          ) : null}

          {selectedProvider === 'cloud-byok' && isDesktop ? (
            <section className="gb-voice-section gb-voice-card-panel">
              <div className="gb-voice-section-label">{t.voice.cloudSectionHeading}</div>

              <div className="gb-voice-field">
                <label className="gb-voice-field-label" htmlFor="gb-voice-cloud-vendor">
                  {t.voice.cloudVendorLabel}
                </label>
                <select
                  id="gb-voice-cloud-vendor"
                  className="gb-voice-select"
                  value={cloudVendor}
                  disabled={savingPatch}
                  onChange={(e) =>
                    void runUpdate({ cloudVendor: e.target.value as VoiceCloudVendor })
                  }
                >
                  <option value="openai">{t.voice.openAiVendorLabel}</option>
                  <option value="elevenlabs">{t.voice.elevenLabsVendorLabel}</option>
                </select>
              </div>

              <div className="gb-voice-field">
                <div className="gb-voice-key-header">
                  <label className="gb-voice-field-label" htmlFor="gb-voice-openai-key">
                    {t.voice.openAiKeyLabel}
                  </label>
                  {config?.hasOpenAiKey ? (
                    <span className="gb-voice-badge gb-voice-badge--ready">
                      {t.voice.keySavedBadge}
                    </span>
                  ) : null}
                </div>
                <div className="gb-voice-key-row">
                  <input
                    id="gb-voice-openai-key"
                    type="password"
                    autoComplete="off"
                    className="gb-voice-input"
                    placeholder={t.voice.apiKeyPlaceholder}
                    value={openAiKeyDraft}
                    onChange={(e) => setOpenAiKeyDraft(e.target.value)}
                  />
                  <button
                    type="button"
                    className="gb-btn gb-btn--sm"
                    disabled={savingPatch || openAiKeyDraft.trim().length === 0}
                    onClick={() =>
                      void runUpdate({ openAiApiKey: openAiKeyDraft.trim() }).then((ok) => {
                        if (ok) setOpenAiKeyDraft('');
                      })
                    }
                  >
                    {t.voice.saveKeyButton}
                  </button>
                  {config?.hasOpenAiKey ? (
                    <button
                      type="button"
                      className="gb-btn gb-btn--sm gb-btn--danger"
                      disabled={savingPatch}
                      onClick={() => void runUpdate({ openAiApiKey: null })}
                    >
                      {t.voice.clearKeyButton}
                    </button>
                  ) : null}
                </div>
              </div>

              <div className="gb-voice-field">
                <div className="gb-voice-key-header">
                  <label className="gb-voice-field-label" htmlFor="gb-voice-elevenlabs-key">
                    {t.voice.elevenLabsKeyLabel}
                  </label>
                  {config?.hasElevenLabsKey ? (
                    <span className="gb-voice-badge gb-voice-badge--ready">
                      {t.voice.keySavedBadge}
                    </span>
                  ) : null}
                </div>
                <div className="gb-voice-key-row">
                  <input
                    id="gb-voice-elevenlabs-key"
                    type="password"
                    autoComplete="off"
                    className="gb-voice-input"
                    placeholder={t.voice.apiKeyPlaceholder}
                    value={elevenLabsKeyDraft}
                    onChange={(e) => setElevenLabsKeyDraft(e.target.value)}
                  />
                  <button
                    type="button"
                    className="gb-btn gb-btn--sm"
                    disabled={savingPatch || elevenLabsKeyDraft.trim().length === 0}
                    onClick={() =>
                      void runUpdate({ elevenLabsApiKey: elevenLabsKeyDraft.trim() }).then((ok) => {
                        if (ok) setElevenLabsKeyDraft('');
                      })
                    }
                  >
                    {t.voice.saveKeyButton}
                  </button>
                  {config?.hasElevenLabsKey ? (
                    <button
                      type="button"
                      className="gb-btn gb-btn--sm gb-btn--danger"
                      disabled={savingPatch}
                      onClick={() => void runUpdate({ elevenLabsApiKey: null })}
                    >
                      {t.voice.clearKeyButton}
                    </button>
                  ) : null}
                </div>
              </div>

              <p className="gb-voice-note">{t.voice.keysStorageNote}</p>
            </section>
          ) : null}

          <section className="gb-voice-section">
            <div className="gb-voice-field">
              <label className="gb-voice-field-label" htmlFor="gb-voice-select">
                {t.voice.voiceSelectLabel}
              </label>
              <select
                id="gb-voice-select"
                className="gb-voice-select"
                value={currentVoiceId}
                disabled={savingPatch}
                onChange={(e) =>
                  void runUpdate({
                    voiceByLocale: { [activeLocale]: e.target.value },
                  })
                }
              >
                <option value="">{t.voice.voiceAutoOption}</option>
                {voiceOptions.map((voice) => (
                  <option key={voice.id} value={voice.id}>
                    {voice.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="gb-voice-field">
              <div className="gb-voice-rate-header">
                <label className="gb-voice-field-label" htmlFor="gb-voice-rate-slider">
                  {t.voice.rateLabel}
                </label>
                <span className="gb-voice-rate-badge">{rate.toFixed(1)}x</span>
              </div>
              <input
                id="gb-voice-rate-slider"
                type="range"
                className="gb-voice-slider"
                min={VOICE_RATE_MIN}
                max={VOICE_RATE_MAX}
                step={0.1}
                value={rate}
                onChange={(e) => void runUpdate({ rate: Number(e.target.value) })}
              />
            </div>

            <label className="gb-voice-checkbox-row">
              <input
                type="checkbox"
                checked={readRepliesAloud}
                onChange={(e) => void runUpdate({ readRepliesAloud: e.target.checked })}
              />
              <span>{t.voice.readRepliesAloudLabel}</span>
            </label>

            <label className="gb-voice-checkbox-row">
              <input
                type="checkbox"
                checked={muted}
                onChange={(e) => void runUpdate({ muted: e.target.checked })}
              />
              <span>{t.voice.muteOutputLabel}</span>
            </label>
          </section>
        </div>

        <div className="gb-link-preview-actions">
          <button
            type="button"
            className="gb-btn gb-btn--primary"
            disabled={!enabled || isTestingVoice}
            title={!enabled ? t.voice.enableToTestHint : undefined}
            onClick={onTestVoice}
          >
            {isTestingVoice ? t.voice.testingVoiceButton : t.voice.testVoiceButton}
          </button>
          {!enabled ? (
            <span className="gb-voice-note">{t.voice.enableToTestHint}</span>
          ) : null}
          <div className="gb-link-preview-actions-spacer" />
          <button type="button" className="gb-btn" onClick={onClose}>
            {t.voice.closeButton}
          </button>
        </div>
      </div>
    </div>
  );
}

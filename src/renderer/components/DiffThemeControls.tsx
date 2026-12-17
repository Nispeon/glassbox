import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n/context.js';
import {
  SYNTAX_COLOR_FIELDS,
  SYNTAX_THEME_PRESETS,
  getPresetById,
  normalizeHexColor,
  type DiffSyntaxThemePreference,
  type SyntaxColorPalette,
  type SyntaxPaletteKey,
  type SyntaxThemePresetId,
} from '../syntax/themes.js';

export interface DiffThemeControlsProps {
  preference: DiffSyntaxThemePreference;
  palette: SyntaxColorPalette;
  onSelectPreset: (presetId: SyntaxThemePresetId) => void;
  onChangeColor: (key: SyntaxPaletteKey, hex: string) => void;
  onResetPreset: () => void;
}

export function DiffThemeControls({
  preference,
  palette,
  onSelectPreset,
  onChangeColor,
  onResetPreset,
}: DiffThemeControlsProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [draftHexes, setDraftHexes] = useState<Partial<Record<SyntaxPaletteKey, string>>>({});
  const containerRef = useRef<HTMLDivElement | null>(null);

  const activePreset = getPresetById(preference.presetId);
  const activeOverrides = preference.overrides[preference.presetId];
  const hasActiveOverrides = Boolean(activeOverrides && Object.keys(activeOverrides).length > 0);

  // Clear local hex drafts when preset or resolved palette changes externally (reset/switch)
  useEffect(() => {
    setDraftHexes({});
  }, [preference.presetId, palette]);

  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setOpen(false);
      }
    };

    const handleMouseDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    document.addEventListener('mousedown', handleMouseDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      document.removeEventListener('mousedown', handleMouseDown);
    };
  }, [open]);

  const handleHexChange = (key: SyntaxPaletteKey, rawValue: string) => {
    setDraftHexes((prev) => ({ ...prev, [key]: rawValue }));
    const trimmed = rawValue.trim();
    if (/^#?[0-9a-fA-F]{6}$/.test(trimmed)) {
      const normalized = normalizeHexColor(trimmed);
      if (normalized) {
        onChangeColor(key, normalized);
      }
    }
  };

  const handleHexBlur = (key: SyntaxPaletteKey) => {
    const draft = draftHexes[key];
    if (draft === undefined) return;
    const normalized = normalizeHexColor(draft);
    if (normalized) {
      onChangeColor(key, normalized);
    }
    setDraftHexes((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  return (
    <div className="gb-syntax-controls" ref={containerRef}>
      <select
        aria-label={t.diffTheme.syntaxThemeAriaLabel}
        className="gb-syntax-theme-select"
        value={preference.presetId}
        onChange={(e) => onSelectPreset(e.target.value as SyntaxThemePresetId)}
      >
        {SYNTAX_THEME_PRESETS.map((preset) => {
          const entryOverrides = preference.overrides[preset.id];
          const isCustomized = Boolean(entryOverrides && Object.keys(entryOverrides).length > 0);
          return (
            <option key={preset.id} value={preset.id}>
              {preset.name}
              {isCustomized ? ' *' : ''}
            </option>
          );
        })}
      </select>

      <button
        type="button"
        className={`gb-btn gb-btn--sm gb-syntax-colors-btn ${
          open ? 'gb-syntax-colors-btn--open' : ''
        }`}
        aria-label={t.diffTheme.customizeColorsAriaLabel}
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
      >
        <span className="gb-syntax-btn-swatches" aria-hidden="true">
          <span style={{ background: palette.keyword }} />
          <span style={{ background: palette.function }} />
          <span style={{ background: palette.string }} />
        </span>
        <span>{t.diffTheme.colorsButton}</span>
        {hasActiveOverrides ? (
          <span className="gb-syntax-custom-indicator">{t.diffTheme.customBadge}</span>
        ) : null}
      </button>

      {open ? (
        <div
          className="gb-syntax-popover"
          role="dialog"
          aria-label={t.diffTheme.dialogAriaLabel}
        >
          <div className="gb-syntax-popover-header">
            <div className="gb-syntax-popover-title-wrap">
              <span className="gb-syntax-popover-title">{activePreset.name}</span>
              {hasActiveOverrides ? (
                <span className="gb-syntax-custom-indicator">{t.diffTheme.customBadge}</span>
              ) : null}
            </div>
            <span className="gb-syntax-popover-subtitle">{t.diffTheme.popoverSubtitle}</span>
          </div>

          <div className="gb-syntax-color-grid">
            {SYNTAX_COLOR_FIELDS.map((field) => {
              const currentHex = palette[field.key];
              const hexValue = draftHexes[field.key] ?? currentHex;
              return (
                <label key={field.key} className="gb-syntax-color-row">
                  <span className="gb-syntax-color-label">{field.label}</span>
                  <span className="gb-syntax-color-inputs">
                    <input
                      type="color"
                      className="gb-syntax-color-picker"
                      aria-label={t.diffTheme.colorInputAriaLabel(field.label)}
                      value={currentHex}
                      onChange={(e) => onChangeColor(field.key, e.target.value.toLowerCase())}
                    />
                    <input
                      type="text"
                      className="gb-syntax-hex-input"
                      aria-label={t.diffTheme.hexInputAriaLabel(field.label)}
                      value={hexValue}
                      maxLength={7}
                      spellCheck={false}
                      onChange={(e) => handleHexChange(field.key, e.target.value)}
                      onBlur={() => handleHexBlur(field.key)}
                    />
                  </span>
                </label>
              );
            })}
          </div>

          <div className="gb-syntax-popover-footer">
            <button
              type="button"
              className="gb-btn gb-btn--sm"
              disabled={!hasActiveOverrides}
              onClick={onResetPreset}
            >
              {t.diffTheme.resetPresetButton}
            </button>
            <button
              type="button"
              className="gb-btn gb-btn--sm gb-btn--primary"
              onClick={() => setOpen(false)}
            >
              {t.diffTheme.closeButton}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

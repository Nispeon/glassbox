import type { CSSProperties } from 'react';

export interface SyntaxColorPalette {
  plain: string;
  keyword: string;
  function: string;
  class: string;
  string: string;
  number: string;
  comment: string;
  property: string;
  tag: string;
  operator: string;
  diffAddTint: string;
  diffDelTint: string;
}

export type SyntaxPaletteKey = keyof SyntaxColorPalette;

export type SyntaxThemePresetId =
  | 'ocean-blue'
  | 'github-dark'
  | 'one-dark'
  | 'tokyo-night'
  | 'dracula'
  | 'catppuccin-mocha'
  | 'nord'
  | 'monokai';

export interface SyntaxThemePreset {
  id: SyntaxThemePresetId;
  name: string;
  palette: SyntaxColorPalette;
}

export interface DiffSyntaxThemePreference {
  presetId: SyntaxThemePresetId;
  overrides: Partial<Record<SyntaxThemePresetId, Partial<SyntaxColorPalette>>>;
}

export interface SyntaxColorFieldMeta {
  key: SyntaxPaletteKey;
  label: string;
  cssVar: string;
}

export const DIFF_SYNTAX_THEME_STORAGE_KEY = 'glassbox_diff_syntax_theme';
export const DEFAULT_SYNTAX_THEME_ID: SyntaxThemePresetId = 'ocean-blue';

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export const SYNTAX_THEME_PRESETS: readonly SyntaxThemePreset[] = [
  {
    id: 'ocean-blue',
    name: 'Ocean Blue',
    palette: {
      plain: '#e2edf7',
      keyword: '#38bdf8',
      function: '#60a5fa',
      class: '#fcd34d',
      string: '#6ee7b7',
      number: '#fb923c',
      comment: '#6b88a6',
      property: '#7dd3fc',
      tag: '#2dd4bf',
      operator: '#94a3b8',
      diffAddTint: '#22c55e',
      diffDelTint: '#ef4444',
    },
  },
  {
    id: 'github-dark',
    name: 'GitHub Dark',
    palette: {
      plain: '#e6edf3',
      keyword: '#ff7b72',
      function: '#d2a8ff',
      class: '#ffa657',
      string: '#a5d6ff',
      number: '#79c0ff',
      comment: '#8b949e',
      property: '#79c0ff',
      tag: '#7ee787',
      operator: '#ff7b72',
      diffAddTint: '#2ea043',
      diffDelTint: '#f85149',
    },
  },
  {
    id: 'one-dark',
    name: 'One Dark Pro',
    palette: {
      plain: '#abb2bf',
      keyword: '#c678dd',
      function: '#61afef',
      class: '#e5c07b',
      string: '#98c379',
      number: '#d19a66',
      comment: '#7f848e',
      property: '#e06c75',
      tag: '#e06c75',
      operator: '#56b6c2',
      diffAddTint: '#22c55e',
      diffDelTint: '#ef4444',
    },
  },
  {
    id: 'tokyo-night',
    name: 'Tokyo Night',
    palette: {
      plain: '#c0caf5',
      keyword: '#bb9af7',
      function: '#7aa2f7',
      class: '#e0af68',
      string: '#9ece6a',
      number: '#ff9e64',
      comment: '#6b75a3',
      property: '#73daca',
      tag: '#f7768e',
      operator: '#89ddff',
      diffAddTint: '#22c55e',
      diffDelTint: '#f7768e',
    },
  },
  {
    id: 'dracula',
    name: 'Dracula',
    palette: {
      plain: '#f8f8f2',
      keyword: '#ff79c6',
      function: '#50fa7b',
      class: '#8be9fd',
      string: '#f1fa8c',
      number: '#bd93f9',
      comment: '#7888b8',
      property: '#8be9fd',
      tag: '#ff79c6',
      operator: '#ff79c6',
      diffAddTint: '#50fa7b',
      diffDelTint: '#ff5555',
    },
  },
  {
    id: 'catppuccin-mocha',
    name: 'Catppuccin Mocha',
    palette: {
      plain: '#cdd6f4',
      keyword: '#cba6f7',
      function: '#89b4fa',
      class: '#f9e2af',
      string: '#a6e3a1',
      number: '#fab387',
      comment: '#7f849c',
      property: '#89dceb',
      tag: '#f38ba8',
      operator: '#94e2d5',
      diffAddTint: '#a6e3a1',
      diffDelTint: '#f38ba8',
    },
  },
  {
    id: 'nord',
    name: 'Nord',
    palette: {
      plain: '#eceff4',
      keyword: '#81a1c1',
      function: '#88c0d0',
      class: '#ebcb8b',
      string: '#a3be8c',
      number: '#b48ead',
      comment: '#73829e',
      property: '#8fbcbb',
      tag: '#81a1c1',
      operator: '#81a1c1',
      diffAddTint: '#a3be8c',
      diffDelTint: '#bf616a',
    },
  },
  {
    id: 'monokai',
    name: 'Monokai',
    palette: {
      plain: '#f8f8f2',
      keyword: '#f92672',
      function: '#a6e22e',
      class: '#66d9ef',
      string: '#e6db74',
      number: '#ae81ff',
      comment: '#8c8875',
      property: '#fd971f',
      tag: '#f92672',
      operator: '#f92672',
      diffAddTint: '#a6e22e',
      diffDelTint: '#f92672',
    },
  },
];

export const SYNTAX_COLOR_FIELDS: readonly SyntaxColorFieldMeta[] = [
  { key: 'keyword', label: 'Keywords', cssVar: '--gb-syn-keyword' },
  { key: 'function', label: 'Functions', cssVar: '--gb-syn-function' },
  { key: 'class', label: 'Classes & Types', cssVar: '--gb-syn-class' },
  { key: 'string', label: 'Strings', cssVar: '--gb-syn-string' },
  { key: 'number', label: 'Numbers', cssVar: '--gb-syn-number' },
  { key: 'comment', label: 'Comments', cssVar: '--gb-syn-comment' },
  { key: 'property', label: 'Properties', cssVar: '--gb-syn-property' },
  { key: 'tag', label: 'Tags', cssVar: '--gb-syn-tag' },
  { key: 'operator', label: 'Operators', cssVar: '--gb-syn-operator' },
  { key: 'plain', label: 'Default text', cssVar: '--gb-syn-plain' },
  { key: 'diffAddTint', label: 'Added line bg', cssVar: '--gb-diff-add-bg' },
  { key: 'diffDelTint', label: 'Deleted line bg', cssVar: '--gb-diff-del-bg' },
];

const PRESET_MAP = new Map<SyntaxThemePresetId, SyntaxThemePreset>(
  SYNTAX_THEME_PRESETS.map((preset) => [preset.id, preset]),
);

const PALETTE_KEYS = new Set<SyntaxPaletteKey>(SYNTAX_COLOR_FIELDS.map((field) => field.key));

export function isValidHexColor(value: unknown): value is string {
  return typeof value === 'string' && HEX_COLOR_RE.test(value.trim());
}

export function normalizeHexColor(value: string): string | null {
  const trimmed = value.trim();
  const withHash = trimmed.startsWith('#') ? trimmed : `#${trimmed}`;
  if (HEX_COLOR_RE.test(withHash)) {
    return withHash.toLowerCase();
  }
  if (/^#[0-9a-fA-F]{3}$/.test(withHash)) {
    const r = withHash[1]!;
    const g = withHash[2]!;
    const b = withHash[3]!;
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return null;
}

export function hexToRgba(hex: string, alpha: number): string {
  const normalized = normalizeHexColor(hex);
  if (!normalized) {
    return `rgba(148, 163, 184, ${alpha})`;
  }
  const r = Number.parseInt(normalized.slice(1, 3), 16);
  const g = Number.parseInt(normalized.slice(3, 5), 16);
  const b = Number.parseInt(normalized.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function getPresetById(presetId: string): SyntaxThemePreset {
  return PRESET_MAP.get(presetId as SyntaxThemePresetId) ?? SYNTAX_THEME_PRESETS[0]!;
}

export function createDefaultSyntaxThemePreference(): DiffSyntaxThemePreference {
  return {
    presetId: DEFAULT_SYNTAX_THEME_ID,
    overrides: {},
  };
}

function sanitizePaletteOverride(raw: unknown): Partial<SyntaxColorPalette> {
  if (!raw || typeof raw !== 'object') return {};
  const result: Partial<SyntaxColorPalette> = {};
  for (const [key, val] of Object.entries(raw)) {
    if (PALETTE_KEYS.has(key as SyntaxPaletteKey) && isValidHexColor(val)) {
      result[key as SyntaxPaletteKey] = val.trim().toLowerCase();
    }
  }
  return result;
}

/**
 * Loads the persisted syntax theme preset and per-preset overrides from localStorage.
 */
export function loadDiffSyntaxThemePreference(): DiffSyntaxThemePreference {
  const fallback = createDefaultSyntaxThemePreference();
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return fallback;
    }
    const raw = window.localStorage.getItem(DIFF_SYNTAX_THEME_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return fallback;

    const record = parsed as Record<string, unknown>;
    const rawPreset = typeof record.presetId === 'string' ? record.presetId : DEFAULT_SYNTAX_THEME_ID;
    const presetId = PRESET_MAP.has(rawPreset as SyntaxThemePresetId)
      ? (rawPreset as SyntaxThemePresetId)
      : DEFAULT_SYNTAX_THEME_ID;

    const overrides: Partial<Record<SyntaxThemePresetId, Partial<SyntaxColorPalette>>> = {};
    if (record.overrides && typeof record.overrides === 'object') {
      for (const [id, entry] of Object.entries(record.overrides as Record<string, unknown>)) {
        if (PRESET_MAP.has(id as SyntaxThemePresetId)) {
          const sanitized = sanitizePaletteOverride(entry);
          if (Object.keys(sanitized).length > 0) {
            overrides[id as SyntaxThemePresetId] = sanitized;
          }
        }
      }
    }

    return { presetId, overrides };
  } catch {
    return fallback;
  }
}

/**
 * Persists the syntax theme preset and per-preset color overrides to localStorage.
 */
export function saveDiffSyntaxThemePreference(pref: DiffSyntaxThemePreference): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return;
    }
    window.localStorage.setItem(DIFF_SYNTAX_THEME_STORAGE_KEY, JSON.stringify(pref));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

/**
 * Resolves a full palette by merging any user overrides onto the named preset.
 */
export function resolvePalette(
  presetId: SyntaxThemePresetId,
  overrides?: Partial<SyntaxColorPalette>,
): SyntaxColorPalette {
  const preset = getPresetById(presetId);
  if (!overrides) return { ...preset.palette };

  const clean = sanitizePaletteOverride(overrides);
  return {
    ...preset.palette,
    ...clean,
  };
}

/**
 * Converts a resolved syntax color palette into inline CSS custom properties.
 */
export function paletteToCssVars(palette: SyntaxColorPalette): CSSProperties {
  return {
    '--gb-syn-plain': palette.plain,
    '--gb-syn-keyword': palette.keyword,
    '--gb-syn-function': palette.function,
    '--gb-syn-class': palette.class,
    '--gb-syn-string': palette.string,
    '--gb-syn-number': palette.number,
    '--gb-syn-comment': palette.comment,
    '--gb-syn-property': palette.property,
    '--gb-syn-tag': palette.tag,
    '--gb-syn-operator': palette.operator,
    '--gb-diff-add-tint': palette.diffAddTint,
    '--gb-diff-del-tint': palette.diffDelTint,
    '--gb-diff-add-bg': hexToRgba(palette.diffAddTint, 0.16),
    '--gb-diff-del-bg': hexToRgba(palette.diffDelTint, 0.16),
  } as CSSProperties;
}

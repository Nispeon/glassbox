import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { en } from './locales/en.js';
import { es } from './locales/es.js';
import { fr } from './locales/fr.js';
import type { Locale, TranslationCatalog } from './types.js';

export const LOCALE_STORAGE_KEY = 'glassbox_locale';

const CATALOGS: Record<Locale, TranslationCatalog> = {
  en,
  fr,
  es,
};

export interface I18nContextValue {
  locale: Locale;
  setLocale: (next: Locale) => void;
  t: TranslationCatalog;
}

const I18nContext = createContext<I18nContextValue | null>(null);

const FALLBACK_I18N: I18nContextValue = {
  locale: 'en',
  setLocale: () => undefined,
  t: en,
};

export function isSupportedLocale(value: unknown): value is Locale {
  return value === 'en' || value === 'fr' || value === 'es';
}

export function detectInitialLocale(): Locale {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const stored = window.localStorage.getItem(LOCALE_STORAGE_KEY);
      if (isSupportedLocale(stored)) {
        return stored;
      }
    }
  } catch {
    // Ignore restricted storage errors.
  }

  try {
    if (typeof navigator !== 'undefined' && typeof navigator.language === 'string') {
      const lang = navigator.language.toLowerCase();
      if (lang.startsWith('fr')) return 'fr';
      if (lang.startsWith('es')) return 'es';
    }
  } catch {
    // Ignore navigator errors.
  }

  return 'en';
}

export interface I18nProviderProps {
  children: ReactNode;
  initialLocale?: Locale;
}

function I18nRootProvider({ children, initialLocale }: I18nProviderProps) {
  const [locale, setLocaleState] = useState<Locale>(() => initialLocale ?? detectInitialLocale());

  const setLocale = useCallback((nextLocale: Locale) => {
    setLocaleState(nextLocale);
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(LOCALE_STORAGE_KEY, nextLocale);
      }
    } catch {
      // Ignore restricted storage errors.
    }
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.lang = nextLocale;
    }
  }, []);

  useEffect(() => {
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.lang = locale;
    }
  }, [locale]);

  const value = useMemo<I18nContextValue>(
    () => ({
      locale,
      setLocale,
      t: CATALOGS[locale],
    }),
    [locale, setLocale],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

/**
 * Provides the active locale, setter, and typed translation catalog.
 * Automatically passes through when nested inside an existing I18nProvider so
 * WebDemoApp and App seamlessly share a single locale state.
 */
export function I18nProvider({ children, initialLocale }: I18nProviderProps) {
  const existing = useContext(I18nContext);
  if (existing !== null) {
    return <>{children}</>;
  }
  return <I18nRootProvider initialLocale={initialLocale}>{children}</I18nRootProvider>;
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext) ?? FALLBACK_I18N;
}

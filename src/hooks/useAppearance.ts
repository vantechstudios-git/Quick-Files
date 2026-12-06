import { useEffect, useState, useCallback } from 'react';
import type { AppearanceSettings, ColorBlurMode } from '../types/files';

const STORAGE_KEY = 'quick-files-appearance-v1';

export const DEFAULT_APPEARANCE: AppearanceSettings = {
  theme: 'dark',
  fillMode: 'gradient',
  solidColor: '#9333ea',
  gradientStart: '#9333ea',
  gradientEnd: '#18181b',
  gradientAngle: 135,
  brightness: 0.92,
  colorBlurMode: 'full',
  enableBgBlur: true,
  enableAccentColors: true,
  windowSkin: 'default',
  fontSize: 'normal',
  compactMode: false,
  showStatusBar: true,
  showTopAccentLine: true,
  showImageThumbnails: true,
};

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '');
  const norm =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const num = parseInt(norm, 16);
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

function applyBrightness(hex: string, factor: number): string {
  const { r, g, b } = hexToRgb(hex);
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v * factor)));
  const toHex = (v: number) => v.toString(16).padStart(2, '0');
  return `#${toHex(clamp(r))}${toHex(clamp(g))}${toHex(clamp(b))}`;
}

export function useAppearance() {
  const [settings, setSettings] = useState<AppearanceSettings>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        return { ...DEFAULT_APPEARANCE, ...JSON.parse(saved) };
      }
    } catch {
      // ignore storage errors
    }
    return DEFAULT_APPEARANCE;
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // ignore
    }

    const root = document.documentElement;
    if (settings.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }

    root.setAttribute('data-color-mode', settings.colorBlurMode);
    root.setAttribute('data-bg-blur', String(settings.enableBgBlur));
    root.setAttribute('data-skin', settings.windowSkin);
    root.setAttribute('data-font-size', settings.fontSize);
    root.setAttribute('data-compact', String(settings.compactMode));

    const startColor = applyBrightness(
      settings.fillMode === 'solid' ? settings.solidColor : settings.gradientStart,
      settings.brightness
    );
    const endColor = applyBrightness(
      settings.fillMode === 'solid' ? settings.solidColor : settings.gradientEnd,
      settings.brightness
    );

    const effectiveAccent = settings.enableAccentColors
      ? startColor
      : settings.theme === 'dark'
      ? '#6e727c'
      : '#64748b';

    const effectiveEnd = settings.enableAccentColors
      ? endColor
      : settings.theme === 'dark'
      ? '#2b2d33'
      : '#cbd5e1';

    const { r, g, b } = hexToRgb(effectiveAccent);

    root.style.setProperty('--qf-blur-start', startColor);
    root.style.setProperty('--qf-blur-end', endColor);
    root.style.setProperty(
      '--qf-blur-gradient',
      `linear-gradient(${settings.gradientAngle}deg, ${startColor}, ${endColor})`
    );

    root.style.setProperty('--qf-accent-start', effectiveAccent);
    root.style.setProperty('--qf-accent-end', effectiveEnd);
    root.style.setProperty('--qf-accent-angle', `${settings.gradientAngle}deg`);
    root.style.setProperty('--qf-accent-primary', effectiveAccent);
    root.style.setProperty('--qf-accent-soft', `rgba(${r}, ${g}, ${b}, ${settings.theme === 'dark' ? 0.16 : 0.12})`);
    root.style.setProperty('--qf-accent-ring', `rgba(${r}, ${g}, ${b}, 0.42)`);
    root.style.setProperty(
      '--qf-accent-gradient',
      `linear-gradient(${settings.gradientAngle}deg, ${effectiveAccent}, ${effectiveEnd})`
    );
  }, [settings]);

  const updateSettings = useCallback((patch: Partial<AppearanceSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const setColorBlurMode = useCallback((mode: ColorBlurMode) => {
    const map: Record<ColorBlurMode, { enableBgBlur: boolean; enableAccentColors: boolean }> = {
      full: { enableBgBlur: true, enableAccentColors: true },
      'accent-only': { enableBgBlur: false, enableAccentColors: true },
      'blur-only': { enableBgBlur: true, enableAccentColors: false },
      none: { enableBgBlur: false, enableAccentColors: false },
    };
    setSettings((prev) => ({
      ...prev,
      colorBlurMode: mode,
      ...map[mode],
    }));
  }, []);

  const toggleBgBlur = useCallback((enableBgBlur: boolean) => {
    setSettings((prev) => {
      const colorBlurMode: ColorBlurMode =
        enableBgBlur && prev.enableAccentColors
          ? 'full'
          : !enableBgBlur && prev.enableAccentColors
          ? 'accent-only'
          : enableBgBlur && !prev.enableAccentColors
          ? 'blur-only'
          : 'none';
      return { ...prev, enableBgBlur, colorBlurMode };
    });
  }, []);

  const toggleAccentColors = useCallback((enableAccentColors: boolean) => {
    setSettings((prev) => {
      const colorBlurMode: ColorBlurMode =
        prev.enableBgBlur && enableAccentColors
          ? 'full'
          : !prev.enableBgBlur && enableAccentColors
          ? 'accent-only'
          : prev.enableBgBlur && !enableAccentColors
          ? 'blur-only'
          : 'none';
      return { ...prev, enableAccentColors, colorBlurMode };
    });
  }, []);

  const resetAppearance = useCallback(() => {
    setSettings(DEFAULT_APPEARANCE);
  }, []);

  return {
    settings,
    updateSettings,
    setColorBlurMode,
    toggleBgBlur,
    toggleAccentColors,
    resetAppearance,
  };
}

import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Monitor,
  Moon,
  Palette,
  RotateCcw,
  Sun,
} from 'lucide-react';
import type {
  AppearanceSettings,
  ColorBlurMode,
  FontSizeScale,
  WindowSkin,
} from '../types/files';

interface AppearanceStudioProps {
  open: boolean;
  onClose: () => void;
  settings: AppearanceSettings;
  onUpdate: (patch: Partial<AppearanceSettings>) => void;
  onSelectColorBlurMode: (mode: ColorBlurMode) => void;
  onToggleBgBlur: (val: boolean) => void;
  onToggleAccentColors: (val: boolean) => void;
  onReset: () => void;
}

const COLOR_PRESETS = [
  { name: 'QF Lila-Schwarz', start: '#9333ea', end: '#18181b', solid: '#9333ea' },
  { name: 'Win11 Kobalt', start: '#3b82f6', end: '#1e1b4b', solid: '#3b82f6' },
  { name: 'Smaragd-Graphit', start: '#10b981', end: '#142622', solid: '#10b981' },
  { name: 'Vulkan-Amber', start: '#f59e0b', end: '#2c1712', solid: '#f59e0b' },
  { name: 'Rubin-Noir', start: '#e11d48', end: '#1f1218', solid: '#e11d48' },
  { name: 'Stahl-Mono', start: '#71717a', end: '#18181b', solid: '#71717a' },
];

function hsvToHex(h: number, s: number, v: number): string {
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    return v - v * s * Math.max(Math.min(k, 4 - k, 1), 0);
  };
  const toHex = (x: number) => Math.round(x * 255).toString(16).padStart(2, '0');
  return `#${toHex(f(5))}${toHex(f(3))}${toHex(f(1))}`;
}

function hexToHsv(hex: string): { h: number; s: number; v: number } {
  const clean = hex.replace('#', '');
  if (clean.length < 6) return { h: 271, s: 0.78, v: 0.92 };
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d !== 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h = Math.round(h * 60);
    if (h < 0) h += 360;
  }
  const s = max === 0 ? 0 : d / max;
  return { h, s, v: max };
}

export const AppearanceStudio: React.FC<AppearanceStudioProps> = ({
  open,
  onClose,
  settings,
  onUpdate,
  onSelectColorBlurMode,
  onToggleBgBlur,
  onToggleAccentColors,
  onReset,
}) => {
  const popoverRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [activeStop, setActiveStop] = useState<'start' | 'end'>('start');
  const [draggingWheel, setDraggingWheel] = useState(false);

  const activeHex =
    settings.fillMode === 'solid'
      ? settings.solidColor
      : activeStop === 'start'
      ? settings.gradientStart
      : settings.gradientEnd;

  const [hexInput, setHexInput] = useState(activeHex);

  useEffect(() => {
    setHexInput(activeHex);
  }, [activeHex]);

  // Close on outside click or Escape
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        const trigger = (e.target as HTMLElement)?.closest('[data-studio-trigger="true"]');
        if (!trigger) onClose();
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  // Draw HSV Color Wheel on Canvas
  useEffect(() => {
    if (!open) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const size = canvas.width;
    const cx = size / 2;
    const cy = size / 2;
    const radius = cx - 2;
    const img = ctx.createImageData(size, size);

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx = x - cx;
        const dy = y - cy;
        const dist = Math.sqrt(dx * dx + dy * dy);
        const idx = (y * size + x) * 4;
        if (dist <= radius) {
          let angle = (Math.atan2(dy, dx) * 180) / Math.PI;
          if (angle < 0) angle += 360;
          const sat = dist / radius;
          const val = settings.brightness;
          const f = (n: number) => {
            const k = (n + angle / 60) % 6;
            return val - val * sat * Math.max(Math.min(k, 4 - k, 1), 0);
          };
          img.data[idx] = Math.round(f(5) * 255);
          img.data[idx + 1] = Math.round(f(3) * 255);
          img.data[idx + 2] = Math.round(f(1) * 255);
          img.data[idx + 3] = dist > radius - 1.2 ? Math.round((radius - dist) * 200) : 255;
        } else {
          img.data[idx + 3] = 0;
        }
      }
    }
    ctx.putImageData(img, 0, 0);
  }, [open, settings.brightness]);

  if (!open) return null;

  const setTargetColor = (hex: string) => {
    if (settings.fillMode === 'solid') {
      onUpdate({ solidColor: hex });
    } else if (activeStop === 'start') {
      onUpdate({ gradientStart: hex });
    } else {
      onUpdate({ gradientEnd: hex });
    }
  };

  const handleWheelPointer = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const cx = rect.width / 2;
    const cy = rect.height / 2;
    const radius = cx - 2;
    const dx = clientX - rect.left - cx;
    const dy = clientY - rect.top - cy;
    const dist = Math.min(Math.sqrt(dx * dx + dy * dy), radius);
    let angle = (Math.atan2(dy, dx) * 180) / Math.PI;
    if (angle < 0) angle += 360;
    const sat = dist / radius;
    const hex = hsvToHex(angle, sat, 1);
    setTargetColor(hex);
  };

  const hsv = hexToHsv(activeHex);
  const wheelRad = 70;
  const knobX = 72 + Math.cos((hsv.h * Math.PI) / 180) * hsv.s * (wheelRad - 2);
  const knobY = 72 + Math.sin((hsv.h * Math.PI) / 180) * hsv.s * (wheelRad - 2);

  return (
    <div
      ref={popoverRef}
      className="fixed top-[136px] left-3 z-50 w-[610px] max-w-[calc(100vw-24px)] rounded-xl p-4 app-no-drag"
      style={{
        background: 'var(--qf-bg-elevated)',
        border: '1px solid var(--qf-border-strong)',
        boxShadow: 'var(--qf-shadow-popover)',
      }}
    >
      <div className="flex items-center justify-between pb-3 mb-3 border-b" style={{ borderColor: 'var(--qf-border)' }}>
        <div className="flex items-center gap-2">
          <Palette className="w-4 h-4" style={{ color: 'var(--qf-accent-primary)' }} />
          <span className="font-display font-semibold text-sm">Erscheinungsbild & Studio</span>
        </div>
        <button
          onClick={onReset}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors hover:bg-black/10 dark:hover:bg-white/10"
          style={{ color: 'var(--qf-text-secondary)' }}
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Standard wiederherstellen</span>
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Linke Spalte: Farb-Studio */}
        <div className="space-y-3 pr-0 md:pr-3 md:border-r" style={{ borderColor: 'var(--qf-border)' }}>
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold" style={{ color: 'var(--qf-text-secondary)' }}>
              Farb-Studio
            </span>
            <div
              className="inline-flex p-0.5 rounded-lg"
              style={{ background: 'var(--qf-bg-toolbar)', border: '1px solid var(--qf-border)' }}
            >
              <button
                onClick={() => onUpdate({ fillMode: 'solid' })}
                className="px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors"
                style={{
                  background: settings.fillMode === 'solid' ? 'var(--qf-bg-elevated)' : 'transparent',
                  color: settings.fillMode === 'solid' ? 'var(--qf-text-primary)' : 'var(--qf-text-muted)',
                  boxShadow: settings.fillMode === 'solid' ? 'var(--qf-shadow-surface)' : 'none',
                }}
              >
                Einzelfarbe
              </button>
              <button
                onClick={() => onUpdate({ fillMode: 'gradient' })}
                className="px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors"
                style={{
                  background: settings.fillMode === 'gradient' ? 'var(--qf-bg-elevated)' : 'transparent',
                  color: settings.fillMode === 'gradient' ? 'var(--qf-text-primary)' : 'var(--qf-text-muted)',
                  boxShadow: settings.fillMode === 'gradient' ? 'var(--qf-shadow-surface)' : 'none',
                }}
              >
                Farbverlauf
              </button>
            </div>
          </div>

          {/* Gradient Start / End + Tauschen */}
          {settings.fillMode === 'gradient' && (
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => setActiveStop('start')}
                className="flex-1 flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs font-medium transition-all"
                style={{
                  background: activeStop === 'start' ? 'var(--qf-bg-active)' : 'var(--qf-bg-toolbar)',
                  border:
                    activeStop === 'start'
                      ? '1px solid var(--qf-accent-primary)'
                      : '1px solid var(--qf-border)',
                }}
              >
                <span
                  className="w-3.5 h-3.5 rounded-full shrink-0 border border-white/20"
                  style={{ background: settings.gradientStart }}
                />
                <span>Start</span>
              </button>
              <button
                onClick={() =>
                  onUpdate({
                    gradientStart: settings.gradientEnd,
                    gradientEnd: settings.gradientStart,
                  })
                }
                title="Farben tauschen"
                className="p-1.5 rounded-lg transition-colors hover:bg-black/10 dark:hover:bg-white/10"
                style={{ background: 'var(--qf-bg-toolbar)', border: '1px solid var(--qf-border)' }}
              >
                <ArrowLeftRight className="w-3.5 h-3.5" />
              </button>
              <button
                onClick={() => setActiveStop('end')}
                className="flex-1 flex items-center gap-2 px-2 py-1.5 rounded-lg text-xs font-medium transition-all"
                style={{
                  background: activeStop === 'end' ? 'var(--qf-bg-active)' : 'var(--qf-bg-toolbar)',
                  border:
                    activeStop === 'end'
                      ? '1px solid var(--qf-accent-primary)'
                      : '1px solid var(--qf-border)',
                }}
              >
                <span
                  className="w-3.5 h-3.5 rounded-full shrink-0 border border-white/20"
                  style={{ background: settings.gradientEnd }}
                />
                <span>Ende</span>
              </button>
            </div>
          )}

          {/* HSV Canvas Wheel + Preview */}
          <div className="flex items-center gap-3">
            <div className="relative w-[144px] h-[144px] shrink-0">
              <canvas
                ref={canvasRef}
                width={144}
                height={144}
                className="rounded-full cursor-crosshair block"
                onMouseDown={(e) => {
                  setDraggingWheel(true);
                  handleWheelPointer(e.clientX, e.clientY);
                }}
                onMouseMove={(e) => {
                  if (draggingWheel) handleWheelPointer(e.clientX, e.clientY);
                }}
                onMouseUp={() => setDraggingWheel(false)}
                onMouseLeave={() => setDraggingWheel(false)}
              />
              <div
                className="pointer-events-none absolute w-3.5 h-3.5 rounded-full border-2 border-white shadow-md -translate-x-1/2 -translate-y-1/2"
                style={{ left: knobX, top: knobY, background: activeHex }}
              />
            </div>

            <div className="flex-1 space-y-2.5 min-w-0">
              <div>
                <div className="flex justify-between text-[11px] mb-1" style={{ color: 'var(--qf-text-muted)' }}>
                  <span>Helligkeit</span>
                  <span className="tabular-nums">{Math.round(settings.brightness * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={25}
                  max={100}
                  value={Math.round(settings.brightness * 100)}
                  onChange={(e) => onUpdate({ brightness: Number(e.target.value) / 100 })}
                  className="w-full accent-purple-500 cursor-pointer h-1.5"
                />
              </div>

              {settings.fillMode === 'gradient' && (
                <div>
                  <div className="flex justify-between text-[11px] mb-1" style={{ color: 'var(--qf-text-muted)' }}>
                    <span>Winkel</span>
                    <span className="tabular-nums">{settings.gradientAngle}°</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={360}
                    value={settings.gradientAngle}
                    onChange={(e) => onUpdate({ gradientAngle: Number(e.target.value) })}
                    className="w-full accent-purple-500 cursor-pointer h-1.5"
                  />
                </div>
              )}

              <div>
                <label className="block text-[11px] mb-1" style={{ color: 'var(--qf-text-muted)' }}>
                  Hex-Wert
                </label>
                <div className="flex items-center gap-1.5">
                  <span
                    className="w-6 h-6 rounded-md shrink-0 border border-white/15"
                    style={{ background: 'var(--qf-accent-gradient)' }}
                  />
                  <input
                    type="text"
                    value={hexInput}
                    onChange={(e) => {
                      const val = e.target.value;
                      setHexInput(val);
                      if (/^#[0-9a-fA-F]{6}$/.test(val)) {
                        setTargetColor(val);
                      }
                    }}
                    className="w-full px-2 py-1 rounded-md text-xs font-mono-tabular uppercase outline-none"
                    style={{
                      background: 'var(--qf-bg-toolbar)',
                      border: '1px solid var(--qf-border)',
                      color: 'var(--qf-text-primary)',
                    }}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Presets */}
          <div>
            <div className="text-[11px] mb-1.5" style={{ color: 'var(--qf-text-muted)' }}>
              Schnellauswahl
            </div>
            <div className="grid grid-cols-6 gap-1.5">
              {COLOR_PRESETS.map((p) => (
                <button
                  key={p.name}
                  title={p.name}
                  onClick={() =>
                    onUpdate({
                      solidColor: p.solid,
                      gradientStart: p.start,
                      gradientEnd: p.end,
                    })
                  }
                  className="h-7 rounded-md border border-white/15 transition-transform hover:scale-105"
                  style={{
                    background: `linear-gradient(135deg, ${p.start}, ${p.end})`,
                  }}
                />
              ))}
            </div>
          </div>
        </div>

        {/* Rechte Spalte: Modi, Skins & Toggles */}
        <div className="space-y-3">
          {/* Hell / Dunkel */}
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold" style={{ color: 'var(--qf-text-secondary)' }}>
              Darstellung
            </span>
            <div
              className="inline-flex p-0.5 rounded-lg"
              style={{ background: 'var(--qf-bg-toolbar)', border: '1px solid var(--qf-border)' }}
            >
              <button
                onClick={() => onUpdate({ theme: 'light' })}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors"
                style={{
                  background: settings.theme === 'light' ? 'var(--qf-bg-elevated)' : 'transparent',
                  color: settings.theme === 'light' ? 'var(--qf-text-primary)' : 'var(--qf-text-muted)',
                  boxShadow: settings.theme === 'light' ? 'var(--qf-shadow-surface)' : 'none',
                }}
              >
                <Sun className="w-3 h-3" />
                <span>Hell</span>
              </button>
              <button
                onClick={() => onUpdate({ theme: 'dark' })}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors"
                style={{
                  background: settings.theme === 'dark' ? 'var(--qf-bg-elevated)' : 'transparent',
                  color: settings.theme === 'dark' ? 'var(--qf-text-primary)' : 'var(--qf-text-muted)',
                  boxShadow: settings.theme === 'dark' ? 'var(--qf-shadow-surface)' : 'none',
                }}
              >
                <Moon className="w-3 h-3" />
                <span>Dunkel</span>
              </button>
            </div>
          </div>

          {/* 4 Farb- & Blur-Modi */}
          <div>
            <div className="text-[11px] font-semibold mb-1.5" style={{ color: 'var(--qf-text-secondary)' }}>
              Farb- & Blur-Modus
            </div>
            <div className="grid grid-cols-2 gap-1.5 mb-2">
              {(
                [
                  { id: 'full', label: 'Voll (Standard)' },
                  { id: 'accent-only', label: 'Nur Farbakzente' },
                  { id: 'blur-only', label: 'Nur Blur' },
                  { id: 'none', label: 'Keine Farben' },
                ] as { id: ColorBlurMode; label: string }[]
              ).map((m) => {
                const active = settings.colorBlurMode === m.id;
                return (
                  <button
                    key={m.id}
                    onClick={() => onSelectColorBlurMode(m.id)}
                    className="px-2.5 py-1.5 rounded-lg text-[11px] font-medium text-left transition-all whitespace-nowrap truncate"
                    style={{
                      background: active ? 'var(--qf-accent-soft)' : 'var(--qf-bg-toolbar)',
                      border: active
                        ? '1px solid var(--qf-accent-primary)'
                        : '1px solid var(--qf-border)',
                      color: active ? 'var(--qf-text-primary)' : 'var(--qf-text-secondary)',
                    }}
                  >
                    {m.label}
                  </button>
                );
              })}
            </div>
            <div className="grid grid-cols-2 gap-2 text-[11px]">
              <label className="flex items-center justify-between gap-2 px-2 py-1 rounded-md cursor-pointer" style={{ background: 'var(--qf-bg-toolbar)' }}>
                <span className="truncate">Verlauf & Blur</span>
                <input
                  type="checkbox"
                  checked={settings.enableBgBlur}
                  onChange={(e) => onToggleBgBlur(e.target.checked)}
                  className="accent-purple-500"
                />
              </label>
              <label className="flex items-center justify-between gap-2 px-2 py-1 rounded-md cursor-pointer" style={{ background: 'var(--qf-bg-toolbar)' }}>
                <span className="truncate">Akzentfarben</span>
                <input
                  type="checkbox"
                  checked={settings.enableAccentColors}
                  onChange={(e) => onToggleAccentColors(e.target.checked)}
                  className="accent-purple-500"
                />
              </label>
            </div>
          </div>

          {/* Fenster-Skin */}
          <div>
            <div className="flex items-center gap-1.5 text-[11px] font-semibold mb-1.5" style={{ color: 'var(--qf-text-secondary)' }}>
              <Monitor className="w-3 h-3" />
              <span>Fenster-Skin</span>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'default', label: 'Quick Default' },
                  { id: 'macos', label: 'macOS' },
                  { id: 'linux', label: 'Linux' },
                ] as { id: WindowSkin; label: string }[]
              ).map((s) => {
                const active = settings.windowSkin === s.id;
                return (
                  <button
                    key={s.id}
                    onClick={() => onUpdate({ windowSkin: s.id })}
                    className="px-2 py-1.5 rounded-lg text-[11px] font-medium transition-all whitespace-nowrap"
                    style={{
                      background: active ? 'var(--qf-accent-soft)' : 'var(--qf-bg-toolbar)',
                      border: active
                        ? '1px solid var(--qf-accent-primary)'
                        : '1px solid var(--qf-border)',
                    }}
                  >
                    {s.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Schriftgröße & weitere Toggles */}
          <div className="space-y-1.5 pt-1 border-t" style={{ borderColor: 'var(--qf-border)' }}>
            <div className="flex items-center justify-between text-[11px]">
              <span style={{ color: 'var(--qf-text-secondary)' }}>Schriftgröße</span>
              <div
                className="inline-flex p-0.5 rounded-md"
                style={{ background: 'var(--qf-bg-toolbar)' }}
              >
                {(
                  [
                    { id: 'small', label: 'Klein' },
                    { id: 'normal', label: 'Normal' },
                    { id: 'large', label: 'Groß' },
                  ] as { id: FontSizeScale; label: string }[]
                ).map((f) => (
                  <button
                    key={f.id}
                    onClick={() => onUpdate({ fontSize: f.id })}
                    className="px-2 py-0.5 rounded text-[11px] font-medium"
                    style={{
                      background: settings.fontSize === f.id ? 'var(--qf-bg-elevated)' : 'transparent',
                      color: settings.fontSize === f.id ? 'var(--qf-text-primary)' : 'var(--qf-text-muted)',
                    }}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-1 text-[11px]">
              <label className="flex items-center justify-between px-2 py-1 rounded-md cursor-pointer hover:bg-black/5 dark:hover:bg-white/5">
                <span>Kompakt-Modus</span>
                <input
                  type="checkbox"
                  checked={settings.compactMode}
                  onChange={(e) => onUpdate({ compactMode: e.target.checked })}
                  className="accent-purple-500"
                />
              </label>
              <label className="flex items-center justify-between px-2 py-1 rounded-md cursor-pointer hover:bg-black/5 dark:hover:bg-white/5">
                <span>Statusleiste unten</span>
                <input
                  type="checkbox"
                  checked={settings.showStatusBar}
                  onChange={(e) => onUpdate({ showStatusBar: e.target.checked })}
                  className="accent-purple-500"
                />
              </label>
              <label className="flex items-center justify-between px-2 py-1 rounded-md cursor-pointer hover:bg-black/5 dark:hover:bg-white/5">
                <span>Akzentlinie oben</span>
                <input
                  type="checkbox"
                  checked={settings.showTopAccentLine}
                  onChange={(e) => onUpdate({ showTopAccentLine: e.target.checked })}
                  className="accent-purple-500"
                />
              </label>
              <label className="flex items-center justify-between px-2 py-1 rounded-md cursor-pointer hover:bg-black/5 dark:hover:bg-white/5">
                <span>Bildvorschau als Icon</span>
                <input
                  type="checkbox"
                  checked={settings.showImageThumbnails}
                  onChange={(e) => onUpdate({ showImageThumbnails: e.target.checked })}
                  className="accent-purple-500"
                />
              </label>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

import React from 'react';
import {
  Copy,
  Minus,
  PanelLeft,
  PanelRight,
  Search,
  Square,
  X,
} from 'lucide-react';
import type { AppearanceSettings } from '../types/files';
import { QfLogo } from './QfLogo';

interface TitleBarProps {
  sidebarOpen: boolean;
  detailsOpen: boolean;
  isMaximized: boolean;
  settings: AppearanceSettings;
  onToggleSidebar: () => void;
  onToggleDetails: () => void;
  onOpenGlobalSearch: () => void;
  onMinimize: () => void;
  onMaximizeToggle: () => void;
  onClose: () => void;
}

export const TitleBar: React.FC<TitleBarProps> = ({
  sidebarOpen,
  detailsOpen,
  isMaximized,
  settings,
  onToggleSidebar,
  onToggleDetails,
  onOpenGlobalSearch,
  onMinimize,
  onMaximizeToggle,
  onClose,
}) => {
  const isMac = settings.windowSkin === 'macos';
  const isLinux = settings.windowSkin === 'linux';

  const MacControls = (
    <div className="flex items-center gap-2 mr-3 app-no-drag shrink-0">
      <button
        onClick={onClose}
        title="Schließen"
        className="w-3 h-3 rounded-full bg-[#ff5f57] hover:brightness-90 transition-all flex items-center justify-center group"
      >
        <X className="w-2 h-2 text-black/70 opacity-0 group-hover:opacity-100" />
      </button>
      <button
        onClick={onMinimize}
        title="Minimieren"
        className="w-3 h-3 rounded-full bg-[#febc2e] hover:brightness-90 transition-all flex items-center justify-center group"
      >
        <Minus className="w-2 h-2 text-black/70 opacity-0 group-hover:opacity-100" />
      </button>
      <button
        onClick={onMaximizeToggle}
        title={isMaximized ? 'Wiederherstellen' : 'Maximieren'}
        className="w-3 h-3 rounded-full bg-[#28c840] hover:brightness-90 transition-all flex items-center justify-center group"
      >
        <Square className="w-1.5 h-1.5 text-black/70 opacity-0 group-hover:opacity-100" />
      </button>
    </div>
  );

  return (
    <header
      className="relative flex items-center justify-between h-11 px-3 shrink-0 select-none app-drag-region"
      style={{
        background: 'var(--qf-bg-titlebar)',
        borderBottom: '1px solid var(--qf-border)',
      }}
      onDoubleClick={(e) => {
        if ((e.target as HTMLElement).closest('.app-no-drag')) return;
        onMaximizeToggle();
      }}
    >
      {settings.showTopAccentLine && (
        <div
          className="absolute top-0 left-0 right-0 h-[2px] pointer-events-none"
          style={{
            background: settings.enableAccentColors
              ? 'var(--qf-accent-gradient)'
              : 'var(--qf-border-strong)',
          }}
        />
      )}

      {/* Left Zone: Sidebar Toggle + Emblem + App Name */}
      <div className="flex items-center gap-2 min-w-0">
        {isMac && MacControls}

        <button
          onClick={onToggleSidebar}
          title={sidebarOpen ? 'Seitenleiste einklappen' : 'Seitenleiste ausklappen'}
          className="app-no-drag p-1.5 rounded-md transition-colors hover:bg-black/10 dark:hover:bg-white/10 shrink-0"
          style={{ color: 'var(--qf-text-secondary)' }}
        >
          <PanelLeft className="w-4 h-4" />
        </button>

        <div className="flex items-center gap-2 shrink-0">
          <QfLogo size={22} useDynamicAccent={settings.enableAccentColors} />
          <span className="font-display font-bold text-[13px] tracking-tight whitespace-nowrap">
            Quick Files
          </span>
        </div>
      </div>

      {/* Center Draggable Space */}
      <div className="flex-1 h-full app-drag-region" />

      {/* Right Zone: Global Search + Details Toggle + Window Controls */}
      <div className="flex items-center gap-1.5 app-no-drag shrink-0">
        <button
          onClick={onOpenGlobalSearch}
          title="Globale Suche (Strg+Umschalt+F)"
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors hover:bg-black/10 dark:hover:bg-white/10 whitespace-nowrap"
          style={{ color: 'var(--qf-text-secondary)' }}
        >
          <Search className="w-3.5 h-3.5" style={{ color: 'var(--qf-accent-primary)' }} />
          <span className="hidden sm:inline">Global Suche</span>
        </button>

        <button
          onClick={onToggleDetails}
          title="Detailansicht ein-/ausblenden"
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap"
          style={{
            background: detailsOpen ? 'var(--qf-accent-soft)' : 'transparent',
            color: detailsOpen ? 'var(--qf-text-primary)' : 'var(--qf-text-secondary)',
          }}
        >
          <PanelRight className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Details</span>
        </button>

        {!isMac && (
          <div className="flex items-center ml-2 pl-2 border-l" style={{ borderColor: 'var(--qf-border)' }}>
            {isLinux ? (
              <div className="flex items-center gap-1.5">
                <button
                  onClick={onMinimize}
                  title="Minimieren"
                  className="w-6 h-6 rounded-full flex items-center justify-center transition-colors hover:bg-black/15 dark:hover:bg-white/15"
                  style={{ background: 'var(--qf-bg-toolbar)' }}
                >
                  <Minus className="w-3 h-3" />
                </button>
                <button
                  onClick={onMaximizeToggle}
                  title={isMaximized ? 'Wiederherstellen' : 'Maximieren'}
                  className="w-6 h-6 rounded-full flex items-center justify-center transition-colors hover:bg-black/15 dark:hover:bg-white/15"
                  style={{ background: 'var(--qf-bg-toolbar)' }}
                >
                  {isMaximized ? <Copy className="w-2.5 h-2.5" /> : <Square className="w-2.5 h-2.5" />}
                </button>
                <button
                  onClick={onClose}
                  title="Schließen"
                  className="w-6 h-6 rounded-full flex items-center justify-center transition-colors hover:bg-red-500 hover:text-white"
                  style={{ background: 'var(--qf-bg-toolbar)' }}
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ) : (
              <div className="flex items-center -mr-1">
                <button
                  onClick={onMinimize}
                  title="Minimieren"
                  className="w-10 h-9 flex items-center justify-center transition-colors hover:bg-black/10 dark:hover:bg-white/10"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={onMaximizeToggle}
                  title={isMaximized ? 'Wiederherstellen' : 'Maximieren'}
                  className="w-10 h-9 flex items-center justify-center transition-colors hover:bg-black/10 dark:hover:bg-white/10"
                >
                  {isMaximized ? <Copy className="w-3 h-3" /> : <Square className="w-3 h-3" />}
                </button>
                <button
                  onClick={onClose}
                  title="Schließen"
                  className="w-10 h-9 flex items-center justify-center transition-colors hover:bg-[#e81123] hover:text-white rounded-tr-md"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </header>
  );
};

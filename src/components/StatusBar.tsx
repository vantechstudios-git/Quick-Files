import React, { useState } from 'react';
import { AlertCircle, Check, Copy, LayoutGrid, List, X } from 'lucide-react';
import type { FileEntry, StatusErrorItem, ViewMode } from '../types/files';
import { formatBytes } from '../utils/formatters';

interface StatusBarProps {
  visible: boolean;
  entries: FileEntry[];
  selectedEntries: FileEntry[];
  viewMode: ViewMode;
  isNative: boolean;
  runtimeLabel: string;
  errors: StatusErrorItem[];
  onDismissError: (id: string) => void;
  onClearErrors: () => void;
  onSetViewMode: (mode: ViewMode) => void;
}

export const StatusBar: React.FC<StatusBarProps> = ({
  visible,
  entries,
  selectedEntries,
  viewMode,
  runtimeLabel,
  errors,
  onDismissError,
  onClearErrors,
  onSetViewMode,
}) => {
  const [errorOpen, setErrorOpen] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  if (!visible && errors.length === 0) return null;

  const selectedBytes = selectedEntries.reduce((acc, e) => acc + (e.isDirectory ? 0 : e.size), 0);
  const latestError = errors[0] ?? null;

  return (
    <footer
      className="relative h-7 px-3 flex items-center justify-between text-[11px] shrink-0 select-none border-t"
      style={{
        background: 'var(--qf-bg-titlebar)',
        borderColor: latestError ? 'rgba(239, 68, 68, 0.45)' : 'var(--qf-border)',
        color: 'var(--qf-text-secondary)',
      }}
    >
      {/* Expanded error popover above statusbar */}
      {errorOpen && errors.length > 0 && (
        <div
          className="absolute bottom-8 left-3 z-50 w-96 max-w-[calc(100vw-2rem)] rounded-xl overflow-hidden shadow-2xl"
          style={{
            background: 'var(--qf-bg-elevated)',
            border: '1px solid rgba(239, 68, 68, 0.45)',
            boxShadow: 'var(--qf-shadow-popover)',
          }}
        >
          <div
            className="flex items-center justify-between px-3 py-2 border-b text-xs font-semibold"
            style={{ borderColor: 'var(--qf-border)', background: 'rgba(239, 68, 68, 0.1)' }}
          >
            <span className="flex items-center gap-1.5 text-red-400">
              <AlertCircle className="w-3.5 h-3.5" />
              <span>Fehlermeldungen ({errors.length})</span>
            </span>
            <div className="flex items-center gap-1">
              <button
                onClick={() => {
                  onClearErrors();
                  setErrorOpen(false);
                }}
                className="px-2 py-0.5 rounded text-[11px] hover:bg-black/10 dark:hover:bg-white/10"
              >
                Alle leeren
              </button>
              <button
                onClick={() => setErrorOpen(false)}
                className="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
          <div className="max-h-52 overflow-y-auto qf-scroll divide-y" style={{ borderColor: 'var(--qf-border)' }}>
            {errors.map((err) => (
              <div key={err.id} className="p-2.5 space-y-1 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-red-400 truncate">{err.title}</span>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(`${err.title}: ${err.message}`);
                          setCopiedId(err.id);
                          setTimeout(() => setCopiedId(null), 1400);
                        } catch {}
                      }}
                      title="Fehler kopieren"
                      className="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
                    >
                      {copiedId === err.id ? (
                        <Check className="w-3 h-3 text-emerald-400" />
                      ) : (
                        <Copy className="w-3 h-3 opacity-70" />
                      )}
                    </button>
                    <button
                      onClick={() => onDismissError(err.id)}
                      title="Schließen"
                      className="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
                    >
                      <X className="w-3 h-3 opacity-70" />
                    </button>
                  </div>
                </div>
                <div
                  className="text-[11px] break-words select-text"
                  style={{ color: 'var(--qf-text-secondary)' }}
                >
                  {err.message}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="flex items-center gap-3 tabular-nums min-w-0 flex-1 mr-2">
        <span className="shrink-0">{entries.length} Elemente</span>
        {selectedEntries.length > 0 && (
          <>
            <span className="opacity-35 shrink-0">|</span>
            <span className="shrink-0">
              {selectedEntries.length} ausgewählt
              {selectedBytes > 0 ? ` (${formatBytes(selectedBytes)})` : ''}
            </span>
          </>
        )}
        <span className="opacity-35 hidden sm:inline shrink-0">|</span>
        <span className="hidden sm:inline shrink-0" style={{ color: 'var(--qf-text-muted)' }}>
          {runtimeLabel}
        </span>

        {latestError && (
          <div className="flex items-center gap-1.5 min-w-0 ml-1 px-2 py-0.5 rounded bg-red-500/15 text-red-400 border border-red-500/30">
            <button
              onClick={() => setErrorOpen((v) => !v)}
              className="flex items-center gap-1.5 min-w-0 text-left hover:underline"
              title="Klicken für vollständige Fehlerdetails"
            >
              <AlertCircle className="w-3 h-3 shrink-0" />
              <span className="truncate font-medium">
                {latestError.title}: {latestError.message}
              </span>
              {errors.length > 1 && (
                <span className="shrink-0 font-semibold">(+{errors.length - 1})</span>
              )}
            </button>
            <button
              onClick={() => onDismissError(latestError.id)}
              title="Fehler ausblenden"
              className="p-0.5 rounded hover:bg-red-500/20 shrink-0"
            >
              <X className="w-2.5 h-2.5" />
            </button>
          </div>
        )}
      </div>

      <div className="flex items-center gap-1 shrink-0">
        <button
          onClick={() => onSetViewMode('details')}
          title="Detailansicht"
          className="p-1 rounded transition-colors hover:bg-black/10 dark:hover:bg-white/10"
          style={{
            background: viewMode === 'details' ? 'var(--qf-accent-soft)' : 'transparent',
            color: viewMode === 'details' ? 'var(--qf-text-primary)' : 'var(--qf-text-muted)',
          }}
        >
          <List className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={() => onSetViewMode('large')}
          title="Große Symbole"
          className="p-1 rounded transition-colors hover:bg-black/10 dark:hover:bg-white/10"
          style={{
            background: viewMode === 'large' ? 'var(--qf-accent-soft)' : 'transparent',
            color: viewMode === 'large' ? 'var(--qf-text-primary)' : 'var(--qf-text-muted)',
          }}
        >
          <LayoutGrid className="w-3.5 h-3.5" />
        </button>
      </div>
    </footer>
  );
};

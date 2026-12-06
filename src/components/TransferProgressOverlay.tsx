import React, { useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Archive,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  FolderInput,
  MoveRight,
  PackageOpen,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { TransferTask } from '../types/files';
import { formatBytes } from '../utils/formatters';

interface TransferProgressOverlayProps {
  transfers: TransferTask[];
  onCancelTransfer: (id: string) => void;
  onDismissTransfer: (id: string) => void;
  onClearFinished: () => void;
}

export const TransferProgressOverlay: React.FC<TransferProgressOverlayProps> = ({
  transfers,
  onCancelTransfer,
  onDismissTransfer,
  onClearFinished,
}) => {
  const [collapsed, setCollapsed] = useState(false);

  if (transfers.length === 0) return null;

  const activeCount = transfers.filter(
    (t) => t.status === 'scanning' || t.status === 'running'
  ).length;
  const errorCount = transfers.filter((t) => t.status === 'error').length;
  const finishedCount = transfers.length - activeCount;

  const totalBytesAll = transfers.reduce((acc, t) => acc + (t.totalBytes || 0), 0);
  const doneBytesAll = transfers.reduce(
    (acc, t) =>
      acc + (t.status === 'done' ? t.totalBytes || 0 : t.transferredBytes || 0),
    0
  );
  const overallPercent =
    totalBytesAll > 0
      ? Math.min(100, Math.round((doneBytesAll / totalBytesAll) * 100))
      : activeCount === 0
      ? 100
      : 0;

  return (
    <div
      className="fixed bottom-9 right-4 z-40 w-80 sm:w-96 rounded-xl overflow-hidden select-none"
      style={{
        background: 'var(--qf-bg-elevated)',
        border: errorCount > 0 ? '1px solid rgba(239, 68, 68, 0.5)' : '1px solid var(--qf-border-strong)',
        boxShadow: 'var(--qf-shadow-popover)',
      }}
    >
      {/* Header */}
      <div
        className="flex items-center justify-between px-3.5 py-2.5 border-b cursor-pointer"
        style={{
          borderColor: 'var(--qf-border)',
          background: 'var(--qf-bg-titlebar)',
        }}
        onClick={() => setCollapsed((v) => !v)}
      >
        <div className="flex items-center gap-2 min-w-0">
          {activeCount > 0 ? (
            <span
              className="w-2 h-2 rounded-full animate-pulse shrink-0"
              style={{ background: 'var(--qf-accent-primary)' }}
            />
          ) : errorCount > 0 ? (
            <AlertTriangle className="w-3.5 h-3.5 text-red-400 shrink-0" />
          ) : (
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          )}
          <span className="text-xs font-semibold truncate">
            {activeCount > 0
              ? `${activeCount} ${activeCount === 1 ? 'Vorgang läuft' : 'Vorgänge laufen'}${totalBytesAll > 0 ? ` (${overallPercent}%)` : ''}`
              : errorCount > 0
              ? `${errorCount} Fehler bei Hintergrundvorgängen`
              : `${transfers.length} ${transfers.length === 1 ? 'Vorgang abgeschlossen' : 'Vorgänge abgeschlossen'}`}
          </span>
        </div>

        <div
          className="flex items-center gap-1 shrink-0"
          onClick={(e) => e.stopPropagation()}
        >
          {finishedCount > 0 && activeCount === 0 && (
            <button
              onClick={onClearFinished}
              title="Alle schließen"
              className="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            onClick={() => setCollapsed((v) => !v)}
            title={collapsed ? 'Aufklappen' : 'Minimieren'}
            className="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
          >
            {collapsed ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>
        </div>
      </div>

      {/* Collapsed thin overall bar */}
      {collapsed && activeCount > 0 && (
        <div className="h-1.5 w-full bg-black/15 dark:bg-white/10">
          <div
            className="h-full transition-all duration-150"
            style={{
              width: `${overallPercent}%`,
              background: 'var(--qf-accent-primary)',
            }}
          />
        </div>
      )}

      {/* Detailed Task List */}
      {!collapsed && (
        <div className="max-h-64 overflow-y-auto qf-scroll divide-y" style={{ borderColor: 'var(--qf-border)' }}>
          {transfers.map((t) => {
            const isRunning = t.status === 'scanning' || t.status === 'running';
            const percent =
              t.status === 'done'
                ? 100
                : t.totalBytes > 0
                ? Math.min(100, Math.round((t.transferredBytes / t.totalBytes) * 100))
                : t.totalFiles > 0
                ? Math.min(100, Math.round((t.processedFiles / t.totalFiles) * 100))
                : 0;

            const modeLabel =
              t.mode === 'move'
                ? `Verschieben nach „${t.destLabel}“`
                : t.mode === 'import'
                ? `Importieren nach „${t.destLabel}“`
                : t.mode === 'delete'
                ? `Löschen aus „${t.destLabel}“`
                : t.mode === 'extract'
                ? `Entpacken nach „${t.destLabel}“`
                : t.mode === 'compress'
                ? `Archivieren: ${t.destLabel}`
                : t.mode === 'search'
                ? `Globale Suche: ${t.destLabel}`
                : `Kopieren nach „${t.destLabel}“`;

            const ModeIcon =
              t.mode === 'move'
                ? MoveRight
                : t.mode === 'import'
                ? FolderInput
                : t.mode === 'delete'
                ? Trash2
                : t.mode === 'extract'
                ? PackageOpen
                : t.mode === 'compress'
                ? Archive
                : t.mode === 'search'
                ? Search
                : Copy;

            const isIndeterminate =
              isRunning && t.totalBytes === 0 && (t.mode === 'extract' || t.mode === 'compress' || t.mode === 'search' || t.status === 'scanning');

            return (
              <div
                key={t.id}
                className="p-3 space-y-1.5 text-xs"
                style={{ borderColor: 'var(--qf-border)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <ModeIcon
                      className="w-3.5 h-3.5 shrink-0"
                      style={{
                        color:
                          t.status === 'error'
                            ? '#f87171'
                            : t.status === 'done'
                            ? '#34d399'
                            : t.mode === 'delete'
                            ? '#fb923c'
                            : 'var(--qf-accent-primary)',
                      }}
                    />
                    <span className="font-semibold truncate">{modeLabel}</span>
                  </div>

                  {isRunning ? (
                    <button
                      onClick={() => onCancelTransfer(t.id)}
                      title="Vorgang abbrechen"
                      className="px-1.5 py-0.5 rounded text-[11px] hover:bg-red-500/15 hover:text-red-400 shrink-0"
                    >
                      Abbrechen
                    </button>
                  ) : (
                    <button
                      onClick={() => onDismissTransfer(t.id)}
                      title="Ausblenden"
                      className="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10 shrink-0 opacity-70 hover:opacity-100"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>

                <div
                  className="text-[11px] truncate"
                  style={{
                    color: t.status === 'error' ? '#fca5a5' : 'var(--qf-text-secondary)',
                  }}
                  title={t.error || t.currentFile}
                >
                  {t.status === 'done'
                    ? t.mode === 'search'
                      ? `Abgeschlossen · ${t.processedFiles} Treffer`
                      : `Fertig · ${t.totalFiles} ${t.totalFiles === 1 ? 'Element' : 'Elemente'}`
                    : t.status === 'cancelled'
                    ? 'Abgebrochen'
                    : t.status === 'error'
                    ? t.error || 'Vorgang fehlgeschlagen'
                    : t.currentFile || 'Wird ausgeführt…'}
                </div>

                {/* Progress Bar */}
                <div className="h-1.5 w-full rounded-full overflow-hidden bg-black/15 dark:bg-white/10">
                  <div
                    className={`h-full rounded-full transition-all duration-150 ${
                      isIndeterminate ? 'animate-pulse' : ''
                    }`}
                    style={{
                      width: `${isIndeterminate ? 100 : percent}%`,
                      background:
                        t.status === 'error'
                          ? '#ef4444'
                          : t.status === 'cancelled'
                          ? '#71717a'
                          : t.status === 'done'
                          ? '#10b981'
                          : t.mode === 'delete'
                          ? '#f97316'
                          : 'var(--qf-accent-primary)',
                    }}
                  />
                </div>

                <div
                  className="flex items-center justify-between text-[10px] tabular-nums"
                  style={{ color: 'var(--qf-text-muted)' }}
                >
                  <span>
                    {t.mode === 'search'
                      ? `${t.processedFiles} Treffer gefunden`
                      : t.totalBytes > 0
                      ? `${formatBytes(t.status === 'done' ? t.totalBytes : t.transferredBytes)} / ${formatBytes(t.totalBytes)}`
                      : `${t.processedFiles} / ${t.totalFiles} Elemente`}
                  </span>
                  <span className="flex items-center gap-2">
                    {isRunning && t.bytesPerSec > 0 && (
                      <span>{formatBytes(t.bytesPerSec)}/s</span>
                    )}
                    {t.status === 'error' ? (
                      <AlertCircle className="w-3 h-3 text-red-400" />
                    ) : isIndeterminate ? (
                      <span className="font-semibold">Läuft…</span>
                    ) : (
                      <span className="font-semibold">{percent}%</span>
                    )}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

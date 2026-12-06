import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CopyPlus,
  FileWarning,
  RefreshCw,
  SkipForward,
  X,
} from 'lucide-react';
import type { ConflictItem, ConflictResolutionAction } from '../types/files';
import { formatBytes, formatDateTime } from '../utils/formatters';

interface ConflictModalProps {
  conflicts: ConflictItem[];
  destLabel: string;
  onResolve: (result: {
    defaultPolicy: ConflictResolutionAction;
    decisions: Record<string, ConflictResolutionAction>;
  }) => void;
  onCancel: () => void;
}

export const ConflictModal: React.FC<ConflictModalProps> = ({
  conflicts,
  destLabel,
  onResolve,
  onCancel,
}) => {
  const [index, setIndex] = useState(0);
  const [applyToAll, setApplyToAll] = useState(true);
  const [decisions, setDecisions] = useState<Record<string, ConflictResolutionAction>>({});

  useEffect(() => {
    setIndex(0);
    setApplyToAll(conflicts.length > 1);
    setDecisions({});
  }, [conflicts]);

  if (conflicts.length === 0) return null;

  const current = conflicts[Math.min(index, conflicts.length - 1)];
  const remaining = conflicts.length - index;
  const sourceIsNewer = current.srcMtime > current.destMtime + 1000;
  const destIsNewer = current.destMtime > current.srcMtime + 1000;

  const choose = (action: ConflictResolutionAction) => {
    const nextDecisions: Record<string, ConflictResolutionAction> = {
      ...decisions,
      [current.srcPath]: action,
    };

    if (applyToAll || index >= conflicts.length - 1) {
      if (applyToAll) {
        for (let i = index; i < conflicts.length; i++) {
          nextDecisions[conflicts[i].srcPath] = action;
        }
      }
      onResolve({ defaultPolicy: action, decisions: nextDecisions });
      return;
    }

    setDecisions(nextDecisions);
    setIndex((prev) => prev + 1);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onMouseDown={onCancel}
    >
      <div
        className="w-full max-w-lg rounded-xl overflow-hidden select-none"
        style={{
          background: 'var(--qf-bg-elevated)',
          border: '1px solid var(--qf-border-strong)',
          boxShadow: 'var(--qf-shadow-popover)',
        }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between px-4 py-3 border-b"
          style={{ borderColor: 'var(--qf-border)', background: 'var(--qf-bg-titlebar)' }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            <span className="text-xs font-semibold truncate">
              Dateikonflikt · Ziel „{destLabel}“
            </span>
          </div>
          <button
            onClick={onCancel}
            title="Abbrechen"
            className="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 space-y-3.5 text-xs">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-sm font-semibold">
                {conflicts.length === 1
                  ? 'Diese Datei ist am Zielort bereits vorhanden.'
                  : `${conflicts.length} Elemente sind am Zielort bereits vorhanden.`}
              </p>
              <p className="text-[11px] mt-0.5" style={{ color: 'var(--qf-text-muted)' }}>
                Wie möchtest du bei „{current.relativePath}“ verfahren?
                {conflicts.length > 1 && ` (Konflikt ${index + 1} von ${conflicts.length})`}
              </p>
            </div>
          </div>

          {/* Comparison Cards: Quelle vs Ziel */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div
              className="rounded-lg p-3 space-y-1"
              style={{ background: 'var(--qf-bg-toolbar)', border: '1px solid var(--qf-border)' }}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="font-semibold flex items-center gap-1.5">
                  <FileWarning className="w-3.5 h-3.5" style={{ color: 'var(--qf-accent-primary)' }} />
                  <span>Neue Datei (Quelle)</span>
                </span>
                {sourceIsNewer && (
                  <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-500/15 text-emerald-400">
                    Neuer
                  </span>
                )}
              </div>
              <div className="truncate font-medium" title={current.srcPath}>
                {current.name}
              </div>
              <div className="text-[11px] tabular-nums" style={{ color: 'var(--qf-text-secondary)' }}>
                {current.isDirectory ? 'Ordner' : formatBytes(current.srcSize)}
              </div>
              <div className="text-[11px] tabular-nums" style={{ color: 'var(--qf-text-muted)' }}>
                {formatDateTime(current.srcMtime)}
              </div>
            </div>

            <div
              className="rounded-lg p-3 space-y-1"
              style={{ background: 'var(--qf-bg-toolbar)', border: '1px solid var(--qf-border)' }}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="font-semibold">Vorhanden (Ziel)</span>
                {destIsNewer && (
                  <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-500/15 text-amber-400">
                    Neuer
                  </span>
                )}
              </div>
              <div className="truncate font-medium" title={current.destPath}>
                {current.name}
              </div>
              <div className="text-[11px] tabular-nums" style={{ color: 'var(--qf-text-secondary)' }}>
                {current.isDirectory ? 'Ordner' : formatBytes(current.destSize)}
              </div>
              <div className="text-[11px] tabular-nums" style={{ color: 'var(--qf-text-muted)' }}>
                {formatDateTime(current.destMtime)}
              </div>
            </div>
          </div>

          {conflicts.length > 1 && (
            <label className="flex items-center gap-2 cursor-pointer pt-0.5">
              <input
                type="checkbox"
                checked={applyToAll}
                onChange={(e) => setApplyToAll(e.target.checked)}
                className="accent-[var(--qf-accent-primary)]"
              />
              <span>
                Auswahl für alle {remaining} verbleibenden Konflikte übernehmen
              </span>
            </label>
          )}

          {/* 3 Resolution Actions */}
          <div className="space-y-1.5 pt-1">
            <button
              onClick={() => choose('replace')}
              className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-left transition-colors hover:bg-black/10 dark:hover:bg-white/10"
              style={{
                background: 'var(--qf-bg-toolbar)',
                border: '1px solid var(--qf-border)',
              }}
            >
              <RefreshCw className="w-4 h-4 shrink-0" style={{ color: 'var(--qf-accent-primary)' }} />
              <div className="min-w-0">
                <div className="font-semibold">Datei(en) im Ziel ersetzen</div>
                <div className="text-[11px]" style={{ color: 'var(--qf-text-muted)' }}>
                  Vorhandene Zieldatei wird überschrieben.
                </div>
              </div>
            </button>

            <button
              onClick={() => choose('skip')}
              className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-left transition-colors hover:bg-black/10 dark:hover:bg-white/10"
              style={{
                background: 'var(--qf-bg-toolbar)',
                border: '1px solid var(--qf-border)',
              }}
            >
              <SkipForward className="w-4 h-4 text-amber-400 shrink-0" />
              <div className="min-w-0">
                <div className="font-semibold">Diese Datei(en) überspringen</div>
                <div className="text-[11px]" style={{ color: 'var(--qf-text-muted)' }}>
                  Vorhandene Zieldatei bleibt unverändert erhalten.
                </div>
              </div>
            </button>

            <button
              onClick={() => choose('rename')}
              className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-left transition-colors hover:bg-black/10 dark:hover:bg-white/10"
              style={{
                background: 'var(--qf-bg-toolbar)',
                border: '1px solid var(--qf-border)',
              }}
            >
              <CopyPlus className="w-4 h-4 text-emerald-400 shrink-0" />
              <div className="min-w-0">
                <div className="font-semibold">Beide behalten (automatisch umbenennen)</div>
                <div className="text-[11px]" style={{ color: 'var(--qf-text-muted)' }}>
                  Neue Datei wird z. B. als „Name (2)“ gespeichert.
                </div>
              </div>
            </button>
          </div>
        </div>

        {/* Footer */}
        <div
          className="flex justify-end px-4 py-2.5 border-t"
          style={{ borderColor: 'var(--qf-border)', background: 'var(--qf-bg-toolbar)' }}
        >
          <button
            onClick={onCancel}
            className="px-3.5 py-1.5 rounded-lg text-xs font-medium hover:bg-black/10 dark:hover:bg-white/10"
          >
            Abbrechen
          </button>
        </div>
      </div>
    </div>
  );
};

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  FolderOpen,
  HardDrive,
  Layers,
  Loader2,
  Search,
  Square,
  X,
} from 'lucide-react';
import { isElectronEnv, vfs } from '../services/fileSystem';
import type {
  DriveInfo,
  FileEntry,
  GlobalSearchProgress,
  SearchModifiedRange,
  TransferTask,
} from '../types/files';
import { formatBytes, formatDateTime, getBaseName, getParentPath } from '../utils/formatters';
import { FileIcon } from './FileIcon';

interface GlobalSearchModalProps {
  open: boolean;
  initialQuery?: string;
  initialExtension?: string;
  currentPath: string;
  drives: DriveInfo[];
  onClose: () => void;
  onNavigateToResult: (entry: FileEntry) => void;
  onOpenParentInNewTab: (parentPath: string, label?: string) => void;
  onReportSearchTask: (task: TransferTask | null) => void;
  onReportError: (title: string, message: string) => void;
}

type ScopeMode = 'all-drives' | 'selected-drives' | 'current-folder';
type MinSizePreset = 'any' | '1mb' | '50mb' | '500mb';
type ObjectKind = 'both' | 'files' | 'folders';

const EXTENSION_PRESETS: { label: string; value: string }[] = [
  { label: 'Bilder', value: 'png, jpg, jpeg, gif, webp, svg' },
  { label: 'Dokumente', value: 'pdf, docx, doc, xlsx, pptx, txt, md' },
  { label: 'Archive', value: 'zip, 7z, rar, tar, gz' },
  { label: 'Code', value: 'ts, tsx, js, jsx, rs, py, json, css, html' },
  { label: 'Apps', value: 'exe, msi, bat, cmd, ps1' },
];

export const GlobalSearchModal: React.FC<GlobalSearchModalProps> = ({
  open,
  initialQuery = '',
  initialExtension = '',
  currentPath,
  drives,
  onClose,
  onNavigateToResult,
  onOpenParentInNewTab,
  onReportSearchTask,
  onReportError,
}) => {
  const [query, setQuery] = useState(initialQuery);
  const [scopeMode, setScopeMode] = useState<ScopeMode>('all-drives');
  const [selectedDrivePaths, setSelectedDrivePaths] = useState<string[]>([]);
  const [extensionInput, setExtensionInput] = useState(initialExtension);
  const [objectKind, setObjectKind] = useState<ObjectKind>('both');
  const [minSize, setMinSize] = useState<MinSizePreset>('any');
  const [modifiedRange, setModifiedRange] = useState<SearchModifiedRange>('any');
  const [includeHidden, setIncludeHidden] = useState(false);
  const [caseSensitive, setCaseSensitive] = useState(false);

  const [progress, setProgress] = useState<GlobalSearchProgress | null>(null);
  const activeSearchIdRef = useRef<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      if (initialQuery) setQuery(initialQuery);
      if (initialExtension) setExtensionInput(initialExtension);
      if (selectedDrivePaths.length === 0 && drives.length > 0) {
        setSelectedDrivePaths([drives[0].path]);
      }
      setTimeout(() => inputRef.current?.focus(), 40);
    }
  }, [open, initialQuery, initialExtension, drives, selectedDrivePaths.length]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!isElectronEnv()) return;
    const unsub = window.quickFilesDesktop!.fs.onGlobalSearchProgress((p) => {
      if (activeSearchIdRef.current && p.id !== activeSearchIdRef.current) return;
      setProgress(p);
      const isActive = p.status === 'running';
      onReportSearchTask({
        id: p.id,
        mode: 'search',
        status: isActive ? 'running' : p.status,
        destDir: p.currentPath || '',
        destLabel: query.trim() || extensionInput.trim() || 'Alle Dateien',
        currentFile: p.currentPath || 'Suche…',
        transferredBytes: 0,
        totalBytes: 0,
        processedFiles: p.results.length,
        totalFiles: p.results.length,
        bytesPerSec: 0,
        error: p.error,
        startedAt: Date.now(),
      });
    });
    return () => unsub?.();
  }, [query, extensionInput, onReportSearchTask]);

  const resolvedRoots = useMemo(() => {
    if (scopeMode === 'current-folder') return [currentPath];
    if (scopeMode === 'selected-drives') {
      return selectedDrivePaths.length > 0
        ? selectedDrivePaths
        : drives.map((d) => d.path);
    }
    return drives.map((d) => d.path);
  }, [scopeMode, currentPath, selectedDrivePaths, drives]);

  if (!open) return null;

  const isRunning = progress?.status === 'running';

  const handleCancelSearch = async () => {
    const sid = activeSearchIdRef.current;
    if (sid && isElectronEnv()) {
      await window.quickFilesDesktop!.fs.cancelGlobalSearch(sid).catch(() => {});
    }
  };

  const handleStartSearch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (isRunning) {
      await handleCancelSearch();
    }

    const searchId = `gs-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    activeSearchIdRef.current = searchId;

    const extensions = extensionInput
      .split(/[,;\s]+/)
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
      .map((s) => (s.startsWith('.') ? s : `.${s}`));

    const minSizeBytes =
      minSize === '1mb'
        ? 1024 * 1024
        : minSize === '50mb'
        ? 50 * 1024 * 1024
        : minSize === '500mb'
        ? 500 * 1024 * 1024
        : undefined;

    const now = Date.now();
    const modifiedAfterMs =
      modifiedRange === 'today'
        ? new Date().setHours(0, 0, 0, 0)
        : modifiedRange === '7d'
        ? now - 7 * 86400 * 1000
        : modifiedRange === '30d'
        ? now - 30 * 86400 * 1000
        : modifiedRange === 'year'
        ? now - 365 * 86400 * 1000
        : undefined;

    if (!isElectronEnv()) {
      const q = query.trim();
      const hits: FileEntry[] = [];
      for (const r of resolvedRoots) {
        for (const item of vfs.search(r, q)) {
          if (objectKind === 'files' && item.isDirectory) continue;
          if (objectKind === 'folders' && !item.isDirectory) continue;
          if (!includeHidden && item.isHidden) continue;
          if (extensions.length > 0 && (item.isDirectory || !extensions.includes(item.extension.toLowerCase()))) continue;
          if (minSizeBytes && !item.isDirectory && item.size < minSizeBytes) continue;
          if (modifiedAfterMs && item.modifiedAt < modifiedAfterMs) continue;
          if (!hits.some((h) => h.path === item.path)) hits.push(item);
        }
      }
      setProgress({
        id: searchId,
        status: 'done',
        scannedDirs: resolvedRoots.length,
        scannedFiles: hits.length,
        currentPath: resolvedRoots[0] || '',
        results: hits,
      });
      return;
    }

    try {
      setProgress({
        id: searchId,
        status: 'running',
        scannedDirs: 0,
        scannedFiles: 0,
        currentPath: resolvedRoots[0] || '',
        results: [],
      });

      const final = await window.quickFilesDesktop!.fs.startGlobalSearch({
        id: searchId,
        query: query.trim(),
        roots: resolvedRoots,
        extensions,
        includeFiles: objectKind !== 'folders',
        includeFolders: objectKind !== 'files',
        includeHidden,
        caseSensitive,
        minSizeBytes,
        modifiedAfterMs,
        maxResults: 500,
      });

      if (activeSearchIdRef.current === searchId) {
        setProgress(final);
        if (final.status === 'error' && final.error) {
          onReportError('Globale Suche', final.error);
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      onReportError('Globale Suche fehlgeschlagen', msg);
      setProgress((prev) =>
        prev ? { ...prev, status: 'error', error: msg } : null
      );
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-sm select-none"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[86vh] flex flex-col rounded-2xl overflow-hidden shadow-2xl"
        style={{
          background: 'var(--qf-bg-elevated)',
          border: '1px solid var(--qf-border-strong)',
          boxShadow: 'var(--qf-shadow-popover)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between px-4 py-3 border-b shrink-0"
          style={{ borderColor: 'var(--qf-border)', background: 'var(--qf-bg-titlebar)' }}
        >
          <div className="flex items-center gap-2">
            <Search className="w-4 h-4" style={{ color: 'var(--qf-accent-primary)' }} />
            <span className="text-sm font-semibold">Globale Suche</span>
            <span className="text-[11px]" style={{ color: 'var(--qf-text-muted)' }}>
              Laufwerke, Ordner & Dateiendungen durchsuchen
            </span>
          </div>
          <button
            onClick={onClose}
            title="Schließen (Esc)"
            className="p-1 rounded-lg hover:bg-black/10 dark:hover:bg-white/10"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Search Form & Filters */}
        <form
          onSubmit={handleStartSearch}
          className="p-4 space-y-3 border-b shrink-0"
          style={{ borderColor: 'var(--qf-border)', background: 'var(--qf-bg-toolbar)' }}
        >
          <div className="flex items-center gap-2">
            <div
              className="flex-1 flex items-center gap-2 h-9 px-3 rounded-lg"
              style={{ background: 'var(--qf-bg-canvas)', border: '1px solid var(--qf-border)' }}
            >
              <Search className="w-4 h-4 opacity-60 shrink-0" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Dateiname oder Muster (z. B. *.pdf, rechnung, backup)…"
                className="flex-1 bg-transparent text-xs outline-none min-w-0"
                style={{ color: 'var(--qf-text-primary)' }}
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10"
                >
                  <X className="w-3.5 h-3.5 opacity-60" />
                </button>
              )}
            </div>

            {isRunning ? (
              <button
                type="button"
                onClick={handleCancelSearch}
                className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg text-xs font-semibold bg-red-500/90 text-white hover:bg-red-500 shrink-0"
              >
                <Square className="w-3 h-3 fill-current" />
                <span>Stoppen</span>
              </button>
            ) : (
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg text-xs font-semibold text-white shrink-0"
                style={{ background: 'var(--qf-accent-primary)' }}
              >
                <Search className="w-3.5 h-3.5" />
                <span>Suchen</span>
              </button>
            )}
          </div>

          {/* Scope selection: All drives / Specific drives / Current folder */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="text-[11px] font-medium mr-1" style={{ color: 'var(--qf-text-muted)' }}>
                Suchort:
              </span>
              <button
                type="button"
                onClick={() => setScopeMode('all-drives')}
                className="px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors"
                style={{
                  background: scopeMode === 'all-drives' ? 'var(--qf-accent-primary)' : 'var(--qf-bg-canvas)',
                  color: scopeMode === 'all-drives' ? '#fff' : 'var(--qf-text-secondary)',
                  border: '1px solid var(--qf-border)',
                }}
              >
                Alle Laufwerke ({drives.length})
              </button>
              <button
                type="button"
                onClick={() => setScopeMode('selected-drives')}
                className="px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors"
                style={{
                  background: scopeMode === 'selected-drives' ? 'var(--qf-accent-primary)' : 'var(--qf-bg-canvas)',
                  color: scopeMode === 'selected-drives' ? '#fff' : 'var(--qf-text-secondary)',
                  border: '1px solid var(--qf-border)',
                }}
              >
                Laufwerke wählen
              </button>
              <button
                type="button"
                onClick={() => setScopeMode('current-folder')}
                className="px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors truncate max-w-[260px]"
                style={{
                  background: scopeMode === 'current-folder' ? 'var(--qf-accent-primary)' : 'var(--qf-bg-canvas)',
                  color: scopeMode === 'current-folder' ? '#fff' : 'var(--qf-text-secondary)',
                  border: '1px solid var(--qf-border)',
                }}
                title={currentPath}
              >
                Aktueller Ordner ({getBaseName(currentPath) || currentPath})
              </button>
            </div>

            {scopeMode === 'selected-drives' && (
              <div className="flex flex-wrap gap-1.5">
                {drives.map((d) => {
                  const active = selectedDrivePaths.includes(d.path);
                  return (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() => {
                        setSelectedDrivePaths((prev) =>
                          prev.includes(d.path)
                            ? prev.length > 1
                              ? prev.filter((p) => p !== d.path)
                              : prev
                            : [...prev, d.path]
                        );
                      }}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors"
                      style={{
                        background: active ? 'var(--qf-accent-soft)' : 'var(--qf-bg-canvas)',
                        border: active
                          ? '1px solid var(--qf-accent-primary)'
                          : '1px solid var(--qf-border)',
                        color: active ? 'var(--qf-text-primary)' : 'var(--qf-text-secondary)',
                      }}
                    >
                      <HardDrive className="w-3 h-3" />
                      <span>{d.name}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Extensions + Type + Size + Date */}
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
            <label className="space-y-1 text-[11px] sm:col-span-2">
              <span style={{ color: 'var(--qf-text-muted)' }}>
                Dateiendung(en) (z. B. zip, pdf, png)
              </span>
              <input
                type="text"
                value={extensionInput}
                onChange={(e) => setExtensionInput(e.target.value)}
                placeholder="Leer = alle Endungen"
                className="w-full h-7 px-2.5 rounded-md text-xs outline-none"
                style={{
                  background: 'var(--qf-bg-canvas)',
                  border: '1px solid var(--qf-border)',
                  color: 'var(--qf-text-primary)',
                }}
              />
            </label>

            <label className="space-y-1 text-[11px]">
              <span style={{ color: 'var(--qf-text-muted)' }}>Objekttyp</span>
              <select
                value={objectKind}
                onChange={(e) => setObjectKind(e.target.value as ObjectKind)}
                className="w-full h-7 px-2 rounded-md text-xs outline-none"
                style={{
                  background: 'var(--qf-bg-canvas)',
                  border: '1px solid var(--qf-border)',
                  color: 'var(--qf-text-primary)',
                }}
              >
                <option value="both">Dateien & Ordner</option>
                <option value="files">Nur Dateien</option>
                <option value="folders">Nur Ordner</option>
              </select>
            </label>

            <label className="space-y-1 text-[11px]">
              <span style={{ color: 'var(--qf-text-muted)' }}>Mindestgröße</span>
              <select
                value={minSize}
                onChange={(e) => setMinSize(e.target.value as MinSizePreset)}
                className="w-full h-7 px-2 rounded-md text-xs outline-none"
                style={{
                  background: 'var(--qf-bg-canvas)',
                  border: '1px solid var(--qf-border)',
                  color: 'var(--qf-text-primary)',
                }}
              >
                <option value="any">Beliebig</option>
                <option value="1mb">&gt; 1 MB</option>
                <option value="50mb">&gt; 50 MB</option>
                <option value="500mb">&gt; 500 MB</option>
              </select>
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex flex-wrap items-center gap-1">
              {EXTENSION_PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() =>
                    setExtensionInput((prev) =>
                      prev === preset.value ? '' : preset.value
                    )
                  }
                  className="px-2 py-0.5 rounded text-[11px] hover:bg-black/10 dark:hover:bg-white/10"
                  style={{
                    background:
                      extensionInput === preset.value
                        ? 'var(--qf-accent-soft)'
                        : 'var(--qf-bg-canvas)',
                    border: '1px solid var(--qf-border)',
                  }}
                >
                  {preset.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <select
                value={modifiedRange}
                onChange={(e) => setModifiedRange(e.target.value as SearchModifiedRange)}
                className="h-6 px-2 rounded text-[11px] outline-none"
                style={{
                  background: 'var(--qf-bg-canvas)',
                  border: '1px solid var(--qf-border)',
                  color: 'var(--qf-text-primary)',
                }}
              >
                <option value="any">Datum: Beliebig</option>
                <option value="today">Heute</option>
                <option value="7d">Letzte 7 Tage</option>
                <option value="30d">Letzte 30 Tage</option>
                <option value="year">Letztes Jahr</option>
              </select>

              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeHidden}
                  onChange={(e) => setIncludeHidden(e.target.checked)}
                  className="rounded accent-purple-500"
                />
                <span>Versteckte</span>
              </label>

              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={caseSensitive}
                  onChange={(e) => setCaseSensitive(e.target.checked)}
                  className="rounded accent-purple-500"
                />
                <span>Groß/Klein</span>
              </label>
            </div>
          </div>
        </form>

        {/* Live Status Bar */}
        {progress && (
          <div
            className="flex items-center justify-between gap-2 px-4 py-1.5 text-[11px] border-b shrink-0 tabular-nums"
            style={{ borderColor: 'var(--qf-border)', color: 'var(--qf-text-muted)' }}
          >
            <div className="flex items-center gap-2 min-w-0">
              {isRunning && <Loader2 className="w-3 h-3 animate-spin shrink-0" style={{ color: 'var(--qf-accent-primary)' }} />}
              <span className="font-medium" style={{ color: 'var(--qf-text-primary)' }}>
                {progress.results.length} Treffer
              </span>
              <span>·</span>
              <span>{progress.scannedDirs} Ordner / {progress.scannedFiles} Dateien geprüft</span>
            </div>
            <span className="truncate max-w-[260px] font-mono-tabular" title={progress.currentPath}>
              {progress.currentPath}
            </span>
          </div>
        )}

        {/* Results */}
        <div className="flex-1 min-h-[220px] overflow-y-auto qf-scroll divide-y" style={{ borderColor: 'var(--qf-border)' }}>
          {!progress ? (
            <div className="flex flex-col items-center justify-center h-56 text-center px-6">
              <Search className="w-8 h-8 opacity-30 mb-2" />
              <div className="text-xs font-medium">Suchbegriff oder Endung eingeben und „Suchen“ starten</div>
              <div className="text-[11px] mt-1" style={{ color: 'var(--qf-text-muted)' }}>
                Tipp: Mit <span className="font-mono-tabular">*.zip</span> oder dem Endungs-Feld findest du gezielt Dateitypen über alle Laufwerke.
              </div>
            </div>
          ) : progress.results.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-56 text-center px-6">
              <div className="text-xs font-medium">
                {isRunning ? 'Suche läuft…' : 'Keine passenden Elemente gefunden'}
              </div>
            </div>
          ) : (
            progress.results.map((item) => {
              const parent = item.parentPath || getParentPath(item.path) || item.path;
              return (
                <div
                  key={item.id}
                  onClick={() => {
                    onNavigateToResult(item);
                    onClose();
                  }}
                  className="flex items-center gap-3 px-4 py-2 text-xs cursor-pointer transition-colors hover:bg-black/5 dark:hover:bg-white/5"
                  style={{ borderColor: 'var(--qf-border)' }}
                >
                  <FileIcon entry={item} size={24} />
                  <div className="flex-1 min-w-0">
                    <div className="font-medium truncate">{item.name}</div>
                    <div className="text-[11px] truncate font-mono-tabular" style={{ color: 'var(--qf-text-muted)' }}>
                      {parent}
                    </div>
                  </div>
                  <div className="text-right tabular-nums shrink-0 text-[11px]" style={{ color: 'var(--qf-text-muted)' }}>
                    <div>{item.isDirectory ? 'Ordner' : formatBytes(item.size)}</div>
                    <div>{formatDateTime(item.modifiedAt)}</div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                    <button
                      onClick={() => {
                        onNavigateToResult(item);
                        onClose();
                      }}
                      title="Im aktuellen Tab öffnen"
                      className="p-1.5 rounded-md hover:bg-black/10 dark:hover:bg-white/10"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => {
                        onOpenParentInNewTab(item.isDirectory ? item.path : parent, item.isDirectory ? item.name : getBaseName(parent));
                        onClose();
                      }}
                      title="In neuem Tab öffnen"
                      className="p-1.5 rounded-md hover:bg-black/10 dark:hover:bg-white/10"
                    >
                      <Layers className="w-3.5 h-3.5" style={{ color: 'var(--qf-accent-primary)' }} />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};

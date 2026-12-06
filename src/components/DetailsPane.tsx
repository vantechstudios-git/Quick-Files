import React, { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  Copy,
  ExternalLink,
  FolderOpen,
  Globe,
  Info,
  Layers,
  Pin,
  RotateCcw,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { fileSystemService } from '../services/fileSystem';
import type {
  FileEntry,
  FolderSizeInfo,
  SearchFileTypeFilter,
  SearchFilters,
  SearchModifiedRange,
  SearchSizeRange,
} from '../types/files';
import {
  formatBytes,
  formatDateTime,
  getBaseName,
  getFileTypeLabel,
  isArchiveFile,
  isImageFile,
  isTextEditable,
} from '../utils/formatters';
import { FileIcon } from './FileIcon';

interface DetailsPaneProps {
  open: boolean;
  currentPath: string;
  entriesInFolder: FileEntry[];
  selectedEntries: FileEntry[];
  isPinned: boolean;
  searchQuery: string;
  searchFilters: SearchFilters;
  hasActiveSearchFilters: boolean;
  isSearchingSubfolders: boolean;
  onUpdateSearchFilters: (patch: Partial<SearchFilters>) => void;
  onResetSearchFilters: () => void;
  onOpenGlobalSearch: () => void;
  onClose: () => void;
  onOpenEntry: (entry: FileEntry) => void;
  onOpenInNewTab: (path: string, label?: string) => void;
  onExtractArchive: (entry: FileEntry, mode: 'here' | 'folder') => void;
  onCopyPath: (path: string) => void;
  onTogglePin: (entry: FileEntry) => void;
  onShowProperties: (entry: FileEntry) => void;
  onContextMenuEntry?: (x: number, y: number, entry: FileEntry) => void;
}

export const DetailsPane: React.FC<DetailsPaneProps> = ({
  open,
  currentPath,
  entriesInFolder,
  selectedEntries,
  isPinned,
  searchQuery,
  searchFilters,
  hasActiveSearchFilters,
  isSearchingSubfolders,
  onUpdateSearchFilters,
  onResetSearchFilters,
  onOpenGlobalSearch,
  onClose,
  onOpenEntry,
  onOpenInNewTab,
  onExtractArchive,
  onCopyPath,
  onTogglePin,
  onShowProperties,
  onContextMenuEntry,
}) => {
  const folderStats = useMemo(() => {
    let totalSize = 0;
    let folderCount = 0;
    for (let i = 0; i < entriesInFolder.length; i++) {
      const item = entriesInFolder[i];
      totalSize += item.size;
      if (item.isDirectory) folderCount++;
    }
    return {
      totalSize,
      folderCount,
      fileCount: entriesInFolder.length - folderCount,
    };
  }, [entriesInFolder]);

  const totalSelectedSize = useMemo(
    () => selectedEntries.reduce((acc, e) => acc + e.size, 0),
    [selectedEntries]
  );

  const single = selectedEntries.length === 1 ? selectedEntries[0] : null;
  const isInArchiveView = Boolean(
    single?.isArchiveEntry || entriesInFolder.some((e) => e.isArchiveEntry)
  );
  const showSearchSection = Boolean(searchQuery.trim() || hasActiveSearchFilters);

  const targetFolderPath =
    open && single?.isDirectory && !single.isArchiveEntry
      ? single.path
      : open && selectedEntries.length === 0 && !isInArchiveView && !showSearchSection
      ? currentPath
      : null;

  const [folderSizeState, setFolderSizeState] = useState<{
    path: string;
    loading: boolean;
    info: FolderSizeInfo | null;
  }>({ path: '', loading: false, info: null });

  useEffect(() => {
    if (!targetFolderPath) return;
    let cancelled = false;
    const reqId = `dp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setFolderSizeState({ path: targetFolderPath, loading: true, info: null });

    fileSystemService
      .getFolderSize(targetFolderPath, reqId)
      .then((info) => {
        if (!cancelled) {
          setFolderSizeState({ path: targetFolderPath, loading: false, info });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setFolderSizeState((prev) => ({ ...prev, loading: false }));
        }
      });

    return () => {
      cancelled = true;
      fileSystemService.cancelFolderSize(reqId);
    };
  }, [targetFolderPath, entriesInFolder]);

  if (!open) return null;

  const resolvedFolderInfo =
    folderSizeState.path === targetFolderPath ? folderSizeState.info : null;
  const isFolderSizeLoading =
    folderSizeState.path === targetFolderPath && folderSizeState.loading;

  return (
    <aside
      className="w-72 xl:w-80 shrink-0 flex flex-col h-full overflow-y-auto qf-scroll select-none"
      style={{
        background: 'var(--qf-bg-sidebar)',
        borderLeft: '1px solid var(--qf-border)',
      }}
    >
      <div
        className="flex items-center justify-between px-3.5 py-2.5 border-b shrink-0"
        style={{ borderColor: 'var(--qf-border)' }}
      >
        <span className="text-xs font-semibold">Detailansicht</span>
        <button
          onClick={onClose}
          title="Detailansicht schließen"
          className="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Contextual Search Settings inside Details Tab */}
      {showSearchSection && (
        <div
          className="p-3.5 border-b space-y-3"
          style={{ borderColor: 'var(--qf-border)', background: 'var(--qf-bg-toolbar)' }}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold">
              <Search className="w-3.5 h-3.5" style={{ color: 'var(--qf-accent-primary)' }} />
              <span>Suchfilter</span>
              <span
                className="px-1.5 py-0.5 rounded text-[10px] tabular-nums"
                style={{ background: 'var(--qf-accent-soft)', color: 'var(--qf-text-primary)' }}
              >
                {entriesInFolder.length} Treffer
              </span>
            </div>
            {hasActiveSearchFilters && (
              <button
                onClick={onResetSearchFilters}
                className="inline-flex items-center gap-1 text-[11px] opacity-75 hover:opacity-100"
                title="Suchfilter zurücksetzen"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset</span>
              </button>
            )}
          </div>

          {/* Scope Toggle */}
          <div className="space-y-1">
            <div className="text-[11px] font-medium" style={{ color: 'var(--qf-text-muted)' }}>
              Suchbereich
            </div>
            <div
              className="grid grid-cols-2 gap-1 p-0.5 rounded-lg"
              style={{ background: 'var(--qf-bg-canvas)', border: '1px solid var(--qf-border)' }}
            >
              <button
                onClick={() => onUpdateSearchFilters({ includeSubfolders: false })}
                className="px-2 py-1 rounded-md text-[11px] font-medium transition-colors"
                style={{
                  background: !searchFilters.includeSubfolders ? 'var(--qf-accent-primary)' : 'transparent',
                  color: !searchFilters.includeSubfolders ? '#fff' : 'var(--qf-text-secondary)',
                }}
              >
                Aktueller Ordner
              </button>
              <button
                onClick={() => onUpdateSearchFilters({ includeSubfolders: true })}
                className="px-2 py-1 rounded-md text-[11px] font-medium transition-colors"
                style={{
                  background: searchFilters.includeSubfolders ? 'var(--qf-accent-primary)' : 'transparent',
                  color: searchFilters.includeSubfolders ? '#fff' : 'var(--qf-text-secondary)',
                }}
              >
                + Unterordner
              </button>
            </div>
            {isSearchingSubfolders && (
              <div className="text-[10px]" style={{ color: 'var(--qf-accent-primary)' }}>
                Durchsucht Unterordner…
              </div>
            )}
          </div>

          {/* Type & Extension */}
          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1 text-[11px]">
              <span style={{ color: 'var(--qf-text-muted)' }}>Dateityp</span>
              <select
                value={searchFilters.fileType}
                onChange={(e) =>
                  onUpdateSearchFilters({ fileType: e.target.value as SearchFileTypeFilter })
                }
                className="w-full h-7 px-2 rounded-md text-xs outline-none"
                style={{
                  background: 'var(--qf-bg-canvas)',
                  border: '1px solid var(--qf-border)',
                  color: 'var(--qf-text-primary)',
                }}
              >
                <option value="all">Alle Typen</option>
                <option value="files">Nur Dateien</option>
                <option value="folders">Nur Ordner</option>
                <option value="images">Bilder</option>
                <option value="documents">Dokumente</option>
                <option value="code">Code & Text</option>
                <option value="archives">Archive</option>
                <option value="media">Audio & Video</option>
              </select>
            </label>

            <label className="space-y-1 text-[11px]">
              <span style={{ color: 'var(--qf-text-muted)' }}>Endung</span>
              <input
                type="text"
                value={searchFilters.extension}
                onChange={(e) => onUpdateSearchFilters({ extension: e.target.value })}
                placeholder="z. B. .pdf, .zip"
                className="w-full h-7 px-2 rounded-md text-xs outline-none"
                style={{
                  background: 'var(--qf-bg-canvas)',
                  border: '1px solid var(--qf-border)',
                  color: 'var(--qf-text-primary)',
                }}
              />
            </label>
          </div>

          {/* Modified & Size */}
          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1 text-[11px]">
              <span style={{ color: 'var(--qf-text-muted)' }}>Geändert</span>
              <select
                value={searchFilters.modifiedRange}
                onChange={(e) =>
                  onUpdateSearchFilters({ modifiedRange: e.target.value as SearchModifiedRange })
                }
                className="w-full h-7 px-2 rounded-md text-xs outline-none"
                style={{
                  background: 'var(--qf-bg-canvas)',
                  border: '1px solid var(--qf-border)',
                  color: 'var(--qf-text-primary)',
                }}
              >
                <option value="any">Beliebig</option>
                <option value="today">Heute</option>
                <option value="7d">Letzte 7 Tage</option>
                <option value="30d">Letzte 30 Tage</option>
                <option value="year">Letztes Jahr</option>
              </select>
            </label>

            <label className="space-y-1 text-[11px]">
              <span style={{ color: 'var(--qf-text-muted)' }}>Größe</span>
              <select
                value={searchFilters.sizeRange}
                onChange={(e) =>
                  onUpdateSearchFilters({ sizeRange: e.target.value as SearchSizeRange })
                }
                className="w-full h-7 px-2 rounded-md text-xs outline-none"
                style={{
                  background: 'var(--qf-bg-canvas)',
                  border: '1px solid var(--qf-border)',
                  color: 'var(--qf-text-primary)',
                }}
              >
                <option value="any">Beliebig</option>
                <option value="small">&lt; 1 MB</option>
                <option value="medium">1 – 50 MB</option>
                <option value="large">&gt; 50 MB</option>
              </select>
            </label>
          </div>

          {/* Checkboxes */}
          <div className="space-y-1.5 text-[11px]">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={searchFilters.includeHidden}
                onChange={(e) => onUpdateSearchFilters({ includeHidden: e.target.checked })}
                className="rounded accent-purple-500"
              />
              <span>Versteckte Elemente einschließen</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={searchFilters.caseSensitive}
                onChange={(e) => onUpdateSearchFilters({ caseSensitive: e.target.checked })}
                className="rounded accent-purple-500"
              />
              <span>Groß-/Kleinschreibung beachten</span>
            </label>
          </div>

          <button
            onClick={onOpenGlobalSearch}
            className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium hover:bg-black/10 dark:hover:bg-white/10"
            style={{
              background: 'var(--qf-bg-elevated)',
              border: '1px solid var(--qf-border)',
            }}
          >
            <Globe className="w-3.5 h-3.5" style={{ color: 'var(--qf-accent-primary)' }} />
            <span>In Globaler Suche öffnen</span>
          </button>
        </div>
      )}

      {selectedEntries.length === 0 ? (
        <div className="p-4 space-y-4">
          <div className="flex flex-col items-center text-center py-4">
            <div
              className="w-16 h-16 rounded-2xl flex items-center justify-center mb-3"
              style={{ background: 'var(--qf-bg-toolbar)', border: '1px solid var(--qf-border)' }}
            >
              <FolderOpen className="w-8 h-8 text-amber-400" />
            </div>
            <div className="text-sm font-semibold truncate max-w-full">
              {getBaseName(currentPath) || currentPath}
            </div>
            <div className="text-xs mt-0.5 tabular-nums" style={{ color: 'var(--qf-text-muted)' }}>
              {entriesInFolder.length} Elemente ·{' '}
              {resolvedFolderInfo
                ? formatBytes(resolvedFolderInfo.totalBytes)
                : isFolderSizeLoading
                ? `${formatBytes(folderStats.totalSize)} …`
                : formatBytes(folderStats.totalSize)}
            </div>
          </div>

          <div
            className="rounded-lg p-3 space-y-2 text-xs"
            style={{ background: 'var(--qf-bg-toolbar)', border: '1px solid var(--qf-border)' }}
          >
            <div className="flex justify-between gap-2">
              <span style={{ color: 'var(--qf-text-muted)' }}>Aktueller Pfad</span>
              <span className="font-mono-tabular truncate max-w-[155px]" title={currentPath}>
                {currentPath}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span style={{ color: 'var(--qf-text-muted)' }}>Gesamtgröße</span>
              <span className="tabular-nums font-medium">
                {resolvedFolderInfo
                  ? formatBytes(resolvedFolderInfo.totalBytes)
                  : isFolderSizeLoading
                  ? 'Berechnet…'
                  : formatBytes(folderStats.totalSize)}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span style={{ color: 'var(--qf-text-muted)' }}>Ordner</span>
              <span className="tabular-nums">{folderStats.folderCount}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span style={{ color: 'var(--qf-text-muted)' }}>Dateien</span>
              <span className="tabular-nums">{folderStats.fileCount}</span>
            </div>
          </div>
          <p className="text-[11px] leading-relaxed" style={{ color: 'var(--qf-text-muted)' }}>
            Wähle eine Datei oder einen Ordner aus, um Vorschau, Metadaten und Schnellaktionen anzuzeigen.
          </p>
        </div>
      ) : selectedEntries.length > 1 ? (
        <div className="p-4 space-y-4">
          <div className="text-center py-4">
            <div className="text-2xl font-display font-bold tabular-nums">
              {selectedEntries.length}
            </div>
            <div className="text-xs font-medium mt-0.5">Elemente ausgewählt</div>
            <div className="text-xs mt-1 tabular-nums" style={{ color: 'var(--qf-text-muted)' }}>
              Gesamtgröße: {formatBytes(totalSelectedSize)}
            </div>
          </div>
          <div className="space-y-1">
            {selectedEntries.slice(0, 8).map((item) => (
              <div
                key={item.id}
                className="flex items-center gap-2 px-2 py-1 rounded text-xs"
                style={{ background: 'var(--qf-bg-toolbar)' }}
              >
                <FileIcon entry={item} size={18} />
                <span className="truncate flex-1">{item.name}</span>
              </div>
            ))}
            {selectedEntries.length > 8 && (
              <div className="text-[11px] text-center pt-1" style={{ color: 'var(--qf-text-muted)' }}>
                +{selectedEntries.length - 8} weitere
              </div>
            )}
          </div>
        </div>
      ) : single ? (
        <div
          className="p-4 space-y-4"
          onContextMenu={(e) => {
            if (!onContextMenuEntry) return;
            e.preventDefault();
            e.stopPropagation();
            onContextMenuEntry(e.clientX, e.clientY, single);
          }}
        >
          {/* Preview Header */}
          <div className="flex flex-col items-center text-center">
            {isImageFile(single) && single.thumbnailUrl ? (
              <img
                src={single.thumbnailUrl}
                alt={single.name}
                referrerPolicy="no-referrer"
                className="w-full h-36 object-cover rounded-lg mb-3 border border-white/10 shadow-md"
              />
            ) : (
              <div className="my-2">
                <FileIcon entry={single} size={76} />
              </div>
            )}
            <div className="text-sm font-semibold break-words w-full">{single.name}</div>
            <div className="text-xs mt-0.5" style={{ color: 'var(--qf-text-muted)' }}>
              {getFileTypeLabel(single)}
            </div>
          </div>

          {isTextEditable(single) && single.content && (
            <div
              className="rounded-lg p-2.5 text-[11px] font-mono-tabular whitespace-pre-wrap max-h-36 overflow-y-auto qf-scroll"
              style={{
                background: 'var(--qf-bg-canvas)',
                border: '1px solid var(--qf-border)',
                color: 'var(--qf-text-secondary)',
              }}
            >
              {single.content.slice(0, 420)}
            </div>
          )}

          {isArchiveFile(single) && (
            <div
              className="rounded-lg p-2.5 space-y-2"
              style={{ background: 'var(--qf-bg-toolbar)', border: '1px solid var(--qf-border)' }}
            >
              <div className="flex items-center justify-between text-xs font-medium">
                <span className="flex items-center gap-1.5">
                  <Archive className="w-3.5 h-3.5" style={{ color: 'var(--qf-accent-primary)' }} />
                  <span>Archiv-Inhalt</span>
                </span>
                <span className="text-[11px] tabular-nums" style={{ color: 'var(--qf-text-muted)' }}>
                  {single.archiveEntries?.length ?? 1} Dateien
                </span>
              </div>
              {single.archiveEntries?.slice(0, 4).map((ae) => (
                <div key={ae.name} className="flex justify-between text-[11px]" style={{ color: 'var(--qf-text-secondary)' }}>
                  <span className="truncate pr-2">{ae.name}</span>
                  <span className="tabular-nums shrink-0">{formatBytes(ae.size)}</span>
                </div>
              ))}
              <div className="grid grid-cols-2 gap-1.5 pt-1">
                <button
                  onClick={() => onExtractArchive(single, 'here')}
                  className="px-2 py-1 rounded text-[11px] font-medium hover:bg-black/10 dark:hover:bg-white/10"
                  style={{ background: 'var(--qf-bg-elevated)', border: '1px solid var(--qf-border)' }}
                >
                  Hier entpacken
                </button>
                <button
                  onClick={() => onExtractArchive(single, 'folder')}
                  className="px-2 py-1 rounded text-[11px] font-medium text-white"
                  style={{ background: 'var(--qf-accent-primary)' }}
                >
                  In Ordner
                </button>
              </div>
            </div>
          )}

          <div
            className="rounded-lg p-3 space-y-2 text-xs"
            style={{ background: 'var(--qf-bg-toolbar)', border: '1px solid var(--qf-border)' }}
          >
            {single.isDirectory ? (
              <>
                <div className="flex justify-between gap-2">
                  <span style={{ color: 'var(--qf-text-muted)' }}>Ordnergröße</span>
                  <span className="tabular-nums font-medium">
                    {single.isArchiveEntry
                      ? formatBytes(single.size)
                      : resolvedFolderInfo
                      ? formatBytes(resolvedFolderInfo.totalBytes)
                      : isFolderSizeLoading
                      ? 'Berechnet…'
                      : '—'}
                  </span>
                </div>
                {resolvedFolderInfo && !single.isArchiveEntry && (
                  <div className="flex justify-between gap-2">
                    <span style={{ color: 'var(--qf-text-muted)' }}>Inhalt</span>
                    <span className="tabular-nums">
                      {resolvedFolderInfo.fileCount} Dateien, {resolvedFolderInfo.folderCount} Ordner
                    </span>
                  </div>
                )}
              </>
            ) : (
              <div className="flex justify-between gap-2">
                <span style={{ color: 'var(--qf-text-muted)' }}>Größe</span>
                <span className="tabular-nums font-medium">{formatBytes(single.size)}</span>
              </div>
            )}
            <div className="flex justify-between gap-2">
              <span style={{ color: 'var(--qf-text-muted)' }}>Geändert</span>
              <span className="tabular-nums">{formatDateTime(single.modifiedAt)}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span style={{ color: 'var(--qf-text-muted)' }}>Erstellt</span>
              <span className="tabular-nums">{formatDateTime(single.createdAt)}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span style={{ color: 'var(--qf-text-muted)' }}>Zugriff</span>
              <span className="inline-flex items-center gap-1 text-emerald-400">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Vollzugriff</span>
              </span>
            </div>
            <div className="pt-1 border-t" style={{ borderColor: 'var(--qf-border)' }}>
              <div className="text-[11px] mb-0.5" style={{ color: 'var(--qf-text-muted)' }}>
                Pfad
              </div>
              <div className="font-mono-tabular text-[11px] break-all select-text" style={{ color: 'var(--qf-text-secondary)' }}>
                {single.path}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <button
              onClick={() => onOpenEntry(single)}
              className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-white"
              style={{ background: 'var(--qf-accent-primary)' }}
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Öffnen</span>
            </button>
            {single.isDirectory && (
              <button
                onClick={() => onOpenInNewTab(single.path, single.name)}
                className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium hover:bg-black/10 dark:hover:bg-white/10"
                style={{ background: 'var(--qf-bg-toolbar)', border: '1px solid var(--qf-border)' }}
              >
                <Layers className="w-3.5 h-3.5" style={{ color: 'var(--qf-accent-primary)' }} />
                <span>Neuer Tab</span>
              </button>
            )}
            <button
              onClick={() => onCopyPath(single.path)}
              className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium hover:bg-black/10 dark:hover:bg-white/10"
              style={{ background: 'var(--qf-bg-toolbar)', border: '1px solid var(--qf-border)' }}
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Pfad</span>
            </button>
            <button
              onClick={() => onTogglePin(single)}
              className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium hover:bg-black/10 dark:hover:bg-white/10"
              style={{ background: 'var(--qf-bg-toolbar)', border: '1px solid var(--qf-border)' }}
            >
              <Pin className="w-3.5 h-3.5" />
              <span>{isPinned ? 'Lösen' : 'Anheften'}</span>
            </button>
            <button
              onClick={() => onShowProperties(single)}
              className={`${single.isDirectory ? 'col-span-2 ' : ''}inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium hover:bg-black/10 dark:hover:bg-white/10`}
              style={{ background: 'var(--qf-bg-toolbar)', border: '1px solid var(--qf-border)' }}
            >
              <Info className="w-3.5 h-3.5" />
              <span>Eigenschaften</span>
            </button>
          </div>
        </div>
      ) : null}
    </aside>
  );
};

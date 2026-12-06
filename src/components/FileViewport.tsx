import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, FolderInput, FolderOpen } from 'lucide-react';
import { isElectronEnv } from '../services/fileSystem';
import type {
  ClipboardState,
  FileEntry,
  GroupByMode,
  ViewMode,
} from '../types/files';
import {
  formatBytes,
  formatDateTime,
  getBaseName,
  getFileTypeLabel,
  groupEntries,
} from '../utils/formatters';
import { FileIcon } from './FileIcon';

interface FileViewportProps {
  entries: FileEntry[];
  currentPath: string;
  viewMode: ViewMode;
  groupBy: GroupByMode;
  selectedIds: string[];
  renamingId: string | null;
  clipboard: ClipboardState | null;
  compact: boolean;
  showImageThumbnails: boolean;
  searchQuery: string;
  onSelectIds: (ids: string[]) => void;
  onOpenEntry: (entry: FileEntry) => void;
  onCommitRename: (entry: FileEntry, newName: string) => void;
  onCancelRename: () => void;
  onContextMenuEmpty: (x: number, y: number) => void;
  onContextMenuEntry: (x: number, y: number, entry: FileEntry) => void;
  onMoveEntriesToFolder: (sourceIds: string[], destDirPath: string, destLabel: string) => void;
  onCopyEntriesToFolder: (sourceIds: string[], destDirPath: string, destLabel: string) => void;
  onDropExternalFiles: (files: File[], uriList: string, destDirPath: string) => void;
  onClearSearch: () => void;
  onCreateFolder: () => void;
}

type VirtualRow =
  | {
      kind: 'group-header';
      key: string;
      top: number;
      height: number;
      groupKey: string;
      label: string;
      count: number;
    }
  | {
      kind: 'details-header';
      key: string;
      top: number;
      height: number;
    }
  | {
      kind: 'items';
      key: string;
      top: number;
      height: number;
      items: FileEntry[];
    };

const OVERSCAN_PX = 360;

function hasDragFilePayload(e: React.DragEvent): boolean {
  const dt = e.dataTransfer;
  if (!dt) return false;
  const types = dt.types;
  if (types) {
    for (let i = 0; i < types.length; i++) {
      const t = types[i];
      if (t === 'Files' || t === 'application/x-qf-ids' || t === 'text/uri-list') {
        return true;
      }
    }
  }
  const items = dt.items;
  if (items) {
    for (let i = 0; i < items.length; i++) {
      if (items[i].kind === 'file') return true;
    }
  }
  return false;
}

function getPreferredDropEffect(
  dt: DataTransfer,
  isInternal: boolean,
  ctrlKey: boolean
): DataTransfer['dropEffect'] {
  const allowed = dt.effectAllowed || 'all';
  if (isInternal && !ctrlKey) {
    if (allowed === 'all' || allowed === 'copyMove' || allowed === 'move' || allowed === 'uninitialized') {
      return 'move';
    }
  }
  if (allowed === 'move') return 'move';
  return 'copy';
}

export const FileViewport: React.FC<FileViewportProps> = ({
  entries,
  currentPath,
  viewMode,
  groupBy,
  selectedIds,
  renamingId,
  clipboard,
  compact,
  showImageThumbnails,
  searchQuery,
  onSelectIds,
  onOpenEntry,
  onCommitRename,
  onCancelRename,
  onContextMenuEmpty,
  onContextMenuEntry,
  onMoveEntriesToFolder,
  onCopyEntriesToFolder,
  onDropExternalFiles,
  onClearSearch,
  onCreateFolder,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const rafScrollRef = useRef<number | null>(null);
  const internalDragRef = useRef<{
    ids: string[];
    paths: string[];
    sourceDir: string;
  } | null>(null);
  const externalDragDepthRef = useRef(0);

  const [viewportSize, setViewportSize] = useState({ width: 900, height: 600 });
  const [scrollTop, setScrollTop] = useState(0);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [renameDraft, setRenameDraft] = useState('');
  const [dragOverFolderId, setDragOverFolderId] = useState<string | null>(null);
  const [externalDragActive, setExternalDragActive] = useState(false);
  const [marquee, setMarquee] = useState<{
    startX: number;
    startY: number;
    curX: number;
    curY: number;
    active: boolean;
  } | null>(null);

  // Reset scroll to top on directory switch
  useEffect(() => {
    if (containerRef.current) {
      containerRef.current.scrollTop = 0;
    }
    setScrollTop(0);
    setDragOverFolderId(null);
    setExternalDragActive(false);
    externalDragDepthRef.current = 0;
  }, [currentPath]);

  // Measure viewport dimensions efficiently via ResizeObserver
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      setViewportSize({
        width: el.clientWidth || 900,
        height: el.clientHeight || 600,
      });
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Safety cleanup for native drag state if dropped onto an external application or cancelled
  useEffect(() => {
    const clearDrag = () => {
      internalDragRef.current = null;
      externalDragDepthRef.current = 0;
      setDragOverFolderId(null);
      setExternalDragActive(false);
    };
    window.addEventListener('pointerdown', clearDrag);
    window.addEventListener('mouseup', clearDrag);
    window.addEventListener('dragend', clearDrag);
    window.addEventListener('blur', clearDrag);
    return () => {
      window.removeEventListener('pointerdown', clearDrag);
      window.removeEventListener('mouseup', clearDrag);
      window.removeEventListener('dragend', clearDrag);
      window.removeEventListener('blur', clearDrag);
    };
  }, []);

  useEffect(() => {
    if (renamingId) {
      const target = entries.find((e) => e.id === renamingId);
      if (target) setRenameDraft(target.name);
    }
  }, [renamingId, entries]);

  const handleScroll = useCallback(() => {
    if (rafScrollRef.current !== null) return;
    rafScrollRef.current = requestAnimationFrame(() => {
      rafScrollRef.current = null;
      if (containerRef.current) {
        setScrollTop(containerRef.current.scrollTop);
      }
    });
  }, []);

  useEffect(() => {
    return () => {
      if (rafScrollRef.current !== null) {
        cancelAnimationFrame(rafScrollRef.current);
      }
    };
  }, []);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const entryIndexMap = useMemo(() => {
    const map = new Map<string, number>();
    for (let i = 0; i < entries.length; i++) {
      map.set(entries[i].id, i);
    }
    return map;
  }, [entries]);

  const groups = useMemo(() => groupEntries(entries, groupBy), [entries, groupBy]);
  const cutSet = useMemo(
    () => new Set(clipboard?.mode === 'cut' ? clipboard.items.map((i) => i.id) : []),
    [clipboard]
  );

  const iconSize =
    viewMode === 'extra-large'
      ? 80
      : viewMode === 'large'
      ? compact
        ? 52
        : 60
      : viewMode === 'medium'
      ? 42
      : viewMode === 'tiles'
      ? 44
      : 20;

  const padX = viewportSize.width >= 640 ? 16 : 12;
  const padY = viewportSize.width >= 640 ? 16 : 12;
  const innerWidth = Math.max(220, viewportSize.width - padX * 2);
  const gap = viewMode === 'details' ? 0 : compact ? 4 : 8;

  const { cols, itemHeight } = useMemo(() => {
    if (viewMode === 'details') {
      return { cols: 1, itemHeight: compact ? 30 : 34 };
    }
    if (viewMode === 'list') {
      return { cols: 1, itemHeight: compact ? 30 : 34 };
    }
    if (viewMode === 'tiles') {
      const c = Math.max(1, Math.floor((innerWidth + gap) / (230 + gap)));
      return { cols: c, itemHeight: 60 };
    }
    const minCol =
      viewMode === 'extra-large' ? 132 : viewMode === 'large' ? 108 : 92;
    const c = Math.max(1, Math.floor((innerWidth + gap) / (minCol + gap)));
    const padCard = compact ? 12 : 20;
    return { cols: c, itemHeight: padCard + iconSize + 6 + 34 };
  }, [viewMode, innerWidth, gap, compact, iconSize]);

  // Build flat virtual row table for instant O(log N) rendering even at 50,000+ files
  const { virtualRows, totalHeight } = useMemo(() => {
    const rows: VirtualRow[] = [];
    let y = 0;

    for (let gIdx = 0; gIdx < groups.length; gIdx++) {
      const group = groups[gIdx];
      const isCollapsed = Boolean(collapsedGroups[group.key]);

      if (group.label) {
        rows.push({
          kind: 'group-header',
          key: `gh-${group.key}`,
          top: y,
          height: 28,
          groupKey: group.key,
          label: group.label,
          count: group.items.length,
        });
        y += 32;
      }

      if (!isCollapsed) {
        if (viewMode === 'details') {
          rows.push({
            kind: 'details-header',
            key: `dh-${group.key}`,
            top: y,
            height: 30,
          });
          y += 30;
        }

        const count = group.items.length;
        for (let i = 0; i < count; i += cols) {
          const slice = group.items.slice(i, i + cols);
          rows.push({
            kind: 'items',
            key: `row-${group.key}-${i}`,
            top: y,
            height: itemHeight,
            items: slice,
          });
          y += itemHeight + gap;
        }
        if (gIdx < groups.length - 1) {
          y += 12;
        }
      }
    }

    return { virtualRows: rows, totalHeight: Math.max(0, y) };
  }, [groups, collapsedGroups, viewMode, cols, itemHeight, gap]);

  // Binary search for visible virtual rows
  const visibleRows = useMemo(() => {
    if (virtualRows.length === 0) return [];
    const minY = Math.max(0, scrollTop - OVERSCAN_PX);
    const maxY = scrollTop + viewportSize.height + OVERSCAN_PX;

    let lo = 0;
    let hi = virtualRows.length - 1;
    let startIdx = virtualRows.length;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const r = virtualRows[mid];
      if (r.top + r.height >= minY) {
        startIdx = mid;
        hi = mid - 1;
      } else {
        lo = mid + 1;
      }
    }

    const slice: VirtualRow[] = [];
    for (let i = startIdx; i < virtualRows.length; i++) {
      const r = virtualRows[i];
      if (r.top > maxY) break;
      slice.push(r);
    }
    return slice;
  }, [virtualRows, scrollTop, viewportSize.height]);

  const handleEntryClick = (e: React.MouseEvent, entry: FileEntry) => {
    e.stopPropagation();
    if (e.ctrlKey || e.metaKey) {
      if (selectedSet.has(entry.id)) {
        onSelectIds(selectedIds.filter((id) => id !== entry.id));
      } else {
        onSelectIds([...selectedIds, entry.id]);
      }
    } else if (e.shiftKey && selectedIds.length > 0) {
      const lastId = selectedIds[selectedIds.length - 1];
      const idxA = entryIndexMap.get(lastId) ?? -1;
      const idxB = entryIndexMap.get(entry.id) ?? -1;
      if (idxA >= 0 && idxB >= 0) {
        const [start, end] = idxA < idxB ? [idxA, idxB] : [idxB, idxA];
        onSelectIds(entries.slice(start, end + 1).map((item) => item.id));
      }
    } else {
      onSelectIds([entry.id]);
    }
  };

  // Native OS Drag-Out + Internal Drag Tracking
  const handleEntryDragStart = (e: React.DragEvent, entry: FileEntry) => {
    const draggedEntries = selectedSet.has(entry.id)
      ? entries.filter((item) => selectedSet.has(item.id))
      : [entry];

    if (!selectedSet.has(entry.id)) {
      onSelectIds([entry.id]);
    }

    const ids = draggedEntries.map((d) => d.id);
    const paths = draggedEntries.map((d) => d.path);
    const containsArchiveEntries = draggedEntries.some((d) => d.isArchiveEntry);
    internalDragRef.current = { ids, paths, sourceDir: currentPath };

    if (isElectronEnv() && !containsArchiveEntries) {
      // Required so Chromium yields to Electron's native OLE DoDragDrop session
      e.preventDefault();
      window.quickFilesDesktop!.fs.startDrag(paths);
    } else {
      e.dataTransfer.setData('application/x-qf-ids', JSON.stringify(ids));
      e.dataTransfer.effectAllowed = 'copyMove';
    }
  };

  const resolveDropAction = (
    e: React.DragEvent,
    destFolder: FileEntry | null
  ) => {
    e.preventDefault();
    e.stopPropagation();
    externalDragDepthRef.current = 0;
    setDragOverFolderId(null);
    setExternalDragActive(false);

    // Snapshot File objects, DataTransferItem files, and URIs synchronously before any async call
    const dt = e.dataTransfer;
    const droppedFiles: File[] = Array.from(dt?.files || []);
    if (dt?.items) {
      const seenKeys = new Set(
        droppedFiles.map((f) => {
          let p = '';
          if (isElectronEnv()) {
            try {
              p = window.quickFilesDesktop!.fs.getPathForFile(f);
            } catch {}
          }
          return p ? p.toLowerCase() : `${f.name}:${f.size}:${f.lastModified}`;
        })
      );
      for (let i = 0; i < dt.items.length; i++) {
        const item = dt.items[i];
        if (item.kind !== 'file') continue;
        const asFile = item.getAsFile();
        if (!asFile) continue;
        let p = '';
        if (isElectronEnv()) {
          try {
            p = window.quickFilesDesktop!.fs.getPathForFile(asFile);
          } catch {}
        }
        const key = p ? p.toLowerCase() : `${asFile.name}:${asFile.size}:${asFile.lastModified}`;
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          droppedFiles.push(asFile);
        }
      }
    }

    const uriList = dt?.getData('text/uri-list') || '';
    const qfIdsRaw = dt?.getData('application/x-qf-ids') || '';
    const destDirPath = destFolder ? destFolder.path : currentPath;
    const destLabel = destFolder ? destFolder.name : getBaseName(currentPath) || currentPath;

    // 1. Web-mode internal drag payload
    if (qfIdsRaw) {
      try {
        const ids = JSON.parse(qfIdsRaw) as string[];
        if (Array.isArray(ids) && ids.length > 0 && destFolder && !ids.includes(destFolder.id)) {
          if (e.ctrlKey) {
            onCopyEntriesToFolder(ids, destDirPath, destLabel);
          } else {
            onMoveEntriesToFolder(ids, destDirPath, destLabel);
          }
        }
      } catch {}
      internalDragRef.current = null;
      return;
    }

    // 2. Check if this drop came from Quick Files' own active drag session
    const internal = internalDragRef.current;
    internalDragRef.current = null;

    if (internal) {
      const droppedPaths = isElectronEnv()
        ? droppedFiles
            .map((f) => {
              try {
                return window.quickFilesDesktop!.fs.getPathForFile(f);
              } catch {
                return '';
              }
            })
            .filter(Boolean)
        : [];
      const internalPathSet = new Set(internal.paths.map((p) => p.toLowerCase()));
      const matchesInternal =
        droppedPaths.length === 0 ||
        droppedPaths.every((p) => internalPathSet.has(p.toLowerCase()));

      if (matchesInternal) {
        if (destFolder) {
          if (internal.ids.includes(destFolder.id)) return;
          if (e.ctrlKey) {
            onCopyEntriesToFolder(internal.ids, destDirPath, destLabel);
          } else {
            onMoveEntriesToFolder(internal.ids, destDirPath, destLabel);
          }
          return;
        }
        // Dropped onto empty viewport of the same folder -> no-op
        if (internal.sourceDir.toLowerCase() === currentPath.toLowerCase()) {
          return;
        }
        if (e.ctrlKey) {
          onCopyEntriesToFolder(internal.ids, destDirPath, destLabel);
        } else {
          onMoveEntriesToFolder(internal.ids, destDirPath, destLabel);
        }
        return;
      }
    }

    // 3. External drop (WinRAR, 7-Zip, Windows Explorer, Desktop, Browser, etc.)
    onDropExternalFiles(droppedFiles, uriList, destDirPath);
  };

  // Marquee selection box (virtualized math hit-testing across all items)
  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest('[data-entry-card="true"]')) return;
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const curScrollTop = containerRef.current?.scrollTop ?? 0;
    const startX = e.clientX - rect.left;
    const startY = e.clientY - rect.top + curScrollTop;
    setMarquee({ startX, startY, curX: startX, curY: startY, active: false });
    if (!e.ctrlKey && !e.shiftKey) {
      onSelectIds([]);
    }
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!marquee || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const curScrollTop = containerRef.current.scrollTop;
    const curX = e.clientX - rect.left;
    const curY = e.clientY - rect.top + curScrollTop;
    const moved = Math.abs(curX - marquee.startX) > 6 || Math.abs(curY - marquee.startY) > 6;
    setMarquee({ ...marquee, curX, curY, active: marquee.active || moved });

    if (moved) {
      const boxLeft = Math.min(marquee.startX, curX) - padX;
      const boxRight = Math.max(marquee.startX, curX) - padX;
      const boxTop = Math.min(marquee.startY, curY) - padY;
      const boxBottom = Math.max(marquee.startY, curY) - padY;
      const colWidth = cols > 1 ? (innerWidth - gap * (cols - 1)) / cols : innerWidth;

      const hitIds: string[] = [];
      for (let rIdx = 0; rIdx < virtualRows.length; rIdx++) {
        const row = virtualRows[rIdx];
        if (row.kind !== 'items') continue;
        if (row.top + row.height < boxTop) continue;
        if (row.top > boxBottom) break;

        for (let c = 0; c < row.items.length; c++) {
          const itemLeft = c * (colWidth + gap);
          const itemRight = itemLeft + colWidth;
          if (itemLeft < boxRight && itemRight > boxLeft) {
            hitIds.push(row.items[c].id);
          }
        }
      }
      onSelectIds(hitIds);
    }
  };

  const handleMouseUp = () => {
    setMarquee(null);
  };

  const renderRenameInput = (entry: FileEntry, center = true) => (
    <input
      autoFocus
      value={renameDraft}
      onChange={(e) => setRenameDraft(e.target.value)}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onFocus={(e) => {
        const dot = entry.isDirectory ? -1 : e.target.value.lastIndexOf('.');
        e.target.setSelectionRange(0, dot > 0 ? dot : e.target.value.length);
      }}
      onBlur={() => onCommitRename(entry, renameDraft)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') onCommitRename(entry, renameDraft);
        if (e.key === 'Escape') onCancelRename();
      }}
      className={`w-full px-1.5 py-0.5 rounded text-xs outline-none ${
        center ? 'text-center' : 'text-left'
      }`}
      style={{
        background: 'var(--qf-bg-elevated)',
        border: '1px solid var(--qf-accent-primary)',
        color: 'var(--qf-text-primary)',
      }}
    />
  );

  return (
    <div
      ref={containerRef}
      onScroll={handleScroll}
      className="relative flex-1 overflow-y-auto qf-scroll p-3 sm:p-4 outline-none"
      style={{
        background: 'var(--qf-bg-canvas)',
        boxShadow:
          externalDragActive && !dragOverFolderId
            ? 'inset 0 0 0 2px var(--qf-accent-primary)'
            : 'none',
      }}
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onDragEnter={(e) => {
        if (!hasDragFilePayload(e) && !internalDragRef.current) return;
        e.preventDefault();
        if (!internalDragRef.current) {
          setExternalDragActive(true);
        }
      }}
      onDragOver={(e) => {
        if (!hasDragFilePayload(e) && !internalDragRef.current) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = getPreferredDropEffect(
          e.dataTransfer,
          Boolean(internalDragRef.current),
          e.ctrlKey
        );
        if (!internalDragRef.current && !externalDragActive) {
          setExternalDragActive(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget.contains(e.relatedTarget as Node)) return;
        externalDragDepthRef.current = 0;
        setExternalDragActive(false);
        setDragOverFolderId(null);
      }}
      onDrop={(e) => resolveDropAction(e, null)}
      onContextMenu={(e) => {
        if ((e.target as HTMLElement).closest('[data-entry-card="true"]')) return;
        e.preventDefault();
        onContextMenuEmpty(e.clientX, e.clientY);
      }}
    >
      {/* External Drop Hint Pill */}
      {externalDragActive && !dragOverFolderId && (
        <div
          className="pointer-events-none fixed bottom-12 left-1/2 -translate-x-1/2 z-40 inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-medium shadow-lg"
          style={{
            background: 'var(--qf-bg-elevated)',
            border: '1px solid var(--qf-accent-primary)',
            color: 'var(--qf-text-primary)',
          }}
        >
          <FolderInput className="w-4 h-4" style={{ color: 'var(--qf-accent-primary)' }} />
          <span>In „{getBaseName(currentPath) || currentPath}“ kopieren</span>
        </div>
      )}

      {/* Marquee overlay */}
      {marquee?.active && (
        <div
          className="pointer-events-none absolute z-30 rounded-sm"
          style={{
            left: Math.min(marquee.startX, marquee.curX),
            top: Math.min(marquee.startY, marquee.curY),
            width: Math.abs(marquee.curX - marquee.startX),
            height: Math.abs(marquee.curY - marquee.startY),
            background: 'var(--qf-accent-soft)',
            border: '1px solid var(--qf-accent-primary)',
          }}
        />
      )}

      {entries.length === 0 ? (
        <div className="h-full min-h-[320px] flex flex-col items-center justify-center text-center px-6">
          <div
            className="w-14 h-14 rounded-2xl flex items-center justify-center mb-3"
            style={{ background: 'var(--qf-bg-toolbar)', border: '1px solid var(--qf-border)' }}
          >
            <FolderOpen className="w-7 h-7 opacity-60" />
          </div>
          <p className="text-sm font-medium mb-1">
            {searchQuery
              ? `Keine Treffer für „${searchQuery}“`
              : `Dieser Ordner (${currentPath}) ist leer`}
          </p>
          <p className="text-xs mb-4" style={{ color: 'var(--qf-text-muted)' }}>
            {searchQuery
              ? 'Passe den Suchbegriff an oder setze den Filter zurück.'
              : 'Lege einen neuen Ordner an, ziehe Dateien hinein oder nutze das Rechtsklick-Menü.'}
          </p>
          {searchQuery ? (
            <button
              onClick={onClearSearch}
              className="px-3.5 py-1.5 rounded-lg text-xs font-medium text-white"
              style={{ background: 'var(--qf-accent-primary)' }}
            >
              Suche zurücksetzen
            </button>
          ) : (
            <button
              onClick={onCreateFolder}
              className="px-3.5 py-1.5 rounded-lg text-xs font-medium text-white"
              style={{ background: 'var(--qf-accent-primary)' }}
            >
              Neuen Ordner erstellen
            </button>
          )}
        </div>
      ) : (
        <div className="relative w-full" style={{ height: totalHeight }}>
          {visibleRows.map((row) => {
            if (row.kind === 'group-header') {
              const isCollapsed = Boolean(collapsedGroups[row.groupKey]);
              return (
                <div
                  key={row.key}
                  style={{ position: 'absolute', top: row.top, left: 0, right: 0, height: row.height }}
                >
                  <button
                    onClick={() =>
                      setCollapsedGroups((prev) => ({
                        ...prev,
                        [row.groupKey]: !prev[row.groupKey],
                      }))
                    }
                    className="flex items-center gap-1.5 px-1 py-0.5 rounded hover:bg-black/5 dark:hover:bg-white/5 text-xs font-semibold"
                    style={{ color: 'var(--qf-text-secondary)' }}
                  >
                    {isCollapsed ? (
                      <ChevronRight className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                    <span>{row.label}</span>
                    <span className="text-[11px] font-normal opacity-55 tabular-nums">
                      ({row.count})
                    </span>
                  </button>
                </div>
              );
            }

            if (row.kind === 'details-header') {
              return (
                <div
                  key={row.key}
                  className="grid grid-cols-[minmax(180px,1fr)_140px_140px_90px] items-center border-b text-[11px] font-medium px-2.5"
                  style={{
                    position: 'absolute',
                    top: row.top,
                    left: 0,
                    right: 0,
                    height: row.height,
                    borderColor: 'var(--qf-border)',
                    color: 'var(--qf-text-muted)',
                  }}
                >
                  <span>Name</span>
                  <span>Änderungsdatum</span>
                  <span>Typ</span>
                  <span className="text-right">Größe</span>
                </div>
              );
            }

            // Virtualized item row (single row in details/list, or N-column grid row)
            if (viewMode === 'details') {
              const entry = row.items[0];
              const selected = selectedSet.has(entry.id);
              const isCut = cutSet.has(entry.id);
              const isDragTarget = dragOverFolderId === entry.id;
              return (
                <div
                  key={entry.id}
                  data-entry-card="true"
                  data-entry-id={entry.id}
                  draggable
                  onDragStart={(e) => handleEntryDragStart(e, entry)}
                  onDragOver={(e) => {
                    if (!hasDragFilePayload(e) && !internalDragRef.current) return;
                    if (entry.isDirectory) {
                      e.preventDefault();
                      e.stopPropagation();
                      e.dataTransfer.dropEffect = getPreferredDropEffect(
                        e.dataTransfer,
                        Boolean(internalDragRef.current),
                        e.ctrlKey
                      );
                      if (dragOverFolderId !== entry.id) setDragOverFolderId(entry.id);
                    } else {
                      e.preventDefault();
                      if (dragOverFolderId !== null) setDragOverFolderId(null);
                    }
                  }}
                  onDragLeave={(e) => {
                    if (e.currentTarget.contains(e.relatedTarget as Node)) return;
                    if (dragOverFolderId === entry.id) setDragOverFolderId(null);
                  }}
                  onDrop={(e) => {
                    if (entry.isDirectory) {
                      resolveDropAction(e, entry);
                    } else {
                      resolveDropAction(e, null);
                    }
                  }}
                  onClick={(e) => handleEntryClick(e, entry)}
                  onDoubleClick={() => onOpenEntry(entry)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (!selected) onSelectIds([entry.id]);
                    onContextMenuEntry(e.clientX, e.clientY, entry);
                  }}
                  className={`grid grid-cols-[minmax(180px,1fr)_140px_140px_90px] items-center px-2.5 rounded-md cursor-default transition-colors text-xs hover:bg-black/5 dark:hover:bg-white/[0.05] ${
                    isCut ? 'opacity-45' : ''
                  }`}
                  style={{
                    position: 'absolute',
                    top: row.top,
                    left: 0,
                    right: 0,
                    height: row.height,
                    background: isDragTarget || selected ? 'var(--qf-accent-soft)' : 'transparent',
                    boxShadow: isDragTarget
                      ? 'inset 0 0 0 1px var(--qf-accent-primary)'
                      : 'none',
                  }}
                >
                  <div className="flex items-center gap-2.5 min-w-0 pr-2">
                    <FileIcon entry={entry} size={20} showThumbnail={showImageThumbnails} />
                    {renamingId === entry.id ? (
                      renderRenameInput(entry, false)
                    ) : (
                      <span className="truncate font-medium">{entry.name}</span>
                    )}
                  </div>
                  <span
                    className="whitespace-nowrap tabular-nums truncate pr-2"
                    style={{ color: 'var(--qf-text-secondary)' }}
                  >
                    {formatDateTime(entry.modifiedAt)}
                  </span>
                  <span
                    className="whitespace-nowrap truncate pr-2"
                    style={{ color: 'var(--qf-text-secondary)' }}
                  >
                    {getFileTypeLabel(entry)}
                  </span>
                  <span
                    className="text-right whitespace-nowrap tabular-nums"
                    style={{ color: 'var(--qf-text-secondary)' }}
                  >
                    {entry.isDirectory ? '' : formatBytes(entry.size)}
                  </span>
                </div>
              );
            }

            return (
              <div
                key={row.key}
                style={{
                  position: 'absolute',
                  top: row.top,
                  left: 0,
                  right: 0,
                  height: row.height,
                  display: 'grid',
                  gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
                  gap: `${gap}px`,
                }}
              >
                {row.items.map((entry) => {
                  const selected = selectedSet.has(entry.id);
                  const isCut = cutSet.has(entry.id);
                  const isDragTarget = dragOverFolderId === entry.id;

                  if (viewMode === 'list') {
                    return (
                      <div
                        key={entry.id}
                        data-entry-card="true"
                        data-entry-id={entry.id}
                        draggable
                        onDragStart={(e) => handleEntryDragStart(e, entry)}
                        onDragOver={(e) => {
                          if (!hasDragFilePayload(e) && !internalDragRef.current) return;
                          if (entry.isDirectory) {
                            e.preventDefault();
                            e.stopPropagation();
                            e.dataTransfer.dropEffect = getPreferredDropEffect(
                              e.dataTransfer,
                              Boolean(internalDragRef.current),
                              e.ctrlKey
                            );
                            if (dragOverFolderId !== entry.id) setDragOverFolderId(entry.id);
                          } else {
                            e.preventDefault();
                            if (dragOverFolderId !== null) setDragOverFolderId(null);
                          }
                        }}
                        onDragLeave={(e) => {
                          if (e.currentTarget.contains(e.relatedTarget as Node)) return;
                          if (dragOverFolderId === entry.id) setDragOverFolderId(null);
                        }}
                        onDrop={(e) =>
                          resolveDropAction(e, entry.isDirectory ? entry : null)
                        }
                        onClick={(e) => handleEntryClick(e, entry)}
                        onDoubleClick={() => onOpenEntry(entry)}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          if (!selected) onSelectIds([entry.id]);
                          onContextMenuEntry(e.clientX, e.clientY, entry);
                        }}
                        className={`flex items-center gap-2.5 px-2.5 rounded-md cursor-default transition-colors hover:bg-black/5 dark:hover:bg-white/[0.06] ${
                          isCut ? 'opacity-45' : ''
                        }`}
                        style={{
                          height: row.height,
                          background: isDragTarget || selected ? 'var(--qf-accent-soft)' : 'transparent',
                          boxShadow:
                            selected || isDragTarget
                              ? 'inset 0 0 0 1px var(--qf-accent-ring)'
                              : 'none',
                        }}
                      >
                        <FileIcon entry={entry} size={20} showThumbnail={showImageThumbnails} />
                        {renamingId === entry.id ? (
                          renderRenameInput(entry, false)
                        ) : (
                          <span className="text-xs font-medium truncate flex-1">
                            {entry.name}
                          </span>
                        )}
                        <span
                          className="text-[11px] tabular-nums shrink-0"
                          style={{ color: 'var(--qf-text-muted)' }}
                        >
                          {entry.isDirectory ? 'Ordner' : formatBytes(entry.size)}
                        </span>
                      </div>
                    );
                  }

                  if (viewMode === 'tiles') {
                    return (
                      <div
                        key={entry.id}
                        data-entry-card="true"
                        data-entry-id={entry.id}
                        draggable
                        onDragStart={(e) => handleEntryDragStart(e, entry)}
                        onDragOver={(e) => {
                          if (!hasDragFilePayload(e) && !internalDragRef.current) return;
                          if (entry.isDirectory) {
                            e.preventDefault();
                            e.stopPropagation();
                            e.dataTransfer.dropEffect = getPreferredDropEffect(
                              e.dataTransfer,
                              Boolean(internalDragRef.current),
                              e.ctrlKey
                            );
                            if (dragOverFolderId !== entry.id) setDragOverFolderId(entry.id);
                          } else {
                            e.preventDefault();
                            if (dragOverFolderId !== null) setDragOverFolderId(null);
                          }
                        }}
                        onDragLeave={(e) => {
                          if (e.currentTarget.contains(e.relatedTarget as Node)) return;
                          if (dragOverFolderId === entry.id) setDragOverFolderId(null);
                        }}
                        onDrop={(e) =>
                          resolveDropAction(e, entry.isDirectory ? entry : null)
                        }
                        onClick={(e) => handleEntryClick(e, entry)}
                        onDoubleClick={() => onOpenEntry(entry)}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          if (!selected) onSelectIds([entry.id]);
                          onContextMenuEntry(e.clientX, e.clientY, entry);
                        }}
                        className={`flex items-center gap-3 p-2 rounded-lg cursor-default transition-colors hover:bg-black/5 dark:hover:bg-white/[0.06] ${
                          isCut ? 'opacity-45' : ''
                        }`}
                        style={{
                          height: row.height,
                          background: isDragTarget || selected ? 'var(--qf-accent-soft)' : 'transparent',
                          boxShadow:
                            selected || isDragTarget
                              ? 'inset 0 0 0 1px var(--qf-accent-ring)'
                              : 'none',
                        }}
                      >
                        <FileIcon entry={entry} size={iconSize} showThumbnail={showImageThumbnails} />
                        <div className="min-w-0 flex-1">
                          {renamingId === entry.id ? (
                            renderRenameInput(entry, false)
                          ) : (
                            <div className="text-xs font-medium truncate">{entry.name}</div>
                          )}
                          <div
                            className="text-[11px] truncate tabular-nums"
                            style={{ color: 'var(--qf-text-muted)' }}
                          >
                            {getFileTypeLabel(entry)}
                            {!entry.isDirectory && ` · ${formatBytes(entry.size)}`}
                          </div>
                        </div>
                      </div>
                    );
                  }

                  // Large / Extra-Large / Medium Icon Cards
                  return (
                    <div
                      key={entry.id}
                      data-entry-card="true"
                      data-entry-id={entry.id}
                      draggable
                      onDragStart={(e) => handleEntryDragStart(e, entry)}
                      onDragOver={(e) => {
                        if (!hasDragFilePayload(e) && !internalDragRef.current) return;
                        if (entry.isDirectory) {
                          e.preventDefault();
                          e.stopPropagation();
                          e.dataTransfer.dropEffect = getPreferredDropEffect(
                            e.dataTransfer,
                            Boolean(internalDragRef.current),
                            e.ctrlKey
                          );
                          if (dragOverFolderId !== entry.id) setDragOverFolderId(entry.id);
                        } else {
                          e.preventDefault();
                          if (dragOverFolderId !== null) setDragOverFolderId(null);
                        }
                      }}
                      onDragLeave={(e) => {
                        if (e.currentTarget.contains(e.relatedTarget as Node)) return;
                        if (dragOverFolderId === entry.id) setDragOverFolderId(null);
                      }}
                      onDrop={(e) =>
                        resolveDropAction(e, entry.isDirectory ? entry : null)
                      }
                      onClick={(e) => handleEntryClick(e, entry)}
                      onDoubleClick={() => onOpenEntry(entry)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        if (!selected) onSelectIds([entry.id]);
                        onContextMenuEntry(e.clientX, e.clientY, entry);
                      }}
                      className={`group flex flex-col items-center ${
                        compact ? 'p-1.5' : 'p-2.5'
                      } rounded-lg cursor-default transition-colors ${
                        isCut ? 'opacity-45' : ''
                      } hover:bg-black/5 dark:hover:bg-white/[0.06]`}
                      style={{
                        height: row.height,
                        background: isDragTarget
                          ? 'var(--qf-accent-soft)'
                          : selected
                          ? 'var(--qf-accent-soft)'
                          : undefined,
                        boxShadow:
                          selected || isDragTarget
                            ? 'inset 0 0 0 1px var(--qf-accent-ring)'
                            : 'none',
                      }}
                    >
                      <div className="flex items-center justify-center mb-1.5 shrink-0" style={{ height: iconSize }}>
                        <FileIcon entry={entry} size={iconSize} showThumbnail={showImageThumbnails} />
                      </div>
                      {renamingId === entry.id ? (
                        renderRenameInput(entry, true)
                      ) : (
                        <span
                          className="text-xs text-center leading-snug break-words line-clamp-2 w-full px-0.5"
                          style={{
                            color: selected
                              ? 'var(--qf-text-primary)'
                              : 'var(--qf-text-secondary)',
                          }}
                          title={entry.name}
                        >
                          {entry.name}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUpDown,
  Check,
  ChevronDown,
  ChevronRight,
  Cloud,
  Download,
  FileText,
  Folder,
  FolderPlus,
  HardDrive,
  Home,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  Monitor,
  Music,
  Palette,
  Pin,
  Plus,
  RefreshCw,
  ShieldAlert,
  Terminal,
  Upload,
  X,
} from 'lucide-react';
import type {
  DriveInfo,
  ExplorerTab,
  GroupByMode,
  PinnedItem,
  SortDirection,
  SortField,
  TerminalLaunchMode,
  ViewMode,
} from '../types/files';
import { formatBytes } from '../utils/formatters';

interface SidebarProps {
  open: boolean;
  tabs: ExplorerTab[];
  activeTabId: string;
  currentPath: string;
  pinnedItems: PinnedItem[];
  drives: DriveInfo[];
  viewMode: ViewMode;
  sortField: SortField;
  sortDirection: SortDirection;
  groupBy: GroupByMode;
  showHidden: boolean;
  compact: boolean;
  onSelectTab: (tabId: string) => void;
  onNewTab: () => void;
  onCloseTab: (tabId: string) => void;
  onRenameTab: (tabId: string, newTitle: string) => void;
  onNavigate: (path: string) => void;
  onSetViewMode: (mode: ViewMode) => void;
  onSetSort: (field: SortField, dir?: SortDirection) => void;
  onSetGroupBy: (group: GroupByMode) => void;
  onToggleHidden: () => void;
  onOpenStudio: () => void;
  onCreateFolder: () => void;
  onOpenTerminal: (mode: TerminalLaunchMode) => void;
  onImportFiles: () => void;
  onUnpinItem: (path: string) => void;
  onSyncQuickAccess?: () => void;
  onDropToDir?: (
    targetDirPath: string,
    targetLabel: string,
    files: File[],
    uriList: string,
    qfIdsRaw: string,
    isCopy: boolean
  ) => void;
  onContextMenuLocation?: (
    x: number,
    y: number,
    target: {
      path: string;
      label: string;
      locationType: 'pinned' | 'drive';
      isPinned?: boolean;
    }
  ) => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  open,
  tabs,
  activeTabId,
  currentPath,
  pinnedItems,
  drives,
  viewMode,
  sortField,
  sortDirection,
  groupBy,
  showHidden,
  compact,
  onSelectTab,
  onNewTab,
  onCloseTab,
  onRenameTab,
  onNavigate,
  onSetViewMode,
  onSetSort,
  onSetGroupBy,
  onToggleHidden,
  onOpenStudio,
  onCreateFolder,
  onOpenTerminal,
  onImportFiles,
  onUnpinItem,
  onSyncQuickAccess,
  onDropToDir,
  onContextMenuLocation,
}) => {
  const [dropdown, setDropdown] = useState<'sort' | 'view' | null>(null);
  const [editingTabId, setEditingTabId] = useState<string | null>(null);
  const [tabDraft, setTabDraft] = useState('');
  const [drivesExpanded, setDrivesExpanded] = useState(true);
  const [tabsExpanded, setTabsExpanded] = useState(true);
  const [dropTargetPath, setDropTargetPath] = useState<string | null>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdown(null);
      }
    };
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, []);

  if (!open) return null;

  const renderPinnedIcon = (key: PinnedItem['iconKey']) => {
    switch (key) {
      case 'home':
        return <Home className="w-4 h-4 text-amber-400 shrink-0" />;
      case 'cloud':
        return <Cloud className="w-4 h-4 text-sky-400 shrink-0" />;
      case 'desktop':
        return <Monitor className="w-4 h-4 text-cyan-400 shrink-0" />;
      case 'downloads':
        return <Download className="w-4 h-4 text-emerald-400 shrink-0" />;
      case 'documents':
        return <FileText className="w-4 h-4 text-blue-400 shrink-0" />;
      case 'pictures':
        return <ImageIcon className="w-4 h-4 text-purple-400 shrink-0" />;
      case 'music':
        return <Music className="w-4 h-4 text-rose-400 shrink-0" />;
      default:
        return <Folder className="w-4 h-4 text-amber-400 shrink-0" />;
    }
  };

  const viewOptions: { id: ViewMode; label: string }[] = [
    { id: 'extra-large', label: 'Extra große Symbole' },
    { id: 'large', label: 'Große Symbole' },
    { id: 'medium', label: 'Mittelgroße Symbole' },
    { id: 'list', label: 'Liste' },
    { id: 'details', label: 'Details (Tabelle)' },
    { id: 'tiles', label: 'Kacheln' },
  ];

  const sortOptions: { id: SortField; label: string }[] = [
    { id: 'name', label: 'Name' },
    { id: 'modifiedAt', label: 'Änderungsdatum' },
    { id: 'type', label: 'Typ' },
    { id: 'size', label: 'Größe' },
  ];

  return (
    <aside
      className="w-64 shrink-0 flex flex-col h-full select-none relative z-20"
      style={{
        background: 'var(--qf-bg-sidebar)',
        borderRight: '1px solid var(--qf-border)',
      }}
    >
      {/* Top 3 Buttons: Sortieren, Ansicht, Design */}
      <div
        ref={dropdownRef}
        className="relative grid grid-cols-3 gap-1 p-2 shrink-0 border-b"
        style={{ borderColor: 'var(--qf-border)' }}
      >
        <button
          onClick={() => setDropdown(dropdown === 'sort' ? null : 'sort')}
          className="flex items-center justify-center gap-1 px-1.5 py-1.5 rounded-md text-xs font-medium transition-colors hover:bg-black/10 dark:hover:bg-white/10"
          style={{
            background: dropdown === 'sort' ? 'var(--qf-accent-soft)' : 'var(--qf-bg-toolbar)',
          }}
        >
          <ArrowUpDown className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">Sortieren</span>
        </button>

        <button
          onClick={() => setDropdown(dropdown === 'view' ? null : 'view')}
          className="flex items-center justify-center gap-1 px-1.5 py-1.5 rounded-md text-xs font-medium transition-colors hover:bg-black/10 dark:hover:bg-white/10"
          style={{
            background: dropdown === 'view' ? 'var(--qf-accent-soft)' : 'var(--qf-bg-toolbar)',
          }}
        >
          <LayoutGrid className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">Ansicht</span>
        </button>

        <button
          data-studio-trigger="true"
          onClick={onOpenStudio}
          className="flex items-center justify-center gap-1 px-1.5 py-1.5 rounded-md text-xs font-medium transition-colors hover:bg-black/10 dark:hover:bg-white/10"
          style={{ background: 'var(--qf-bg-toolbar)' }}
        >
          <Palette className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--qf-accent-primary)' }} />
          <span className="truncate">Design</span>
        </button>

        {/* Sortieren Dropdown */}
        {dropdown === 'sort' && (
          <div
            className="absolute top-11 left-2 w-56 rounded-lg p-1.5 z-40"
            style={{
              background: 'var(--qf-bg-elevated)',
              border: '1px solid var(--qf-border-strong)',
              boxShadow: 'var(--qf-shadow-popover)',
            }}
          >
            <div className="px-2 py-1 text-[11px] font-semibold" style={{ color: 'var(--qf-text-muted)' }}>
              Sortieren nach
            </div>
            {sortOptions.map((opt) => (
              <button
                key={opt.id}
                onClick={() => {
                  onSetSort(opt.id);
                  setDropdown(null);
                }}
                className="w-full flex items-center justify-between px-2 py-1.5 rounded-md text-xs hover:bg-black/10 dark:hover:bg-white/10"
              >
                <span>{opt.label}</span>
                {sortField === opt.id && <Check className="w-3.5 h-3.5" style={{ color: 'var(--qf-accent-primary)' }} />}
              </button>
            ))}
            <div className="my-1 border-t" style={{ borderColor: 'var(--qf-border)' }} />
            <button
              onClick={() => {
                onSetSort(sortField, 'asc');
                setDropdown(null);
              }}
              className="w-full flex items-center justify-between px-2 py-1.5 rounded-md text-xs hover:bg-black/10 dark:hover:bg-white/10"
            >
              <span>Aufsteigend</span>
              {sortDirection === 'asc' && <Check className="w-3.5 h-3.5" style={{ color: 'var(--qf-accent-primary)' }} />}
            </button>
            <button
              onClick={() => {
                onSetSort(sortField, 'desc');
                setDropdown(null);
              }}
              className="w-full flex items-center justify-between px-2 py-1.5 rounded-md text-xs hover:bg-black/10 dark:hover:bg-white/10"
            >
              <span>Absteigend</span>
              {sortDirection === 'desc' && <Check className="w-3.5 h-3.5" style={{ color: 'var(--qf-accent-primary)' }} />}
            </button>
            <div className="my-1 border-t" style={{ borderColor: 'var(--qf-border)' }} />
            <div className="px-2 py-1 text-[11px] font-semibold" style={{ color: 'var(--qf-text-muted)' }}>
              Gruppieren nach
            </div>
            {(
              [
                { id: 'none', label: 'Keine' },
                { id: 'date', label: 'Datum (Heute / Woche)' },
                { id: 'type', label: 'Typ' },
                { id: 'name', label: 'Anfangsbuchstabe' },
              ] as { id: GroupByMode; label: string }[]
            ).map((g) => (
              <button
                key={g.id}
                onClick={() => {
                  onSetGroupBy(g.id);
                  setDropdown(null);
                }}
                className="w-full flex items-center justify-between px-2 py-1.5 rounded-md text-xs hover:bg-black/10 dark:hover:bg-white/10"
              >
                <span>{g.label}</span>
                {groupBy === g.id && <Check className="w-3.5 h-3.5" style={{ color: 'var(--qf-accent-primary)' }} />}
              </button>
            ))}
          </div>
        )}

        {/* Ansicht Dropdown */}
        {dropdown === 'view' && (
          <div
            className="absolute top-11 left-8 w-56 rounded-lg p-1.5 z-40"
            style={{
              background: 'var(--qf-bg-elevated)',
              border: '1px solid var(--qf-border-strong)',
              boxShadow: 'var(--qf-shadow-popover)',
            }}
          >
            <div className="px-2 py-1 text-[11px] font-semibold" style={{ color: 'var(--qf-text-muted)' }}>
              Layout wählen
            </div>
            {viewOptions.map((opt) => (
              <button
                key={opt.id}
                onClick={() => {
                  onSetViewMode(opt.id);
                  setDropdown(null);
                }}
                className="w-full flex items-center justify-between px-2 py-1.5 rounded-md text-xs hover:bg-black/10 dark:hover:bg-white/10"
              >
                <span>{opt.label}</span>
                {viewMode === opt.id && <Check className="w-3.5 h-3.5" style={{ color: 'var(--qf-accent-primary)' }} />}
              </button>
            ))}
            <div className="my-1 border-t" style={{ borderColor: 'var(--qf-border)' }} />
            <button
              onClick={() => {
                onToggleHidden();
                setDropdown(null);
              }}
              className="w-full flex items-center justify-between px-2 py-1.5 rounded-md text-xs hover:bg-black/10 dark:hover:bg-white/10"
            >
              <span>Versteckte Elemente</span>
              {showHidden && <Check className="w-3.5 h-3.5" style={{ color: 'var(--qf-accent-primary)' }} />}
            </button>
          </div>
        )}
      </div>

      {/* Scrollable Navigation + Tabs + Drives */}
      <div className="flex-1 overflow-y-auto qf-scroll px-2 py-2 space-y-3">
        {/* Geöffnete Tabs / Elemente + Schnellvorlagen */}
        <div>
          <div className="flex items-center justify-between px-1.5 mb-1">
            <button
              onClick={() => setTabsExpanded((v) => !v)}
              className="flex items-center gap-1 text-[11px] font-semibold tracking-wide"
              style={{ color: 'var(--qf-text-muted)' }}
            >
              {tabsExpanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
              <span>Geöffnete Tabs</span>
            </button>
            <button
              onClick={onNewTab}
              title="Neuer Tab"
              className="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10"
              style={{ color: 'var(--qf-text-secondary)' }}
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>

          {tabsExpanded && (
            <div className="space-y-0.5">
              {tabs.map((tab) => {
                const active = tab.id === activeTabId;
                const editing = editingTabId === tab.id;
                const display = tab.customTitle || tab.title;
                return (
                  <div
                    key={tab.id}
                    onClick={() => onSelectTab(tab.id)}
                    onDoubleClick={() => {
                      setEditingTabId(tab.id);
                      setTabDraft(display);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'F2') {
                        e.stopPropagation();
                        setEditingTabId(tab.id);
                        setTabDraft(display);
                      }
                    }}
                    tabIndex={0}
                    className={`group flex items-center justify-between gap-1.5 px-2 ${
                      compact ? 'py-1' : 'py-1.5'
                    } rounded-md cursor-pointer transition-colors outline-none`}
                    style={{
                      background: active ? 'var(--qf-accent-soft)' : 'transparent',
                      color: active ? 'var(--qf-text-primary)' : 'var(--qf-text-secondary)',
                      boxShadow: active ? 'inset 0 0 0 1px var(--qf-accent-ring)' : 'none',
                    }}
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <Layers
                        className="w-3.5 h-3.5 shrink-0"
                        style={{ color: active ? 'var(--qf-accent-primary)' : 'var(--qf-text-muted)' }}
                      />
                      {editing ? (
                        <input
                          autoFocus
                          value={tabDraft}
                          onChange={(e) => setTabDraft(e.target.value)}
                          onBlur={() => {
                            onRenameTab(tab.id, tabDraft);
                            setEditingTabId(null);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              onRenameTab(tab.id, tabDraft);
                              setEditingTabId(null);
                            }
                            if (e.key === 'Escape') setEditingTabId(null);
                          }}
                          onClick={(e) => e.stopPropagation()}
                          className="w-full bg-black/20 px-1 rounded text-xs outline-none"
                        />
                      ) : (
                        <span className="text-xs font-medium truncate">{display}</span>
                      )}
                    </div>
                    {tabs.length > 1 && !editing && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onCloseTab(tab.id);
                        }}
                        title="Tab schließen"
                        className="opacity-0 group-hover:opacity-100 p-0.5 rounded hover:bg-black/15 dark:hover:bg-white/15"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="border-t" style={{ borderColor: 'var(--qf-border)' }} />

        {/* Schnellzugriff & Angepinnte Hierarchie */}
        <div className="space-y-0.5">
          <div className="flex items-center justify-between px-1.5 pb-1">
            <span className="text-[11px] font-semibold" style={{ color: 'var(--qf-text-muted)' }}>
              Schnellzugriff
            </span>
            {onSyncQuickAccess && (
              <button
                onClick={onSyncQuickAccess}
                title="Aus Windows Explorer übernehmen"
                className="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10"
                style={{ color: 'var(--qf-text-muted)' }}
              >
                <RefreshCw className="w-3 h-3" />
              </button>
            )}
          </div>
          {pinnedItems.length === 0 ? (
            <div className="px-2 py-1.5 text-[11px]" style={{ color: 'var(--qf-text-muted)' }}>
              Keine angepinnten Ordner
            </div>
          ) : (
            pinnedItems.map((item) => {
              const active = item.path.toLowerCase() === currentPath.toLowerCase();
              const isDropHover = dropTargetPath?.toLowerCase() === item.path.toLowerCase();
              return (
                <div
                  key={item.id}
                  onClick={() => onNavigate(item.path)}
                  onContextMenu={(e) => {
                    if (!onContextMenuLocation) return;
                    e.preventDefault();
                    e.stopPropagation();
                    onContextMenuLocation(e.clientX, e.clientY, {
                      path: item.path,
                      label: item.label,
                      locationType: 'pinned',
                      isPinned: item.isPinned,
                    });
                  }}
                  onDragOver={(e) => {
                    if (!onDropToDir) return;
                    e.preventDefault();
                    const allowed = e.dataTransfer.effectAllowed || 'all';
                    const canMove = allowed === 'all' || allowed === 'copyMove' || allowed === 'move' || allowed === 'uninitialized';
                    e.dataTransfer.dropEffect = !e.ctrlKey && canMove ? 'move' : allowed === 'move' ? 'move' : 'copy';
                    if (dropTargetPath !== item.path) setDropTargetPath(item.path);
                  }}
                  onDragLeave={(e) => {
                    if (e.currentTarget.contains(e.relatedTarget as Node)) return;
                    if (dropTargetPath === item.path) setDropTargetPath(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setDropTargetPath(null);
                    if (!onDropToDir) return;
                    const files = Array.from(e.dataTransfer?.files || []);
                    const uriList = e.dataTransfer?.getData('text/uri-list') || '';
                    const qfIdsRaw = e.dataTransfer?.getData('application/x-qf-ids') || '';
                    onDropToDir(item.path, item.label, files, uriList, qfIdsRaw, e.ctrlKey);
                  }}
                  className={`group flex items-center justify-between gap-2 px-2 ${
                    compact ? 'py-1' : 'py-1.5'
                  } rounded-md cursor-pointer transition-colors`}
                  style={{
                    background: isDropHover
                      ? 'var(--qf-accent-soft)'
                      : active
                      ? 'var(--qf-bg-active)'
                      : 'transparent',
                    color: active || isDropHover ? 'var(--qf-text-primary)' : 'var(--qf-text-secondary)',
                    boxShadow: isDropHover ? 'inset 0 0 0 1px var(--qf-accent-primary)' : 'none',
                  }}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {renderPinnedIcon(item.iconKey)}
                    <span className="text-xs font-medium truncate">{item.label}</span>
                  </div>
                  {item.isPinned && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onUnpinItem(item.path);
                      }}
                      title="Aus Schnellzugriff entfernen"
                      className="opacity-35 group-hover:opacity-100 p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10 shrink-0"
                    >
                      <Pin className="w-3 h-3 rotate-45" />
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>

        <div className="border-t" style={{ borderColor: 'var(--qf-border)' }} />

        {/* Festplatten / Laufwerke */}
        <div>
          <button
            onClick={() => setDrivesExpanded((v) => !v)}
            className="flex items-center gap-1 px-1.5 mb-1 text-[11px] font-semibold"
            style={{ color: 'var(--qf-text-muted)' }}
          >
            {drivesExpanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
            <span>Dieser PC & Laufwerke</span>
          </button>

          {drivesExpanded && (
            <div className="space-y-1">
              {drives.map((drive) => {
                const active = currentPath.toLowerCase().startsWith(drive.path.toLowerCase());
                const isDropHover = dropTargetPath?.toLowerCase() === drive.path.toLowerCase();
                const usedRatio =
                  drive.totalBytes > 0
                    ? Math.min(100, Math.round(((drive.totalBytes - drive.freeBytes) / drive.totalBytes) * 100))
                    : 0;
                return (
                  <div
                    key={drive.id}
                    onClick={() => onNavigate(drive.path)}
                    onContextMenu={(e) => {
                      if (!onContextMenuLocation) return;
                      e.preventDefault();
                      e.stopPropagation();
                      onContextMenuLocation(e.clientX, e.clientY, {
                        path: drive.path,
                        label: drive.name,
                        locationType: 'drive',
                      });
                    }}
                    onDragOver={(e) => {
                      if (!onDropToDir) return;
                      e.preventDefault();
                      const allowed = e.dataTransfer.effectAllowed || 'all';
                      const canMove = allowed === 'all' || allowed === 'copyMove' || allowed === 'move' || allowed === 'uninitialized';
                      e.dataTransfer.dropEffect = !e.ctrlKey && canMove ? 'move' : allowed === 'move' ? 'move' : 'copy';
                      if (dropTargetPath !== drive.path) setDropTargetPath(drive.path);
                    }}
                    onDragLeave={(e) => {
                      if (e.currentTarget.contains(e.relatedTarget as Node)) return;
                      if (dropTargetPath === drive.path) setDropTargetPath(null);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setDropTargetPath(null);
                      if (!onDropToDir) return;
                      const files = Array.from(e.dataTransfer?.files || []);
                      const uriList = e.dataTransfer?.getData('text/uri-list') || '';
                      const qfIdsRaw = e.dataTransfer?.getData('application/x-qf-ids') || '';
                      onDropToDir(drive.path, drive.name, files, uriList, qfIdsRaw, e.ctrlKey);
                    }}
                    className={`px-2 ${compact ? 'py-1' : 'py-1.5'} rounded-md cursor-pointer transition-colors`}
                    style={{
                      background: isDropHover
                        ? 'var(--qf-accent-soft)'
                        : active
                        ? 'var(--qf-bg-hover)'
                        : 'transparent',
                      boxShadow: isDropHover ? 'inset 0 0 0 1px var(--qf-accent-primary)' : 'none',
                    }}
                  >
                    <div className="flex items-center gap-2">
                      {drive.kind === 'cloud' ? (
                        <Cloud className="w-4 h-4 text-sky-400 shrink-0" />
                      ) : (
                        <HardDrive className="w-4 h-4 text-zinc-400 shrink-0" />
                      )}
                      <span className="text-xs font-medium truncate">{drive.name}</span>
                    </div>
                    {drive.totalBytes > 0 && (
                      <div className="mt-1 pl-6">
                        <div className="h-1 rounded-full overflow-hidden bg-black/15 dark:bg-white/10">
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${usedRatio}%`,
                              background:
                                usedRatio > 85
                                  ? '#ef4444'
                                  : 'var(--qf-accent-primary)',
                            }}
                          />
                        </div>
                        <div className="text-[10px] mt-0.5 tabular-nums" style={{ color: 'var(--qf-text-muted)' }}>
                          {formatBytes(drive.freeBytes)} frei von {formatBytes(drive.totalBytes)}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Untere Aktionsleiste */}
      <div
        className="grid grid-cols-4 gap-1 p-2 shrink-0 border-t"
        style={{ borderColor: 'var(--qf-border)', background: 'var(--qf-bg-toolbar)' }}
      >
        <button
          onClick={onCreateFolder}
          title="Neuer Ordner"
          className="flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-md text-[10px] hover:bg-black/10 dark:hover:bg-white/10 transition-colors"
        >
          <FolderPlus className="w-3.5 h-3.5" />
          <span>Ordner</span>
        </button>
        <button
          onClick={onImportFiles}
          title="Dateien von Festplatte importieren / öffnen"
          className="flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-md text-[10px] hover:bg-black/10 dark:hover:bg-white/10 transition-colors"
        >
          <Upload className="w-3.5 h-3.5" />
          <span>Import</span>
        </button>
        <button
          onClick={() => onOpenTerminal('cmd')}
          title="CMD hier öffnen"
          className="flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-md text-[10px] hover:bg-black/10 dark:hover:bg-white/10 transition-colors"
        >
          <Terminal className="w-3.5 h-3.5" />
          <span>CMD</span>
        </button>
        <button
          onClick={() => onOpenTerminal('admin-cmd')}
          title="Admin CMD hier öffnen"
          className="flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-md text-[10px] hover:bg-black/10 dark:hover:bg-white/10 transition-colors"
        >
          <ShieldAlert className="w-3.5 h-3.5 text-amber-400" />
          <span>Admin</span>
        </button>
      </div>
    </aside>
  );
};

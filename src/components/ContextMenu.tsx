import React, { useEffect, useRef, useState } from 'react';
import {
  Archive,
  ArrowUpDown,
  Check,
  ChevronRight,
  ClipboardCopy,
  ClipboardPaste,
  Copy,
  Edit3,
  ExternalLink,
  FilePlus,
  FolderOpen,
  FolderPlus,
  Info,
  Layers,
  LayoutGrid,
  PackageOpen,
  Pin,
  Plus,
  RefreshCw,
  Scissors,
  ShieldAlert,
  Terminal,
  Trash2,
} from 'lucide-react';
import type {
  ArchiveFormat,
  ContextMenuState,
  FileEntry,
  GroupByMode,
  ShellNewItem,
  SortDirection,
  SortField,
  TerminalLaunchMode,
  ViewMode,
} from '../types/files';
import { isArchiveFile } from '../utils/formatters';

interface ContextMenuProps {
  menu: ContextMenuState | null;
  viewMode: ViewMode;
  sortField: SortField;
  sortDirection: SortDirection;
  groupBy: GroupByMode;
  hasClipboard: boolean;
  isPinned: boolean;
  isInArchive?: boolean;
  archiveWritable?: boolean;
  shellNewItems?: ShellNewItem[];
  onClose: () => void;
  // Empty area actions
  onSetViewMode: (mode: ViewMode) => void;
  onSetSort: (field: SortField, dir?: SortDirection) => void;
  onSetGroupBy: (group: GroupByMode) => void;
  onCreateNew: (kind: 'folder' | 'qnote' | 'txt' | 'bat' | 'zip') => void;
  onCreateShellNew?: (item: ShellNewItem) => void;
  onPaste: () => void;
  onReload: () => void;
  onOpenTerminal: (mode: TerminalLaunchMode) => void;
  onFolderProperties: () => void;
  // Entry actions
  onOpenEntry: (entry: FileEntry) => void;
  onOpenInNewTab: (path: string, label?: string) => void;
  onOpenLocation: (path: string) => void;
  onUnpinPath?: (path: string) => void;
  onOpenWith: (entry: FileEntry) => void;
  onExtractArchive: (entry: FileEntry, mode: 'here' | 'folder') => void;
  onStartRename: (entry: FileEntry) => void;
  onCopyEntry: (entry: FileEntry) => void;
  onCutEntry: (entry: FileEntry) => void;
  onDeleteEntry: (entry: FileEntry) => void;
  onCompressEntry: (entry: FileEntry, format: ArchiveFormat) => void;
  onTogglePin: (entry: FileEntry) => void;
  onCopyPath: (path: string) => void;
  onEntryProperties: (entry: FileEntry) => void;
}

export const ContextMenu: React.FC<ContextMenuProps> = ({
  menu,
  viewMode,
  sortField,
  sortDirection,
  groupBy,
  hasClipboard,
  isPinned,
  isInArchive = false,
  archiveWritable = false,
  shellNewItems = [],
  onClose,
  onSetViewMode,
  onSetSort,
  onSetGroupBy,
  onCreateNew,
  onCreateShellNew,
  onPaste,
  onReload,
  onOpenTerminal,
  onFolderProperties,
  onOpenEntry,
  onOpenInNewTab,
  onOpenLocation,
  onUnpinPath,
  onOpenWith,
  onExtractArchive,
  onStartRename,
  onCopyEntry,
  onCutEntry,
  onDeleteEntry,
  onCompressEntry,
  onTogglePin,
  onCopyPath,
  onEntryProperties,
}) => {
  const menuRef = useRef<HTMLDivElement>(null);
  const [sub, setSub] = useState<string | null>(null);

  useEffect(() => {
    setSub(null);
  }, [menu]);

  useEffect(() => {
    if (!menu) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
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
  }, [menu, onClose]);

  if (!menu) return null;

  const menuW = 244;
  const menuH =
    menu.target.kind === 'location'
      ? 190
      : menu.target.kind === 'empty'
      ? 330
      : 440;
  const left = Math.min(menu.x, window.innerWidth - menuW - 12);
  const top = Math.min(menu.y, window.innerHeight - menuH - 12);
  const openSubLeft = left + menuW + 190 > window.innerWidth;

  const itemCls =
    'w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md text-xs transition-colors hover:bg-black/10 dark:hover:bg-white/10 text-left';

  const subStyle: React.CSSProperties = {
    background: 'var(--qf-bg-elevated)',
    border: '1px solid var(--qf-border-strong)',
    boxShadow: 'var(--qf-shadow-popover)',
    left: openSubLeft ? '-192px' : 'calc(100% + 4px)',
  };

  return (
    <div
      ref={menuRef}
      style={{
        left: Math.max(8, left),
        top: Math.max(8, top),
        width: menuW,
        background: 'var(--qf-bg-elevated)',
        border: '1px solid var(--qf-border-strong)',
        boxShadow: 'var(--qf-shadow-popover)',
      }}
      className="fixed z-50 rounded-xl p-1.5 select-none"
      onContextMenu={(e) => e.preventDefault()}
    >
      {menu.target.kind === 'empty' ? (
        <>
          {/* Ansicht */}
          <div className="relative" onMouseEnter={() => setSub('view')}>
            <button className={itemCls}>
              <span className="flex items-center gap-2">
                <LayoutGrid className="w-3.5 h-3.5 opacity-80" />
                <span>Ansicht</span>
              </span>
              <ChevronRight className="w-3.5 h-3.5 opacity-55" />
            </button>
            {sub === 'view' && (
              <div style={subStyle} className="absolute top-0 w-48 rounded-xl p-1.5 z-50">
                {(
                  [
                    { id: 'extra-large', label: 'Extra große Symbole' },
                    { id: 'large', label: 'Große Symbole' },
                    { id: 'medium', label: 'Mittelgroße Symbole' },
                    { id: 'list', label: 'Liste' },
                    { id: 'details', label: 'Details' },
                    { id: 'tiles', label: 'Kacheln' },
                  ] as { id: ViewMode; label: string }[]
                ).map((v) => (
                  <button
                    key={v.id}
                    onClick={() => {
                      onSetViewMode(v.id);
                      onClose();
                    }}
                    className={itemCls}
                  >
                    <span>{v.label}</span>
                    {viewMode === v.id && (
                      <Check className="w-3.5 h-3.5" style={{ color: 'var(--qf-accent-primary)' }} />
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Sortieren nach */}
          <div className="relative" onMouseEnter={() => setSub('sort')}>
            <button className={itemCls}>
              <span className="flex items-center gap-2">
                <ArrowUpDown className="w-3.5 h-3.5 opacity-80" />
                <span>Sortieren nach</span>
              </span>
              <ChevronRight className="w-3.5 h-3.5 opacity-55" />
            </button>
            {sub === 'sort' && (
              <div style={subStyle} className="absolute top-0 w-48 rounded-xl p-1.5 z-50">
                {(
                  [
                    { id: 'name', label: 'Name' },
                    { id: 'modifiedAt', label: 'Änderungsdatum' },
                    { id: 'type', label: 'Typ' },
                    { id: 'size', label: 'Größe' },
                  ] as { id: SortField; label: string }[]
                ).map((s) => (
                  <button
                    key={s.id}
                    onClick={() => {
                      onSetSort(s.id);
                      onClose();
                    }}
                    className={itemCls}
                  >
                    <span>{s.label}</span>
                    {sortField === s.id && (
                      <Check className="w-3.5 h-3.5" style={{ color: 'var(--qf-accent-primary)' }} />
                    )}
                  </button>
                ))}
                <div className="my-1 border-t" style={{ borderColor: 'var(--qf-border)' }} />
                <button
                  onClick={() => {
                    onSetSort(sortField, 'asc');
                    onClose();
                  }}
                  className={itemCls}
                >
                  <span>Aufsteigend</span>
                  {sortDirection === 'asc' && <Check className="w-3.5 h-3.5" />}
                </button>
                <button
                  onClick={() => {
                    onSetSort(sortField, 'desc');
                    onClose();
                  }}
                  className={itemCls}
                >
                  <span>Absteigend</span>
                  {sortDirection === 'desc' && <Check className="w-3.5 h-3.5" />}
                </button>
              </div>
            )}
          </div>

          {/* Gruppieren nach */}
          <div className="relative" onMouseEnter={() => setSub('group')}>
            <button className={itemCls}>
              <span className="flex items-center gap-2">
                <Layers className="w-3.5 h-3.5 opacity-80" />
                <span>Gruppieren nach</span>
              </span>
              <ChevronRight className="w-3.5 h-3.5 opacity-55" />
            </button>
            {sub === 'group' && (
              <div style={subStyle} className="absolute top-0 w-48 rounded-xl p-1.5 z-50">
                {(
                  [
                    { id: 'none', label: 'Keine' },
                    { id: 'date', label: 'Änderungsdatum' },
                    { id: 'type', label: 'Typ' },
                    { id: 'name', label: 'Name' },
                  ] as { id: GroupByMode; label: string }[]
                ).map((g) => (
                  <button
                    key={g.id}
                    onClick={() => {
                      onSetGroupBy(g.id);
                      onClose();
                    }}
                    className={itemCls}
                  >
                    <span>{g.label}</span>
                    {groupBy === g.id && (
                      <Check className="w-3.5 h-3.5" style={{ color: 'var(--qf-accent-primary)' }} />
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="my-1 border-t" style={{ borderColor: 'var(--qf-border)' }} />

          {/* Neu */}
          {(!isInArchive || archiveWritable) && (
            <div className="relative" onMouseEnter={() => setSub('new')}>
              <button className={itemCls}>
                <span className="flex items-center gap-2">
                  <Plus className="w-3.5 h-3.5" style={{ color: 'var(--qf-accent-primary)' }} />
                  <span>Neu</span>
                </span>
                <ChevronRight className="w-3.5 h-3.5 opacity-55" />
              </button>
              {sub === 'new' && (
                <div
                  style={subStyle}
                  className="absolute top-0 w-60 max-h-80 overflow-y-auto qf-scroll rounded-xl p-1.5 z-50"
                >
                  <button
                    onClick={() => {
                      onCreateNew('folder');
                      onClose();
                    }}
                    className={itemCls}
                  >
                    <span className="flex items-center gap-2">
                      <FolderPlus className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      <span>Ordner</span>
                    </span>
                  </button>
                  <button
                    onClick={() => {
                      onCreateNew('qnote');
                      onClose();
                    }}
                    className={itemCls}
                  >
                    <span className="flex items-center gap-2">
                      <FilePlus className="w-3.5 h-3.5 text-purple-400 shrink-0" />
                      <span>Quick Note (.qnote)</span>
                    </span>
                  </button>
                  <button
                    onClick={() => {
                      onCreateNew('txt');
                      onClose();
                    }}
                    className={itemCls}
                  >
                    <span className="flex items-center gap-2">
                      <FilePlus className="w-3.5 h-3.5 opacity-80 shrink-0" />
                      <span>Textdokument (.txt)</span>
                    </span>
                  </button>
                  <button
                    onClick={() => {
                      onCreateNew('bat');
                      onClose();
                    }}
                    className={itemCls}
                  >
                    <span className="flex items-center gap-2">
                      <Terminal className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      <span>Batch-Skript (.bat)</span>
                    </span>
                  </button>
                  {!isInArchive && (
                    <button
                      onClick={() => {
                        onCreateNew('zip');
                        onClose();
                      }}
                      className={itemCls}
                    >
                      <span className="flex items-center gap-2">
                        <Archive className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                        <span>ZIP-Archiv (.zip)</span>
                      </span>
                    </button>
                  )}

                  {shellNewItems.length > 0 && (
                    <>
                      <div className="my-1 border-t" style={{ borderColor: 'var(--qf-border)' }} />
                      {shellNewItems
                        .filter((sn) => !['.txt', '.zip'].includes(sn.extension.toLowerCase()))
                        .map((sn) => (
                          <button
                            key={sn.id}
                            onClick={() => {
                              onCreateShellNew?.(sn);
                              onClose();
                            }}
                            className={itemCls}
                            title={sn.label}
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <FilePlus className="w-3.5 h-3.5 opacity-75 shrink-0" />
                              <span className="truncate">{sn.label}</span>
                            </span>
                          </button>
                        ))}
                    </>
                  )}
                </div>
              )}
            </div>
          )}

          {hasClipboard && (!isInArchive || archiveWritable) && (
            <button
              onClick={() => {
                onPaste();
                onClose();
              }}
              className={itemCls}
            >
              <span className="flex items-center gap-2">
                <ClipboardPaste className="w-3.5 h-3.5 opacity-80" />
                <span>Einfügen</span>
              </span>
              <span className="text-[10px] opacity-50">Strg+V</span>
            </button>
          )}

          <button
            onClick={() => {
              onReload();
              onClose();
            }}
            onMouseEnter={() => setSub(null)}
            className={itemCls}
          >
            <span className="flex items-center gap-2">
              <RefreshCw className="w-3.5 h-3.5 opacity-80" />
              <span>Aktualisieren</span>
            </span>
          </button>

          {!isInArchive && (
            <>
              <div className="my-1 border-t" style={{ borderColor: 'var(--qf-border)' }} />

              <button
                onClick={() => {
                  onOpenTerminal('cmd');
                  onClose();
                }}
                onMouseEnter={() => setSub(null)}
                className={itemCls}
              >
                <span className="flex items-center gap-2">
                  <Terminal className="w-3.5 h-3.5 opacity-80" />
                  <span>CMD hier öffnen</span>
                </span>
              </button>

              <button
                onClick={() => {
                  onOpenTerminal('admin-cmd');
                  onClose();
                }}
                onMouseEnter={() => setSub(null)}
                className={itemCls}
              >
                <span className="flex items-center gap-2">
                  <ShieldAlert className="w-3.5 h-3.5 text-amber-400" />
                  <span>Admin CMD hier öffnen</span>
                </span>
              </button>

              <button
                onClick={() => {
                  onOpenTerminal('terminal');
                  onClose();
                }}
                onMouseEnter={() => setSub(null)}
                className={itemCls}
              >
                <span className="flex items-center gap-2">
                  <Terminal className="w-3.5 h-3.5 text-sky-400" />
                  <span>Terminal hier öffnen</span>
                </span>
              </button>
            </>
          )}

          <div className="my-1 border-t" style={{ borderColor: 'var(--qf-border)' }} />

          <button
            onClick={() => {
              onFolderProperties();
              onClose();
            }}
            onMouseEnter={() => setSub(null)}
            className={itemCls}
          >
            <span className="flex items-center gap-2">
              <Info className="w-3.5 h-3.5 opacity-80" />
              <span>Eigenschaften</span>
            </span>
          </button>
        </>
      ) : menu.target.kind === 'location' ? (
        (() => {
          const loc = menu.target;
          return (
            <>
              <button
                onClick={() => {
                  onOpenInNewTab(loc.path, loc.label);
                  onClose();
                }}
                className={`${itemCls} font-semibold`}
              >
                <span className="flex items-center gap-2">
                  <Layers className="w-3.5 h-3.5" style={{ color: 'var(--qf-accent-primary)' }} />
                  <span>In neuem Tab öffnen</span>
                </span>
              </button>

              <button
                onClick={() => {
                  onOpenLocation(loc.path);
                  onClose();
                }}
                className={itemCls}
              >
                <span className="flex items-center gap-2">
                  <ExternalLink className="w-3.5 h-3.5 opacity-80" />
                  <span>Öffnen</span>
                </span>
              </button>

              <div className="my-1 border-t" style={{ borderColor: 'var(--qf-border)' }} />

              <button
                onClick={() => {
                  onCopyPath(loc.path);
                  onClose();
                }}
                className={itemCls}
              >
                <span className="flex items-center gap-2">
                  <ClipboardCopy className="w-3.5 h-3.5 opacity-80" />
                  <span>Pfad kopieren</span>
                </span>
              </button>

              {loc.locationType === 'pinned' && loc.isPinned && onUnpinPath && (
                <button
                  onClick={() => {
                    onUnpinPath(loc.path);
                    onClose();
                  }}
                  className={itemCls}
                >
                  <span className="flex items-center gap-2">
                    <Pin className="w-3.5 h-3.5 opacity-80" />
                    <span>Von Schnellzugriff lösen</span>
                  </span>
                </button>
              )}

              <div className="my-1 border-t" style={{ borderColor: 'var(--qf-border)' }} />

              <button
                onClick={() => {
                  onEntryProperties({
                    id: loc.path,
                    name: loc.label,
                    path: loc.path,
                    parentPath: '',
                    isDirectory: true,
                    extension: '',
                    size: 0,
                    createdAt: Date.now(),
                    modifiedAt: Date.now(),
                    permissions: 'Vollzugriff',
                  });
                  onClose();
                }}
                className={itemCls}
              >
                <span className="flex items-center gap-2">
                  <Info className="w-3.5 h-3.5 opacity-80" />
                  <span>Eigenschaften</span>
                </span>
              </button>
            </>
          );
        })()
      ) : (
        /* Rechtsklick auf Programm / Datei / Ordner */
        (() => {
          const entry = menu.target.entry;
          const isZip = isArchiveFile(entry);
          return (
            <>
              <button
                onClick={() => {
                  onOpenEntry(entry);
                  onClose();
                }}
                onMouseEnter={() => setSub(null)}
                className={`${itemCls} font-semibold`}
              >
                <span className="flex items-center gap-2">
                  <ExternalLink className="w-3.5 h-3.5" style={{ color: 'var(--qf-accent-primary)' }} />
                  <span>Öffnen</span>
                </span>
                <span className="text-[10px] opacity-50">Enter</span>
              </button>

              {entry.isDirectory && (
                <button
                  onClick={() => {
                    onOpenInNewTab(entry.path, entry.name);
                    onClose();
                  }}
                  onMouseEnter={() => setSub(null)}
                  className={itemCls}
                >
                  <span className="flex items-center gap-2">
                    <Layers className="w-3.5 h-3.5" style={{ color: 'var(--qf-accent-primary)' }} />
                    <span>In neuem Tab öffnen</span>
                  </span>
                </button>
              )}

              {!entry.isArchiveEntry && (
                <button
                  onClick={() => {
                    onOpenWith(entry);
                    onClose();
                  }}
                  onMouseEnter={() => setSub(null)}
                  className={itemCls}
                >
                  <span className="flex items-center gap-2">
                    <FolderOpen className="w-3.5 h-3.5 opacity-80" />
                    <span>Öffnen mit</span>
                  </span>
                </button>
              )}

              {/* Extrahieren */}
              {!entry.isArchiveEntry && (
                <div className="relative" onMouseEnter={() => setSub('extract')}>
                  <button
                    className={`${itemCls} ${!isZip && !entry.isDirectory ? 'opacity-65' : ''}`}
                  >
                    <span className="flex items-center gap-2">
                      <PackageOpen className="w-3.5 h-3.5 text-emerald-400" />
                      <span>Extrahieren</span>
                    </span>
                    <ChevronRight className="w-3.5 h-3.5 opacity-55" />
                  </button>
                  {sub === 'extract' && (
                    <div style={subStyle} className="absolute top-0 w-48 rounded-xl p-1.5 z-50">
                      <button
                        onClick={() => {
                          onExtractArchive(entry, 'here');
                          onClose();
                        }}
                        className={itemCls}
                      >
                        <span>Hier extrahieren</span>
                      </button>
                      <button
                        onClick={() => {
                          onExtractArchive(entry, 'folder');
                          onClose();
                        }}
                        className={itemCls}
                      >
                        <span>In extra Ordner extrahieren</span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              <div className="my-1 border-t" style={{ borderColor: 'var(--qf-border)' }} />

              {(!entry.isArchiveEntry || archiveWritable) && (
                <button
                  onClick={() => {
                    onStartRename(entry);
                    onClose();
                  }}
                  onMouseEnter={() => setSub(null)}
                  className={itemCls}
                >
                  <span className="flex items-center gap-2">
                    <Edit3 className="w-3.5 h-3.5 opacity-80" />
                    <span>Umbenennen</span>
                  </span>
                  <span className="text-[10px] opacity-50">F2</span>
                </button>
              )}

              <button
                onClick={() => {
                  onCopyEntry(entry);
                  onClose();
                }}
                onMouseEnter={() => setSub(null)}
                className={itemCls}
              >
                <span className="flex items-center gap-2">
                  <Copy className="w-3.5 h-3.5 opacity-80" />
                  <span>{entry.isArchiveEntry ? 'Aus Archiv kopieren' : 'Kopieren'}</span>
                </span>
                <span className="text-[10px] opacity-50">Strg+C</span>
              </button>

              {(!entry.isArchiveEntry || archiveWritable) && (
                <>
                  <button
                    onClick={() => {
                      onCutEntry(entry);
                      onClose();
                    }}
                    onMouseEnter={() => setSub(null)}
                    className={itemCls}
                  >
                    <span className="flex items-center gap-2">
                      <Scissors className="w-3.5 h-3.5 opacity-80" />
                      <span>Ausschneiden</span>
                    </span>
                    <span className="text-[10px] opacity-50">Strg+X</span>
                  </button>

                  <button
                    onClick={() => {
                      onDeleteEntry(entry);
                      onClose();
                    }}
                    onMouseEnter={() => setSub(null)}
                    className={`${itemCls} hover:text-red-400`}
                  >
                    <span className="flex items-center gap-2">
                      <Trash2 className="w-3.5 h-3.5 text-red-400" />
                      <span>Löschen</span>
                    </span>
                    <span className="text-[10px] opacity-50">Entf</span>
                  </button>
                </>
              )}

              {!entry.isArchiveEntry && (
                <>
                  <div className="my-1 border-t" style={{ borderColor: 'var(--qf-border)' }} />

                  {/* Verpacken/Komprimieren in */}
                  <div className="relative" onMouseEnter={() => setSub('compress')}>
                    <button
                      onClick={() => {
                        onCompressEntry(entry, 'zip');
                        onClose();
                      }}
                      className={itemCls}
                    >
                      <span className="flex items-center gap-2">
                        <Archive className="w-3.5 h-3.5 text-amber-400" />
                        <span>Verpacken/Komprimieren in…</span>
                      </span>
                      <ChevronRight className="w-3.5 h-3.5 opacity-55" />
                    </button>
                    {sub === 'compress' && (
                      <div style={subStyle} className="absolute top-0 w-52 rounded-xl p-1.5 z-50">
                        <button
                          onClick={() => {
                            onCompressEntry(entry, 'zip');
                            onClose();
                          }}
                          className={itemCls}
                        >
                          <span>ZIP-Archiv (.zip)…</span>
                        </button>
                        <button
                          onClick={() => {
                            onCompressEntry(entry, '7z');
                            onClose();
                          }}
                          className={itemCls}
                        >
                          <span>7z-Archiv (.7z)…</span>
                        </button>
                        <button
                          onClick={() => {
                            onCompressEntry(entry, 'tar.gz');
                            onClose();
                          }}
                          className={itemCls}
                        >
                          <span>TAR.GZ-Archiv (.tar.gz)…</span>
                        </button>
                        <button
                          onClick={() => {
                            onCompressEntry(entry, 'tar');
                            onClose();
                          }}
                          className={itemCls}
                        >
                          <span>TAR-Archiv (.tar)…</span>
                        </button>
                      </div>
                    )}
                  </div>

                  <button
                    onClick={() => {
                      onTogglePin(entry);
                      onClose();
                    }}
                    onMouseEnter={() => setSub(null)}
                    className={itemCls}
                  >
                    <span className="flex items-center gap-2">
                      <Pin className="w-3.5 h-3.5 opacity-80" />
                      <span>{isPinned ? 'Von Schnellzugriff lösen' : 'An Schnellzugriff anheften'}</span>
                    </span>
                  </button>
                </>
              )}

              <button
                onClick={() => {
                  onCopyPath(entry.path);
                  onClose();
                }}
                onMouseEnter={() => setSub(null)}
                className={itemCls}
              >
                <span className="flex items-center gap-2">
                  <ClipboardCopy className="w-3.5 h-3.5 opacity-80" />
                  <span>In Pfad kopieren</span>
                </span>
              </button>

              <div className="my-1 border-t" style={{ borderColor: 'var(--qf-border)' }} />

              <button
                onClick={() => {
                  onEntryProperties(entry);
                  onClose();
                }}
                onMouseEnter={() => setSub(null)}
                className={itemCls}
              >
                <span className="flex items-center gap-2">
                  <Info className="w-3.5 h-3.5 opacity-80" />
                  <span>Eigenschaften</span>
                </span>
              </button>
            </>
          );
        })()
      )}
    </div>
  );
};

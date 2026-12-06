import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  ChevronRight,
  ClipboardPaste,
  Copy,
  FolderPlus,
  Monitor,
  RefreshCw,
  Scissors,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { getBaseName, parseBreadcrumbs } from '../utils/formatters';

interface NavToolbarProps {
  currentPath: string;
  canBack: boolean;
  canForward: boolean;
  canUp: boolean;
  searchQuery: string;
  hasActiveSearchFilters?: boolean;
  isSearchingSubfolders?: boolean;
  selectedCount: number;
  hasClipboard: boolean;
  compact: boolean;
  onBack: () => void;
  onForward: () => void;
  onUp: () => void;
  onReload: () => void;
  onNavigate: (path: string) => void;
  onSearchChange: (q: string) => void;
  onOpenSearchSettings: () => void;
  onNewFolder: () => void;
  onCopy: () => void;
  onCut: () => void;
  onPaste: () => void;
  onDelete: () => void;
}

export const NavToolbar: React.FC<NavToolbarProps> = ({
  currentPath,
  canBack,
  canForward,
  canUp,
  searchQuery,
  hasActiveSearchFilters = false,
  isSearchingSubfolders = false,
  selectedCount,
  hasClipboard,
  compact,
  onBack,
  onForward,
  onUp,
  onReload,
  onNavigate,
  onSearchChange,
  onOpenSearchSettings,
  onNewFolder,
  onCopy,
  onCut,
  onPaste,
  onDelete,
}) => {
  const [editingPath, setEditingPath] = useState(false);
  const [pathDraft, setPathDraft] = useState(currentPath);
  const [copiedPath, setCopiedPath] = useState(false);
  const pathInputRef = useRef<HTMLInputElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setPathDraft(currentPath);
  }, [currentPath]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        setEditingPath(true);
        setTimeout(() => pathInputRef.current?.select(), 20);
      }
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const crumbs = parseBreadcrumbs(currentPath);
  const folderLabel = getBaseName(currentPath) || 'Ordner';

  const commitPath = () => {
    setEditingPath(false);
    const trimmed = pathDraft.trim();
    if (trimmed && trimmed !== currentPath) {
      onNavigate(trimmed);
    } else {
      setPathDraft(currentPath);
    }
  };

  const handleCopyPath = async () => {
    try {
      await navigator.clipboard.writeText(currentPath);
      setCopiedPath(true);
      setTimeout(() => setCopiedPath(false), 1400);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div
      className={`qf-glass-panel flex items-center gap-2 px-3 shrink-0 ${compact ? 'h-10' : 'h-12'}`}
      style={{
        background: 'var(--qf-bg-toolbar)',
        borderBottom: '1px solid var(--qf-border)',
      }}
    >
      {/* Navigation arrows */}
      <div className="flex items-center gap-0.5 shrink-0">
        <button
          onClick={onBack}
          disabled={!canBack}
          title="Zurück (Alt+Links)"
          className="p-1.5 rounded-md transition-colors hover:bg-black/10 dark:hover:bg-white/10 disabled:opacity-30 disabled:pointer-events-none"
        >
          <ArrowLeft className="w-4 h-4" />
        </button>
        <button
          onClick={onForward}
          disabled={!canForward}
          title="Vorwärts (Alt+Rechts)"
          className="p-1.5 rounded-md transition-colors hover:bg-black/10 dark:hover:bg-white/10 disabled:opacity-30 disabled:pointer-events-none"
        >
          <ArrowRight className="w-4 h-4" />
        </button>
        <button
          onClick={onUp}
          disabled={!canUp}
          title="Nach oben (Alt+Hoch)"
          className="p-1.5 rounded-md transition-colors hover:bg-black/10 dark:hover:bg-white/10 disabled:opacity-30 disabled:pointer-events-none"
        >
          <ArrowUp className="w-4 h-4" />
        </button>
        <button
          onClick={onReload}
          title="Neu laden (F5)"
          className="p-1.5 rounded-md transition-colors hover:bg-black/10 dark:hover:bg-white/10"
        >
          <RefreshCw className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Quick file operation icons */}
      <div
        className="hidden lg:flex items-center gap-0.5 pr-2 mr-0.5 border-r shrink-0"
        style={{ borderColor: 'var(--qf-border)' }}
      >
        <button
          onClick={onNewFolder}
          title="Neuer Ordner (Strg+Umschalt+N)"
          className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium transition-colors hover:bg-black/10 dark:hover:bg-white/10"
        >
          <FolderPlus className="w-3.5 h-3.5" style={{ color: 'var(--qf-accent-primary)' }} />
          <span>Neu</span>
        </button>
        <button
          onClick={onCut}
          disabled={selectedCount === 0}
          title="Ausschneiden (Strg+X)"
          className="p-1.5 rounded-md transition-colors hover:bg-black/10 dark:hover:bg-white/10 disabled:opacity-30"
        >
          <Scissors className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={onCopy}
          disabled={selectedCount === 0}
          title="Kopieren (Strg+C)"
          className="p-1.5 rounded-md transition-colors hover:bg-black/10 dark:hover:bg-white/10 disabled:opacity-30"
        >
          <Copy className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={onPaste}
          disabled={!hasClipboard}
          title="Einfügen (Strg+V)"
          className="p-1.5 rounded-md transition-colors hover:bg-black/10 dark:hover:bg-white/10 disabled:opacity-30"
        >
          <ClipboardPaste className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={onDelete}
          disabled={selectedCount === 0}
          title="Löschen (Entf)"
          className="p-1.5 rounded-md transition-colors hover:bg-red-500/15 hover:text-red-400 disabled:opacity-30"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Editable Path / Breadcrumb Bar */}
      <div
        className="flex-1 flex items-center h-8 px-2.5 rounded-lg min-w-0 cursor-text transition-colors"
        style={{
          background: 'var(--qf-bg-canvas)',
          border: editingPath
            ? '1px solid var(--qf-accent-primary)'
            : '1px solid var(--qf-border)',
        }}
        onClick={() => {
          if (!editingPath) {
            setEditingPath(true);
            setTimeout(() => pathInputRef.current?.select(), 15);
          }
        }}
      >
        <Monitor className="w-3.5 h-3.5 mr-2 shrink-0 opacity-65" />
        {editingPath ? (
          <input
            ref={pathInputRef}
            type="text"
            value={pathDraft}
            onChange={(e) => setPathDraft(e.target.value)}
            onBlur={commitPath}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitPath();
              if (e.key === 'Escape') {
                setPathDraft(currentPath);
                setEditingPath(false);
              }
            }}
            className="flex-1 bg-transparent text-xs outline-none font-mono-tabular min-w-0"
            style={{ color: 'var(--qf-text-primary)' }}
            placeholder="Pfad eingeben (z. B. C:\Users\QuickFiles\Downloads)"
          />
        ) : (
          <div className="flex items-center gap-0.5 flex-1 min-w-0 overflow-hidden">
            {crumbs.map((c, idx) => (
              <React.Fragment key={c.path}>
                {idx > 0 && <ChevronRight className="w-3 h-3 shrink-0 opacity-45" />}
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onNavigate(c.path);
                  }}
                  className="px-1.5 py-0.5 rounded text-xs font-medium whitespace-nowrap truncate max-w-[160px] transition-colors hover:bg-black/10 dark:hover:bg-white/10"
                  style={{
                    color:
                      idx === crumbs.length - 1
                        ? 'var(--qf-text-primary)'
                        : 'var(--qf-text-secondary)',
                  }}
                >
                  {c.label}
                </button>
              </React.Fragment>
            ))}
          </div>
        )}
        <button
          onClick={(e) => {
            e.stopPropagation();
            handleCopyPath();
          }}
          title="Pfad kopieren"
          className="ml-1.5 p-1 rounded hover:bg-black/10 dark:hover:bg-white/10 shrink-0 opacity-70 hover:opacity-100"
        >
          {copiedPath ? (
            <Check className="w-3 h-3 text-emerald-400" />
          ) : (
            <Copy className="w-3 h-3" />
          )}
        </button>
      </div>

      {/* Right Search Bar */}
      <div
        className="flex items-center gap-1 h-8 w-56 sm:w-72 px-2.5 rounded-lg shrink-0"
        style={{
          background: 'var(--qf-bg-canvas)',
          border:
            searchQuery || hasActiveSearchFilters
              ? '1px solid var(--qf-accent-primary)'
              : '1px solid var(--qf-border)',
        }}
      >
        <input
          ref={searchInputRef}
          type="text"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder={`${folderLabel} durchsuchen`}
          className="flex-1 bg-transparent text-xs outline-none min-w-0"
          style={{ color: 'var(--qf-text-primary)' }}
        />
        {isSearchingSubfolders && (
          <span
            className="w-1.5 h-1.5 rounded-full animate-pulse shrink-0"
            style={{ background: 'var(--qf-accent-primary)' }}
            title="Unterordner werden durchsucht…"
          />
        )}
        <button
          onClick={onOpenSearchSettings}
          title="Suchfilter im Details-Tab anpassen"
          className="relative p-1 rounded hover:bg-black/10 dark:hover:bg-white/10 shrink-0"
          style={{
            color: hasActiveSearchFilters ? 'var(--qf-accent-primary)' : 'var(--qf-text-muted)',
          }}
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
        </button>
        {searchQuery ? (
          <button
            onClick={() => onSearchChange('')}
            title="Suche leeren"
            className="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10 shrink-0"
          >
            <X className="w-3.5 h-3.5 opacity-65" />
          </button>
        ) : (
          <Search className="w-3.5 h-3.5 opacity-55 shrink-0" />
        )}
      </div>
    </div>
  );
};

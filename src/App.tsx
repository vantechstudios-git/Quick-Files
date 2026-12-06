import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Archive, ExternalLink, FolderOutput, PackageOpen, X } from 'lucide-react';
import { AppearanceStudio } from './components/AppearanceStudio';
import { ConflictModal } from './components/ConflictModal';
import { ContextMenu } from './components/ContextMenu';
import { DetailsPane } from './components/DetailsPane';
import { FileViewport } from './components/FileViewport';
import { GlobalSearchModal } from './components/GlobalSearchModal';
import {
  CompressModal,
  FileViewerModal,
  OpenWithModal,
  PropertiesModal,
  TerminalDrawer,
} from './components/Modals';
import { NavToolbar } from './components/NavToolbar';
import { Sidebar } from './components/Sidebar';
import { StatusBar } from './components/StatusBar';
import { TitleBar } from './components/TitleBar';
import { TransferProgressOverlay } from './components/TransferProgressOverlay';
import { INITIAL_PINNED_ITEMS } from './data/initialVfs';
import { useAppearance } from './hooks/useAppearance';
import { fileSystemService, isElectronEnv, vfs } from './services/fileSystem';
import type {
  ArchiveContextInfo,
  ArchiveFormat,
  ClipboardState,
  ConflictItem,
  ConflictResolutionAction,
  ContextMenuState,
  DriveInfo,
  ExplorerTab,
  FileEntry,
  FolderSortConfig,
  GroupByMode,
  PinnedItem,
  SearchFilters,
  ShellNewItem,
  SortDirection,
  SortField,
  StatusErrorItem,
  TerminalLaunchMode,
  TransferTask,
  ViewMode,
} from './types/files';
import {
  getBaseName,
  getParentPath,
  isArchiveFile,
  isImageFile,
  isTextEditable,
  sortEntries,
} from './utils/formatters';

const DEFAULT_PATH = 'C:\\Users\\QuickFiles\\Downloads';
const FOLDER_SORT_STORAGE_KEY = 'quick-files-folder-sort-v1';
const DEFAULT_FOLDER_SORT: FolderSortConfig = {
  sortField: 'name',
  sortDirection: 'asc',
  groupBy: 'none',
};

const DEFAULT_SEARCH_FILTERS: SearchFilters = {
  includeSubfolders: false,
  fileType: 'all',
  extension: '',
  modifiedRange: 'any',
  sizeRange: 'any',
  caseSensitive: false,
  includeHidden: false,
};

const TYPE_CATEGORY_EXTS: Record<string, Set<string>> = {
  images: new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.bmp', '.ico', '.avif']),
  documents: new Set([
    '.pdf',
    '.doc',
    '.docx',
    '.xls',
    '.xlsx',
    '.ppt',
    '.pptx',
    '.txt',
    '.md',
    '.rtf',
    '.odt',
    '.csv',
    '.qnote',
  ]),
  code: new Set([
    '.ts',
    '.tsx',
    '.js',
    '.jsx',
    '.rs',
    '.py',
    '.json',
    '.css',
    '.html',
    '.xml',
    '.yml',
    '.yaml',
    '.toml',
    '.c',
    '.cpp',
    '.h',
    '.java',
    '.go',
    '.sh',
    '.bat',
    '.cmd',
    '.ps1',
  ]),
  archives: new Set(['.zip', '.7z', '.rar', '.tar', '.gz', '.tgz', '.tar.gz']),
  media: new Set(['.mp3', '.wav', '.flac', '.ogg', '.aac', '.m4a', '.mp4', '.mkv', '.avi', '.mov', '.webm']),
};

function checkHasActiveSearchFilters(f: SearchFilters): boolean {
  return (
    f.includeSubfolders ||
    f.fileType !== 'all' ||
    f.extension.trim().length > 0 ||
    f.modifiedRange !== 'any' ||
    f.sizeRange !== 'any' ||
    f.caseSensitive ||
    f.includeHidden
  );
}

function wildcardToRegex(pattern: string, caseSensitive: boolean): RegExp {
  const escaped = pattern
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*')
    .replace(/\?/g, '.');
  return new RegExp(escaped, caseSensitive ? '' : 'i');
}

function matchesSearchFilters(
  entry: FileEntry,
  query: string,
  filters: SearchFilters,
  globalShowHidden: boolean
): boolean {
  if (!globalShowHidden && !filters.includeHidden && entry.isHidden) {
    return false;
  }

  const trimmed = query.trim();
  if (trimmed) {
    if (trimmed.includes('*') || trimmed.includes('?')) {
      if (!wildcardToRegex(trimmed, filters.caseSensitive).test(entry.name)) {
        return false;
      }
    } else if (filters.caseSensitive) {
      if (!entry.name.includes(trimmed)) return false;
    } else if (!entry.name.toLowerCase().includes(trimmed.toLowerCase())) {
      return false;
    }
  }

  const ext = (entry.extension || '').toLowerCase();
  const lowerName = entry.name.toLowerCase();

  if (filters.fileType === 'folders') {
    if (!entry.isDirectory) return false;
  } else if (filters.fileType === 'files') {
    if (entry.isDirectory) return false;
  } else if (filters.fileType !== 'all') {
    if (entry.isDirectory) return false;
    const set = TYPE_CATEGORY_EXTS[filters.fileType];
    if (set) {
      const matched = set.has(ext) || (filters.fileType === 'archives' && lowerName.endsWith('.tar.gz'));
      if (!matched) return false;
    }
  }

  if (filters.extension.trim()) {
    if (entry.isDirectory) return false;
    const list = filters.extension
      .split(/[\s,;]+/)
      .map((s: string) => s.trim().toLowerCase())
      .filter(Boolean)
      .map((s: string) => (s.startsWith('.') ? s : `.${s}`));
    if (list.length > 0) {
      const ok = list.some((allowed: string) => ext === allowed || lowerName.endsWith(allowed));
      if (!ok) return false;
    }
  }

  if (filters.modifiedRange !== 'any') {
    const now = Date.now();
    let cutoff = 0;
    if (filters.modifiedRange === 'today') {
      const d = new Date();
      d.setHours(0, 0, 0, 0);
      cutoff = d.getTime();
    } else if (filters.modifiedRange === '7d') {
      cutoff = now - 7 * 86400 * 1000;
    } else if (filters.modifiedRange === '30d') {
      cutoff = now - 30 * 86400 * 1000;
    } else if (filters.modifiedRange === 'year') {
      cutoff = now - 365 * 86400 * 1000;
    }
    if (entry.modifiedAt < cutoff) return false;
  }

  if (filters.sizeRange !== 'any') {
    if (entry.isDirectory) return false;
    const s = entry.size;
    if (filters.sizeRange === 'small' && s >= 1024 * 1024) return false;
    if (filters.sizeRange === 'medium' && (s < 1024 * 1024 || s > 50 * 1024 * 1024)) return false;
    if (filters.sizeRange === 'large' && s <= 50 * 1024 * 1024) return false;
  }

  return true;
}

function normalizeFolderKey(path: string): string {
  return path.replace(/[\\/]+$/, '').toLowerCase() || path.toLowerCase();
}

export default function App() {
  const {
    settings,
    updateSettings,
    setColorBlurMode,
    toggleBgBlur,
    toggleAccentColors,
    resetAppearance,
  } = useAppearance();

  const [tabs, setTabs] = useState<ExplorerTab[]>([
    {
      id: 'tab-1',
      title: 'Downloads',
      path: DEFAULT_PATH,
      history: [DEFAULT_PATH],
      historyIndex: 0,
    },
  ]);
  const [activeTabId, setActiveTabId] = useState('tab-1');
  const [entries, setEntries] = useState<FileEntry[]>([]);
  const [drives, setDrives] = useState<DriveInfo[]>([]);
  const pinsStorageKey = isElectronEnv() ? 'quick-files-pins-electron-v3' : 'quick-files-pins-web-v2';
  const pinsEditedKey = 'quick-files-pins-electron-edited-v2';
  const pinsHydratedRef = useRef(!isElectronEnv());

  const [pinnedItems, setPinnedItems] = useState<PinnedItem[]>(() => {
    try {
      const saved = localStorage.getItem(pinsStorageKey);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && (parsed.length > 0 || !isElectronEnv())) {
          pinsHydratedRef.current = true;
          return parsed;
        }
      }
    } catch {}
    return isElectronEnv() ? [] : INITIAL_PINNED_ITEMS;
  });

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [studioOpen, setStudioOpen] = useState(false);
  const [isMaximized, setIsMaximized] = useState(false);

  const [viewMode, setViewMode] = useState<ViewMode>('large');
  const [folderSortMap, setFolderSortMap] = useState<Record<string, FolderSortConfig>>(() => {
    try {
      const saved = localStorage.getItem(FOLDER_SORT_STORAGE_KEY);
      if (saved) return JSON.parse(saved);
    } catch {}
    return {};
  });
  const [showHidden, setShowHidden] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchFilters, setSearchFilters] = useState<SearchFilters>(DEFAULT_SEARCH_FILTERS);
  const [subfolderSearchResults, setSubfolderSearchResults] = useState<FileEntry[] | null>(null);
  const [isSearchingSubfolders, setIsSearchingSubfolders] = useState(false);
  const [globalSearchOpen, setGlobalSearchOpen] = useState(false);
  const [statusErrors, setStatusErrors] = useState<StatusErrorItem[]>([]);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [clipboard, setClipboard] = useState<ClipboardState | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);

  const [propertiesEntry, setPropertiesEntry] = useState<FileEntry | null>(null);
  const [viewerState, setViewerState] = useState<{ entry: FileEntry; text: string } | null>(null);
  const [openWithEntry, setOpenWithEntry] = useState<FileEntry | null>(null);
  const [compressModalState, setCompressModalState] = useState<{
    targets: FileEntry[];
    initialFormat: ArchiveFormat;
  } | null>(null);
  const [terminalSession, setTerminalSession] = useState<{
    mode: TerminalLaunchMode;
    cwd: string;
  } | null>(null);
  const [shellNewItems, setShellNewItems] = useState<ShellNewItem[]>([]);
  const [transfers, setTransfers] = useState<TransferTask[]>([]);
  const [archiveContext, setArchiveContext] = useState<ArchiveContextInfo>({ isArchive: false });
  const [conflictPrompt, setConflictPrompt] = useState<{
    conflicts: ConflictItem[];
    destLabel: string;
  } | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const fileImportRef = useRef<HTMLInputElement>(null);
  const dirLoadSeqRef = useRef(0);
  const clipboardSysSeqRef = useRef(0);
  const pendingSelectPathRef = useRef<string | null>(null);
  const conflictResolverRef = useRef<
    ((res: { defaultPolicy: ConflictResolutionAction; decisions: Record<string, ConflictResolutionAction> } | null) => void) | null
  >(null);

  const activeTab = useMemo(
    () => tabs.find((t) => t.id === activeTabId) ?? tabs[0],
    [tabs, activeTabId]
  );
  const currentPath = activeTab.path;
  const currentPathRef = useRef(currentPath);
  currentPathRef.current = currentPath;
  const drivesRef = useRef<DriveInfo[]>(drives);
  drivesRef.current = drives;
  const renamingIdRef = useRef<string | null>(renamingId);
  renamingIdRef.current = renamingId;
  const pendingRefreshAfterRenameRef = useRef(false);
  const activeFolderKey = normalizeFolderKey(currentPath);
  const activeFolderSort = folderSortMap[activeFolderKey] ?? DEFAULT_FOLDER_SORT;
  const { sortField, sortDirection, groupBy } = activeFolderSort;

  useEffect(() => {
    try {
      localStorage.setItem(FOLDER_SORT_STORAGE_KEY, JSON.stringify(folderSortMap));
    } catch {}
  }, [folderSortMap]);

  const updateCurrentFolderSort = useCallback(
    (patch: Partial<FolderSortConfig>) => {
      setFolderSortMap((prev) => {
        const cur = prev[activeFolderKey] ?? DEFAULT_FOLDER_SORT;
        return {
          ...prev,
          [activeFolderKey]: { ...cur, ...patch },
        };
      });
    },
    [activeFolderKey]
  );

  const handleSetSort = useCallback(
    (field: SortField, dir?: SortDirection) => {
      if (dir) {
        updateCurrentFolderSort({ sortField: field, sortDirection: dir });
      } else if (sortField === field) {
        updateCurrentFolderSort({
          sortDirection: sortDirection === 'asc' ? 'desc' : 'asc',
        });
      } else {
        updateCurrentFolderSort({ sortField: field, sortDirection: 'asc' });
      }
    },
    [sortField, sortDirection, updateCurrentFolderSort]
  );

  const handleSetGroupBy = useCallback(
    (nextGroup: GroupByMode) => {
      updateCurrentFolderSort({ groupBy: nextGroup });
    },
    [updateCurrentFolderSort]
  );

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 2200);
  }, []);

  const reportError = useCallback(
    (title: string, message: string) => {
      const cleanMsg = String(message || 'Unbekannter Fehler').replace(/^Error:\s*/i, '');
      const item: StatusErrorItem = {
        id: `err-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title,
        message: cleanMsg,
        timestamp: Date.now(),
      };
      setStatusErrors((prev) => [item, ...prev].slice(0, 20));
      showToast(`${title}: ${cleanMsg.slice(0, 80)}`);
    },
    [showToast]
  );

  useEffect(() => {
    if (!pinsHydratedRef.current) return;
    try {
      localStorage.setItem(pinsStorageKey, JSON.stringify(pinnedItems));
    } catch {}
  }, [pinnedItems, pinsStorageKey]);

  const syncWindowsQuickAccess = useCallback(async () => {
    if (!isElectronEnv()) return;
    const [paths, explorerQa] = await Promise.all([
      window.quickFilesDesktop!.fs.getUserPaths(),
      window.quickFilesDesktop!.fs.getQuickAccess().catch(() => []),
    ]);

    const seen = new Set<string>();
    const list: PinnedItem[] = [];
    const pushItem = (
      id: string,
      label: string,
      itemPath: string | null | undefined,
      iconKey: PinnedItem['iconKey']
    ) => {
      if (!itemPath) return;
      const norm = itemPath.replace(/[\\/]+$/, '').toLowerCase();
      if (seen.has(norm)) return;
      seen.add(norm);
      list.push({ id, label, path: itemPath, iconKey, isPinned: true });
    };

    pushItem('win-desktop', 'Desktop', paths.desktop, 'desktop');
    pushItem('win-downloads', 'Downloads', paths.downloads, 'downloads');
    pushItem('win-documents', 'Dokumente', paths.documents, 'documents');
    pushItem('win-pictures', 'Bilder', paths.pictures, 'pictures');
    pushItem('win-music', 'Musik', paths.music, 'music');
    if (paths.oneDrive) {
      pushItem('win-onedrive', 'OneDrive', paths.oneDrive, 'cloud');
    }

    for (const qa of explorerQa) {
      pushItem(`qa-${qa.path}`, qa.label || getBaseName(qa.path), qa.path, 'folder');
    }

    pinsHydratedRef.current = true;
    setPinnedItems(list);
  }, []);

  // Electron initialization & window maximize listener
  useEffect(() => {
    let cleanup: (() => void) | undefined;
    (async () => {
      const driveList = await fileSystemService.listDrives();
      setDrives(driveList);

      if (isElectronEnv()) {
        const initPath = await fileSystemService.getInitialPath();
        setTabs([
          {
            id: 'tab-1',
            title: getBaseName(initPath) || initPath,
            path: initPath,
            history: [initPath],
            historyIndex: 0,
          },
        ]);
        let hasValidSavedPins = false;
        try {
          const rawPins = localStorage.getItem(pinsStorageKey);
          const parsedPins = rawPins ? JSON.parse(rawPins) : null;
          const userEdited = localStorage.getItem(pinsEditedKey) === '1';
          hasValidSavedPins =
            Array.isArray(parsedPins) && (parsedPins.length > 0 || userEdited);
        } catch {}

        if (hasValidSavedPins) {
          pinsHydratedRef.current = true;
        } else {
          await syncWindowsQuickAccess();
        }
        const max = await window.quickFilesDesktop!.window.isMaximized();
        setIsMaximized(max);
        cleanup = window.quickFilesDesktop!.window.onMaximizeChanged(setIsMaximized);
      }
    })();
    return () => cleanup?.();
  }, [syncWindowsQuickAccess, pinsStorageKey]);

  const loadDirectory = useCallback(
    async (targetPath: string, opts?: { silent?: boolean }) => {
      const seq = ++dirLoadSeqRef.current;
      try {
        const [list, arcCtx] = await Promise.all([
          fileSystemService.readDir(targetPath),
          fileSystemService.isInsideArchive(targetPath).catch(() => ({ isArchive: false })),
        ]);
        if (seq !== dirLoadSeqRef.current) return;
        setEntries(list);
        setArchiveContext(arcCtx);
        if (opts?.silent) {
          const validIds = new Set(list.map((e) => e.id));
          setSelectedIds((prev) => {
            if (prev.length === 0) return prev;
            const filtered = prev.filter((id) => validIds.has(id));
            return filtered.length === prev.length ? prev : filtered;
          });
        }
        if (pendingSelectPathRef.current) {
          const targetLower = pendingSelectPathRef.current.toLowerCase();
          const matched = list.find((e) => e.path.toLowerCase() === targetLower);
          if (matched) {
            setSelectedIds([matched.id]);
            pendingSelectPathRef.current = null;
          }
        }
      } catch (err) {
        if (seq !== dirLoadSeqRef.current) return;
        if (opts?.silent) return;
        setEntries([]);
        setArchiveContext({ isArchive: false });
        reportError('Ordner konnte nicht geöffnet werden', String(err));
      }
    },
    [reportError]
  );

  useEffect(() => {
    loadDirectory(currentPath);
    setSelectedIds([]);
    setRenamingId(null);
  }, [currentPath, loadDirectory]);

  const resolveTransferConflicts = useCallback(
    async (sources: FileEntry[] | string[], destDir: string) => {
      const conflicts = await fileSystemService.checkConflicts(sources, destDir);
      if (conflicts.length === 0) {
        return {
          defaultPolicy: 'rename' as ConflictResolutionAction,
          decisions: {} as Record<string, ConflictResolutionAction>,
        };
      }
      return new Promise<{
        defaultPolicy: ConflictResolutionAction;
        decisions: Record<string, ConflictResolutionAction>;
      } | null>((resolve) => {
        conflictResolverRef.current = resolve;
        setConflictPrompt({
          conflicts,
          destLabel: getBaseName(destDir) || destDir,
        });
      });
    },
    []
  );

  // Subscribe to live Electron transfer progress & auto-dismiss completed tasks
  useEffect(() => {
    if (!isElectronEnv()) return;
    const dismissTimers = new Map<string, number>();

    const unsubscribe = window.quickFilesDesktop!.fs.onTransferProgress((task) => {
      setTransfers((prev) => {
        const idx = prev.findIndex((t) => t.id === task.id);
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = task;
          return next;
        }
        return [task, ...prev].slice(0, 12);
      });

      if (task.status === 'done') {
        loadDirectory(currentPathRef.current);
        fileSystemService.listDrives().then(setDrives).catch(() => {});
        if (!dismissTimers.has(task.id)) {
          const timer = window.setTimeout(() => {
            dismissTimers.delete(task.id);
            setTransfers((prev) => prev.filter((t) => t.id !== task.id));
          }, 6000);
          dismissTimers.set(task.id, timer);
        }
      } else if (task.status === 'cancelled' || task.status === 'error') {
        loadDirectory(currentPathRef.current);
        if (task.status === 'error') {
          reportError(
            task.mode === 'delete'
              ? 'Löschen fehlgeschlagen'
              : task.mode === 'extract'
              ? 'Entpacken fehlgeschlagen'
              : task.mode === 'compress'
              ? 'Archivierung fehlgeschlagen'
              : 'Übertragung fehlgeschlagen',
            task.error || task.currentFile || 'Vorgang konnte nicht abgeschlossen werden.'
          );
        }
      }
    });

    return () => {
      unsubscribe?.();
      dismissTimers.forEach((timer) => clearTimeout(timer));
      dismissTimers.clear();
    };
  }, [loadDirectory, reportError]);

  const navigateTo = useCallback(
    (targetPath: string) => {
      setSearchQuery('');
      setSubfolderSearchResults(null);
      setTabs((prev) =>
        prev.map((tab) => {
          if (tab.id !== activeTabId) return tab;
          if (tab.path.toLowerCase() === targetPath.toLowerCase()) return tab;
          const nextHist = tab.history.slice(0, tab.historyIndex + 1);
          nextHist.push(targetPath);
          return {
            ...tab,
            path: targetPath,
            title: getBaseName(targetPath) || targetPath,
            history: nextHist,
            historyIndex: nextHist.length - 1,
          };
        })
      );
    },
    [activeTabId]
  );

  const recoverToExistingFolder = useCallback(
    async (missingPath: string, reasonToast?: string) => {
      const missingName = getBaseName(missingPath) || missingPath;
      let candidate = getParentPath(missingPath);
      for (let i = 0; i < 12 && candidate; i++) {
        try {
          await fileSystemService.readDir(candidate);
          navigateTo(candidate);
          showToast(
            reasonToast || `„${missingName}“ wurde entfernt – übergeordneter Ordner geöffnet`
          );
          return;
        } catch {
          const nextCandidate = getParentPath(candidate);
          if (!nextCandidate || nextCandidate === candidate) break;
          candidate = nextCandidate;
        }
      }
      const missingDrivePrefix = missingPath.replace(/[\\/]+$/, '').slice(0, 2).toLowerCase();
      const fallbackDrive =
        drivesRef.current.find(
          (d) =>
            d.path &&
            d.path.replace(/[\\/]+$/, '').slice(0, 2).toLowerCase() !== missingDrivePrefix
        )?.path ||
        drivesRef.current[0]?.path ||
        DEFAULT_PATH;
      navigateTo(fallbackDrive);
      showToast(reasonToast || `„${missingName}“ nicht mehr verfügbar – gewechselt`);
    },
    [navigateTo, showToast]
  );

  // Watch currently open directory in Electron & Tauri backends
  useEffect(() => {
    if (!isElectronEnv()) return;
    const fsApi = window.quickFilesDesktop!.fs;
    fsApi.watchDir?.(currentPath).catch(() => {});
    return () => {
      fsApi.unwatchDir?.().catch(() => {});
    };
  }, [currentPath]);

  // Subscribe to live folder & drive changes (additions, deletions, free-space changes, USB hotplug)
  useEffect(() => {
    if (!isElectronEnv()) {
      let lastFocusRefresh = 0;
      const onFocus = () => {
        const now = Date.now();
        if (now - lastFocusRefresh < 1500) return;
        lastFocusRefresh = now;
        fileSystemService.listDrives().then(setDrives).catch(() => {});
        loadDirectory(currentPathRef.current, { silent: true });
      };
      window.addEventListener('focus', onFocus);
      return () => window.removeEventListener('focus', onFocus);
    }

    const fsApi = window.quickFilesDesktop!.fs;

    const unsubDir = fsApi.onDirChanged?.(({ path: changedPath, deleted }) => {
      if (normalizeFolderKey(changedPath) !== normalizeFolderKey(currentPathRef.current)) {
        return;
      }
      if (deleted) {
        recoverToExistingFolder(changedPath);
        return;
      }
      if (renamingIdRef.current) {
        pendingRefreshAfterRenameRef.current = true;
        return;
      }
      loadDirectory(currentPathRef.current, { silent: true });
    });

    const unsubDrives = fsApi.onDrivesChanged?.((nextDrives) => {
      setDrives(nextDrives);
      const cur = currentPathRef.current;
      const driveMatch = cur.match(/^([a-zA-Z]:)/);
      if (driveMatch && nextDrives.length > 0) {
        const curDriveLetter = driveMatch[1].toUpperCase();
        const stillMounted = nextDrives.some(
          (d) =>
            (d.letter ? `${d.letter.toUpperCase()}:` : d.path.slice(0, 2).toUpperCase()) ===
            curDriveLetter
        );
        if (!stillMounted) {
          recoverToExistingFolder(cur, `Laufwerk ${curDriveLetter} wurde getrennt`);
        }
      }
    });

    return () => {
      unsubDir?.();
      unsubDrives?.();
    };
  }, [loadDirectory, recoverToExistingFolder]);

  const goBack = useCallback(() => {
    setTabs((prev) =>
      prev.map((tab) => {
        if (tab.id !== activeTabId || tab.historyIndex <= 0) return tab;
        const idx = tab.historyIndex - 1;
        const p = tab.history[idx];
        return { ...tab, path: p, title: getBaseName(p) || p, historyIndex: idx };
      })
    );
  }, [activeTabId]);

  const goForward = useCallback(() => {
    setTabs((prev) =>
      prev.map((tab) => {
        if (tab.id !== activeTabId || tab.historyIndex >= tab.history.length - 1) return tab;
        const idx = tab.historyIndex + 1;
        const p = tab.history[idx];
        return { ...tab, path: p, title: getBaseName(p) || p, historyIndex: idx };
      })
    );
  }, [activeTabId]);

  const goUp = useCallback(() => {
    const parent = getParentPath(currentPath);
    if (parent) navigateTo(parent);
  }, [currentPath, navigateTo]);

  const handleNewTab = useCallback(() => {
    const id = `tab-${Date.now()}`;
    setTabs((prev) => [
      ...prev,
      {
        id,
        title: getBaseName(currentPath) || currentPath,
        path: currentPath,
        history: [currentPath],
        historyIndex: 0,
      },
    ]);
    setActiveTabId(id);
  }, [currentPath]);

  const handleOpenInNewTab = useCallback((targetPath: string, customLabel?: string) => {
    const id = `tab-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    setTabs((prev) => [
      ...prev,
      {
        id,
        title: customLabel || getBaseName(targetPath) || targetPath,
        path: targetPath,
        history: [targetPath],
        historyIndex: 0,
      },
    ]);
    setActiveTabId(id);
  }, []);

  const handleCloseTab = useCallback(
    (tabId: string) => {
      setTabs((prev) => {
        if (prev.length <= 1) return prev;
        const idx = prev.findIndex((t) => t.id === tabId);
        const filtered = prev.filter((t) => t.id !== tabId);
        if (tabId === activeTabId) {
          const next = filtered[Math.max(0, idx - 1)];
          setActiveTabId(next.id);
        }
        return filtered;
      });
    },
    [activeTabId]
  );

  const hasActiveSearchFilters = useMemo(
    () => checkHasActiveSearchFilters(searchFilters),
    [searchFilters]
  );

  // Recursive subfolder search inside currentPath when enabled in DetailsPane
  useEffect(() => {
    const hasQuery = searchQuery.trim().length > 0;
    if (!searchFilters.includeSubfolders || (!hasQuery && !hasActiveSearchFilters)) {
      setSubfolderSearchResults(null);
      setIsSearchingSubfolders(false);
      return;
    }

    if (!isElectronEnv()) {
      const results = vfs.search(currentPath, searchQuery.trim() || '');
      setSubfolderSearchResults(results);
      setIsSearchingSubfolders(false);
      return;
    }

    let cancelled = false;
    const searchId = `subsearch-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    let unsub: (() => void) | undefined;

    const timer = window.setTimeout(() => {
      if (cancelled) return;
      setIsSearchingSubfolders(true);
      setSubfolderSearchResults([]);
      unsub = window.quickFilesDesktop!.fs.onGlobalSearchProgress((prog) => {
        if (cancelled || prog.id !== searchId) return;
        setSubfolderSearchResults(prog.results.slice(0, 1500));
        if (prog.status !== 'running') {
          setIsSearchingSubfolders(false);
        }
      });

      const extList = searchFilters.extension
        .split(/[\s,;]+/)
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean)
        .map((s) => (s.startsWith('.') ? s : `.${s}`));

      window.quickFilesDesktop!.fs
        .startGlobalSearch({
          id: searchId,
          roots: [currentPath],
          query: searchQuery.trim(),
          extensions: extList,
          includeFiles: searchFilters.fileType !== 'folders',
          includeFolders: searchFilters.fileType === 'all' || searchFilters.fileType === 'folders',
          includeHidden: showHidden || searchFilters.includeHidden,
          caseSensitive: searchFilters.caseSensitive,
          maxResults: 1500,
        })
        .then((finalProg) => {
          if (cancelled) return;
          if (finalProg?.results) {
            setSubfolderSearchResults(finalProg.results.slice(0, 1500));
          }
          setIsSearchingSubfolders(false);
        })
        .catch((err) => {
          if (!cancelled) {
            setIsSearchingSubfolders(false);
            reportError('Unterordnersuche fehlgeschlagen', String(err));
          }
        });
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      unsub?.();
      window.quickFilesDesktop?.fs.cancelGlobalSearch?.(searchId).catch(() => {});
      setIsSearchingSubfolders(false);
    };
  }, [
    searchFilters.includeSubfolders,
    searchFilters.includeHidden,
    searchFilters.caseSensitive,
    searchFilters.extension,
    searchFilters.fileType,
    hasActiveSearchFilters,
    searchQuery,
    currentPath,
    showHidden,
    reportError,
  ]);

  const visibleEntries = useMemo(() => {
    const hasQuery = searchQuery.trim().length > 0;
    let base: FileEntry[];
    if (searchFilters.includeSubfolders && (hasQuery || hasActiveSearchFilters)) {
      base = subfolderSearchResults ?? [];
    } else {
      base = entries;
    }

    if (hasQuery || hasActiveSearchFilters) {
      base = base.filter((e) =>
        matchesSearchFilters(e, searchQuery, searchFilters, showHidden)
      );
    } else if (!showHidden) {
      base = base.filter((e) => !e.isHidden);
    }
    return sortEntries(base, sortField, sortDirection);
  }, [
    entries,
    subfolderSearchResults,
    searchQuery,
    searchFilters,
    hasActiveSearchFilters,
    showHidden,
    sortField,
    sortDirection,
  ]);

  const selectedEntries = useMemo(() => {
    if (selectedIds.length === 0) return [];
    const set = new Set(selectedIds);
    return visibleEntries.filter((e) => set.has(e.id));
  }, [visibleEntries, selectedIds]);

  const handleCreateNew = useCallback(
    async (kind: 'folder' | 'qnote' | 'txt' | 'bat' | 'zip') => {
      if (archiveContext.isArchive && !archiveContext.writable) {
        showToast('Dieses Archivformat ist schreibgeschützt – bitte zuerst entpacken.');
        return;
      }
      try {
        if (kind === 'folder') {
          await fileSystemService.mkdir(currentPath, 'Neuer Ordner');
          showToast('Ordner erstellt');
        } else if (kind === 'qnote') {
          await fileSystemService.createFile(currentPath, 'Neue Notiz.qnote', '# Neue Notiz\n');
          showToast('Quick Note erstellt');
        } else if (kind === 'txt') {
          await fileSystemService.createFile(currentPath, 'Neues Textdokument.txt', '');
          showToast('Textdokument erstellt');
        } else if (kind === 'bat') {
          await fileSystemService.createFile(currentPath, 'Skript.bat', '@echo off\necho Quick Files\n');
          showToast('Batch-Skript erstellt');
        } else if (kind === 'zip') {
          if (archiveContext.isArchive) return;
          await fileSystemService.compressToArchive([], currentPath, 'Neues Archiv.zip');
          showToast('ZIP-Archiv erstellt');
        }
        await loadDirectory(currentPath);
      } catch (err) {
        reportError('Erstellen fehlgeschlagen', String(err));
      }
    },
    [archiveContext.isArchive, archiveContext.writable, currentPath, loadDirectory, showToast, reportError]
  );

  const handleOpenEntry = useCallback(
    async (entry: FileEntry) => {
      if (entry.isDirectory || isArchiveFile(entry)) {
        navigateTo(entry.path);
        return;
      }
      if (entry.isArchiveEntry && entry.archivePath && entry.archiveInnerPath) {
        if (isElectronEnv()) {
          try {
            const opened = await window.quickFilesDesktop!.fs.openArchiveEntry(
              entry.archivePath,
              entry.archiveInnerPath
            );
            if (opened.isDirectory) {
              navigateTo(entry.path);
              return;
            }
            const tempEntry: FileEntry = {
              ...entry,
              path: opened.tempPath,
              isArchiveEntry: false,
            };
            if (isTextEditable(entry)) {
              const text = await fileSystemService.readFileText(tempEntry);
              setViewerState({ entry, text });
              return;
            }
            if (isImageFile(entry)) {
              const dataUrl = await window.quickFilesDesktop!.fs.readImageDataUrl(opened.tempPath);
              setViewerState({ entry: { ...entry, thumbnailUrl: dataUrl }, text: '' });
              return;
            }
            const err = await window.quickFilesDesktop!.fs.openPath(opened.tempPath);
            if (err) reportError('Öffnen fehlgeschlagen', err);
          } catch (err) {
            reportError('Archivdatei konnte nicht geöffnet werden', String(err));
          }
          return;
        }
        setViewerState({ entry, text: entry.content || '' });
        return;
      }
      if (isElectronEnv() && !isTextEditable(entry)) {
        const err = await fileSystemService.openEntryNative(entry);
        if (err) reportError('Datei konnte nicht geöffnet werden', err);
        return;
      }
      if (isTextEditable(entry)) {
        try {
          const text = await fileSystemService.readFileText(entry);
          setViewerState({ entry, text });
        } catch (err) {
          reportError('Datei konnte nicht gelesen werden', String(err));
        }
        return;
      }
      if (isImageFile(entry)) {
        if (isElectronEnv() && !entry.thumbnailUrl) {
          try {
            const dataUrl = await window.quickFilesDesktop!.fs.readImageDataUrl(entry.path);
            setViewerState({ entry: { ...entry, thumbnailUrl: dataUrl }, text: '' });
          } catch (err) {
            reportError('Bild konnte nicht geladen werden', String(err));
          }
        } else {
          setViewerState({ entry, text: '' });
        }
        return;
      }
      setViewerState({ entry, text: entry.content || '' });
    },
    [navigateTo, reportError]
  );

  const handleDeleteSelected = useCallback(async () => {
    if (selectedEntries.length === 0) return;
    if ((archiveContext.isArchive || selectedEntries.some((e) => e.isArchiveEntry)) && !archiveContext.writable) {
      showToast('Dieses Archivformat ist schreibgeschützt – Einträge können nicht gelöscht werden.');
      return;
    }
    try {
      await fileSystemService.delete(selectedEntries);
      setSelectedIds([]);
      await loadDirectory(currentPath);
      showToast(`${selectedEntries.length} Element(e) gelöscht`);
    } catch (err) {
      reportError('Löschen fehlgeschlagen', String(err));
    }
  }, [archiveContext.isArchive, archiveContext.writable, selectedEntries, currentPath, loadDirectory, showToast, reportError]);

  const handleCopy = useCallback(
    async (items?: FileEntry[]) => {
      const target = items ?? selectedEntries;
      if (target.length === 0) return;
      setClipboard({ mode: 'copy', items: target });
      if (isElectronEnv()) {
        if (target.some((t) => t.isArchiveEntry)) {
          clipboardSysSeqRef.current = await window.quickFilesDesktop!.fs
            .getClipboardSeq()
            .catch(() => 0);
        } else {
          const res = await window.quickFilesDesktop!.fs
            .writeSystemClipboard(
              target.map((t) => t.path),
              'copy'
            )
            .catch(() => ({ ok: false, seq: 0 }));
          clipboardSysSeqRef.current = res.seq || 0;
        }
      }
      showToast(`${target.length} Element(e) kopiert`);
    },
    [selectedEntries, showToast]
  );

  const handleCut = useCallback(
    async (items?: FileEntry[]) => {
      const target = items ?? selectedEntries;
      if (target.length === 0) return;
      if ((archiveContext.isArchive || target.some((t) => t.isArchiveEntry)) && !archiveContext.writable) {
        showToast('Aus schreibgeschützten Archiven kann nur kopiert werden.');
        return;
      }
      setClipboard({ mode: 'cut', items: target });
      if (isElectronEnv()) {
        if (target.some((t) => t.isArchiveEntry)) {
          clipboardSysSeqRef.current = await window.quickFilesDesktop!.fs
            .getClipboardSeq()
            .catch(() => 0);
        } else {
          const res = await window.quickFilesDesktop!.fs
            .writeSystemClipboard(
              target.map((t) => t.path),
              'move'
            )
            .catch(() => ({ ok: false, seq: 0 }));
          clipboardSysSeqRef.current = res.seq || 0;
        }
      }
      showToast(`${target.length} Element(e) ausgeschnitten`);
    },
    [archiveContext.isArchive, archiveContext.writable, selectedEntries, showToast]
  );

  const handlePaste = useCallback(async () => {
    if (archiveContext.isArchive && !archiveContext.writable) {
      showToast('Dieses Archivformat ist schreibgeschützt – bitte zuerst entpacken.');
      return;
    }

    if (isElectronEnv()) {
      // Check if user copied/cut virtual entries from an open archive inside Quick Files
      const hasArchiveClip =
        clipboard &&
        clipboard.items.length > 0 &&
        clipboard.items.every((i) => i.isArchiveEntry && i.archivePath && i.archiveInnerPath);

      if (hasArchiveClip && clipboard) {
        const curSeq = await window.quickFilesDesktop!.fs.getClipboardSeq().catch(() => 0);
        if (curSeq === clipboardSysSeqRef.current) {
          const byArchive = new Map<string, string[]>();
          for (const item of clipboard.items) {
            if (!item.archivePath || !item.archiveInnerPath) continue;
            const list = byArchive.get(item.archivePath) || [];
            list.push(item.archiveInnerPath);
            byArchive.set(item.archivePath, list);
          }
          const stagedSources: string[] = [];
          const stageDirs: string[] = [];
          for (const [arcPath, innerList] of byArchive.entries()) {
            try {
              const extracted = await window.quickFilesDesktop!.fs.extractArchiveEntries(
                arcPath,
                innerList,
                ''
              );
              stagedSources.push(...extracted);
              for (const p of extracted) {
                const m = p.match(/^(.*?QuickFiles-ArcStage-[^\\/]+)/i);
                if (m && !stageDirs.includes(m[1])) stageDirs.push(m[1]);
              }
            } catch (err) {
              reportError('Entpacken aus Archiv fehlgeschlagen', String(err));
              return;
            }
          }
          if (stagedSources.length > 0) {
            const resolution = await resolveTransferConflicts(stagedSources, currentPath);
            if (!resolution) {
              for (const td of stageDirs) {
                window.quickFilesDesktop!.fs.cleanupTempDir(td).catch(() => {});
              }
              return;
            }
            const res = await window.quickFilesDesktop!.fs.startTransfer({
              id: `arc-paste-${Date.now()}`,
              sources: stagedSources,
              destDir: currentPath,
              mode: 'import',
              conflictPolicy: resolution.defaultPolicy,
              conflictDecisions: resolution.decisions,
              cleanupTempDirs: stageDirs,
            });
            if (res?.status === 'done' && clipboard.mode === 'cut') {
              try {
                await fileSystemService.delete(clipboard.items);
                setClipboard(null);
              } catch {}
            }
            await loadDirectory(currentPath);
            if (res?.status === 'error') {
              reportError('Einfügen fehlgeschlagen', res.error || 'Einfügen fehlgeschlagen');
            } else if (res?.status === 'cancelled') {
              showToast('Übertragung abgebrochen');
            } else {
              showToast(
                clipboard.mode === 'cut'
                  ? `${stagedSources.length} Element(e) verschoben`
                  : `${stagedSources.length} Element(e) aus Archiv eingefügt`
              );
            }
            return;
          }
        }
      }

      // Read Windows OS clipboard (supports Explorer, WinRAR, 7-Zip, CF_HDROP & FileContents)
      const sysClip = await window.quickFilesDesktop!.fs.readSystemClipboard();
      if (sysClip.kind === 'files' && sysClip.paths.length > 0) {
        const curNorm = currentPath.replace(/[\\/]+$/, '').toLowerCase();
        if (
          sysClip.mode === 'move' &&
          sysClip.paths.every(
            (p) => (getParentPath(p) || '').replace(/[\\/]+$/, '').toLowerCase() === curNorm
          )
        ) {
          showToast('Quell- und Zielordner sind identisch');
          return;
        }

        const resolution = await resolveTransferConflicts(sysClip.paths, currentPath);
        if (!resolution) {
          if (sysClip.stagedTempDir) {
            window.quickFilesDesktop!.fs.cleanupTempDir(sysClip.stagedTempDir).catch(() => {});
          }
          return;
        }

        const res = await window.quickFilesDesktop!.fs.startTransfer({
          id: `clip-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          sources: sysClip.paths,
          destDir: currentPath,
          mode: sysClip.mode === 'move' ? 'move' : 'import',
          conflictPolicy: resolution.defaultPolicy,
          conflictDecisions: resolution.decisions,
          cleanupTempDirs: sysClip.stagedTempDir ? [sysClip.stagedTempDir] : undefined,
        });
        await loadDirectory(currentPath);
        if (res?.status === 'error') {
          reportError('Einfügen fehlgeschlagen', res.error || 'Einfügen fehlgeschlagen');
        } else if (res?.status === 'cancelled') {
          showToast('Übertragung abgebrochen');
        } else if (sysClip.mode === 'move') {
          setClipboard(null);
          showToast(`${sysClip.paths.length} Element(e) verschoben`);
        } else {
          showToast(`${sysClip.paths.length} Element(e) eingefügt`);
        }
        return;
      }

      if (!clipboard || clipboard.items.length === 0) {
        showToast('Keine Dateien in der Zwischenablage');
        return;
      }
    }

    if (!clipboard || clipboard.items.length === 0) return;

    const resolution = await resolveTransferConflicts(clipboard.items, currentPath);
    if (!resolution) return;
    const conflictOpts = {
      conflictPolicy: resolution.defaultPolicy,
      conflictDecisions: resolution.decisions,
    };

    if (clipboard.mode === 'copy') {
      const res = await fileSystemService.copy(clipboard.items, currentPath, undefined, conflictOpts);
      await loadDirectory(currentPath);
      if (res?.status === 'error') {
        reportError('Kopieren fehlgeschlagen', res.error || 'Kopieren fehlgeschlagen');
      } else if (res?.status === 'cancelled') {
        showToast('Übertragung abgebrochen');
      } else {
        showToast('Eingefügt');
      }
    } else {
      const res = await fileSystemService.move(clipboard.items, currentPath, undefined, conflictOpts);
      await loadDirectory(currentPath);
      if (res?.status === 'error') {
        reportError('Verschieben fehlgeschlagen', res.error || 'Verschieben fehlgeschlagen');
      } else if (res?.status === 'cancelled') {
        showToast('Übertragung abgebrochen');
      } else {
        setClipboard(null);
        showToast('Verschoben');
      }
    }
  }, [archiveContext.isArchive, archiveContext.writable, clipboard, currentPath, loadDirectory, resolveTransferConflicts, showToast, reportError]);

  const handleOpenTerminal = useCallback(
    async (mode: TerminalLaunchMode) => {
      if (isElectronEnv()) {
        await fileSystemService.openTerminal(currentPath, mode);
      } else {
        setTerminalSession({ mode, cwd: currentPath });
      }
    },
    [currentPath]
  );

  const handleTogglePin = useCallback(
    (entry: FileEntry) => {
      pinsHydratedRef.current = true;
      try {
        localStorage.setItem(pinsEditedKey, '1');
      } catch {}
      const exists = pinnedItems.some(
        (p) => p.path.toLowerCase() === entry.path.toLowerCase()
      );
      if (exists) {
        setPinnedItems((prev) =>
          prev.filter((p) => p.path.toLowerCase() !== entry.path.toLowerCase())
        );
        showToast(`„${entry.name}“ vom Schnellzugriff gelöst`);
      } else {
        setPinnedItems((prev) => [
          ...prev,
          {
            id: `pin-${Date.now()}`,
            label: entry.name,
            path: entry.path,
            iconKey: 'folder',
            isPinned: true,
          },
        ]);
        showToast(`„${entry.name}“ an Schnellzugriff angeheftet`);
      }
    },
    [pinnedItems, showToast]
  );

  const handleCopyPath = useCallback(
    async (path: string) => {
      try {
        await navigator.clipboard.writeText(path);
        showToast('Pfad in Zwischenablage kopiert');
      } catch {
        showToast(path);
      }
    },
    [showToast]
  );

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setGlobalSearchOpen(true);
        return;
      }
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      if (e.key === 'F2' && selectedEntries.length === 1) {
        e.preventDefault();
        setRenamingId(selectedEntries[0].id);
      } else if (e.key === 'Delete' && selectedEntries.length > 0) {
        e.preventDefault();
        handleDeleteSelected();
      } else if (e.key === 'Enter' && selectedEntries.length === 1) {
        e.preventDefault();
        handleOpenEntry(selectedEntries[0]);
      } else if (e.key === 'F5') {
        e.preventDefault();
        loadDirectory(currentPath);
      } else if (e.altKey && e.key === 'ArrowLeft') {
        e.preventDefault();
        goBack();
      } else if (e.altKey && e.key === 'ArrowRight') {
        e.preventDefault();
        goForward();
      } else if (e.altKey && e.key === 'ArrowUp') {
        e.preventDefault();
        goUp();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        setSelectedIds(visibleEntries.map((v) => v.id));
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
        e.preventDefault();
        handleCopy();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'x') {
        e.preventDefault();
        handleCut();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') {
        e.preventDefault();
        handlePaste();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 't') {
        e.preventDefault();
        handleNewTab();
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        handleCreateNew('folder');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    selectedEntries,
    visibleEntries,
    currentPath,
    handleDeleteSelected,
    handleOpenEntry,
    loadDirectory,
    goBack,
    goForward,
    goUp,
    handleCopy,
    handleCut,
    handlePaste,
    handleNewTab,
    handleCreateNew,
  ]);

  const handleImportFiles = async () => {
    if (archiveContext.isArchive && !archiveContext.writable) {
      showToast('In dieses schreibgeschützte Archiv kann nicht importiert werden.');
      return;
    }
    if (isElectronEnv()) {
      const picked = await window.quickFilesDesktop!.fs.showOpenDialog();
      if (picked.length > 0) {
        const resolution = await resolveTransferConflicts(picked, currentPath);
        if (!resolution) return;
        const imported = await window.quickFilesDesktop!.fs.importExternalPaths(
          picked,
          currentPath,
          'copy',
          {
            conflictPolicy: resolution.defaultPolicy,
            conflictDecisions: resolution.decisions,
          }
        );
        await loadDirectory(currentPath);
        if (imported.length > 0) {
          showToast(`${picked.length} Element(e) importiert`);
        }
      }
      return;
    }
    fileImportRef.current?.click();
  };

  const handleBrowserFilesPicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    for (const file of files) {
      if (file.type.startsWith('image/')) {
        const dataUrl = await new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.readAsDataURL(file);
        });
        vfs.createFile(currentPath, file.name, '', {
          size: file.size,
          thumbnailUrl: dataUrl,
        });
      } else {
        const text = await file.text();
        vfs.createFile(currentPath, file.name, text, { size: file.size });
      }
    }
    e.target.value = '';
    if (files.length > 0) {
      await loadDirectory(currentPath);
      showToast(`${files.length} Datei(en) in ${getBaseName(currentPath)} geladen`);
    }
  };

  const handleDropExternalFiles = useCallback(
    async (
      files: File[],
      uriList: string,
      destDirPath: string,
      mode: 'copy' | 'move' = 'copy'
    ) => {
      if (isElectronEnv()) {
        const realPaths: string[] = [];
        const blobFiles: File[] = [];
        const seenPaths = new Set<string>();

        for (const f of files) {
          let resolved = '';
          try {
            resolved = window.quickFilesDesktop!.fs.getPathForFile(f);
          } catch {}
          if (resolved) {
            const norm = resolved.toLowerCase();
            if (!seenPaths.has(norm)) {
              seenPaths.add(norm);
              realPaths.push(resolved);
            }
          } else if (f.name) {
            blobFiles.push(f);
          }
        }

        if (realPaths.length === 0 && uriList.trim()) {
          const lines = uriList.split(/\r?\n/).map((l) => l.trim());
          for (const line of lines) {
            if (!line || line.startsWith('#')) continue;
            if (line.toLowerCase().startsWith('file:///')) {
              let p = decodeURIComponent(line.slice(8));
              if (/^[A-Za-z]:\//.test(p)) {
                p = p.replace(/\//g, '\\');
              } else {
                p = '/' + p;
              }
              if (!seenPaths.has(p.toLowerCase())) {
                seenPaths.add(p.toLowerCase());
                realPaths.push(p);
              }
            }
          }
        }

        if (realPaths.length === 0 && blobFiles.length === 0) {
          showToast(
            'Keine lesbaren Dateien empfangen (bei WinRAR ggf. Admin-Rechte angleichen oder direkt entpacken)'
          );
          return;
        }

        const destArcCtx = await fileSystemService.isInsideArchive(destDirPath).catch(
          (): ArchiveContextInfo => ({ isArchive: false })
        );
        if (destArcCtx.isArchive && !destArcCtx.writable) {
          showToast('Dieses Archivformat ist schreibgeschützt.');
          return;
        }

        let importedCount = 0;
        if (realPaths.length > 0) {
          const resolution = await resolveTransferConflicts(realPaths, destDirPath);
          if (!resolution) return;
          const imported = await window.quickFilesDesktop!.fs.importExternalPaths(
            realPaths,
            destDirPath,
            mode,
            {
              conflictPolicy: resolution.defaultPolicy,
              conflictDecisions: resolution.decisions,
            }
          );
          importedCount += imported.length;
        }
        for (const bf of blobFiles) {
          const buf = await bf.arrayBuffer();
          const saved = await window.quickFilesDesktop!.fs.writeFileBytes(
            destDirPath,
            bf.name,
            new Uint8Array(buf)
          );
          if (saved) importedCount++;
        }

        if (importedCount > 0) {
          await loadDirectory(currentPath);
          const verb = mode === 'move' ? 'verschoben' : 'kopiert';
          showToast(
            `${importedCount} Element(e) nach „${getBaseName(destDirPath) || destDirPath}“ ${verb}`
          );
        }
        return;
      }

      // Web VFS fallback for dragged desktop files
      let added = 0;
      for (const file of files) {
        if (file.type.startsWith('image/')) {
          const dataUrl = await new Promise<string>((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.readAsDataURL(file);
          });
          vfs.createFile(destDirPath, file.name, '', {
            size: file.size,
            thumbnailUrl: dataUrl,
          });
          added++;
        } else {
          const text = await file.text();
          vfs.createFile(destDirPath, file.name, text, { size: file.size });
          added++;
        }
      }
      if (added > 0) {
        await loadDirectory(currentPath);
        showToast(
          `${added} Datei(en) in „${getBaseName(destDirPath) || destDirPath}“ abgelegt`
        );
      }
    },
    [currentPath, loadDirectory, resolveTransferConflicts, showToast]
  );

  const handleMoveOrCopyIdsToDir = useCallback(
    async (
      sourceIds: string[],
      destDirPath: string,
      destLabel: string,
      mode: 'move' | 'copy'
    ) => {
      const idSet = new Set(sourceIds);
      const items = entries.filter((e) => idSet.has(e.id));
      if (items.length === 0) return;

      const destArcCtx = await fileSystemService.isInsideArchive(destDirPath).catch(
        (): ArchiveContextInfo => ({ isArchive: false })
      );
      if (destArcCtx.isArchive && !destArcCtx.writable) {
        showToast('Dieses Archivformat ist schreibgeschützt.');
        return;
      }

      if (items.some((e) => e.isArchiveEntry) && isElectronEnv()) {
        const arcPath = items[0].archivePath;
        const innerList = items.map((i) => i.archiveInnerPath).filter((p): p is string => Boolean(p));
        if (!arcPath || innerList.length === 0) return;
        const extracted = await window.quickFilesDesktop!.fs.extractArchiveEntries(arcPath, innerList, '');
        const stageDirs: string[] = [];
        for (const p of extracted) {
          const m = p.match(/^(.*?QuickFiles-ArcStage-[^\\/]+)/i);
          if (m && !stageDirs.includes(m[1])) stageDirs.push(m[1]);
        }
        const resolution = await resolveTransferConflicts(extracted, destDirPath);
        if (!resolution) {
          for (const td of stageDirs) {
            window.quickFilesDesktop!.fs.cleanupTempDir(td).catch(() => {});
          }
          return;
        }
        const res = await window.quickFilesDesktop!.fs.startTransfer({
          id: `arc-drop-${Date.now()}`,
          sources: extracted,
          destDir: destDirPath,
          mode: 'import',
          conflictPolicy: resolution.defaultPolicy,
          conflictDecisions: resolution.decisions,
          cleanupTempDirs: stageDirs,
        });
        if (res?.status === 'done' && mode === 'move' && archiveContext.writable) {
          try {
            await fileSystemService.delete(items);
          } catch {}
        }
        await loadDirectory(currentPath);
        if (res?.status === 'error') {
          reportError('Übertragung fehlgeschlagen', res.error || 'Übertragung fehlgeschlagen');
        } else if (res?.status !== 'cancelled') {
          showToast(
            `${extracted.length} Element(e) nach „${destLabel}“ ${mode === 'move' && archiveContext.writable ? 'verschoben' : 'kopiert'}`
          );
        }
        return;
      }

      const resolution = await resolveTransferConflicts(items, destDirPath);
      if (!resolution) return;
      const conflictOpts = {
        conflictPolicy: resolution.defaultPolicy,
        conflictDecisions: resolution.decisions,
      };

      if (mode === 'copy') {
        const res = await fileSystemService.copy(items, destDirPath, undefined, conflictOpts);
        await loadDirectory(currentPath);
        if (res?.status === 'error') {
          reportError('Kopieren fehlgeschlagen', res.error || 'Kopieren fehlgeschlagen');
        } else if (res?.status !== 'cancelled') {
          showToast(`${items.length} Element(e) nach „${destLabel}“ kopiert`);
        }
      } else {
        const res = await fileSystemService.move(items, destDirPath, undefined, conflictOpts);
        await loadDirectory(currentPath);
        if (res?.status === 'error') {
          reportError('Verschieben fehlgeschlagen', res.error || 'Verschieben fehlgeschlagen');
        } else if (res?.status !== 'cancelled') {
          showToast(`${items.length} Element(e) nach „${destLabel}“ verschoben`);
        }
      }
    },
    [entries, currentPath, archiveContext.writable, loadDirectory, resolveTransferConflicts, showToast, reportError]
  );

  const singleSelected = selectedEntries.length === 1 ? selectedEntries[0] : null;
  const isSinglePinned = singleSelected
    ? pinnedItems.some((p) => p.path.toLowerCase() === singleSelected.path.toLowerCase())
    : false;

  const menuPinnedCheck =
    contextMenu?.target.kind === 'entry'
      ? pinnedItems.some(
          (p) =>
            p.path.toLowerCase() ===
            (contextMenu.target as { kind: 'entry'; entry: FileEntry }).entry.path.toLowerCase()
        )
      : false;

  const runtimeLabel = useMemo(() => {
    if (typeof window !== 'undefined' && window.quickFilesDesktop?.runtimeName === 'tauri') {
      return 'Tauri Desktop (Rust)';
    }
    if (isElectronEnv()) return 'Electron Desktop';
    return 'Web-Vorschau (VFS)';
  }, []);

  return (
    <div
      className="relative flex flex-col w-screen h-screen overflow-hidden"
      style={{
        background: 'var(--qf-bg-shell)',
        color: 'var(--qf-text-primary)',
        borderRadius: isMaximized ? 0 : 'var(--qf-radius-window)',
      }}
    >
      {/* Ambient Background Gradient (smooth radial falloff without heavy full-viewport CSS filter blur) */}
      {settings.enableBgBlur && (
        <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden">
          <div
            className="absolute inset-0 opacity-45 dark:opacity-55 transition-opacity duration-300"
            style={{
              background: 'var(--qf-blur-gradient)',
            }}
          />
          <div
            className="absolute inset-0 opacity-75 dark:opacity-80 transition-opacity duration-300"
            style={{
              background: `radial-gradient(circle at 18% 18%, var(--qf-blur-start), transparent 64%), radial-gradient(circle at 82% 80%, var(--qf-blur-end), transparent 66%)`,
            }}
          />
        </div>
      )}

      {/* Hidden file picker for Web Import */}
      <input
        ref={fileImportRef}
        type="file"
        multiple
        className="hidden"
        onChange={handleBrowserFilesPicked}
      />

      <div className="relative z-10 flex flex-col flex-1 min-h-0">
        {/* 1. Frameless Discord-Style TitleBar */}
        <TitleBar
          sidebarOpen={sidebarOpen}
          detailsOpen={detailsOpen}
          isMaximized={isMaximized}
          settings={settings}
          onToggleSidebar={() => setSidebarOpen((v) => !v)}
          onToggleDetails={() => setDetailsOpen((v) => !v)}
          onOpenGlobalSearch={() => setGlobalSearchOpen(true)}
          onMinimize={() => window.quickFilesDesktop?.window.minimize()}
          onMaximizeToggle={async () => {
            if (isElectronEnv()) {
              const next = await window.quickFilesDesktop!.window.maximizeToggle();
              setIsMaximized(next);
            } else {
              setIsMaximized((v) => !v);
            }
          }}
          onClose={() => {
            if (isElectronEnv()) {
              window.quickFilesDesktop!.window.close();
            } else {
              showToast('Desktop-Fenster schließen (nur in Desktop-App aktiv)');
            }
          }}
        />

        {/* 2. Navigation, Path Bar & Search */}
        <NavToolbar
          currentPath={currentPath}
          canBack={activeTab.historyIndex > 0}
          canForward={activeTab.historyIndex < activeTab.history.length - 1}
          canUp={Boolean(getParentPath(currentPath))}
          searchQuery={searchQuery}
          hasActiveSearchFilters={hasActiveSearchFilters}
          isSearchingSubfolders={isSearchingSubfolders}
          selectedCount={selectedEntries.length}
          hasClipboard={Boolean(clipboard && clipboard.items.length > 0) || isElectronEnv()}
          compact={settings.compactMode}
          onBack={goBack}
          onForward={goForward}
          onUp={goUp}
          onReload={() => {
            loadDirectory(currentPath);
            showToast('Aktualisiert');
          }}
          onNavigate={navigateTo}
          onSearchChange={setSearchQuery}
          onOpenSearchSettings={() => setDetailsOpen(true)}
          onNewFolder={() => handleCreateNew('folder')}
          onCopy={() => handleCopy()}
          onCut={() => handleCut()}
          onPaste={handlePaste}
          onDelete={handleDeleteSelected}
        />

        {/* 3. Main 3-Column Workspace */}
        <div className="flex flex-1 min-h-0 overflow-hidden">
          <Sidebar
            open={sidebarOpen}
            tabs={tabs}
            activeTabId={activeTabId}
            currentPath={currentPath}
            pinnedItems={pinnedItems}
            drives={drives}
            viewMode={viewMode}
            sortField={sortField}
            sortDirection={sortDirection}
            groupBy={groupBy}
            showHidden={showHidden}
            compact={settings.compactMode}
            onSelectTab={(id) => setActiveTabId(id)}
            onNewTab={handleNewTab}
            onCloseTab={handleCloseTab}
            onRenameTab={(id, title) =>
              setTabs((prev) =>
                prev.map((t) =>
                  t.id === id ? { ...t, customTitle: title.trim() || undefined } : t
                )
              )
            }
            onNavigate={navigateTo}
            onSetViewMode={setViewMode}
            onSetSort={handleSetSort}
            onSetGroupBy={handleSetGroupBy}
            onToggleHidden={() => setShowHidden((v) => !v)}
            onOpenStudio={() => setStudioOpen((v) => !v)}
            onCreateFolder={() => handleCreateNew('folder')}
            onOpenTerminal={handleOpenTerminal}
            onImportFiles={handleImportFiles}
            onUnpinItem={(path) => {
              pinsHydratedRef.current = true;
              try {
                localStorage.setItem(pinsEditedKey, '1');
              } catch {}
              setPinnedItems((prev) =>
                prev.filter((p) => p.path.toLowerCase() !== path.toLowerCase())
              );
            }}
            onContextMenuLocation={(x, y, target) =>
              setContextMenu({
                x,
                y,
                target: {
                  kind: 'location',
                  path: target.path,
                  label: target.label,
                  locationType: target.locationType,
                  isPinned: target.isPinned,
                },
              })
            }
            onSyncQuickAccess={
              isElectronEnv()
                ? async () => {
                    try {
                      localStorage.removeItem(pinsEditedKey);
                    } catch {}
                    await syncWindowsQuickAccess();
                    showToast('Schnellzugriff aus Windows Explorer übernommen');
                  }
                : undefined
            }
            onDropToDir={async (targetDirPath, targetLabel, files, uriList, qfIdsRaw, isCopy) => {
              if (qfIdsRaw) {
                try {
                  const ids = JSON.parse(qfIdsRaw) as string[];
                  if (Array.isArray(ids) && ids.length > 0) {
                    await handleMoveOrCopyIdsToDir(
                      ids,
                      targetDirPath,
                      targetLabel,
                      isCopy ? 'copy' : 'move'
                    );
                  }
                } catch {}
                return;
              }
              if (isElectronEnv()) {
                const paths = files
                  .map((f) => window.quickFilesDesktop!.fs.getPathForFile(f))
                  .filter(Boolean);
                const curNorm = currentPath.replace(/[\\/]+$/, '').toLowerCase();
                const allFromCurrentDir =
                  paths.length > 0 &&
                  paths.every((p) => (getParentPath(p) || '').replace(/[\\/]+$/, '').toLowerCase() === curNorm);
                await handleDropExternalFiles(
                  files,
                  uriList,
                  targetDirPath,
                  allFromCurrentDir && !isCopy ? 'move' : 'copy'
                );
              } else if (files.length > 0) {
                await handleDropExternalFiles(files, uriList, targetDirPath, 'copy');
              }
            }}
          />

          <div className="flex flex-col flex-1 min-w-0 min-h-0">
            {archiveContext.isArchive && archiveContext.archivePath && (
              <div
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 text-xs shrink-0"
                style={{
                  background: 'var(--qf-bg-toolbar)',
                  borderBottom: '1px solid var(--qf-border)',
                }}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Archive className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span className="font-semibold truncate">
                    Archiv: {getBaseName(archiveContext.archivePath)}
                  </span>
                  {archiveContext.innerPath && (
                    <span
                      className="text-[11px] truncate"
                      style={{ color: 'var(--qf-text-muted)' }}
                    >
                      /{archiveContext.innerPath}
                    </span>
                  )}
                  <span
                    className={`hidden sm:inline px-1.5 py-0.5 rounded text-[10px] ${
                      archiveContext.writable ? 'text-emerald-400' : ''
                    }`}
                    style={{
                      background: archiveContext.writable
                        ? 'rgba(16, 185, 129, 0.14)'
                        : 'var(--qf-bg-hover)',
                      color: archiveContext.writable ? undefined : 'var(--qf-text-muted)',
                    }}
                  >
                    {archiveContext.writable ? 'Bearbeitbar' : 'Schreibgeschützt'}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    onClick={async () => {
                      const arcPath = archiveContext.archivePath!;
                      const arcEntry: FileEntry = {
                        id: arcPath,
                        name: getBaseName(arcPath),
                        path: arcPath,
                        parentPath: getParentPath(arcPath) || '',
                        isDirectory: false,
                        extension: '',
                        size: 0,
                        createdAt: Date.now(),
                        modifiedAt: Date.now(),
                      };
                      try {
                        const out = await fileSystemService.extractArchive(arcEntry, 'here');
                        showToast(`Entpackt nach ${getBaseName(out)}`);
                      } catch (err) {
                        reportError('Entpacken fehlgeschlagen', String(err));
                      }
                    }}
                    className="flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium hover:bg-black/10 dark:hover:bg-white/10"
                    style={{ border: '1px solid var(--qf-border)' }}
                    title="Archiv in übergeordneten Ordner entpacken"
                  >
                    <PackageOpen className="w-3.5 h-3.5" style={{ color: 'var(--qf-accent-primary)' }} />
                    <span>Hier entpacken</span>
                  </button>
                  <button
                    onClick={async () => {
                      const arcPath = archiveContext.archivePath!;
                      const arcEntry: FileEntry = {
                        id: arcPath,
                        name: getBaseName(arcPath),
                        path: arcPath,
                        parentPath: getParentPath(arcPath) || '',
                        isDirectory: false,
                        extension: '',
                        size: 0,
                        createdAt: Date.now(),
                        modifiedAt: Date.now(),
                      };
                      try {
                        const out = await fileSystemService.extractArchive(arcEntry, 'folder');
                        navigateTo(out);
                        showToast(`Entpackt nach ${getBaseName(out)}`);
                      } catch (err) {
                        reportError('Entpacken fehlgeschlagen', String(err));
                      }
                    }}
                    className="flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium hover:bg-black/10 dark:hover:bg-white/10"
                    style={{ border: '1px solid var(--qf-border)' }}
                    title="Archiv in eigenen Unterordner entpacken und öffnen"
                  >
                    <FolderOutput className="w-3.5 h-3.5" />
                    <span>In Ordner entpacken</span>
                  </button>
                  {isElectronEnv() && (
                    <button
                      onClick={() =>
                        window.quickFilesDesktop!.fs.openPath(archiveContext.archivePath!)
                      }
                      className="hidden md:flex items-center gap-1 px-2 py-1 rounded-md text-[11px] hover:bg-black/10 dark:hover:bg-white/10"
                      title="Archiv mit Standardprogramm (z. B. WinRAR / 7-Zip) öffnen"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Extern öffnen</span>
                    </button>
                  )}
                  <button
                    onClick={() => {
                      const parent = getParentPath(archiveContext.archivePath!);
                      if (parent) navigateTo(parent);
                    }}
                    className="p-1 rounded-md hover:bg-black/10 dark:hover:bg-white/10"
                    title="Archiv schließen"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            <FileViewport
              entries={visibleEntries}
              currentPath={currentPath}
              viewMode={viewMode}
              groupBy={groupBy}
              selectedIds={selectedIds}
              renamingId={renamingId}
              clipboard={clipboard}
              compact={settings.compactMode}
              showImageThumbnails={settings.showImageThumbnails}
              searchQuery={searchQuery}
              onSelectIds={setSelectedIds}
              onOpenEntry={handleOpenEntry}
              onCommitRename={async (entry, newName) => {
                setRenamingId(null);
                const hadDeferred = pendingRefreshAfterRenameRef.current;
                pendingRefreshAfterRenameRef.current = false;
                if ((entry.isArchiveEntry || archiveContext.isArchive) && !archiveContext.writable) {
                  showToast('Dieses Archivformat ist schreibgeschützt.');
                  if (hadDeferred) loadDirectory(currentPath, { silent: true });
                  return;
                }
                if (newName.trim() && newName.trim() !== entry.name) {
                  try {
                    await fileSystemService.rename(entry, newName.trim());
                    await loadDirectory(currentPath);
                  } catch (err) {
                    reportError('Umbenennen fehlgeschlagen', String(err));
                  }
                } else if (hadDeferred) {
                  loadDirectory(currentPath, { silent: true });
                }
              }}
              onCancelRename={() => {
                setRenamingId(null);
                if (pendingRefreshAfterRenameRef.current) {
                  pendingRefreshAfterRenameRef.current = false;
                  loadDirectory(currentPathRef.current, { silent: true });
                }
              }}
              onContextMenuEmpty={(x, y) => {
                if (isElectronEnv() && shellNewItems.length === 0) {
                  window.quickFilesDesktop!.fs.getShellNewItems().then(setShellNewItems).catch(() => {});
                }
                setContextMenu({ x, y, target: { kind: 'empty', path: currentPath } });
              }}
              onContextMenuEntry={(x, y, entry) =>
                setContextMenu({ x, y, target: { kind: 'entry', entry } })
              }
              onMoveEntriesToFolder={(sourceIds, destDirPath, destLabel) =>
                handleMoveOrCopyIdsToDir(sourceIds, destDirPath, destLabel, 'move')
              }
              onCopyEntriesToFolder={(sourceIds, destDirPath, destLabel) =>
                handleMoveOrCopyIdsToDir(sourceIds, destDirPath, destLabel, 'copy')
              }
              onDropExternalFiles={(files, uriList, destDirPath) =>
                handleDropExternalFiles(files, uriList, destDirPath, 'copy')
              }
              onClearSearch={() => {
                setSearchQuery('');
                setSearchFilters(DEFAULT_SEARCH_FILTERS);
              }}
              onCreateFolder={() => handleCreateNew('folder')}
            />

            <TerminalDrawer
              session={terminalSession}
              onClose={() => setTerminalSession(null)}
              onRefreshDir={() => loadDirectory(currentPath)}
            />
          </div>

          <DetailsPane
            open={detailsOpen}
            currentPath={currentPath}
            entriesInFolder={visibleEntries}
            selectedEntries={selectedEntries}
            isPinned={isSinglePinned}
            searchQuery={searchQuery}
            searchFilters={searchFilters}
            hasActiveSearchFilters={hasActiveSearchFilters}
            isSearchingSubfolders={isSearchingSubfolders}
            onUpdateSearchFilters={(patch) =>
              setSearchFilters((prev) => ({ ...prev, ...patch }))
            }
            onResetSearchFilters={() => setSearchFilters(DEFAULT_SEARCH_FILTERS)}
            onOpenGlobalSearch={() => setGlobalSearchOpen(true)}
            onClose={() => setDetailsOpen(false)}
            onOpenEntry={handleOpenEntry}
            onOpenInNewTab={handleOpenInNewTab}
            onExtractArchive={async (entry, mode) => {
              try {
                const out = await fileSystemService.extractArchive(entry, mode);
                await loadDirectory(currentPath);
                showToast(`Extrahiert nach ${getBaseName(out)}`);
              } catch (err) {
                reportError('Entpacken fehlgeschlagen', String(err));
              }
            }}
            onCopyPath={handleCopyPath}
            onTogglePin={handleTogglePin}
            onShowProperties={setPropertiesEntry}
            onContextMenuEntry={(x, y, entry) =>
              setContextMenu({ x, y, target: { kind: 'entry', entry } })
            }
          />
        </div>

        {/* 4. Optional Bottom Status Bar */}
        <StatusBar
          visible={settings.showStatusBar}
          entries={visibleEntries}
          selectedEntries={selectedEntries}
          viewMode={viewMode}
          isNative={isElectronEnv()}
          runtimeLabel={runtimeLabel}
          errors={statusErrors}
          onDismissError={(id) =>
            setStatusErrors((prev) => prev.filter((e) => e.id !== id))
          }
          onClearErrors={() => setStatusErrors([])}
          onSetViewMode={setViewMode}
        />
      </div>

      {/* 2-Column Appearance Studio Popover */}
      <AppearanceStudio
        open={studioOpen}
        onClose={() => setStudioOpen(false)}
        settings={settings}
        onUpdate={updateSettings}
        onSelectColorBlurMode={setColorBlurMode}
        onToggleBgBlur={toggleBgBlur}
        onToggleAccentColors={toggleAccentColors}
        onReset={resetAppearance}
      />

      {/* Right-Click Context Menu */}
      <ContextMenu
        menu={contextMenu}
        viewMode={viewMode}
        sortField={sortField}
        sortDirection={sortDirection}
        groupBy={groupBy}
        hasClipboard={Boolean(clipboard && clipboard.items.length > 0) || isElectronEnv()}
        isPinned={menuPinnedCheck}
        isInArchive={archiveContext.isArchive}
        archiveWritable={Boolean(archiveContext.writable)}
        shellNewItems={shellNewItems}
        onClose={() => setContextMenu(null)}
        onSetViewMode={setViewMode}
        onSetSort={handleSetSort}
        onSetGroupBy={handleSetGroupBy}
        onCreateNew={handleCreateNew}
        onCreateShellNew={async (item) => {
          if (!isElectronEnv()) return;
          const createdPath = await window.quickFilesDesktop!.fs.createFromShellNew(currentPath, item);
          await loadDirectory(currentPath);
          setSelectedIds([createdPath]);
          setRenamingId(createdPath);
        }}
        onPaste={handlePaste}
        onReload={() => loadDirectory(currentPath)}
        onOpenTerminal={handleOpenTerminal}
        onFolderProperties={() =>
          setPropertiesEntry({
            id: currentPath,
            name: getBaseName(currentPath) || currentPath,
            path: currentPath,
            parentPath: getParentPath(currentPath) || '',
            isDirectory: true,
            extension: '',
            size: visibleEntries.reduce((a, b) => a + b.size, 0),
            createdAt: Date.now() - 86400 * 1000 * 7,
            modifiedAt: Date.now(),
            permissions: 'Administrator (Vollzugriff)',
          })
        }
        onOpenEntry={handleOpenEntry}
        onOpenInNewTab={handleOpenInNewTab}
        onOpenLocation={navigateTo}
        onUnpinPath={(path) => {
          pinsHydratedRef.current = true;
          try {
            localStorage.setItem(pinsEditedKey, '1');
          } catch {}
          setPinnedItems((prev) =>
            prev.filter((p) => p.path.toLowerCase() !== path.toLowerCase())
          );
        }}
        onOpenWith={setOpenWithEntry}
        onExtractArchive={async (entry, mode) => {
          try {
            const out = await fileSystemService.extractArchive(entry, mode);
            await loadDirectory(currentPath);
            showToast(`Extrahiert nach ${getBaseName(out)}`);
          } catch (err) {
            reportError('Entpacken fehlgeschlagen', String(err));
          }
        }}
        onStartRename={(entry) => setRenamingId(entry.id)}
        onCopyEntry={(entry) =>
          handleCopy(selectedIds.includes(entry.id) ? selectedEntries : [entry])
        }
        onCutEntry={(entry) =>
          handleCut(selectedIds.includes(entry.id) ? selectedEntries : [entry])
        }
        onDeleteEntry={async (entry) => {
          const targets = selectedIds.includes(entry.id) ? selectedEntries : [entry];
          if ((archiveContext.isArchive || targets.some((t) => t.isArchiveEntry)) && !archiveContext.writable) {
            showToast('Dieses Archivformat ist schreibgeschützt.');
            return;
          }
          try {
            await fileSystemService.delete(targets);
            setSelectedIds([]);
            await loadDirectory(currentPath);
            showToast(`${targets.length} Element(e) gelöscht`);
          } catch (err) {
            reportError('Löschen fehlgeschlagen', String(err));
          }
        }}
        onCompressEntry={(entry, format) => {
          const targets = selectedIds.includes(entry.id) ? selectedEntries : [entry];
          setCompressModalState({ targets, initialFormat: format });
        }}
        onTogglePin={handleTogglePin}
        onCopyPath={handleCopyPath}
        onEntryProperties={setPropertiesEntry}
      />

      {/* Modals */}
      <PropertiesModal entry={propertiesEntry} onClose={() => setPropertiesEntry(null)} />
      <CompressModal
        targets={compressModalState?.targets ?? []}
        initialFormat={compressModalState?.initialFormat ?? 'zip'}
        currentPath={currentPath}
        onClose={() => setCompressModalState(null)}
        onConfirm={async (options) => {
          if (!compressModalState) return;
          try {
            await fileSystemService.compressWithOptions(
              compressModalState.targets,
              currentPath,
              options
            );
            await loadDirectory(currentPath);
            showToast(`Verpackt als ${options.archiveName}`);
          } catch (err) {
            reportError('Archivierung fehlgeschlagen', String(err));
          }
        }}
      />
      <FileViewerModal
        entry={viewerState?.entry ?? null}
        initialText={viewerState?.text ?? ''}
        readOnly={Boolean(viewerState?.entry.isArchiveEntry && !archiveContext.writable)}
        onClose={() => setViewerState(null)}
        onSaveText={async (entry, content) => {
          if (entry.isArchiveEntry && !archiveContext.writable) {
            showToast('Dieses Archivformat ist schreibgeschützt.');
            return;
          }
          try {
            await fileSystemService.writeFileText(entry, content);
            await loadDirectory(currentPath);
            showToast(`„${entry.name}“ gespeichert`);
          } catch (err) {
            reportError('Speichern fehlgeschlagen', String(err));
          }
        }}
      />
      <ConflictModal
        conflicts={conflictPrompt?.conflicts ?? []}
        destLabel={conflictPrompt?.destLabel ?? ''}
        onResolve={(res) => {
          conflictResolverRef.current?.(res);
          conflictResolverRef.current = null;
          setConflictPrompt(null);
        }}
        onCancel={() => {
          conflictResolverRef.current?.(null);
          conflictResolverRef.current = null;
          setConflictPrompt(null);
          showToast('Übertragung abgebrochen');
        }}
      />
      <OpenWithModal
        entry={openWithEntry}
        onClose={() => setOpenWithEntry(null)}
        onPickHandler={async (handler, entry) => {
          if (handler === 'terminal') {
            handleOpenTerminal('terminal');
          } else if (handler === 'native' && isElectronEnv()) {
            await fileSystemService.openEntryNative(entry);
          } else {
            const text = await fileSystemService.readFileText(entry);
            setViewerState({ entry, text });
          }
        }}
      />

      <GlobalSearchModal
        open={globalSearchOpen}
        initialQuery={searchQuery}
        initialExtension={searchFilters.extension}
        currentPath={currentPath}
        drives={drives}
        onClose={() => setGlobalSearchOpen(false)}
        onNavigateToResult={(entry) => {
          if (entry.isDirectory) {
            navigateTo(entry.path);
          } else {
            const parent = entry.parentPath || getParentPath(entry.path);
            if (parent) {
              pendingSelectPathRef.current = entry.path;
              navigateTo(parent);
            }
          }
          setGlobalSearchOpen(false);
        }}
        onOpenParentInNewTab={(parentPath, label) => {
          handleOpenInNewTab(parentPath, label);
          setGlobalSearchOpen(false);
        }}
        onReportSearchTask={(task) => {
          if (!task) return;
          setTransfers((prev) => {
            const idx = prev.findIndex((t) => t.id === task.id);
            if (idx >= 0) {
              const next = [...prev];
              next[idx] = task;
              return next;
            }
            return [task, ...prev].slice(0, 12);
          });
          if (task.status === 'done' || task.status === 'cancelled' || task.status === 'error') {
            window.setTimeout(() => {
              setTransfers((prev) => prev.filter((t) => t.id !== task.id));
            }, 5000);
          }
        }}
        onReportError={reportError}
      />

      {/* Floating Transfer Progress Overlay (bottom-right) */}
      <TransferProgressOverlay
        transfers={transfers}
        onCancelTransfer={(id) => {
          if (id.startsWith('gs-') || id.startsWith('gsearch-') || id.startsWith('subsearch-')) {
            window.quickFilesDesktop?.fs.cancelGlobalSearch?.(id).catch(() => {});
          } else {
            window.quickFilesDesktop?.fs.cancelTransfer(id).catch(() => {});
          }
        }}
        onDismissTransfer={(id) => {
          setTransfers((prev) => prev.filter((t) => t.id !== id));
        }}
        onClearFinished={() => {
          setTransfers((prev) =>
            prev.filter((t) => t.status === 'scanning' || t.status === 'running')
          );
        }}
      />

      {/* Crisp Floating Toast */}
      {toast && (
        <div
          className="fixed bottom-10 left-1/2 -translate-x-1/2 z-50 px-3.5 py-1.5 rounded-lg text-xs font-medium shadow-lg pointer-events-none"
          style={{
            background: 'var(--qf-bg-elevated)',
            border: '1px solid var(--qf-border-strong)',
            color: 'var(--qf-text-primary)',
          }}
        >
          {toast}
        </div>
      )}
    </div>
  );
}

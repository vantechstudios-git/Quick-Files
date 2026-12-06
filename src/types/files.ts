export type ViewMode =
  | 'extra-large'
  | 'large'
  | 'medium'
  | 'list'
  | 'details'
  | 'tiles';

export type SortField = 'name' | 'modifiedAt' | 'type' | 'size';
export type SortDirection = 'asc' | 'desc';
export type GroupByMode = 'none' | 'date' | 'type' | 'name';

export interface FileEntry {
  id: string;
  name: string;
  path: string;
  parentPath: string;
  isDirectory: boolean;
  extension: string;
  size: number;
  createdAt: number;
  modifiedAt: number;
  isHidden?: boolean;
  permissions?: string;
  content?: string;
  thumbnailUrl?: string;
  iconUrl?: string;
  archiveEntries?: { name: string; size: number; content?: string }[];
  previewKind?: 'image' | 'code' | 'archive' | 'app';
  isArchiveEntry?: boolean;
  archivePath?: string;
  archiveInnerPath?: string;
}

export interface DriveInfo {
  id: string;
  name: string;
  letter: string;
  path: string;
  totalBytes: number;
  freeBytes: number;
  kind?: 'local' | 'cloud' | 'export';
}

export interface ExplorerTab {
  id: string;
  title: string;
  customTitle?: string;
  path: string;
  history: string[];
  historyIndex: number;
}

export interface PinnedItem {
  id: string;
  label: string;
  path: string;
  iconKey:
    | 'home'
    | 'desktop'
    | 'downloads'
    | 'documents'
    | 'pictures'
    | 'music'
    | 'folder'
    | 'cloud';
  isPinned: boolean;
}

export interface ClipboardState {
  mode: 'copy' | 'cut';
  items: FileEntry[];
}

export type ContextMenuTarget =
  | { kind: 'empty'; path: string }
  | { kind: 'entry'; entry: FileEntry }
  | {
      kind: 'location';
      path: string;
      label: string;
      locationType: 'pinned' | 'drive';
      isPinned?: boolean;
    };

export interface ContextMenuState {
  x: number;
  y: number;
  target: ContextMenuTarget;
}

export type ThemeMode = 'dark' | 'light';
export type ColorBlurMode = 'full' | 'accent-only' | 'blur-only' | 'none';
export type WindowSkin = 'default' | 'macos' | 'linux';
export type FontSizeScale = 'small' | 'normal' | 'large';

export interface AppearanceSettings {
  theme: ThemeMode;
  fillMode: 'solid' | 'gradient';
  solidColor: string;
  gradientStart: string;
  gradientEnd: string;
  gradientAngle: number;
  brightness: number; // 0.25 - 1.0
  colorBlurMode: ColorBlurMode;
  enableBgBlur: boolean;
  enableAccentColors: boolean;
  windowSkin: WindowSkin;
  fontSize: FontSizeScale;
  compactMode: boolean;
  showStatusBar: boolean;
  showTopAccentLine: boolean;
  showImageThumbnails: boolean;
}

export interface FolderSortConfig {
  sortField: SortField;
  sortDirection: SortDirection;
  groupBy: GroupByMode;
}

export type TerminalLaunchMode = 'cmd' | 'admin-cmd' | 'terminal';

export interface ShellNewItem {
  id: string;
  extension: string;
  label: string;
  kind: 'nullfile' | 'filename' | 'data' | 'command';
  templateFile?: string;
  dataBase64?: string;
}

export type ArchiveFormat = 'zip' | '7z' | 'tar.gz' | 'tar';
export type CompressionLevel = 'store' | 'fast' | 'normal' | 'maximum';

export interface CompressOptions {
  archiveName: string;
  format: ArchiveFormat;
  level: CompressionLevel;
  includeHidden: boolean;
  flattenPaths: boolean;
  deleteSourcesAfter: boolean;
  password?: string;
}

export interface FolderSizeInfo {
  totalBytes: number;
  fileCount: number;
  folderCount: number;
}

export interface TransferTask {
  id: string;
  mode: 'copy' | 'move' | 'import' | 'delete' | 'extract' | 'compress' | 'search';
  status: 'scanning' | 'running' | 'done' | 'error' | 'cancelled';
  destDir: string;
  destLabel: string;
  currentFile: string;
  transferredBytes: number;
  totalBytes: number;
  processedFiles: number;
  totalFiles: number;
  bytesPerSec: number;
  error?: string;
  startedAt: number;
}

export type ConflictResolutionAction = 'replace' | 'skip' | 'rename';

export interface ConflictItem {
  id: string;
  name: string;
  relativePath: string;
  srcPath: string;
  destPath: string;
  isDirectory: boolean;
  srcSize: number;
  srcMtime: number;
  destSize: number;
  destMtime: number;
}

export interface SystemClipboardData {
  kind: 'none' | 'files';
  paths: string[];
  mode: 'copy' | 'move';
  seq: number;
  stagedTempDir?: string;
}

export interface ArchiveContextInfo {
  isArchive: boolean;
  archivePath?: string;
  innerPath?: string;
  writable?: boolean;
}

export type SearchFileTypeFilter =
  | 'all'
  | 'folders'
  | 'files'
  | 'images'
  | 'documents'
  | 'code'
  | 'archives'
  | 'media';

export type SearchModifiedRange = 'any' | 'today' | '7d' | '30d' | 'year';

export type SearchSizeRange = 'any' | 'small' | 'medium' | 'large';

export interface SearchFilters {
  includeSubfolders: boolean;
  fileType: SearchFileTypeFilter;
  extension: string;
  modifiedRange: SearchModifiedRange;
  sizeRange: SearchSizeRange;
  includeHidden: boolean;
  caseSensitive: boolean;
}

export interface GlobalSearchOptions {
  id: string;
  query: string;
  roots: string[];
  extensions: string[];
  includeFiles: boolean;
  includeFolders: boolean;
  includeHidden: boolean;
  caseSensitive: boolean;
  minSizeBytes?: number;
  maxSizeBytes?: number;
  modifiedAfterMs?: number;
  maxResults?: number;
}

export interface GlobalSearchProgress {
  id: string;
  status: 'running' | 'done' | 'cancelled' | 'error';
  scannedDirs: number;
  scannedFiles: number;
  currentPath: string;
  results: FileEntry[];
  error?: string;
}

export interface StatusErrorItem {
  id: string;
  title: string;
  message: string;
  timestamp: number;
}


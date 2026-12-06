import type {
  ArchiveContextInfo,
  CompressOptions,
  ConflictItem,
  ConflictResolutionAction,
  DriveInfo,
  FileEntry,
  FolderSizeInfo,
  GlobalSearchOptions,
  GlobalSearchProgress,
  ShellNewItem,
  SystemClipboardData,
  TerminalLaunchMode,
  TransferTask,
} from './files';

export interface QuickFilesDesktopAPI {
  isElectron: boolean;
  runtimeName?: 'electron' | 'tauri';
  window: {
    minimize: () => Promise<void>;
    maximizeToggle: () => Promise<boolean>;
    close: () => Promise<void>;
    isMaximized: () => Promise<boolean>;
    onMaximizeChanged: (callback: (maximized: boolean) => void) => () => void;
  };
  fs: {
    getUserPaths: () => Promise<{
      home: string;
      desktop: string;
      downloads: string;
      documents: string;
      pictures: string;
      music: string;
      oneDrive?: string | null;
      platform: string;
    }>;
    getQuickAccess: () => Promise<{ label: string; path: string }[]>;
    listDrives: () => Promise<DriveInfo[]>;
    readDir: (targetPath: string) => Promise<FileEntry[]>;
    mkdir: (dirPath: string) => Promise<boolean>;
    writeFileText: (filePath: string, content: string) => Promise<boolean>;
    readFileText: (filePath: string) => Promise<string>;
    readImageDataUrl: (filePath: string, maxSize?: number) => Promise<string>;
    getFileIcon: (targetPath: string) => Promise<string | null>;
    rename: (oldPath: string, newPath: string) => Promise<boolean>;
    copy: (srcPath: string, destPath: string) => Promise<boolean>;
    move: (srcPath: string, destPath: string) => Promise<boolean>;
    delete: (targetPath: string) => Promise<boolean>;
    deleteWithProgress: (id: string, targetPaths: string[]) => Promise<TransferTask>;
    startTransfer: (payload: {
      id: string;
      sources: string[];
      destDir: string;
      mode: 'copy' | 'move' | 'import';
      conflictPolicy?: ConflictResolutionAction;
      conflictDecisions?: Record<string, ConflictResolutionAction>;
      cleanupTempDirs?: string[];
    }) => Promise<TransferTask>;
    cancelTransfer: (transferId: string) => Promise<boolean>;
    checkTransferConflicts: (sources: string[], destDir: string) => Promise<ConflictItem[]>;
    readSystemClipboard: () => Promise<SystemClipboardData>;
    writeSystemClipboard: (paths: string[], mode: 'copy' | 'move') => Promise<{ ok: boolean; seq: number }>;
    getClipboardSeq: () => Promise<number>;
    cleanupTempDir: (dirPath: string) => Promise<boolean>;
    onTransferProgress: (callback: (progress: TransferTask) => void) => () => void;
    getFolderSize: (folderPath: string, requestId: string) => Promise<FolderSizeInfo>;
    cancelFolderSize: (requestId: string) => Promise<boolean>;
    startDrag: (filePaths: string[]) => void;
    getPathForFile: (file: File) => string;
    importExternalPaths: (
      sourcePaths: string[],
      destDir: string,
      mode?: 'copy' | 'move',
      conflictOptions?: {
        conflictPolicy?: ConflictResolutionAction;
        conflictDecisions?: Record<string, ConflictResolutionAction>;
        cleanupTempDirs?: string[];
      }
    ) => Promise<string[]>;
    writeFileBytes: (
      destDir: string,
      fileName: string,
      data: Uint8Array
    ) => Promise<string | null>;
    openPath: (targetPath: string) => Promise<string>;
    showOpenDialog: () => Promise<string[]>;
    showSaveDialog: (defaultName: string) => Promise<string | null>;
    openTerminal: (targetDir: string, mode: TerminalLaunchMode) => Promise<boolean>;
    compressZip: (sourcePaths: string[], outZipPath: string) => Promise<boolean>;
    extractZip: (zipPath: string, destDir: string) => Promise<boolean>;
    compressArchive: (
      sourcePaths: string[],
      destDir: string,
      options: CompressOptions
    ) => Promise<string>;
    extractArchive: (archivePath: string, destDir: string) => Promise<boolean>;
    listArchive: (archivePath: string) => Promise<{ name: string; size: number; isDirectory?: boolean; modifiedAt?: number }[]>;
    isInsideArchive: (targetPath: string) => Promise<ArchiveContextInfo>;
    openArchiveEntry: (archivePath: string, innerPath: string) => Promise<{ tempPath: string; isDirectory: boolean }>;
    extractArchiveEntries: (archivePath: string, innerPaths: string[], destDir: string) => Promise<string[]>;
    getShellNewItems: () => Promise<ShellNewItem[]>;
    createFromShellNew: (targetDir: string, item: ShellNewItem) => Promise<string>;
    startGlobalSearch: (options: GlobalSearchOptions) => Promise<GlobalSearchProgress>;
    cancelGlobalSearch: (searchId: string) => Promise<boolean>;
    onGlobalSearchProgress: (callback: (progress: GlobalSearchProgress) => void) => () => void;
    watchDir: (targetPath: string) => Promise<boolean>;
    unwatchDir: () => Promise<boolean>;
    onDirChanged: (callback: (payload: { path: string; deleted?: boolean }) => void) => () => void;
    onDrivesChanged: (callback: (drives: DriveInfo[]) => void) => () => void;
  };
}

declare global {
  interface Window {
    quickFilesDesktop?: QuickFilesDesktopAPI;
  }
}

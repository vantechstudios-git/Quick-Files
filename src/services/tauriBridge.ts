import type { QuickFilesDesktopAPI } from '../types/electron';

interface TauriGlobal {
  core?: {
    invoke: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
  };
  event?: {
    listen: <T = unknown>(
      event: string,
      handler: (event: { payload: T }) => void
    ) => Promise<() => void>;
  };
}

function getTauriGlobal(): TauriGlobal | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as unknown as { __TAURI__?: TauriGlobal }).__TAURI__;
}

function invokeTauri<T = unknown>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const tauri = getTauriGlobal();
  if (!tauri?.core?.invoke) {
    return Promise.reject(new Error(`Tauri runtime nicht verfügbar (${cmd})`));
  }
  return tauri.core.invoke<T>(cmd, args);
}

function listenTauri<T = unknown>(eventName: string, callback: (payload: T) => void): () => void {
  const tauri = getTauriGlobal();
  if (!tauri?.event?.listen) {
    return () => {};
  }
  let unlistenFn: (() => void) | null = null;
  let cancelled = false;
  tauri.event
    .listen<T>(eventName, (ev) => {
      if (!cancelled) callback(ev.payload);
    })
    .then((fn) => {
      if (cancelled) {
        fn();
      } else {
        unlistenFn = fn;
      }
    })
    .catch(() => {});

  return () => {
    cancelled = true;
    if (unlistenFn) unlistenFn();
  };
}

export function initTauriBridge(): void {
  if (typeof window === 'undefined') return;
  // Electron hat Vorrang und bleibt komplett unverändert
  if (window.quickFilesDesktop) return;

  const hasTauri =
    Boolean(getTauriGlobal()?.core?.invoke) ||
    Boolean((window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__);
  if (!hasTauri) return;

  const api: QuickFilesDesktopAPI = {
    isElectron: true,
    runtimeName: 'tauri',
    window: {
      minimize: () => invokeTauri('window_minimize'),
      maximizeToggle: () => invokeTauri('window_maximize_toggle'),
      close: () => invokeTauri('window_close'),
      isMaximized: () => invokeTauri('window_is_maximized'),
      onMaximizeChanged: (callback) => listenTauri<boolean>('window:maximizeChanged', callback),
    },
    fs: {
      getUserPaths: () => invokeTauri('get_user_paths'),
      getQuickAccess: () => invokeTauri('get_quick_access'),
      listDrives: () => invokeTauri('list_drives'),
      readDir: (targetPath) => invokeTauri('read_dir', { targetPath }),
      mkdir: (dirPath) => invokeTauri('mkdir', { dirPath }),
      writeFileText: (filePath, content) => invokeTauri('write_file_text', { filePath, content }),
      readFileText: (filePath) => invokeTauri('read_file_text', { filePath }),
      readImageDataUrl: (filePath, maxSize) =>
        invokeTauri('read_image_data_url', { filePath, maxSize }),
      getFileIcon: (targetPath) => invokeTauri('get_file_icon', { targetPath }),
      rename: (oldPath, newPath) => invokeTauri('rename', { oldPath, newPath }),
      copy: (srcPath, destPath) => invokeTauri('copy', { srcPath, destPath }),
      move: (srcPath, destPath) => invokeTauri('move_path', { srcPath, destPath }),
      delete: (targetPath) => invokeTauri('delete', { targetPath }),
      deleteWithProgress: (id, targetPaths) =>
        invokeTauri('delete_with_progress', { id, targetPaths }),
      startTransfer: (payload) => invokeTauri('start_transfer', { payload }),
      cancelTransfer: (transferId) => invokeTauri('cancel_transfer', { transferId }),
      checkTransferConflicts: (sources, destDir) =>
        invokeTauri('check_transfer_conflicts', { sources, destDir }),
      readSystemClipboard: () => invokeTauri('read_system_clipboard'),
      writeSystemClipboard: (paths, mode) =>
        invokeTauri('write_system_clipboard', { paths, mode }),
      getClipboardSeq: () => invokeTauri('get_clipboard_seq'),
      cleanupTempDir: (dirPath) => invokeTauri('cleanup_temp_dir', { dirPath }),
      onTransferProgress: (callback) => listenTauri('fs:transferProgress', callback),
      getFolderSize: (folderPath, requestId) =>
        invokeTauri('get_folder_size', { folderPath, requestId }),
      cancelFolderSize: (requestId) => invokeTauri('cancel_folder_size', { requestId }),
      startDrag: () => {
        // Externer OS-Drag-Start folgt in Ausbaustufe über Windows OLE
      },
      getPathForFile: (file) => (file as unknown as { path?: string })?.path || '',
      importExternalPaths: (sourcePaths, destDir, mode, conflictOptions) =>
        invokeTauri('import_external_paths', {
          sourcePaths,
          destDir,
          mode,
          conflictPolicy: conflictOptions?.conflictPolicy,
          conflictDecisions: conflictOptions?.conflictDecisions,
          cleanupTempDirs: conflictOptions?.cleanupTempDirs,
        }),
      writeFileBytes: (destDir, fileName, data) =>
        invokeTauri('write_file_bytes', {
          destDir,
          fileName,
          data: Array.from(data),
        }),
      openPath: (targetPath) => invokeTauri('open_path', { targetPath }),
      showOpenDialog: () => invokeTauri('show_open_dialog'),
      showSaveDialog: (defaultName) => invokeTauri('show_save_dialog', { defaultName }),
      openTerminal: (targetDir, mode) => invokeTauri('open_terminal', { targetDir, mode }),
      compressZip: (sourcePaths, outZipPath) =>
        invokeTauri('compress_zip', { sourcePaths, outZipPath }),
      extractZip: (zipPath, destDir) => invokeTauri('extract_zip', { zipPath, destDir }),
      compressArchive: (sourcePaths, destDir, options) =>
        invokeTauri('compress_archive', { sourcePaths, destDir, options }),
      extractArchive: (archivePath, destDir) =>
        invokeTauri('extract_archive', { archivePath, destDir }),
      listArchive: (archivePath) => invokeTauri('list_archive', { archivePath }),
      isInsideArchive: (targetPath) => invokeTauri('is_inside_archive', { targetPath }),
      openArchiveEntry: (archivePath, innerPath) =>
        invokeTauri('open_archive_entry', { archivePath, innerPath }),
      extractArchiveEntries: (archivePath, innerPaths, destDir) =>
        invokeTauri('extract_archive_entries', { archivePath, innerPaths, destDir }),
      getShellNewItems: () => invokeTauri('get_shell_new_items'),
      createFromShellNew: (targetDir, item) =>
        invokeTauri('create_from_shell_new', { targetDir, item }),
      startGlobalSearch: (options) => invokeTauri('start_global_search', { options }),
      cancelGlobalSearch: (searchId) => invokeTauri('cancel_global_search', { searchId }),
      onGlobalSearchProgress: (callback) => listenTauri('fs:globalSearchProgress', callback),
      watchDir: (targetPath) => invokeTauri('watch_dir', { targetPath }),
      unwatchDir: () => invokeTauri('unwatch_dir'),
      onDirChanged: (callback) => listenTauri('fs:dirChanged', callback),
      onDrivesChanged: (callback) => listenTauri('fs:drivesChanged', callback),
    },
  };

  window.quickFilesDesktop = api;
}

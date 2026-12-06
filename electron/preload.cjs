const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('quickFilesDesktop', {
  isElectron: true,
  window: {
    minimize: () => ipcRenderer.invoke('window:minimize'),
    maximizeToggle: () => ipcRenderer.invoke('window:maximizeToggle'),
    close: () => ipcRenderer.invoke('window:close'),
    isMaximized: () => ipcRenderer.invoke('window:isMaximized'),
    onMaximizeChanged: (callback) => {
      const listener = (_event, maximized) => callback(maximized);
      ipcRenderer.on('window:maximizeChanged', listener);
      return () => ipcRenderer.removeListener('window:maximizeChanged', listener);
    },
  },
  fs: {
    getUserPaths: () => ipcRenderer.invoke('fs:getUserPaths'),
    getQuickAccess: () => ipcRenderer.invoke('fs:getQuickAccess'),
    listDrives: () => ipcRenderer.invoke('fs:listDrives'),
    readDir: (targetPath) => ipcRenderer.invoke('fs:readDir', targetPath),
    mkdir: (dirPath) => ipcRenderer.invoke('fs:mkdir', dirPath),
    writeFileText: (filePath, content) => ipcRenderer.invoke('fs:writeFileText', filePath, content),
    readFileText: (filePath) => ipcRenderer.invoke('fs:readFileText', filePath),
    readImageDataUrl: (filePath, maxSize) => ipcRenderer.invoke('fs:readImageDataUrl', filePath, maxSize),
    getFileIcon: (targetPath) => ipcRenderer.invoke('fs:getFileIcon', targetPath),
    rename: (oldPath, newPath) => ipcRenderer.invoke('fs:rename', oldPath, newPath),
    copy: (srcPath, destPath) => ipcRenderer.invoke('fs:copy', srcPath, destPath),
    move: (srcPath, destPath) => ipcRenderer.invoke('fs:move', srcPath, destPath),
    delete: (targetPath) => ipcRenderer.invoke('fs:delete', targetPath),
    deleteWithProgress: (id, targetPaths) =>
      ipcRenderer.invoke('fs:deleteWithProgress', id, targetPaths),
    startTransfer: (payload) => ipcRenderer.invoke('fs:startTransfer', payload),
    cancelTransfer: (transferId) => ipcRenderer.invoke('fs:cancelTransfer', transferId),
    checkTransferConflicts: (sources, destDir) =>
      ipcRenderer.invoke('fs:checkTransferConflicts', sources, destDir),
    readSystemClipboard: () => ipcRenderer.invoke('fs:readSystemClipboard'),
    writeSystemClipboard: (paths, mode) =>
      ipcRenderer.invoke('fs:writeSystemClipboard', paths, mode),
    getClipboardSeq: () => ipcRenderer.invoke('fs:getClipboardSeq'),
    cleanupTempDir: (dirPath) => ipcRenderer.invoke('fs:cleanupTempDir', dirPath),
    onTransferProgress: (callback) => {
      const listener = (_event, progress) => callback(progress);
      ipcRenderer.on('fs:transferProgress', listener);
      return () => ipcRenderer.removeListener('fs:transferProgress', listener);
    },
    getFolderSize: (folderPath, requestId) =>
      ipcRenderer.invoke('fs:getFolderSize', folderPath, requestId),
    cancelFolderSize: (requestId) =>
      ipcRenderer.invoke('fs:cancelFolderSize', requestId),
    startDrag: (filePaths) => ipcRenderer.send('fs:startDrag', filePaths),
    getPathForFile: (file) => {
      try {
        if (webUtils && typeof webUtils.getPathForFile === 'function') {
          return webUtils.getPathForFile(file) || file?.path || '';
        }
      } catch {}
      return file?.path || '';
    },
    importExternalPaths: (sourcePaths, destDir, mode, conflictOptions) =>
      ipcRenderer.invoke('fs:importExternalPaths', sourcePaths, destDir, mode, conflictOptions),
    writeFileBytes: (destDir, fileName, data) =>
      ipcRenderer.invoke('fs:writeFileBytes', destDir, fileName, data),
    openPath: (targetPath) => ipcRenderer.invoke('fs:openPath', targetPath),
    showOpenDialog: () => ipcRenderer.invoke('fs:showOpenDialog'),
    showSaveDialog: (defaultName) => ipcRenderer.invoke('fs:showSaveDialog', defaultName),
    openTerminal: (targetDir, mode) => ipcRenderer.invoke('fs:openTerminal', targetDir, mode),
    compressZip: (sourcePaths, outZipPath) => ipcRenderer.invoke('fs:compressZip', sourcePaths, outZipPath),
    extractZip: (zipPath, destDir) => ipcRenderer.invoke('fs:extractZip', zipPath, destDir),
    compressArchive: (sourcePaths, destDir, options) =>
      ipcRenderer.invoke('fs:compressArchive', sourcePaths, destDir, options),
    extractArchive: (archivePath, destDir) =>
      ipcRenderer.invoke('fs:extractArchive', archivePath, destDir),
    listArchive: (archivePath) => ipcRenderer.invoke('fs:listArchive', archivePath),
    isInsideArchive: (targetPath) => ipcRenderer.invoke('fs:isInsideArchive', targetPath),
    openArchiveEntry: (archivePath, innerPath) =>
      ipcRenderer.invoke('fs:openArchiveEntry', archivePath, innerPath),
    extractArchiveEntries: (archivePath, innerPaths, destDir) =>
      ipcRenderer.invoke('fs:extractArchiveEntries', archivePath, innerPaths, destDir),
    getShellNewItems: () => ipcRenderer.invoke('fs:getShellNewItems'),
    createFromShellNew: (targetDir, item) => ipcRenderer.invoke('fs:createFromShellNew', targetDir, item),
    startGlobalSearch: (options) => ipcRenderer.invoke('fs:startGlobalSearch', options),
    cancelGlobalSearch: (searchId) => ipcRenderer.invoke('fs:cancelGlobalSearch', searchId),
    onGlobalSearchProgress: (callback) => {
      const listener = (_event, progress) => callback(progress);
      ipcRenderer.on('fs:globalSearchProgress', listener);
      return () => ipcRenderer.removeListener('fs:globalSearchProgress', listener);
    },
    watchDir: (targetPath) => ipcRenderer.invoke('fs:watchDir', targetPath),
    unwatchDir: () => ipcRenderer.invoke('fs:unwatchDir'),
    onDirChanged: (callback) => {
      const listener = (_event, payload) => callback(payload);
      ipcRenderer.on('fs:dirChanged', listener);
      return () => ipcRenderer.removeListener('fs:dirChanged', listener);
    },
    onDrivesChanged: (callback) => {
      const listener = (_event, drives) => callback(drives);
      ipcRenderer.on('fs:drivesChanged', listener);
      return () => ipcRenderer.removeListener('fs:drivesChanged', listener);
    },
  },
});

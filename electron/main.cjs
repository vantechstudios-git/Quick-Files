const { app, BrowserWindow, ipcMain, shell, dialog, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs/promises');
const fsSync = require('fs');
const os = require('os');
const { exec, execFile, spawn } = require('child_process');

if (process.platform === 'win32') {
  app.setAppUserModelId('com.quickfiles.explorer');
}

let mainWindow = null;

function resolveAppIcon() {
  const candidates = [
    path.join(__dirname, 'assets', 'icon.png'),
    path.join(__dirname, '..', 'dist', 'qf-logo.png'),
    path.join(__dirname, '..', 'public', 'qf-logo.png'),
    process.resourcesPath ? path.join(process.resourcesPath, 'app.asar.unpacked', 'electron', 'assets', 'icon.png') : '',
  ].filter(Boolean);

  for (const p of candidates) {
    try {
      if (fsSync.existsSync(p)) {
        const img = nativeImage.createFromBuffer(fsSync.readFileSync(p));
        if (!img.isEmpty()) return img;
      }
    } catch {}
  }

  const icoCandidates = [
    path.join(__dirname, 'assets', 'icon.ico'),
    process.resourcesPath ? path.join(process.resourcesPath, 'app.asar.unpacked', 'electron', 'assets', 'icon.ico') : '',
  ].filter(Boolean);

  for (const p of icoCandidates) {
    try {
      if (fsSync.existsSync(p)) {
        const img = nativeImage.createFromPath(p);
        if (!img.isEmpty()) return img;
      }
    } catch {}
  }
  return undefined;
}

function createWindow() {
  const isMac = process.platform === 'darwin';
  const appIcon = resolveAppIcon();
  mainWindow = new BrowserWindow({
    width: 1320,
    height: 820,
    minWidth: 920,
    minHeight: 580,
    frame: false,
    autoHideMenuBar: true,
    backgroundColor: '#17171a',
    title: 'Quick Files',
    icon: appIcon,
    titleBarStyle: isMac ? 'hiddenInset' : 'hidden',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  if (appIcon && !isMac) {
    mainWindow.setIcon(appIcon);
  }
  mainWindow.setMenuBarVisibility(false);

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    mainWindow.loadURL(devUrl);
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  mainWindow.on('maximize', () => {
    mainWindow?.webContents.send('window:maximizeChanged', true);
  });

  mainWindow.on('unmaximize', () => {
    mainWindow?.webContents.send('window:maximizeChanged', false);
  });

  mainWindow.on('focus', () => {
    checkDrivesUpdate().catch(() => {});
    if (activeWatchedPath && activeWatchTarget) {
      const exists = fsSync.existsSync(activeWatchTarget);
      if (!exists) {
        const lostPath = activeWatchedPath;
        stopDirWatcher();
        mainWindow?.webContents.send('fs:dirChanged', { path: lostPath, deleted: true });
      } else {
        mainWindow?.webContents.send('fs:dirChanged', { path: activeWatchedPath, deleted: false });
      }
    }
  });

  mainWindow.on('closed', () => {
    stopDirWatcher();
    if (drivePollTimer) {
      clearInterval(drivePollTimer);
      drivePollTimer = null;
    }
    mainWindow = null;
  });

  if (!drivePollTimer) {
    drivePollTimer = setInterval(() => {
      if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isMinimized()) {
        checkDrivesUpdate().catch(() => {});
      }
    }, 3500);
  }
}

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// Window Controls IPC
ipcMain.handle('window:minimize', () => {
  mainWindow?.minimize();
});

ipcMain.handle('window:maximizeToggle', () => {
  if (!mainWindow) return false;
  if (mainWindow.isMaximized()) {
    mainWindow.unmaximize();
    return false;
  } else {
    mainWindow.maximize();
    return true;
  }
});

ipcMain.handle('window:close', () => {
  mainWindow?.close();
});

ipcMain.handle('window:isMaximized', () => {
  return mainWindow ? mainWindow.isMaximized() : false;
});

// System & Drives IPC
ipcMain.handle('fs:getUserPaths', () => {
  const home = app.getPath('home') || os.homedir();
  const safePath = (name, fallback) => {
    try {
      return app.getPath(name) || fallback;
    } catch {
      return fallback;
    }
  };
  const oneDriveCandidate =
    process.env.OneDrive ||
    process.env.OneDriveConsumer ||
    path.join(home, 'OneDrive');
  const oneDrive =
    oneDriveCandidate && fsSync.existsSync(oneDriveCandidate)
      ? oneDriveCandidate
      : null;

  return {
    home,
    desktop: safePath('desktop', path.join(home, 'Desktop')),
    downloads: safePath('downloads', path.join(home, 'Downloads')),
    documents: safePath('documents', path.join(home, 'Documents')),
    pictures: safePath('pictures', path.join(home, 'Pictures')),
    music: safePath('music', path.join(home, 'Music')),
    oneDrive,
    platform: process.platform,
  };
});

ipcMain.handle('fs:getQuickAccess', async () => {
  if (process.platform !== 'win32') return [];
  const psScript = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$shell = New-Object -ComObject Shell.Application
$qa = $shell.Namespace('shell:::{679f85cb-0220-4080-b29b-5540cc05aab6}')
if (-not $qa) { '[]'; exit }
$pinned = @()
foreach ($item in $qa.Items()) {
  if (-not $item.Path) { continue }
  if (-not (Test-Path -LiteralPath $item.Path -PathType Container)) { continue }
  $isPinned = $false
  try { $isPinned = [bool]$item.ExtendedProperty('System.Home.IsPinned') } catch {}
  if ($isPinned) {
    $pinned += [PSCustomObject]@{
      label = $item.Name
      path = $item.Path
    }
  }
}
if ($pinned.Count -eq 0) { '[]' } else { $pinned | ConvertTo-Json -Compress }
`;
  return new Promise((resolve) => {
    const encoded = Buffer.from(psScript, 'utf16le').toString('base64');
    exec(
      `powershell -NoProfile -EncodedCommand ${encoded}`,
      { maxBuffer: 2 * 1024 * 1024 },
      (error, stdout) => {
        if (error || !stdout.trim()) {
          resolve([]);
          return;
        }
        try {
          const parsed = JSON.parse(stdout.trim());
          resolve(Array.isArray(parsed) ? parsed : [parsed]);
        } catch {
          resolve([]);
        }
      }
    );
  });
});

let cachedDrivesList = [];
let lastDrivesSignature = '';
let driveCheckInFlight = false;
let drivePollTimer = null;

function buildDrivesSignature(drives) {
  return (drives || [])
    .map((d) => `${d.id}|${d.name}|${d.totalBytes}|${Math.floor((d.freeBytes || 0) / 16384)}`)
    .join(';;');
}

async function fetchDrivesFull() {
  if (process.platform === 'win32') {
    const psScript = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$drives = [System.IO.DriveInfo]::GetDrives() | ForEach-Object {
  $letter = $_.Name.Substring(0, 1)
  $ready = $_.IsReady
  $label = ''
  $total = 0L
  $free = 0L
  if ($ready) {
    try { $label = $_.VolumeLabel } catch {}
    try { $total = [long]$_.TotalSize } catch {}
    try { $free = [long]$_.AvailableFreeSpace } catch {}
  }
  [PSCustomObject]@{
    letter = $letter
    path = $_.Name
    label = $label
    driveType = [string]$_.DriveType
    ready = $ready
    totalBytes = $total
    freeBytes = $free
  }
}
$drives | ConvertTo-Json -Compress
`;
    const psDrives = await new Promise((resolve) => {
      const encoded = Buffer.from(psScript, 'utf16le').toString('base64');
      exec(
        `powershell -NoProfile -EncodedCommand ${encoded}`,
        { maxBuffer: 1024 * 1024 },
        (err, stdout) => {
          if (err || !stdout.trim()) return resolve(null);
          try {
            const parsed = JSON.parse(stdout.trim());
            resolve(Array.isArray(parsed) ? parsed : [parsed]);
          } catch {
            resolve(null);
          }
        }
      );
    });

    if (Array.isArray(psDrives) && psDrives.length > 0) {
      const typeFallback = (driveType, letter) => {
        switch (driveType) {
          case 'Removable':
            return 'Wechseldatenträger';
          case 'Network':
            return 'Netzlaufwerk';
          case 'CDRom':
            return 'DVD/CD-Laufwerk';
          default:
            return letter === 'C' ? 'Lokaler Datenträger' : 'Lokaler Datenträger';
        }
      };

      const mapped = psDrives
        .filter((d) => d.ready || d.driveType === 'Network')
        .map((d) => {
          const cleanLabel = (d.label || '').trim();
          const displayLabel = cleanLabel || typeFallback(d.driveType, d.letter);
          return {
            id: d.path,
            name: `${displayLabel} (${d.letter}:)`,
            letter: d.letter,
            path: d.path,
            totalBytes: Number(d.totalBytes) || 0,
            freeBytes: Number(d.freeBytes) || 0,
            kind: d.driveType === 'Network' ? 'cloud' : 'local',
          };
        });
      cachedDrivesList = mapped;
      lastDrivesSignature = buildDrivesSignature(mapped);
      return mapped;
    }

    const letters = 'CDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
    const drives = [];
    for (const letter of letters) {
      const drivePath = `${letter}:\\`;
      try {
        await fs.access(drivePath);
        let label = 'Lokaler Datenträger';
        let totalBytes = 0;
        let freeBytes = 0;
        try {
          const stats = await fs.statfs(drivePath);
          totalBytes = stats.bsize * stats.blocks;
          freeBytes = stats.bsize * stats.bfree;
        } catch {}
        drives.push({
          id: drivePath,
          name: `${label} (${letter}:)`,
          letter,
          path: drivePath,
          totalBytes,
          freeBytes,
          kind: 'local',
        });
      } catch {
        // drive not present
      }
    }
    cachedDrivesList = drives;
    lastDrivesSignature = buildDrivesSignature(drives);
    return drives;
  }
  const unixDrives = [
    {
      id: '/',
      name: 'Root (/)',
      letter: '/',
      path: '/',
      totalBytes: 0,
      freeBytes: 0,
      kind: 'local',
    },
  ];
  cachedDrivesList = unixDrives;
  lastDrivesSignature = buildDrivesSignature(unixDrives);
  return unixDrives;
}

async function checkDrivesUpdate() {
  if (driveCheckInFlight || !mainWindow || mainWindow.isDestroyed()) return;
  driveCheckInFlight = true;
  try {
    if (process.platform === 'win32') {
      if (cachedDrivesList.length === 0) {
        await fetchDrivesFull();
        return;
      }

      // Fast (<0.3ms) hotplug check across C..Z without spawning PowerShell
      const presentLetters = [];
      for (let code = 67; code <= 90; code++) {
        const ch = String.fromCharCode(code);
        if (fsSync.existsSync(`${ch}:\\`)) {
          presentLetters.push(ch);
        }
      }
      const cachedLetters = cachedDrivesList
        .map((d) => String(d.letter || '').toUpperCase())
        .filter((l) => l.length === 1 && l >= 'C' && l <= 'Z')
        .sort()
        .join('');

      if (presentLetters.join('') !== cachedLetters) {
        const prevSig = lastDrivesSignature;
        const fresh = await fetchDrivesFull();
        if (lastDrivesSignature !== prevSig && mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('fs:drivesChanged', fresh);
        }
        return;
      }

      // Fast (<0.2ms) free-space check via native fs.statfs
      const updated = await Promise.all(
        cachedDrivesList.map(async (d) => {
          try {
            const st = await fs.statfs(d.path);
            return {
              ...d,
              totalBytes: st.bsize * st.blocks,
              freeBytes: st.bsize * st.bfree,
            };
          } catch {
            return d;
          }
        })
      );
      const nextSig = buildDrivesSignature(updated);
      if (nextSig !== lastDrivesSignature) {
        cachedDrivesList = updated;
        lastDrivesSignature = nextSig;
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('fs:drivesChanged', updated);
        }
      }
    }
  } finally {
    driveCheckInFlight = false;
  }
}

ipcMain.handle('fs:listDrives', async () => {
  return fetchDrivesFull();
});

let activeDirWatcher = null;
let activeWatchedPath = '';
let activeWatchTarget = '';
let dirChangeTimer = null;

function stopDirWatcher() {
  if (dirChangeTimer) {
    clearTimeout(dirChangeTimer);
    dirChangeTimer = null;
  }
  if (activeDirWatcher) {
    try {
      activeDirWatcher.close();
    } catch {}
    activeDirWatcher = null;
  }
  activeWatchedPath = '';
  activeWatchTarget = '';
}

function scheduleDirChangedEmit(expectedPath, expectedTarget) {
  if (dirChangeTimer) clearTimeout(dirChangeTimer);
  dirChangeTimer = setTimeout(() => {
    dirChangeTimer = null;
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (activeWatchedPath !== expectedPath) return;
    const exists = fsSync.existsSync(expectedTarget);
    if (!exists) {
      stopDirWatcher();
      mainWindow.webContents.send('fs:dirChanged', { path: expectedPath, deleted: true });
    } else {
      mainWindow.webContents.send('fs:dirChanged', { path: expectedPath, deleted: false });
    }
  }, 220);
}

ipcMain.handle('fs:watchDir', async (_event, targetPath) => {
  stopDirWatcher();
  if (!targetPath || typeof targetPath !== 'string') return false;

  const arcCtx = await resolveArchiveContext(targetPath).catch(() => ({ isArchive: false }));
  const watchTarget =
    arcCtx.isArchive && arcCtx.archivePath ? arcCtx.archivePath : path.resolve(targetPath);

  if (!fsSync.existsSync(watchTarget)) return false;

  activeWatchedPath = targetPath;
  activeWatchTarget = watchTarget;
  try {
    activeDirWatcher = fsSync.watch(watchTarget, { persistent: false }, () => {
      scheduleDirChangedEmit(targetPath, watchTarget);
    });
    activeDirWatcher.on('error', () => {
      scheduleDirChangedEmit(targetPath, watchTarget);
    });
    return true;
  } catch {
    stopDirWatcher();
    return false;
  }
});

ipcMain.handle('fs:unwatchDir', () => {
  stopDirWatcher();
  return true;
});

const ARCHIVE_EXTS = ['.tar.gz', '.zip', '.rar', '.7z', '.tar', '.gz', '.tgz'];

function isArchiveFileName(nameOrPath) {
  const lower = String(nameOrPath || '').toLowerCase();
  return ARCHIVE_EXTS.some((ext) => lower.endsWith(ext));
}

function isArchiveWritable(archivePath) {
  const ext = path.extname(String(archivePath || '')).toLowerCase();
  if (ext === '.zip') return process.platform === 'win32';
  const tools = findArchiveTools();
  if (ext === '.7z') return Boolean(tools.sevenZip);
  if (ext === '.rar') return Boolean(tools.rarExe || tools.winrar);
  return false;
}

function invalidateArchiveCache(archivePath) {
  const norm = String(archivePath || '').toLowerCase();
  for (const key of archiveIndexCache.keys()) {
    if (key.toLowerCase() === norm || key.toLowerCase().startsWith(norm + ':')) {
      archiveIndexCache.delete(key);
    }
  }
}

async function resolveArchiveContext(targetPath) {
  if (!targetPath || typeof targetPath !== 'string') return { isArchive: false };
  const resolved = path.resolve(targetPath);

  // Fast check: exact archive file
  if (isArchiveFileName(resolved)) {
    try {
      const st = await fs.stat(resolved);
      if (st.isFile()) {
        return {
          isArchive: true,
          archivePath: resolved,
          innerPath: '',
          writable: isArchiveWritable(resolved),
        };
      }
    } catch {}
  }

  // Walk upward to see if any ancestor is an archive file on disk
  let cur = resolved;
  const segments = [];
  while (true) {
    const parent = path.dirname(cur);
    if (!parent || parent === cur) break;
    segments.unshift(path.basename(cur));
    cur = parent;
    if (isArchiveFileName(cur)) {
      try {
        const st = await fs.stat(cur);
        if (st.isFile()) {
          return {
            isArchive: true,
            archivePath: cur,
            innerPath: segments.join('/'),
            writable: isArchiveWritable(cur),
          };
        }
      } catch {}
    }
  }
  return { isArchive: false };
}

ipcMain.handle('fs:isInsideArchive', async (_event, targetPath) => {
  return resolveArchiveContext(targetPath);
});

ipcMain.handle('fs:readDir', async (_event, targetPath) => {
  const arcCtx = await resolveArchiveContext(targetPath);
  if (arcCtx.isArchive && arcCtx.archivePath) {
    return readArchiveDir(arcCtx.archivePath, arcCtx.innerPath || '', targetPath);
  }

  const dirents = await fs.readdir(targetPath, { withFileTypes: true });
  const total = dirents.length;
  if (total === 0) return [];

  const results = new Array(total);
  const CONCURRENCY = Math.min(48, total);
  let cursor = 0;

  const worker = async () => {
    while (true) {
      const idx = cursor++;
      if (idx >= total) break;
      const dirent = dirents[idx];
      const fullPath = path.join(targetPath, dirent.name);
      try {
        const stat = await fs.stat(fullPath);
        const isDir = stat.isDirectory();
        const dot = dirent.name.lastIndexOf('.');
        const ext = !isDir && dot > 0 ? dirent.name.slice(dot).toLowerCase() : '';
        results[idx] = {
          id: fullPath,
          name: dirent.name,
          path: fullPath,
          parentPath: targetPath,
          isDirectory: isDir,
          extension: ext,
          size: isDir ? 0 : stat.size,
          createdAt: stat.birthtimeMs || stat.ctimeMs,
          modifiedAt: stat.mtimeMs,
          isHidden: dirent.name.startsWith('.'),
          permissions: 'Vollzugriff (Native FS)',
        };
      } catch {
        // skip unreadable / broken symlink entries
      }
    }
  };

  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
  return results.filter(Boolean);
});

function normalizeFsDir(dirPath) {
  const trimmed = String(dirPath || '').trim();
  if (/^[A-Za-z]:$/.test(trimmed)) return `${trimmed}\\`;
  return trimmed;
}

async function ensureDirSafe(dirPath) {
  const raw = normalizeFsDir(dirPath);
  if (!raw) return raw;
  const resolved = path.resolve(raw);
  try {
    const st = await fs.stat(resolved);
    if (st.isDirectory()) return resolved;
  } catch {}
  try {
    await fs.mkdir(resolved, { recursive: true });
    return resolved;
  } catch (err) {
    const parts = [];
    let cur = resolved;
    while (cur) {
      try {
        const st = await fs.stat(cur);
        if (st.isDirectory()) break;
      } catch {}
      const parent = path.dirname(cur);
      if (parent === cur) break;
      parts.push(cur);
      cur = parent;
    }
    for (let i = parts.length - 1; i >= 0; i--) {
      try {
        await fs.mkdir(parts[i]);
      } catch (e) {
        try {
          const st = await fs.stat(parts[i]);
          if (st.isDirectory()) continue;
        } catch {}
        throw e;
      }
    }
    return resolved;
  }
}

ipcMain.handle('fs:mkdir', async (_event, dirPath) => {
  const arcCtx = await resolveArchiveContext(dirPath);
  if (arcCtx.isArchive && arcCtx.archivePath) {
    if (!arcCtx.writable) throw new Error('Dieses Archivformat ist schreibgeschützt.');
    const inner = String(arcCtx.innerPath || '').replace(/^\/+|\/+$/g, '');
    if (!inner) return true;
    const slash = inner.lastIndexOf('/');
    const parentInner = slash >= 0 ? inner.slice(0, slash) : '';
    const baseName = slash >= 0 ? inner.slice(slash + 1) : inner;
    const { allLower } = await getArchiveIndexSets(arcCtx.archivePath);
    const uniqueInner = getUniqueArchiveInnerPath(allLower, parentInner, baseName);
    await archiveCreateDirectory(arcCtx.archivePath, uniqueInner);
    return true;
  }
  await ensureDirSafe(dirPath);
  return true;
});

ipcMain.handle('fs:writeFileText', async (_event, filePath, content) => {
  const arcCtx = await resolveArchiveContext(filePath);
  if (arcCtx.isArchive && arcCtx.archivePath && arcCtx.innerPath) {
    if (!arcCtx.writable) throw new Error('Dieses Archivformat ist schreibgeschützt.');
    await archiveWriteTextEntry(arcCtx.archivePath, arcCtx.innerPath, String(content ?? ''));
    return true;
  }
  await fs.writeFile(filePath, content, 'utf8');
  return true;
});

ipcMain.handle('fs:readFileText', async (_event, filePath) => {
  const arcCtx = await resolveArchiveContext(filePath);
  let targetReadPath = filePath;
  if (arcCtx.isArchive && arcCtx.archivePath && arcCtx.innerPath) {
    const hash = Buffer.from(arcCtx.archivePath).toString('base64url').slice(0, 18);
    const viewDir = path.join(os.tmpdir(), 'QuickFiles-ArchiveView', hash);
    const extracted = await extractSpecificArchiveEntries(arcCtx.archivePath, [arcCtx.innerPath], viewDir);
    targetReadPath = extracted[0] || path.join(viewDir, ...arcCtx.innerPath.split('/'));
  }
  const stat = await fs.stat(targetReadPath);
  if (stat.size > 2 * 1024 * 1024) {
    return '[Datei größer als 2 MB – Vorschau gekürzt]\n\n' + (await fs.readFile(targetReadPath, 'utf8')).slice(0, 65536);
  }
  return await fs.readFile(targetReadPath, 'utf8');
});

const MAX_FILE_ICON_CACHE = 300;

function setBoundedMap(map, key, value, maxSize) {
  if (map.has(key)) {
    map.delete(key);
  } else if (map.size >= maxSize) {
    const oldestKey = map.keys().next().value;
    if (oldestKey !== undefined) map.delete(oldestKey);
  }
  map.set(key, value);
}

ipcMain.handle('fs:readImageDataUrl', async (_event, filePath, maxSize) => {
  if (!filePath || !fsSync.existsSync(filePath)) return '';
  const ext = path.extname(filePath).toLowerCase().replace('.', '') || 'png';
  const mime = ext === 'jpg' ? 'jpeg' : ext === 'svg' ? 'svg+xml' : ext;

  if (typeof maxSize === 'number' && maxSize > 0) {
    const clamped = Math.max(48, Math.min(320, Math.round(maxSize)));
    if (ext === 'svg') {
      try {
        const stat = await fs.stat(filePath);
        if (stat.size <= 256 * 1024) {
          const buf = await fs.readFile(filePath);
          return `data:image/svg+xml;base64,${buf.toString('base64')}`;
        }
      } catch {}
      return '';
    }

    // 1. Prefer OS Shell Thumbnail Cache (very fast, minimal RAM/CPU)
    if (typeof nativeImage.createThumbnailFromPath === 'function') {
      try {
        const thumb = await nativeImage.createThumbnailFromPath(filePath, {
          width: clamped,
          height: clamped,
        });
        if (thumb && !thumb.isEmpty()) {
          if (ext === 'png' || ext === 'webp' || ext === 'gif') {
            return thumb.toDataURL();
          }
          return `data:image/jpeg;base64,${thumb.toJPEG(84).toString('base64')}`;
        }
      } catch {}
    }

    // 2. Fallback: resize in main process (never return multi-MB full-res bitmaps for grid icons)
    try {
      const stat = await fs.stat(filePath);
      if (stat.size <= 20 * 1024 * 1024) {
        const img = nativeImage.createFromPath(filePath);
        if (img && !img.isEmpty()) {
          const { width, height } = img.getSize();
          const resized =
            width > clamped || height > clamped
              ? img.resize(width >= height ? { width: clamped } : { height: clamped })
              : img;
          if (ext === 'png' || ext === 'webp' || ext === 'gif') {
            return resized.toDataURL();
          }
          return `data:image/jpeg;base64,${resized.toJPEG(84).toString('base64')}`;
        }
      }
      if (stat.size <= 1.5 * 1024 * 1024) {
        const buf = await fs.readFile(filePath);
        return `data:image/${mime};base64,${buf.toString('base64')}`;
      }
    } catch {}
    return '';
  }

  const buf = await fs.readFile(filePath);
  return `data:image/${mime};base64,${buf.toString('base64')}`;
});

const fileIconCache = new Map();

function resolveUrlIconFile(urlFilePath) {
  try {
    const raw = fsSync.readFileSync(urlFilePath, 'utf8');
    const match = raw.match(/^\s*IconFile\s*=\s*(.+)$/im);
    if (!match) return null;
    const candidate = match[1].trim().replace(/^"(.*)"$/, '$1');
    return candidate && fsSync.existsSync(candidate) ? candidate : null;
  } catch {
    return null;
  }
}

function bufferToCompactIconDataUrl(buf, iconExt) {
  if (iconExt !== '.ico' && buf.length > 96 * 1024) {
    try {
      const img = nativeImage.createFromBuffer(buf);
      if (img && !img.isEmpty()) {
        const { width, height } = img.getSize();
        const compact =
          width > 64 || height > 64
            ? img.resize(width >= height ? { width: 64 } : { height: 64 })
            : img;
        return compact.toDataURL();
      }
    } catch {}
  }
  const mime =
    iconExt === '.ico'
      ? 'x-icon'
      : iconExt === '.jpg'
      ? 'jpeg'
      : iconExt.slice(1);
  return `data:image/${mime};base64,${buf.toString('base64')}`;
}

ipcMain.handle('fs:getFileIcon', async (_event, targetPath) => {
  if (!targetPath || !fsSync.existsSync(targetPath)) return null;
  let cacheKey = targetPath;
  try {
    const stat = await fs.stat(targetPath);
    cacheKey = `${targetPath}:${stat.mtimeMs}`;
  } catch {}

  if (fileIconCache.has(cacheKey)) {
    const hit = fileIconCache.get(cacheKey);
    setBoundedMap(fileIconCache, cacheKey, hit, MAX_FILE_ICON_CACHE);
    return hit;
  }

  const ext = path.extname(targetPath).toLowerCase();
  const tryIconFor = async (p) => {
    try {
      const img = await app.getFileIcon(p, { size: 'large' });
      if (img && !img.isEmpty()) {
        return img.toDataURL();
      }
    } catch {}
    return null;
  };

  let dataUrl = null;

  if (ext === '.url') {
    const iconFile = resolveUrlIconFile(targetPath);
    if (iconFile) {
      const iconExt = path.extname(iconFile).toLowerCase();
      if (['.png', '.jpg', '.jpeg', '.webp', '.ico'].includes(iconExt)) {
        try {
          const buf = await fs.readFile(iconFile);
          dataUrl = bufferToCompactIconDataUrl(buf, iconExt);
        } catch {}
      }
      if (!dataUrl) {
        dataUrl = await tryIconFor(iconFile);
      }
    }
  }

  if (!dataUrl && ext === '.lnk' && process.platform === 'win32') {
    try {
      const link = shell.readShortcutLink(targetPath);
      if (link.icon && fsSync.existsSync(link.icon)) {
        const lExt = path.extname(link.icon).toLowerCase();
        if ((lExt === '.ico' || lExt === '.png') && (!link.iconIndex || link.iconIndex === 0)) {
          const buf = await fs.readFile(link.icon);
          dataUrl = bufferToCompactIconDataUrl(buf, lExt);
        }
      }
      if (!dataUrl) {
        dataUrl = await tryIconFor(targetPath);
      }
      if (!dataUrl && link.icon && fsSync.existsSync(link.icon)) {
        dataUrl = await tryIconFor(link.icon);
      }
      if (!dataUrl && link.target && fsSync.existsSync(link.target)) {
        dataUrl = await tryIconFor(link.target);
      }
    } catch {
      dataUrl = await tryIconFor(targetPath);
    }
  }

  if (!dataUrl) {
    dataUrl = await tryIconFor(targetPath);
  }

  if (dataUrl) {
    setBoundedMap(fileIconCache, cacheKey, dataUrl, MAX_FILE_ICON_CACHE);
  }
  return dataUrl;
});

ipcMain.handle('fs:rename', async (_event, oldPath, newPath) => {
  const oldArc = await resolveArchiveContext(oldPath);
  const newArc = await resolveArchiveContext(newPath);
  if (
    oldArc.isArchive &&
    oldArc.archivePath &&
    oldArc.innerPath &&
    newArc.isArchive &&
    newArc.archivePath === oldArc.archivePath &&
    newArc.innerPath
  ) {
    if (!oldArc.writable) throw new Error('Dieses Archivformat ist schreibgeschützt.');
    await archiveRenameEntry(oldArc.archivePath, oldArc.innerPath, newArc.innerPath);
    return true;
  }
  await fs.rename(oldPath, newPath);
  return true;
});

ipcMain.handle('fs:copy', async (_event, srcPath, destPath) => {
  await fs.cp(srcPath, destPath, { recursive: true, force: false });
  return true;
});

ipcMain.handle('fs:move', async (_event, srcPath, destPath) => {
  try {
    await fs.rename(srcPath, destPath);
  } catch {
    await fs.cp(srcPath, destPath, { recursive: true });
    await fs.rm(srcPath, { recursive: true, force: true });
  }
  return true;
});

ipcMain.handle('fs:delete', async (_event, targetPath) => {
  const arcCtx = await resolveArchiveContext(targetPath);
  if (arcCtx.isArchive && arcCtx.archivePath && arcCtx.innerPath) {
    if (!arcCtx.writable) throw new Error('Dieses Archivformat ist schreibgeschützt.');
    await archiveDeleteEntries(arcCtx.archivePath, [arcCtx.innerPath]);
    return true;
  }
  try {
    await shell.trashItem(targetPath);
  } catch {
    await fs.rm(targetPath, { recursive: true, force: true });
  }
  return true;
});

function getUniqueDestPath(destDir, baseName) {
  const candidate = path.join(destDir, baseName);
  if (!fsSync.existsSync(candidate)) return candidate;
  const dot = baseName.lastIndexOf('.');
  const stem = dot > 0 ? baseName.slice(0, dot) : baseName;
  const ext = dot > 0 ? baseName.slice(dot) : '';
  let idx = 2;
  while (fsSync.existsSync(path.join(destDir, `${stem} (${idx})${ext}`))) {
    idx++;
  }
  return path.join(destDir, `${stem} (${idx})${ext}`);
}

const activeFolderSizeRequests = new Set();

ipcMain.handle('fs:cancelFolderSize', (_event, requestId) => {
  if (requestId) activeFolderSizeRequests.delete(requestId);
  return true;
});

ipcMain.handle('fs:getFolderSize', async (_event, folderPath, requestId) => {
  const arcCtx = await resolveArchiveContext(folderPath);
  if (arcCtx.isArchive && arcCtx.archivePath) {
    const entries = await listArchiveEntriesFull(arcCtx.archivePath);
    const prefix = arcCtx.innerPath ? `${String(arcCtx.innerPath).replace(/^\/+|\/+$/g, '')}/` : '';
    let totalBytes = 0;
    let fileCount = 0;
    const subfolders = new Set();
    for (const item of entries) {
      const norm = String(item.name || '').replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+|\/+$/g, '');
      if (!norm) continue;
      if (prefix && !norm.startsWith(prefix)) continue;
      const rel = prefix ? norm.slice(prefix.length) : norm;
      if (!rel) continue;
      const parts = rel.split('/');
      if (item.isDirectory) {
        for (let i = 1; i <= parts.length; i++) subfolders.add(parts.slice(0, i).join('/'));
      } else {
        fileCount++;
        totalBytes += Number(item.size) || 0;
        for (let i = 1; i < parts.length; i++) subfolders.add(parts.slice(0, i).join('/'));
      }
    }
    return { totalBytes, fileCount, folderCount: subfolders.size };
  }

  const reqId = requestId || `fs-${Date.now()}`;
  activeFolderSizeRequests.add(reqId);

  let totalBytes = 0;
  let fileCount = 0;
  let folderCount = 0;
  const queue = [folderPath];
  const WORKERS = 24;

  const worker = async () => {
    while (activeFolderSizeRequests.has(reqId)) {
      const current = queue.shift();
      if (!current) break;
      let dirents;
      try {
        dirents = await fs.readdir(current, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const d of dirents) {
        if (!activeFolderSizeRequests.has(reqId)) break;
        if (d.isSymbolicLink()) continue;
        const full = path.join(current, d.name);
        if (d.isDirectory()) {
          folderCount++;
          queue.push(full);
        } else {
          try {
            const st = await fs.stat(full);
            if (st.isDirectory()) {
              folderCount++;
              queue.push(full);
            } else {
              fileCount++;
              totalBytes += st.size;
            }
          } catch {}
        }
      }
    }
  };

  try {
    // Seed queue slightly before spawning full worker pool
    while (queue.length > 0 && queue.length < WORKERS && activeFolderSizeRequests.has(reqId)) {
      await worker();
    }
    if (queue.length > 0 && activeFolderSizeRequests.has(reqId)) {
      await Promise.all(Array.from({ length: WORKERS }, () => worker()));
    }
  } finally {
    activeFolderSizeRequests.delete(reqId);
  }

  return { totalBytes, fileCount, folderCount };
});

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitForReadablePath(targetPath, maxAttempts = 8, delayMs = 120) {
  for (let i = 0; i < maxAttempts; i++) {
    try {
      const stat = await fs.stat(targetPath);
      if (!stat.isDirectory()) {
        const fh = await fs.open(targetPath, 'r');
        await fh.close();
      }
      return stat;
    } catch (err) {
      const code = err && err.code;
      if (code === 'EBUSY' || code === 'EPERM' || code === 'EACCES' || code === 'ENOENT') {
        await delay(delayMs);
        continue;
      }
      throw err;
    }
  }
  return fs.stat(targetPath);
}

function isSameVolume(pathA, pathB) {
  const rootA = path.parse(path.resolve(pathA)).root.toLowerCase();
  const rootB = path.parse(path.resolve(pathB)).root.toLowerCase();
  return Boolean(rootA && rootB && rootA === rootB);
}

function isTempExtractPath(p) {
  const norm = path.resolve(p).toLowerCase();
  const tempNorm = path.resolve(os.tmpdir()).toLowerCase();
  return (
    norm.startsWith(tempNorm + path.sep) ||
    norm.includes('\\temp\\rar$') ||
    norm.includes('\\temp\\7z')
  );
}

const activeTransfers = new Map();

ipcMain.handle('fs:cancelTransfer', (_event, transferId) => {
  const t = activeTransfers.get(transferId);
  if (t) {
    t.cancelled = true;
    return true;
  }
  return false;
});

function copyFileStreamWithProgress(src, dest, state, onChunk) {
  return new Promise((resolve, reject) => {
    if (state.cancelled || state._aborted) return reject(new Error('CANCELLED'));
    const BUFFER_SIZE = 4 * 1024 * 1024;
    const readStream = fsSync.createReadStream(src, { highWaterMark: BUFFER_SIZE });
    const writeStream = fsSync.createWriteStream(dest, { highWaterMark: BUFFER_SIZE });
    let settled = false;

    const cleanupError = (err) => {
      if (settled) return;
      settled = true;
      readStream.destroy();
      writeStream.destroy();
      fsSync.rm(dest, { force: true }, () => {});
      reject(err);
    };

    readStream.on('data', (chunk) => {
      if (state.cancelled || state._aborted) {
        cleanupError(new Error('CANCELLED'));
        return;
      }
      onChunk(chunk.length);
    });

    readStream.on('error', cleanupError);
    writeStream.on('error', cleanupError);
    writeStream.on('finish', () => {
      if (!settled) {
        settled = true;
        resolve();
      }
    });

    readStream.pipe(writeStream);
  });
}

function getConflictDecision(srcPath, conflictDecisions, defaultPolicy) {
  if (conflictDecisions) {
    if (conflictDecisions[srcPath]) return conflictDecisions[srcPath];
    const lower = srcPath.toLowerCase();
    if (conflictDecisions[lower]) return conflictDecisions[lower];
  }
  return defaultPolicy || 'rename';
}

async function collectTransferConflicts(sources, destDir) {
  const destArc = await resolveArchiveContext(destDir);
  if (destArc.isArchive && destArc.archivePath) {
    return collectArchiveConflicts(sources, destArc.archivePath, destArc.innerPath || '');
  }

  const conflicts = [];
  if (!destDir || !Array.isArray(sources) || sources.length === 0) return conflicts;
  const destDirResolved = path.resolve(normalizeFsDir(destDir));
  const destDirNorm = destDirResolved.toLowerCase();
  const seenSources = new Set();
  const MAX_CONFLICTS = 500;

  for (const rawSrc of sources) {
    if (conflicts.length >= MAX_CONFLICTS) break;
    if (typeof rawSrc !== 'string' || !rawSrc) continue;
    const srcResolved = path.resolve(rawSrc);
    const srcNorm = srcResolved.toLowerCase();
    if (seenSources.has(srcNorm)) continue;
    seenSources.add(srcNorm);

    if (destDirNorm === srcNorm || destDirNorm.startsWith(srcNorm + path.sep)) {
      continue;
    }

    let srcStat;
    try {
      srcStat = isTempExtractPath(srcResolved)
        ? await waitForReadablePath(srcResolved, 8, 120)
        : await fs.stat(srcResolved);
    } catch {
      continue;
    }

    const baseName = path.basename(srcResolved);
    const destRoot = path.join(destDirResolved, baseName);
    let destStat = null;
    try {
      destStat = await fs.stat(destRoot);
    } catch {
      continue; // does not exist -> no conflict
    }

    if (!srcStat.isDirectory() || !destStat.isDirectory()) {
      conflicts.push({
        id: `${srcResolved}::${destRoot}`,
        name: baseName,
        relativePath: baseName,
        srcPath: srcResolved,
        destPath: destRoot,
        isDirectory: srcStat.isDirectory(),
        srcSize: srcStat.isDirectory() ? 0 : srcStat.size,
        srcMtime: srcStat.mtimeMs,
        destSize: destStat.isDirectory() ? 0 : destStat.size,
        destMtime: destStat.mtimeMs,
      });
      continue;
    }

    // Both source & dest are directories -> find colliding files inside
    const stack = [{ srcDir: srcResolved, dstDir: destRoot, relPrefix: baseName }];
    while (stack.length > 0 && conflicts.length < MAX_CONFLICTS) {
      const { srcDir, dstDir, relPrefix } = stack.pop();
      let dirents;
      try {
        dirents = await fs.readdir(srcDir, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const d of dirents) {
        if (conflicts.length >= MAX_CONFLICTS) break;
        if (d.isSymbolicLink()) continue;
        const cSrc = path.join(srcDir, d.name);
        const cDst = path.join(dstDir, d.name);
        const cRel = `${relPrefix}/${d.name}`;
        let cSrcStat;
        try {
          cSrcStat = await fs.stat(cSrc);
        } catch {
          continue;
        }
        let cDstStat = null;
        try {
          cDstStat = await fs.stat(cDst);
        } catch {
          continue;
        }
        if (cSrcStat.isDirectory() && cDstStat.isDirectory()) {
          stack.push({ srcDir: cSrc, dstDir: cDst, relPrefix: cRel });
        } else {
          conflicts.push({
            id: `${cSrc}::${cDst}`,
            name: d.name,
            relativePath: cRel,
            srcPath: cSrc,
            destPath: cDst,
            isDirectory: cSrcStat.isDirectory(),
            srcSize: cSrcStat.isDirectory() ? 0 : cSrcStat.size,
            srcMtime: cSrcStat.mtimeMs,
            destSize: cDstStat.isDirectory() ? 0 : cDstStat.size,
            destMtime: cDstStat.mtimeMs,
          });
        }
      }
    }
  }

  return conflicts;
}

ipcMain.handle('fs:checkTransferConflicts', async (_event, sources, destDir) => {
  return collectTransferConflicts(sources, destDir);
});

async function removeEmptyDirsBottomUp(rootDir) {
  const dirs = [];
  const stack = [rootDir];
  while (stack.length > 0) {
    const cur = stack.pop();
    dirs.push(cur);
    try {
      const entries = await fs.readdir(cur, { withFileTypes: true });
      for (const e of entries) {
        if (e.isDirectory() && !e.isSymbolicLink()) {
          stack.push(path.join(cur, e.name));
        }
      }
    } catch {}
  }
  for (let i = dirs.length - 1; i >= 0; i--) {
    try {
      await fs.rmdir(dirs[i]);
    } catch {
      // Directory still contains skipped files -> leave intact
    }
  }
}

async function runTransferTask(sender, payload) {
  const {
    id,
    sources,
    destDir,
    mode = 'copy',
    conflictPolicy = 'rename',
    conflictDecisions = {},
    cleanupTempDirs = [],
  } = payload;
  const startedAt = Date.now();
  const state = {
    id,
    mode,
    status: 'scanning',
    destDir,
    destLabel: path.basename(destDir) || destDir,
    currentFile: 'Bereite Übertragung vor…',
    transferredBytes: 0,
    totalBytes: 0,
    processedFiles: 0,
    totalFiles: 0,
    bytesPerSec: 0,
    startedAt,
    cancelled: false,
  };
  activeTransfers.set(id, state);

  let lastEmit = 0;
  const emit = (force = false) => {
    const now = Date.now();
    if (!force && now - lastEmit < 80) return;
    lastEmit = now;
    const elapsedSec = Math.max(0.15, (now - startedAt) / 1000);
    state.bytesPerSec = Math.round(state.transferredBytes / elapsedSec);
    if (sender && !sender.isDestroyed()) {
      sender.send('fs:transferProgress', {
        id: state.id,
        mode: state.mode,
        status: state.status,
        destDir: state.destDir,
        destLabel: state.destLabel,
        currentFile: state.currentFile,
        transferredBytes: state.transferredBytes,
        totalBytes: state.totalBytes,
        processedFiles: state.processedFiles,
        totalFiles: state.totalFiles,
        bytesPerSec: state.bytesPerSec,
        error: state.error,
        startedAt: state.startedAt,
      });
    }
  };

  emit(true);

  try {
    const destArc = await resolveArchiveContext(destDir);
    if (destArc.isArchive && destArc.archivePath) {
      if (!destArc.writable) {
        throw new Error('Dieses Archivformat ist schreibgeschützt (nur .zip, .7z oder .rar mit WinRAR bearbeitbar).');
      }
      await runArchiveAddTransfer({
        state,
        emit,
        sources,
        archivePath: destArc.archivePath,
        innerDir: destArc.innerPath || '',
        mode,
        conflictPolicy,
        conflictDecisions,
      });
      return state;
    }

    const destDirResolved = await ensureDirSafe(destDir);
    const destDirNorm = destDirResolved.toLowerCase();

    const COPY_CONCURRENCY = 6;
    const HUGE_FILE_BYTES = 64 * 1024 * 1024;
    const MAX_HUGE_CONCURRENT = 2;
    const FAST_COPY_THRESHOLD = 8 * 1024 * 1024;

    const fileQueue = [];
    const createdDirs = new Set([destDirNorm]);
    const moveDirsToPrune = [];
    const seenSources = new Set();

    let scanDone = false;
    let workerError = null;
    state._aborted = false;

    const waiters = [];
    const wakeWorkers = () => {
      while (waiters.length > 0) {
        const fn = waiters.shift();
        fn();
      }
    };
    const enqueueFileOp = (op) => {
      fileQueue.push(op);
      if (state.status === 'scanning') {
        state.status = 'running';
      }
      wakeWorkers();
    };

    let hugeActive = 0;
    const hugeWaiters = [];
    const acquireHugeSlot = async () => {
      while (hugeActive >= MAX_HUGE_CONCURRENT && !state.cancelled && !state._aborted) {
        await new Promise((r) => hugeWaiters.push(r));
      }
      hugeActive += 1;
    };
    const releaseHugeSlot = () => {
      hugeActive = Math.max(0, hugeActive - 1);
      const next = hugeWaiters.shift();
      if (next) next();
    };

    const ensureDirCached = async (dirPath) => {
      const key = dirPath.toLowerCase();
      if (createdDirs.has(key)) return;
      await ensureDirSafe(dirPath);
      createdDirs.add(key);
    };

    const runWorker = async () => {
      while (true) {
        if (state.cancelled || state._aborted) break;
        if (fileQueue.length === 0) {
          if (scanDone) break;
          await new Promise((r) => waiters.push(r));
          continue;
        }
        const op = fileQueue.shift();
        if (!op) continue;

        const isHuge = op.size > HUGE_FILE_BYTES;
        if (isHuge) {
          await acquireHugeSlot();
        }
        try {
          if (state.cancelled || state._aborted) break;
          state.currentFile = op.name;
          emit(false);

          if (op.retryOnBusy) {
            await waitForReadablePath(op.src, 8, 120);
          }

          if (op.size <= FAST_COPY_THRESHOLD) {
            await fs.copyFile(op.src, op.dest);
            state.transferredBytes += op.size;
          } else {
            await copyFileStreamWithProgress(op.src, op.dest, state, (chunkLen) => {
              state.transferredBytes += chunkLen;
              emit(false);
            });
          }

          try {
            if (op.atime && op.mtime) {
              await fs.utimes(op.dest, op.atime, op.mtime);
            }
          } catch {}

          if (op.deleteSourceAfter) {
            try {
              await fs.unlink(op.src);
            } catch {}
          }

          state.processedFiles += 1;
          emit(false);
        } catch (err) {
          if (!state.cancelled && (!err || err.message !== 'CANCELLED')) {
            if (!workerError) workerError = err;
            state._aborted = true;
            wakeWorkers();
          }
          break;
        } finally {
          if (isHuge) {
            releaseHugeSlot();
          }
        }
      }
    };

    const workerPromises = Array.from({ length: COPY_CONCURRENCY }, () => runWorker());

    for (const rawSrc of sources) {
      if (state.cancelled || state._aborted) break;
      if (typeof rawSrc !== 'string' || !rawSrc) continue;
      const srcResolved = path.resolve(rawSrc);
      const srcNorm = srcResolved.toLowerCase();
      if (seenSources.has(srcNorm)) continue;
      seenSources.add(srcNorm);
      const srcParentNorm = path.dirname(srcResolved).toLowerCase();

      // Guard: cannot copy/move a folder into itself
      if (destDirNorm === srcNorm || destDirNorm.startsWith(srcNorm + path.sep)) {
        continue;
      }

      const isTemp = isTempExtractPath(srcResolved);
      let rootStat;
      try {
        rootStat =
          mode === 'import' || isTemp
            ? await waitForReadablePath(srcResolved, 8, 130)
            : await fs.stat(srcResolved);
      } catch {
        continue;
      }

      const effectiveMode = mode === 'move' && !isTemp ? 'move' : mode === 'move' ? 'copy' : mode;
      if (effectiveMode === 'move' && srcParentNorm === destDirNorm) continue;

      const baseName = path.basename(srcResolved);
      const rawDestRoot = path.join(destDirResolved, baseName);
      const destExists = fsSync.existsSync(rawDestRoot);
      const rootDecision = getConflictDecision(srcResolved, conflictDecisions, conflictPolicy);

      if (!rootStat.isDirectory()) {
        let finalDest = rawDestRoot;
        let replaceDirDest = false;
        if (destExists) {
          if (rootDecision === 'skip') continue;
          if (rootDecision === 'rename') {
            finalDest = getUniqueDestPath(destDirResolved, baseName);
          } else {
            try {
              const dstSt = await fs.stat(rawDestRoot);
              replaceDirDest = dstSt.isDirectory();
            } catch {}
          }
        }

        if (effectiveMode === 'move' && isSameVolume(srcResolved, destDirResolved)) {
          state.totalFiles += 1;
          state.totalBytes += rootStat.size;
          state.status = 'running';
          state.currentFile = baseName;
          emit(false);
          try {
            if (destExists && rootDecision === 'replace' && fsSync.existsSync(finalDest)) {
              await fs.rm(finalDest, { recursive: true, force: true });
            }
            await fs.rename(srcResolved, finalDest);
            state.processedFiles += 1;
            state.transferredBytes += rootStat.size;
            emit(false);
            continue;
          } catch {
            // Fall back to copy+unlink via worker pool
          }
        }

        if (replaceDirDest) {
          await fs.rm(finalDest, { recursive: true, force: true }).catch(() => {});
        }
        state.totalFiles += 1;
        state.totalBytes += rootStat.size;
        enqueueFileOp({
          src: srcResolved,
          dest: finalDest,
          size: rootStat.size,
          mtime: rootStat.mtime,
          atime: rootStat.atime,
          name: baseName,
          retryOnBusy: mode === 'import' || isTemp,
          deleteSourceAfter: effectiveMode === 'move',
        });
      } else {
        let destStat = null;
        try {
          destStat = destExists ? await fs.stat(rawDestRoot) : null;
        } catch {}

        // Folder collides with a file of the same name
        if (destStat && !destStat.isDirectory()) {
          if (rootDecision === 'skip') continue;
        }

        let targetRoot = rawDestRoot;
        let removeFileCollision = false;
        if (destStat && !destStat.isDirectory()) {
          if (rootDecision === 'rename') {
            targetRoot = getUniqueDestPath(destDirResolved, baseName);
          } else if (rootDecision === 'replace') {
            removeFileCollision = true;
          }
        } else if (
          destStat &&
          destStat.isDirectory() &&
          rootDecision === 'rename' &&
          Object.keys(conflictDecisions).length === 0 &&
          conflictPolicy === 'rename'
        ) {
          // Top-level folder rename when renaming whole conflicts without per-file decisions
          targetRoot = getUniqueDestPath(destDirResolved, baseName);
        }

        const targetRootExists = fsSync.existsSync(targetRoot);

        // Fast atomic same-drive move when target directory does not exist yet
        if (
          effectiveMode === 'move' &&
          isSameVolume(srcResolved, destDirResolved) &&
          (!targetRootExists || removeFileCollision)
        ) {
          state.totalFiles += 1;
          state.status = 'running';
          state.currentFile = baseName;
          emit(false);
          try {
            if (removeFileCollision && fsSync.existsSync(targetRoot)) {
              await fs.rm(targetRoot, { recursive: true, force: true });
            }
            await fs.rename(srcResolved, targetRoot);
            state.processedFiles += 1;
            emit(false);
            continue;
          } catch {
            // Fall back to streaming scan + parallel copy
          }
        }

        if (effectiveMode === 'move') {
          moveDirsToPrune.push(srcResolved);
        }

        if (removeFileCollision) {
          await fs.rm(targetRoot, { recursive: true, force: true }).catch(() => {});
        }
        await ensureDirCached(targetRoot);

        const walkStack = [{ srcDir: srcResolved, destDir: targetRoot }];
        while (walkStack.length > 0) {
          if (state.cancelled || state._aborted) break;
          const { srcDir: curSrc, destDir: curDst } = walkStack.pop();
          await ensureDirCached(curDst);

          let dirents;
          try {
            dirents = await fs.readdir(curSrc, { withFileTypes: true });
          } catch {
            continue;
          }

          const fileCandidates = [];
          for (const d of dirents) {
            if (d.isSymbolicLink()) continue;
            const childSrc = path.join(curSrc, d.name);
            const childDst = path.join(curDst, d.name);
            if (d.isDirectory()) {
              walkStack.push({ srcDir: childSrc, destDir: childDst });
            } else {
              fileCandidates.push({ name: d.name, childSrc, childDst, knownFile: d.isFile() });
            }
          }

          // Stat files in parallel batches so scanning large directories stays fast
          const STAT_BATCH = 24;
          for (let i = 0; i < fileCandidates.length; i += STAT_BATCH) {
            if (state.cancelled || state._aborted) break;
            const batch = fileCandidates.slice(i, i + STAT_BATCH);
            const results = await Promise.all(
              batch.map(async (item) => {
                try {
                  const st = await fs.stat(item.childSrc);
                  return { item, st };
                } catch {
                  return null;
                }
              })
            );
            for (const res of results) {
              if (!res) continue;
              const { item, st } = res;
              if (st.isDirectory()) {
                walkStack.push({ srcDir: item.childSrc, destDir: item.childDst });
                continue;
              }
              let finalDst = item.childDst;
              if (fsSync.existsSync(finalDst)) {
                const dec = getConflictDecision(item.childSrc, conflictDecisions, conflictPolicy);
                if (dec === 'skip') continue;
                if (dec === 'rename') {
                  finalDst = getUniqueDestPath(curDst, item.name);
                }
              }
              state.totalFiles += 1;
              state.totalBytes += st.size;
              enqueueFileOp({
                src: item.childSrc,
                dest: finalDst,
                size: st.size,
                mtime: st.mtime,
                atime: st.atime,
                name: item.name,
                retryOnBusy: mode === 'import' || isTemp,
                deleteSourceAfter: effectiveMode === 'move',
              });
            }
          }
        }
      }
      emit(false);
    }

    scanDone = true;
    if (!state.cancelled && !state._aborted && state.status === 'scanning') {
      state.status = 'running';
    }
    wakeWorkers();
    await Promise.all(workerPromises);
    while (hugeWaiters.length > 0) {
      const fn = hugeWaiters.shift();
      fn();
    }

    if (workerError) {
      throw workerError;
    }

    if (state.cancelled) {
      state.status = 'cancelled';
      emit(true);
      return state;
    }

    // Prune now-empty source directories after moves (preserves skipped files if any)
    for (const srcRoot of moveDirsToPrune) {
      await removeEmptyDirsBottomUp(srcRoot);
    }

    state.status = 'done';
    state.transferredBytes = Math.max(state.transferredBytes, state.totalBytes);
    state.processedFiles = state.totalFiles;
    emit(true);
    return state;
  } catch (err) {
    if (state.cancelled || (err && err.message === 'CANCELLED')) {
      state.status = 'cancelled';
    } else {
      state.status = 'error';
      const rawMsg = String((err && err.message) || err || 'Übertragungsfehler');
      state.error =
        err && (err.code === 'EPERM' || err.code === 'EACCES')
          ? `Zugriff verweigert (${rawMsg})`
          : rawMsg;
    }
    emit(true);
    return state;
  } finally {
    activeTransfers.delete(id);
    if (Array.isArray(cleanupTempDirs)) {
      for (const td of cleanupTempDirs) {
        if (td && isTempExtractPath(td)) {
          fs.rm(td, { recursive: true, force: true }).catch(() => {});
        }
      }
    }
  }
}

ipcMain.handle('fs:startTransfer', async (event, payload) => {
  return runTransferTask(event.sender, payload);
});

let cachedDragFallbackIcon = null;
function getDragFallbackIcon() {
  if (cachedDragFallbackIcon && !cachedDragFallbackIcon.isEmpty()) {
    return cachedDragFallbackIcon;
  }
  const appIcon = resolveAppIcon();
  if (appIcon && !appIcon.isEmpty()) {
    cachedDragFallbackIcon = appIcon.resize({ width: 32, height: 32 });
    return cachedDragFallbackIcon;
  }
  // 1x1 transparent PNG fallback so Electron startDrag never receives an empty NativeImage
  cachedDragFallbackIcon = nativeImage.createFromDataURL(
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='
  );
  return cachedDragFallbackIcon;
}

ipcMain.on('fs:startDrag', async (event, filePaths) => {
  const valid = (Array.isArray(filePaths) ? filePaths : []).filter(
    (p) => typeof p === 'string' && p.length > 0 && fsSync.existsSync(p)
  );
  if (valid.length === 0) return;

  let icon = null;
  try {
    const native = await app.getFileIcon(valid[0], { size: 'normal' });
    if (native && !native.isEmpty()) icon = native;
  } catch {}
  if (!icon) {
    icon = getDragFallbackIcon();
  }

  try {
    event.sender.startDrag({
      file: valid[0],
      files: valid,
      icon,
    });
  } catch {}
});

ipcMain.handle('fs:importExternalPaths', async (event, sourcePaths, destDir, mode = 'copy', conflictOptions = {}) => {
  if (!destDir || !Array.isArray(sourcePaths) || sourcePaths.length === 0) return [];
  const res = await runTransferTask(event.sender, {
    id: `imp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    sources: sourcePaths,
    destDir,
    mode: mode === 'move' ? 'move' : 'import',
    conflictPolicy: conflictOptions?.conflictPolicy,
    conflictDecisions: conflictOptions?.conflictDecisions,
    cleanupTempDirs: conflictOptions?.cleanupTempDirs,
  });
  return res.status === 'done' ? [destDir] : [];
});

ipcMain.handle('fs:writeFileBytes', async (_event, destDir, fileName, data) => {
  if (!destDir || !fileName) return null;
  const safeName = path.basename(String(fileName)).replace(/[<>:"/\\|?*]/g, '_') || 'Datei';
  const buf = Buffer.isBuffer(data)
    ? data
    : data instanceof Uint8Array
    ? Buffer.from(data.buffer, data.byteOffset, data.byteLength)
    : Buffer.from(data);

  const arcCtx = await resolveArchiveContext(destDir);
  if (arcCtx.isArchive && arcCtx.archivePath) {
    if (!arcCtx.writable) return null;
    const stageDir = path.join(os.tmpdir(), `QuickFiles-Blob-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`);
    await ensureDirSafe(stageDir);
    const stagedFile = path.join(stageDir, safeName);
    try {
      await fs.writeFile(stagedFile, buf);
      const innerDir = arcCtx.innerPath || '';
      const { allLower } = await getArchiveIndexSets(arcCtx.archivePath);
      const uniqueInner = getUniqueArchiveInnerPath(allLower, innerDir, safeName);
      await archiveAddFilesDirect(arcCtx.archivePath, [{ srcPath: stagedFile, innerPath: uniqueInner }]);
      return path.join(destDir, path.posix.basename(uniqueInner));
    } finally {
      fs.rm(stageDir, { recursive: true, force: true }).catch(() => {});
    }
  }

  const resolvedDest = await ensureDirSafe(destDir);
  const targetPath = getUniqueDestPath(resolvedDest, safeName);
  await fs.writeFile(targetPath, buf);
  return targetPath;
});

ipcMain.handle('fs:openPath', async (_event, targetPath) => {
  const err = await shell.openPath(targetPath);
  return err || '';
});

ipcMain.handle('fs:showOpenDialog', async () => {
  if (!mainWindow) return [];
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile', 'openDirectory', 'multiSelections'],
  });
  return result.canceled ? [] : result.filePaths;
});

ipcMain.handle('fs:showSaveDialog', async (_event, defaultName) => {
  if (!mainWindow) return null;
  const result = await dialog.showSaveDialog(mainWindow, {
    defaultPath: defaultName,
  });
  return result.canceled ? null : result.filePath;
});

ipcMain.handle('fs:openTerminal', async (_event, targetDir, mode) => {
  const cwd = fsSync.existsSync(targetDir) ? targetDir : os.homedir();
  if (process.platform === 'win32') {
    if (mode === 'admin-cmd') {
      const escaped = cwd.replace(/'/g, "''");
      exec(`powershell -NoProfile -Command "Start-Process cmd.exe -ArgumentList '/k cd /d \\"${escaped}\\"' -Verb RunAs"`);
      return true;
    }
    if (mode === 'terminal') {
      spawn('wt.exe', ['-d', cwd], { detached: true, stdio: 'ignore' }).unref();
      return true;
    }
    spawn('cmd.exe', ['/k', 'cd', '/d', cwd], { cwd, detached: true, shell: true }).unref();
    return true;
  }
  return false;
});

ipcMain.handle('fs:compressZip', async (_event, sourcePaths, outZipPath) => {
  if (process.platform === 'win32') {
    const quoted = sourcePaths.map((p) => `'${p.replace(/'/g, "''")}'`).join(',');
    const out = `'${outZipPath.replace(/'/g, "''")}'`;
    return new Promise((resolve, reject) => {
      exec(
        `powershell -NoProfile -Command "Compress-Archive -Path ${quoted} -DestinationPath ${out} -Force"`,
        (error) => (error ? reject(error.message) : resolve(true))
      );
    });
  }
  return false;
});

ipcMain.handle('fs:extractZip', async (_event, zipPath, destDir) => {
  const resolvedDest = await ensureDirSafe(destDir);
  if (process.platform === 'win32') {
    const src = `'${zipPath.replace(/'/g, "''")}'`;
    const dst = `'${resolvedDest.replace(/'/g, "''")}'`;
    return new Promise((resolve, reject) => {
      exec(
        `powershell -NoProfile -Command "Expand-Archive -Path ${src} -DestinationPath ${dst} -Force"`,
        (error) => (error ? reject(error.message) : resolve(true))
      );
    });
  }
  return false;
});

function findFirstExisting(candidates) {
  return candidates.find((p) => p && fsSync.existsSync(p)) || null;
}

function findArchiveTools() {
  const sysRoot = process.env.WINDIR || 'C:\\Windows';
  const progFiles = process.env.ProgramFiles || 'C:\\Program Files';
  const progFilesX86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';

  const sevenZip = findFirstExisting([
    path.join(progFiles, '7-Zip', '7z.exe'),
    path.join(progFilesX86, '7-Zip', '7z.exe'),
  ]);
  const unrar = findFirstExisting([
    path.join(progFiles, 'WinRAR', 'UnRAR.exe'),
    path.join(progFilesX86, 'WinRAR', 'UnRAR.exe'),
  ]);
  const winrar = findFirstExisting([
    path.join(progFiles, 'WinRAR', 'WinRAR.exe'),
    path.join(progFilesX86, 'WinRAR', 'WinRAR.exe'),
  ]);
  const rarExe = findFirstExisting([
    path.join(progFiles, 'WinRAR', 'Rar.exe'),
    path.join(progFilesX86, 'WinRAR', 'Rar.exe'),
  ]);
  const tarExe = findFirstExisting([path.join(sysRoot, 'System32', 'tar.exe')]);

  return { sevenZip, unrar, winrar, rarExe, tarExe };
}

function runExecFile(exe, args, cwd) {
  return new Promise((resolve, reject) => {
    execFile(exe, args, { cwd, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) reject(stderr || err.message);
      else resolve(stdout);
    });
  });
}

ipcMain.handle('fs:compressArchive', async (event, sourcePaths, destDir, options) => {
  const {
    archiveName = 'Archiv.zip',
    format = 'zip',
    level = 'normal',
    includeHidden = false,
    flattenPaths = false,
    deleteSourcesAfter = false,
    password = '',
  } = options || {};

  const safeName = archiveName.endsWith(`.${format}`) ? archiveName : `${archiveName}.${format}`;
  const outPath = path.join(destDir, safeName);
  const tools = findArchiveTools();

  if (sourcePaths.length === 0) {
    if (format === 'zip') {
      // Empty zip header (22-byte EOCD)
      const eocd = Buffer.from([
        0x50, 0x4b, 0x05, 0x06, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
      ]);
      await fs.writeFile(outPath, eocd);
      return outPath;
    }
    throw new Error('Keine Dateien zum Verpacken ausgewählt.');
  }

  const task = {
    id: `cmp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    mode: 'compress',
    status: 'running',
    destDir,
    destLabel: safeName,
    currentFile: safeName,
    transferredBytes: 0,
    totalBytes: 0,
    processedFiles: 0,
    totalFiles: sourcePaths.length,
    bytesPerSec: 0,
    startedAt: Date.now(),
  };
  const emitProg = () => {
    try {
      if (!event.sender.isDestroyed()) event.sender.send('fs:transferProgress', { ...task });
    } catch {}
  };
  emitProg();

  try {

  if ((format === '7z' || (password && password.trim())) && tools.sevenZip) {
    const mx = level === 'store' ? '0' : level === 'fast' ? '1' : level === 'maximum' ? '9' : '5';
    const typeFlag =
      format === '7z' ? '-t7z' : format === 'tar' ? '-ttar' : format === 'tar.gz' ? '-tgzip' : '-tzip';
    const args = ['a', typeFlag, `-mx=${mx}`, '-y'];
    if (password && password.trim()) {
      args.push(`-p${password.trim()}`);
      if (format === '7z') args.push('-mhe=on');
    }
    args.push(outPath, ...sourcePaths);
    await runExecFile(tools.sevenZip, args, destDir);
  } else if (format === '7z') {
    throw new Error('Für .7z-Archive wird 7-Zip benötigt (nicht unter Programme\\7-Zip gefunden).');
  } else if ((format === 'tar' || format === 'tar.gz') && (process.platform !== 'win32' || tools.tarExe)) {
    const tarBin = process.platform === 'win32' ? tools.tarExe : 'tar';
    const baseNames = sourcePaths.map((p) => path.basename(p));
    const flags = format === 'tar.gz' ? '-czf' : '-cf';
    await runExecFile(tarBin, [flags, outPath, ...baseNames], destDir);
  } else if (process.platform === 'win32') {
    const levelMap = {
      store: 'NoCompression',
      fast: 'Fastest',
      normal: 'Optimal',
      maximum: 'SmallestSize',
    };
    const psScript = `
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$outZip = $env:QF_OUT_ZIP
$levelName = $env:QF_COMP_LEVEL
$incHidden = $env:QF_INC_HIDDEN -eq '1'
$flatten = $env:QF_FLATTEN -eq '1'
$srcs = ($env:QF_SOURCES | ConvertFrom-Json)
$compLevel = [System.IO.Compression.CompressionLevel]::Optimal
try { $compLevel = [System.IO.Compression.CompressionLevel]::$levelName } catch {
  if ($levelName -eq 'SmallestSize') { $compLevel = [System.IO.Compression.CompressionLevel]::Optimal }
}
if (Test-Path -LiteralPath $outZip) { Remove-Item -LiteralPath $outZip -Force }
$zip = [System.IO.Compression.ZipFile]::Open($outZip, [System.IO.Compression.ZipArchiveMode]::Create)
try {
  foreach ($s in $srcs) {
    if (-not (Test-Path -LiteralPath $s)) { continue }
    $item = Get-Item -LiteralPath $s -Force
    if ($item.PSIsContainer) {
      $baseLen = $item.Parent.FullName.TrimEnd('\\').Length + 1
      $files = Get-ChildItem -LiteralPath $s -Recurse -File -Force:$incHidden
      foreach ($f in $files) {
        if (-not $incHidden -and (($f.Attributes -band [System.IO.FileAttributes]::Hidden) -or $f.Name.StartsWith('.'))) { continue }
        $entryName = if ($flatten) { $f.Name } else { $f.FullName.Substring($baseLen).Replace('\\', '/') }
        [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $f.FullName, $entryName, $compLevel) | Out-Null
      }
    } else {
      if (-not $incHidden -and (($item.Attributes -band [System.IO.FileAttributes]::Hidden) -or $item.Name.StartsWith('.'))) { continue }
      [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $item.FullName, $item.Name, $compLevel) | Out-Null
    }
  }
} finally {
  $zip.Dispose()
}
`;
    const encoded = Buffer.from(psScript, 'utf16le').toString('base64');
    await new Promise((resolve, reject) => {
      exec(
        `powershell -NoProfile -EncodedCommand ${encoded}`,
        {
          env: {
            ...process.env,
            QF_OUT_ZIP: outPath,
            QF_COMP_LEVEL: levelMap[level] || 'Optimal',
            QF_INC_HIDDEN: includeHidden ? '1' : '0',
            QF_FLATTEN: flattenPaths ? '1' : '0',
            QF_SOURCES: JSON.stringify(sourcePaths),
          },
          maxBuffer: 8 * 1024 * 1024,
        },
        (err, _stdout, stderr) => (err ? reject(stderr || err.message) : resolve(true))
      );
    });
  } else {
    throw new Error('Komprimierung wird auf dieser Plattform nicht unterstützt.');
  }

  if (deleteSourcesAfter) {
    for (const src of sourcePaths) {
      try {
        await shell.trashItem(src);
      } catch {
        await fs.rm(src, { recursive: true, force: true });
      }
    }
  }

    task.status = 'done';
    task.processedFiles = task.totalFiles;
    emitProg();
    return outPath;
  } catch (err) {
    task.status = 'error';
    task.error = err && err.message ? err.message : String(err);
    emitProg();
    throw err;
  }
});

ipcMain.handle('fs:extractArchive', async (event, archivePath, destDir) => {
  const resolvedDest = await ensureDirSafe(destDir);
  destDir = resolvedDest;
  const ext = path.extname(archivePath).toLowerCase();
  const tools = findArchiveTools();
  const arcName = path.basename(archivePath);
  const task = {
    id: `ext-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    mode: 'extract',
    status: 'running',
    destDir,
    destLabel: path.basename(destDir) || destDir,
    currentFile: arcName,
    transferredBytes: 0,
    totalBytes: 0,
    processedFiles: 0,
    totalFiles: 1,
    bytesPerSec: 0,
    startedAt: Date.now(),
  };
  const emitProg = () => {
    try {
      if (!event.sender.isDestroyed()) event.sender.send('fs:transferProgress', { ...task });
    } catch {}
  };
  emitProg();
  try {
    let extracted = false;
    if (ext === '.rar') {
      if (tools.unrar) {
        await runExecFile(tools.unrar, ['x', '-o+', archivePath, destDir], destDir);
        extracted = true;
      } else if (tools.sevenZip) {
        await runExecFile(tools.sevenZip, ['x', '-y', `-o${destDir}`, archivePath], destDir);
        extracted = true;
      } else if (tools.tarExe) {
        await runExecFile(tools.tarExe, ['-xf', archivePath, '-C', destDir], destDir);
        extracted = true;
      } else {
        throw new Error('Zum Entpacken von .rar wird Windows 11 (23H2+), WinRAR oder 7-Zip benötigt.');
      }
    } else if (ext === '.7z') {
      if (tools.sevenZip) {
        await runExecFile(tools.sevenZip, ['x', '-y', `-o${destDir}`, archivePath], destDir);
        extracted = true;
      } else if (tools.tarExe) {
        await runExecFile(tools.tarExe, ['-xf', archivePath, '-C', destDir], destDir);
        extracted = true;
      } else {
        throw new Error('Zum Entpacken von .7z wird 7-Zip oder Windows 11 (23H2+) benötigt.');
      }
    } else if (
      ext === '.tar' ||
      ext === '.gz' ||
      archivePath.toLowerCase().endsWith('.tar.gz') ||
      ext === '.tgz'
    ) {
      const tarBin = process.platform === 'win32' ? tools.tarExe : 'tar';
      if (tarBin) {
        await runExecFile(tarBin, ['-xf', archivePath, '-C', destDir], destDir);
        extracted = true;
      }
    }

    if (!extracted && process.platform === 'win32') {
      if (tools.sevenZip && ext !== '.zip') {
        await runExecFile(tools.sevenZip, ['x', '-y', `-o${destDir}`, archivePath], destDir);
        extracted = true;
      } else {
        const src = `'${archivePath.replace(/'/g, "''")}'`;
        const dst = `'${destDir.replace(/'/g, "''")}'`;
        await new Promise((resolve, reject) => {
          exec(
            `powershell -NoProfile -Command "Expand-Archive -Path ${src} -DestinationPath ${dst} -Force"`,
            (error) => (error ? reject(error.message) : resolve(true))
          );
        });
        extracted = true;
      }
    }

    task.status = extracted ? 'done' : 'error';
    task.processedFiles = extracted ? 1 : 0;
    if (!extracted) task.error = 'Entpacken auf dieser Plattform nicht unterstützt.';
    emitProg();
    return extracted;
  } catch (err) {
    task.status = 'error';
    task.error = err && err.message ? err.message : String(err);
    emitProg();
    throw err;
  }
});

const archiveIndexCache = new Map();
const MAX_ARCHIVE_INDEX_CACHE = 15;

function parse7zSltOutput(stdout) {
  const entries = [];
  const blocks = stdout.split(/\r?\n\r?\n+/);
  for (const block of blocks) {
    const lines = block.split(/\r?\n/);
    let p = '';
    let isDir = false;
    let size = 0;
    let modifiedAt = Date.now();
    for (const line of lines) {
      if (line.startsWith('Path = ')) p = line.slice(7).trim();
      else if (line.startsWith('Folder = ')) isDir = line.slice(9).trim() === '+';
      else if (line.startsWith('Size = ')) size = Number(line.slice(7).trim()) || 0;
      else if (line.startsWith('Modified = ')) {
        const parsed = Date.parse(line.slice(11).trim());
        if (!Number.isNaN(parsed)) modifiedAt = parsed;
      }
    }
    if (p) {
      entries.push({ name: p.replace(/\\/g, '/'), size, isDirectory: isDir, modifiedAt });
    }
  }
  return entries;
}

function parseUnrarVtOutput(stdout) {
  const entries = [];
  const blocks = stdout.split(/\r?\n\r?\n+/);
  for (const block of blocks) {
    let name = '';
    let isDir = false;
    let size = 0;
    let modifiedAt = Date.now();
    for (const line of block.split(/\r?\n/)) {
      const m = line.match(/^\s*([^:]+):\s*(.*)$/);
      if (!m) continue;
      const key = m[1].trim().toLowerCase();
      const val = m[2].trim();
      if (key === 'name') name = val;
      else if (key === 'type') isDir = val.toLowerCase().includes('dir');
      else if (key === 'size') size = Number(val.replace(/[^\d]/g, '')) || 0;
      else if (key === 'mtime') {
        const parsed = Date.parse(val);
        if (!Number.isNaN(parsed)) modifiedAt = parsed;
      }
    }
    if (name) {
      entries.push({ name: name.replace(/\\/g, '/'), size, isDirectory: isDir, modifiedAt });
    }
  }
  return entries;
}

async function listArchiveEntriesFull(archivePath) {
  let cacheKey = archivePath;
  try {
    const st = await fs.stat(archivePath);
    cacheKey = `${archivePath}:${st.mtimeMs}:${st.size}`;
  } catch {}
  if (archiveIndexCache.has(cacheKey)) {
    return archiveIndexCache.get(cacheKey);
  }

  const ext = path.extname(archivePath).toLowerCase();
  const tools = findArchiveTools();
  let entries = [];

  if (ext === '.zip' && process.platform === 'win32') {
    const psScript = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.IO.Compression.FileSystem
$z = [System.IO.Compression.ZipFile]::OpenRead($env:QF_ARC_PATH)
try {
  $z.Entries | Select-Object -First 15000 | ForEach-Object {
    [PSCustomObject]@{
      name = $_.FullName
      size = [long]$_.Length
      isDirectory = $_.FullName.EndsWith('/') -or $_.FullName.EndsWith('\\')
      modifiedAt = ([DateTimeOffset]$_.LastWriteTime).ToUnixTimeMilliseconds()
    }
  } | ConvertTo-Json -Compress
} finally { $z.Dispose() }
`;
    const encoded = Buffer.from(psScript, 'utf16le').toString('base64');
    entries = await new Promise((resolve) => {
      exec(
        `powershell -NoProfile -EncodedCommand ${encoded}`,
        { env: { ...process.env, QF_ARC_PATH: archivePath }, maxBuffer: 16 * 1024 * 1024 },
        (err, stdout) => {
          if (err || !stdout.trim()) return resolve([]);
          try {
            const parsed = JSON.parse(stdout.trim());
            const list = Array.isArray(parsed) ? parsed : [parsed];
            resolve(list.map((e) => ({
              name: String(e.name || '').replace(/\\/g, '/'),
              size: Number(e.size) || 0,
              isDirectory: Boolean(e.isDirectory),
              modifiedAt: Number(e.modifiedAt) || Date.now(),
            })));
          } catch {
            resolve([]);
          }
        }
      );
    });
  }

  if (entries.length === 0 && tools.sevenZip) {
    try {
      const out = await runExecFile(
        tools.sevenZip,
        ['l', '-slt', '-sccUTF-8', archivePath],
        path.dirname(archivePath)
      );
      entries = parse7zSltOutput(out);
    } catch {}
  }

  if (entries.length === 0 && ext === '.rar' && tools.unrar) {
    try {
      const out = await runExecFile(tools.unrar, ['vt', archivePath], path.dirname(archivePath));
      entries = parseUnrarVtOutput(out);
    } catch {}
    if (entries.length === 0) {
      try {
        const out = await runExecFile(tools.unrar, ['lb', archivePath], path.dirname(archivePath));
        entries = out
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean)
          .map((name) => ({
            name: name.replace(/\\/g, '/'),
            size: 0,
            isDirectory: name.endsWith('/') || name.endsWith('\\'),
            modifiedAt: Date.now(),
          }));
      } catch {}
    }
  }

  if (entries.length === 0 && (tools.tarExe || process.platform !== 'win32')) {
    const tarBin = process.platform === 'win32' ? tools.tarExe : 'tar';
    if (tarBin) {
      try {
        const out = await runExecFile(tarBin, ['-tf', archivePath], path.dirname(archivePath));
        entries = out
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean)
          .map((name) => ({
            name: name.replace(/\\/g, '/'),
            size: 0,
            isDirectory: name.endsWith('/'),
            modifiedAt: Date.now(),
          }));
      } catch {}
    }
  }

  if (entries.length > 0) {
    setBoundedMap(archiveIndexCache, cacheKey, entries, MAX_ARCHIVE_INDEX_CACHE);
  }
  return entries;
}

async function readArchiveDir(archivePath, innerPath, fullTargetPath) {
  const allEntries = await listArchiveEntriesFull(archivePath);
  const normPrefix = String(innerPath || '')
    .replace(/\\/g, '/')
    .replace(/^\/+|\/+$/g, '');
  const prefixWithSlash = normPrefix ? `${normPrefix}/` : '';

  const folderMap = new Map();
  const fileMap = new Map();

  for (const item of allEntries) {
    const normName = String(item.name || '')
      .replace(/\\/g, '/')
      .replace(/^\.\//, '')
      .replace(/^\/+|\/+$/g, '');
    if (!normName) continue;
    if (prefixWithSlash && !normName.startsWith(prefixWithSlash)) continue;

    const rel = prefixWithSlash ? normName.slice(prefixWithSlash.length) : normName;
    if (!rel) continue;

    const slashIdx = rel.indexOf('/');
    if (slashIdx >= 0) {
      const folderName = rel.slice(0, slashIdx);
      const existing = folderMap.get(folderName) || {
        size: 0,
        modifiedAt: item.modifiedAt || Date.now(),
      };
      existing.size += Number(item.size) || 0;
      if (item.modifiedAt && item.modifiedAt > existing.modifiedAt) {
        existing.modifiedAt = item.modifiedAt;
      }
      folderMap.set(folderName, existing);
    } else if (item.isDirectory) {
      if (!folderMap.has(rel)) {
        folderMap.set(rel, { size: 0, modifiedAt: item.modifiedAt || Date.now() });
      }
    } else {
      fileMap.set(rel, {
        size: Number(item.size) || 0,
        modifiedAt: item.modifiedAt || Date.now(),
        archiveInnerPath: normName,
      });
    }
  }

  const writable = isArchiveWritable(archivePath);
  const permLabel = writable ? 'Archiv-Eintrag (Bearbeitbar)' : 'Archiv-Eintrag (Schreibgeschützt)';

  const results = [];
  for (const [folderName, meta] of folderMap.entries()) {
    const childPath = path.join(fullTargetPath, folderName);
    const innerChild = normPrefix ? `${normPrefix}/${folderName}` : folderName;
    results.push({
      id: childPath,
      name: folderName,
      path: childPath,
      parentPath: fullTargetPath,
      isDirectory: true,
      extension: '',
      size: meta.size,
      createdAt: meta.modifiedAt,
      modifiedAt: meta.modifiedAt,
      isHidden: folderName.startsWith('.'),
      permissions: permLabel,
      isArchiveEntry: true,
      archivePath,
      archiveInnerPath: innerChild,
    });
  }

  for (const [fileName, meta] of fileMap.entries()) {
    const childPath = path.join(fullTargetPath, fileName);
    const dot = fileName.lastIndexOf('.');
    const ext = dot > 0 ? fileName.slice(dot).toLowerCase() : '';
    results.push({
      id: childPath,
      name: fileName,
      path: childPath,
      parentPath: fullTargetPath,
      isDirectory: false,
      extension: ext,
      size: meta.size,
      createdAt: meta.modifiedAt,
      modifiedAt: meta.modifiedAt,
      isHidden: fileName.startsWith('.'),
      permissions: permLabel,
      isArchiveEntry: true,
      archivePath,
      archiveInnerPath: meta.archiveInnerPath,
    });
  }

  return results;
}

async function getArchiveIndexSets(archivePath) {
  const items = await listArchiveEntriesFull(archivePath);
  const exactLower = new Map();
  const folderLower = new Set();
  const allLower = new Set();

  for (const item of items) {
    const norm = String(item.name || '')
      .replace(/\\/g, '/')
      .replace(/^\.\//, '')
      .replace(/^\/+|\/+$/g, '');
    if (!norm) continue;
    const lower = norm.toLowerCase();
    allLower.add(lower);
    exactLower.set(lower, {
      norm,
      isDirectory: Boolean(item.isDirectory),
      size: Number(item.size) || 0,
      modifiedAt: item.modifiedAt || Date.now(),
    });
    const parts = lower.split('/');
    for (let i = 1; i < parts.length; i++) {
      const f = parts.slice(0, i).join('/');
      folderLower.add(f);
      allLower.add(f);
    }
    if (item.isDirectory) {
      folderLower.add(lower);
    }
  }

  return { items, exactLower, folderLower, allLower };
}

function getUniqueArchiveInnerPath(allLower, innerDir, baseName) {
  const prefix = innerDir ? `${innerDir.replace(/^\/+|\/+$/g, '')}/` : '';
  const initial = `${prefix}${baseName}`;
  if (!allLower.has(initial.toLowerCase())) return initial;
  const dot = baseName.lastIndexOf('.');
  const stem = dot > 0 ? baseName.slice(0, dot) : baseName;
  const ext = dot > 0 ? baseName.slice(dot) : '';
  let idx = 2;
  while (allLower.has(`${prefix}${stem} (${idx})${ext}`.toLowerCase())) {
    idx++;
  }
  return `${prefix}${stem} (${idx})${ext}`;
}

async function collectArchiveConflicts(sources, archivePath, innerDir) {
  const conflicts = [];
  if (!Array.isArray(sources) || sources.length === 0) return conflicts;
  const { exactLower, folderLower } = await getArchiveIndexSets(archivePath);
  const normDir = String(innerDir || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  const MAX_CONFLICTS = 500;
  const seenSources = new Set();

  for (const rawSrc of sources) {
    if (conflicts.length >= MAX_CONFLICTS) break;
    if (typeof rawSrc !== 'string' || !rawSrc) continue;
    const srcResolved = path.resolve(rawSrc);
    const srcNorm = srcResolved.toLowerCase();
    if (seenSources.has(srcNorm)) continue;
    seenSources.add(srcNorm);

    let srcStat;
    try {
      srcStat = isTempExtractPath(srcResolved)
        ? await waitForReadablePath(srcResolved, 8, 120)
        : await fs.stat(srcResolved);
    } catch {
      continue;
    }

    const baseName = path.basename(srcResolved);
    const targetInner = normDir ? `${normDir}/${baseName}` : baseName;
    const targetLower = targetInner.toLowerCase();
    const existingExact = exactLower.get(targetLower);
    const existingIsFolder = folderLower.has(targetLower);

    if (!existingExact && !existingIsFolder) continue;

    const destVirtualPath = path.join(archivePath, ...targetInner.split('/'));
    if (!srcStat.isDirectory() || (!existingIsFolder && existingExact && !existingExact.isDirectory)) {
      conflicts.push({
        id: `${srcResolved}::${destVirtualPath}`,
        name: baseName,
        relativePath: baseName,
        srcPath: srcResolved,
        destPath: destVirtualPath,
        isDirectory: srcStat.isDirectory(),
        srcSize: srcStat.isDirectory() ? 0 : srcStat.size,
        srcMtime: srcStat.mtimeMs,
        destSize: existingIsFolder ? 0 : existingExact ? existingExact.size : 0,
        destMtime: existingExact ? existingExact.modifiedAt : Date.now(),
      });
      continue;
    }

    // Folder merges with existing folder inside archive -> inspect child collisions
    const walkStack = [{ srcDir: srcResolved, innerPrefix: targetInner, relPrefix: baseName }];
    while (walkStack.length > 0 && conflicts.length < MAX_CONFLICTS) {
      const { srcDir, innerPrefix, relPrefix } = walkStack.pop();
      let dirents;
      try {
        dirents = await fs.readdir(srcDir, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const d of dirents) {
        if (conflicts.length >= MAX_CONFLICTS) break;
        if (d.isSymbolicLink()) continue;
        const cSrc = path.join(srcDir, d.name);
        const cInner = `${innerPrefix}/${d.name}`;
        const cRel = `${relPrefix}/${d.name}`;
        const cLower = cInner.toLowerCase();
        const cExistExact = exactLower.get(cLower);
        const cExistFolder = folderLower.has(cLower);
        if (!cExistExact && !cExistFolder) continue;
        let cStat;
        try {
          cStat = await fs.stat(cSrc);
        } catch {
          continue;
        }
        if (cStat.isDirectory() && (cExistFolder || (cExistExact && cExistExact.isDirectory))) {
          walkStack.push({ srcDir: cSrc, innerPrefix: cInner, relPrefix: cRel });
        } else {
          conflicts.push({
            id: `${cSrc}::${path.join(archivePath, ...cInner.split('/'))}`,
            name: d.name,
            relativePath: cRel,
            srcPath: cSrc,
            destPath: path.join(archivePath, ...cInner.split('/')),
            isDirectory: cStat.isDirectory(),
            srcSize: cStat.isDirectory() ? 0 : cStat.size,
            srcMtime: cStat.mtimeMs,
            destSize: cExistFolder ? 0 : cExistExact ? cExistExact.size : 0,
            destMtime: cExistExact ? cExistExact.modifiedAt : Date.now(),
          });
        }
      }
    }
  }

  return conflicts;
}

async function runZipBatchUpdate(archivePath, opsPayload) {
  const psScript = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$arc = $env:QF_ARC_PATH
$ops = ($env:QF_ZIP_OPS | ConvertFrom-Json)
$zip = [System.IO.Compression.ZipFile]::Open($arc, [System.IO.Compression.ZipArchiveMode]::Update)
try {
  if ($ops.deletes) {
    $snap = @($zip.Entries)
    foreach ($delRaw in $ops.deletes) {
      $del = ([string]$delRaw).Replace('\\', '/').Trim('/').ToLowerInvariant()
      if (-not $del) { continue }
      foreach ($e in $snap) {
        if ($null -eq $e) { continue }
        $en = $e.FullName.Replace('\\', '/').Trim('/').ToLowerInvariant()
        if ($en -eq $del -or $en.StartsWith("$del/")) {
          try { $e.Delete() } catch {}
        }
      }
    }
  }

  if ($ops.renames) {
    foreach ($rn in $ops.renames) {
      $oldP = ([string]$rn.oldInner).Replace('\\', '/').Trim('/')
      $newP = ([string]$rn.newInner).Replace('\\', '/').Trim('/')
      if (-not $oldP -or -not $newP -or $oldP -eq $newP) { continue }
      $oldLower = $oldP.ToLowerInvariant()
      $snap = @($zip.Entries)
      foreach ($e in $snap) {
        $rawName = $e.FullName.Replace('\\', '/')
        $isDirEntry = $rawName.EndsWith('/')
        $trimmed = $rawName.Trim('/')
        $trimLower = $trimmed.ToLowerInvariant()
        $targetNew = $null
        if ($trimLower -eq $oldLower) {
          $targetNew = if ($isDirEntry) { "$newP/" } else { $newP }
        } elseif ($trimLower.StartsWith("$oldLower/")) {
          $suffix = $trimmed.Substring($oldP.Length)
          $targetNew = if ($isDirEntry) { "$newP$suffix/" } else { "$newP$suffix" }
        }
        if ($null -eq $targetNew) { continue }

        # Remove collision at targetNew if any
        $targetNewLower = $targetNew.Trim('/').ToLowerInvariant()
        foreach ($col in @($zip.Entries)) {
          if ($col.FullName.Replace('\\', '/').Trim('/').ToLowerInvariant() -eq $targetNewLower -and $col -ne $e) {
            try { $col.Delete() } catch {}
          }
        }

        if ($targetNew.EndsWith('/')) {
          $zip.CreateEntry($targetNew) | Out-Null
          $e.Delete()
        } else {
          $newEntry = $zip.CreateEntry($targetNew, [System.IO.Compression.CompressionLevel]::Optimal)
          $newEntry.LastWriteTime = $e.LastWriteTime
          $inSt = $e.Open()
          $outSt = $newEntry.Open()
          try { $inSt.CopyTo($outSt) } finally { $outSt.Dispose(); $inSt.Dispose() }
          $e.Delete()
        }
      }
    }
  }

  if ($ops.dirs) {
    foreach ($dRaw in $ops.dirs) {
      $d = ([string]$dRaw).Replace('\\', '/').Trim('/')
      if (-not $d) { continue }
      $dirEntry = "$d/"
      $exists = $false
      foreach ($e in @($zip.Entries)) {
        if ($e.FullName.Replace('\\', '/').Trim('/').ToLowerInvariant() -eq $d.ToLowerInvariant()) {
          $exists = $true; break
        }
      }
      if (-not $exists) {
        $zip.CreateEntry($dirEntry) | Out-Null
      }
    }
  }

  if ($ops.files) {
    foreach ($f in $ops.files) {
      $src = [string]$f.srcPath
      $inner = ([string]$f.innerPath).Replace('\\', '/').Trim('/')
      if (-not $src -or -not $inner -or -not (Test-Path -LiteralPath $src)) { continue }
      $innerLower = $inner.ToLowerInvariant()
      foreach ($e in @($zip.Entries)) {
        if ($e.FullName.Replace('\\', '/').Trim('/').ToLowerInvariant() -eq $innerLower) {
          try { $e.Delete() } catch {}
        }
      }
      [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $src, $inner, [System.IO.Compression.CompressionLevel]::Optimal) | Out-Null
    }
  }

  if ($ops.texts) {
    foreach ($t in $ops.texts) {
      $inner = ([string]$t.innerPath).Replace('\\', '/').Trim('/')
      if (-not $inner) { continue }
      $innerLower = $inner.ToLowerInvariant()
      foreach ($e in @($zip.Entries)) {
        if ($e.FullName.Replace('\\', '/').Trim('/').ToLowerInvariant() -eq $innerLower) {
          try { $e.Delete() } catch {}
        }
      }
      $newEntry = $zip.CreateEntry($inner, [System.IO.Compression.CompressionLevel]::Optimal)
      $bytes = [System.Text.Encoding]::UTF8.GetBytes([string]$t.text)
      $st = $newEntry.Open()
      try { $st.Write($bytes, 0, $bytes.Length) } finally { $st.Dispose() }
    }
  }
} finally {
  $zip.Dispose()
}
`;
  const encoded = Buffer.from(psScript, 'utf16le').toString('base64');
  await new Promise((resolve, reject) => {
    exec(
      `powershell -NoProfile -EncodedCommand ${encoded}`,
      {
        env: {
          ...process.env,
          QF_ARC_PATH: archivePath,
          QF_ZIP_OPS: JSON.stringify(opsPayload),
        },
        maxBuffer: 16 * 1024 * 1024,
      },
      (err, _stdout, stderr) => (err ? reject(stderr || err.message) : resolve(true))
    );
  });
  invalidateArchiveCache(archivePath);
}

async function archiveStageAndPack(archivePath, dirs, files, texts = []) {
  const ext = path.extname(archivePath).toLowerCase();
  const tools = findArchiveTools();
  const stageRoot = path.join(
    os.tmpdir(),
    `QuickFiles-ArcPack-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
  );
  await ensureDirSafe(stageRoot);
  try {
    for (const d of dirs) {
      const segs = String(d).replace(/\\/g, '/').split('/').filter(Boolean);
      if (segs.length > 0) await ensureDirSafe(path.join(stageRoot, ...segs));
    }
    for (const f of files) {
      const segs = String(f.innerPath).replace(/\\/g, '/').split('/').filter(Boolean);
      if (segs.length === 0) continue;
      const outPath = path.join(stageRoot, ...segs);
      await ensureDirSafe(path.dirname(outPath));
      await fs.copyFile(f.srcPath, outPath);
    }
    for (const t of texts) {
      const segs = String(t.innerPath).replace(/\\/g, '/').split('/').filter(Boolean);
      if (segs.length === 0) continue;
      const outPath = path.join(stageRoot, ...segs);
      await ensureDirSafe(path.dirname(outPath));
      await fs.writeFile(outPath, t.text, 'utf8');
    }

    if (ext === '.7z' && tools.sevenZip) {
      await runExecFile(tools.sevenZip, ['a', '-y', archivePath, '.'], stageRoot);
    } else if (ext === '.rar' && tools.rarExe) {
      await runExecFile(tools.rarExe, ['a', '-r', '-ep1', '-o+', archivePath, '*'], stageRoot);
    } else if (ext === '.rar' && tools.winrar) {
      await runExecFile(tools.winrar, ['a', '-ibck', '-r', '-ep1', '-o+', archivePath, '*'], stageRoot);
    } else {
      throw new Error('Kein unterstütztes Schreibwerkzeug für dieses Archiv gefunden.');
    }
    invalidateArchiveCache(archivePath);
  } finally {
    fs.rm(stageRoot, { recursive: true, force: true }).catch(() => {});
  }
}

async function archiveAddFilesDirect(archivePath, files, dirs = []) {
  const ext = path.extname(archivePath).toLowerCase();
  if (ext === '.zip') {
    await runZipBatchUpdate(archivePath, { dirs, files });
  } else {
    await archiveStageAndPack(archivePath, dirs, files, []);
  }
}

async function archiveCreateDirectory(archivePath, innerPath) {
  const ext = path.extname(archivePath).toLowerCase();
  if (ext === '.zip') {
    await runZipBatchUpdate(archivePath, { dirs: [innerPath] });
  } else {
    await archiveStageAndPack(archivePath, [innerPath], [], []);
  }
}

async function archiveWriteTextEntry(archivePath, innerPath, text) {
  const ext = path.extname(archivePath).toLowerCase();
  if (ext === '.zip') {
    await runZipBatchUpdate(archivePath, { texts: [{ innerPath, text }] });
  } else {
    await archiveStageAndPack(archivePath, [], [], [{ innerPath, text }]);
  }
}

async function archiveDeleteEntries(archivePath, innerPaths) {
  const cleanTargets = (innerPaths || [])
    .map((p) => String(p || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, ''))
    .filter(Boolean);
  if (cleanTargets.length === 0) return;

  const ext = path.extname(archivePath).toLowerCase();
  if (ext === '.zip') {
    await runZipBatchUpdate(archivePath, { deletes: cleanTargets });
    return;
  }

  const tools = findArchiveTools();
  const entries = await listArchiveEntriesFull(archivePath);
  const toDelete = [];
  for (const item of entries) {
    const raw = String(item.name || '').replace(/\\/g, '/').replace(/^\.\//, '');
    const trimmed = raw.replace(/^\/+|\/+$/g, '');
    if (!trimmed) continue;
    const lower = trimmed.toLowerCase();
    if (cleanTargets.some((t) => lower === t.toLowerCase() || lower.startsWith(`${t.toLowerCase()}/`))) {
      toDelete.push(item.name);
    }
  }
  const uniqueTargets = Array.from(new Set(toDelete.length > 0 ? toDelete : cleanTargets));
  if (ext === '.7z' && tools.sevenZip) {
    await runExecFile(tools.sevenZip, ['d', '-y', archivePath, ...uniqueTargets], path.dirname(archivePath));
  } else if (ext === '.rar' && tools.rarExe) {
    await runExecFile(tools.rarExe, ['d', archivePath, ...uniqueTargets], path.dirname(archivePath));
  } else if (ext === '.rar' && tools.winrar) {
    await runExecFile(tools.winrar, ['d', '-ibck', archivePath, ...uniqueTargets], path.dirname(archivePath));
  } else {
    throw new Error('Dieses Archivformat kann nicht bearbeitet werden.');
  }
  invalidateArchiveCache(archivePath);
}

async function archiveRenameEntry(archivePath, oldInnerPath, newInnerPath) {
  const cleanOld = String(oldInnerPath || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  const cleanNew = String(newInnerPath || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  if (!cleanOld || !cleanNew || cleanOld === cleanNew) return;

  const ext = path.extname(archivePath).toLowerCase();
  if (ext === '.zip') {
    await runZipBatchUpdate(archivePath, { renames: [{ oldInner: cleanOld, newInner: cleanNew }] });
    return;
  }

  const tools = findArchiveTools();
  const entries = await listArchiveEntriesFull(archivePath);
  const oldLower = cleanOld.toLowerCase();
  const pairs = [];
  const filePairs = [];
  const dirPairs = [];

  for (const item of entries) {
    const trimmed = String(item.name || '').replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+|\/+$/g, '');
    if (!trimmed) continue;
    const lower = trimmed.toLowerCase();
    let mapped = null;
    if (lower === oldLower) {
      mapped = cleanNew;
    } else if (lower.startsWith(`${oldLower}/`)) {
      mapped = `${cleanNew}${trimmed.slice(cleanOld.length)}`;
    }
    if (!mapped) continue;
    if (item.isDirectory) {
      dirPairs.push([trimmed, mapped]);
    } else {
      filePairs.push([trimmed, mapped]);
    }
  }

  for (const [o, n] of filePairs) pairs.push(o, n);
  // Rename deeper directories before parent directories
  dirPairs.sort((a, b) => b[0].length - a[0].length);
  for (const [o, n] of dirPairs) pairs.push(o, n);

  if (pairs.length === 0) return;

  if (ext === '.7z' && tools.sevenZip) {
    await runExecFile(tools.sevenZip, ['rn', '-y', archivePath, ...pairs], path.dirname(archivePath));
  } else if (ext === '.rar' && tools.rarExe) {
    for (let i = 0; i < pairs.length; i += 2) {
      await runExecFile(tools.rarExe, ['rn', archivePath, pairs[i], pairs[i + 1]], path.dirname(archivePath));
    }
  } else if (ext === '.rar' && tools.winrar) {
    for (let i = 0; i < pairs.length; i += 2) {
      await runExecFile(tools.winrar, ['rn', '-ibck', archivePath, pairs[i], pairs[i + 1]], path.dirname(archivePath));
    }
  } else {
    throw new Error('Dieses Archivformat kann nicht umbenannt werden.');
  }
  invalidateArchiveCache(archivePath);
}

async function runArchiveAddTransfer({
  state,
  emit,
  sources,
  archivePath,
  innerDir,
  mode,
  conflictPolicy,
  conflictDecisions,
}) {
  const { exactLower, folderLower, allLower } = await getArchiveIndexSets(archivePath);
  const normDir = String(innerDir || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  const deletes = [];
  const dirs = [];
  const filesToAdd = [];
  const sourcesToDeleteAfter = [];
  const seenSources = new Set();

  for (const rawSrc of sources) {
    if (state.cancelled) break;
    if (typeof rawSrc !== 'string' || !rawSrc) continue;
    const srcResolved = path.resolve(rawSrc);
    const srcNorm = srcResolved.toLowerCase();
    if (seenSources.has(srcNorm)) continue;
    seenSources.add(srcNorm);

    // Prevent packing an archive into itself
    if (srcNorm === archivePath.toLowerCase()) continue;

    const isTemp = isTempExtractPath(srcResolved);
    let rootStat;
    try {
      rootStat =
        mode === 'import' || isTemp
          ? await waitForReadablePath(srcResolved, 8, 130)
          : await fs.stat(srcResolved);
    } catch {
      continue;
    }

    const baseName = path.basename(srcResolved);
    let targetInner = normDir ? `${normDir}/${baseName}` : baseName;
    const targetLower = targetInner.toLowerCase();
    const existingExact = exactLower.get(targetLower);
    const existingFolder = folderLower.has(targetLower);
    const destExists = Boolean(existingExact || existingFolder);
    const rootDecision = getConflictDecision(srcResolved, conflictDecisions, conflictPolicy);

    if (!rootStat.isDirectory()) {
      if (destExists) {
        if (rootDecision === 'skip') continue;
        if (rootDecision === 'rename') {
          targetInner = getUniqueArchiveInnerPath(allLower, normDir, baseName);
          allLower.add(targetInner.toLowerCase());
        } else if (existingFolder) {
          deletes.push(targetInner);
        }
      }
      state.totalFiles += 1;
      state.totalBytes += rootStat.size;
      filesToAdd.push({ srcPath: srcResolved, innerPath: targetInner });
      if (mode === 'move' && !isTemp) sourcesToDeleteAfter.push(srcResolved);
    } else {
      if (existingExact && !existingExact.isDirectory) {
        if (rootDecision === 'skip') continue;
        if (rootDecision === 'rename') {
          targetInner = getUniqueArchiveInnerPath(allLower, normDir, baseName);
          allLower.add(targetInner.toLowerCase());
        } else {
          deletes.push(targetInner);
        }
      } else if (
        destExists &&
        rootDecision === 'rename' &&
        Object.keys(conflictDecisions || {}).length === 0 &&
        conflictPolicy === 'rename'
      ) {
        targetInner = getUniqueArchiveInnerPath(allLower, normDir, baseName);
        allLower.add(targetInner.toLowerCase());
      }

      dirs.push(targetInner);
      const walkStack = [{ srcDir: srcResolved, innerPrefix: targetInner }];
      let anySkipped = false;
      while (walkStack.length > 0) {
        if (state.cancelled) break;
        const { srcDir, innerPrefix } = walkStack.pop();
        let dirents;
        try {
          dirents = await fs.readdir(srcDir, { withFileTypes: true });
        } catch {
          continue;
        }
        for (const d of dirents) {
          if (d.isSymbolicLink()) continue;
          const childSrc = path.join(srcDir, d.name);
          let childInner = `${innerPrefix}/${d.name}`;
          try {
            const st = await fs.stat(childSrc);
            if (st.isDirectory()) {
              dirs.push(childInner);
              walkStack.push({ srcDir: childSrc, innerPrefix: childInner });
            } else {
              const cLower = childInner.toLowerCase();
              if (exactLower.has(cLower) || folderLower.has(cLower)) {
                const dec = getConflictDecision(childSrc, conflictDecisions, conflictPolicy);
                if (dec === 'skip') {
                  anySkipped = true;
                  continue;
                }
                if (dec === 'rename') {
                  childInner = getUniqueArchiveInnerPath(allLower, innerPrefix, d.name);
                  allLower.add(childInner.toLowerCase());
                } else if (folderLower.has(cLower)) {
                  deletes.push(childInner);
                }
              }
              state.totalFiles += 1;
              state.totalBytes += st.size;
              filesToAdd.push({ srcPath: childSrc, innerPath: childInner });
            }
          } catch {}
        }
      }
      if (mode === 'move' && !isTemp && !anySkipped) {
        sourcesToDeleteAfter.push(srcResolved);
      }
    }
  }

  if (state.cancelled) {
    state.status = 'cancelled';
    emit(true);
    return;
  }

  state.status = 'running';
  state.currentFile =
    filesToAdd[0]?.innerPath || path.basename(archivePath);
  emit(true);

  if (deletes.length > 0 || dirs.length > 0 || filesToAdd.length > 0) {
    const ext = path.extname(archivePath).toLowerCase();
    if (ext === '.zip') {
      await runZipBatchUpdate(archivePath, { deletes, dirs, files: filesToAdd });
    } else {
      if (deletes.length > 0) {
        await archiveDeleteEntries(archivePath, deletes);
      }
      await archiveStageAndPack(archivePath, dirs, filesToAdd, []);
    }
  }

  for (const s of sourcesToDeleteAfter) {
    try {
      await fs.rm(s, { recursive: true, force: true });
    } catch {}
  }

  state.status = 'done';
  state.transferredBytes = state.totalBytes;
  state.processedFiles = state.totalFiles;
  emit(true);
}

async function extractSpecificArchiveEntries(archivePath, innerPaths, destDir) {
  const targetOutDir =
    destDir && String(destDir).trim()
      ? destDir
      : path.join(os.tmpdir(), `QuickFiles-ArcStage-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`);
  const resolvedDest = await ensureDirSafe(targetOutDir);
  const ext = path.extname(archivePath).toLowerCase();
  const tools = findArchiveTools();
  const normTargets = (innerPaths || [])
    .map((p) => String(p || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, ''))
    .filter(Boolean);
  if (normTargets.length === 0) return [];

  if (ext === '.zip' && process.platform === 'win32') {
    const psScript = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.IO.Compression.FileSystem
$arc = $env:QF_ARC_PATH
$dst = $env:QF_OUT_DIR
$targets = ($env:QF_TARGETS | ConvertFrom-Json)
$z = [System.IO.Compression.ZipFile]::OpenRead($arc)
try {
  foreach ($entry in $z.Entries) {
    $norm = $entry.FullName.Replace('\\', '/').Trim('/')
    if (-not $norm) { continue }
    $match = $false
    foreach ($t in $targets) {
      if ($norm -eq $t -or $norm.StartsWith("$t/")) { $match = $true; break }
    }
    if (-not $match) { continue }
    $outPath = Join-Path $dst ($norm.Replace('/', '\\'))
    if ($entry.FullName.EndsWith('/') -or $entry.FullName.EndsWith('\\')) {
      New-Item -ItemType Directory -Path $outPath -Force | Out-Null
    } else {
      $parent = Split-Path -Parent $outPath
      if ($parent) { New-Item -ItemType Directory -Path $parent -Force | Out-Null }
      [System.IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $outPath, $true)
    }
  }
} finally { $z.Dispose() }
`;
    const encoded = Buffer.from(psScript, 'utf16le').toString('base64');
    await new Promise((resolve, reject) => {
      exec(
        `powershell -NoProfile -EncodedCommand ${encoded}`,
        {
          env: {
            ...process.env,
            QF_ARC_PATH: archivePath,
            QF_OUT_DIR: resolvedDest,
            QF_TARGETS: JSON.stringify(normTargets),
          },
          maxBuffer: 8 * 1024 * 1024,
        },
        (err, _stdout, stderr) => (err ? reject(stderr || err.message) : resolve(true))
      );
    });
  } else if (ext === '.rar' && tools.unrar) {
    await runExecFile(
      tools.unrar,
      ['x', '-o+', archivePath, ...normTargets, resolvedDest],
      resolvedDest
    );
  } else if (tools.sevenZip) {
    await runExecFile(
      tools.sevenZip,
      ['x', '-y', `-o${resolvedDest}`, archivePath, ...normTargets],
      resolvedDest
    );
  } else if (tools.tarExe || process.platform !== 'win32') {
    const tarBin = process.platform === 'win32' ? tools.tarExe : 'tar';
    await runExecFile(
      tarBin,
      ['-xf', archivePath, '-C', resolvedDest, ...normTargets],
      resolvedDest
    );
  } else {
    throw new Error('Kein unterstütztes Archiv-Werkzeug gefunden.');
  }

  return normTargets.map((t) => path.join(resolvedDest, ...t.split('/')));
}

ipcMain.handle('fs:listArchive', async (_event, archivePath) => {
  return listArchiveEntriesFull(archivePath);
});

ipcMain.handle('fs:extractArchiveEntries', async (_event, archivePath, innerPaths, destDir) => {
  return extractSpecificArchiveEntries(archivePath, innerPaths, destDir);
});

ipcMain.handle('fs:openArchiveEntry', async (_event, archivePath, innerPath) => {
  const hash = Buffer.from(archivePath).toString('base64url').slice(0, 18);
  const viewDir = path.join(os.tmpdir(), 'QuickFiles-ArchiveView', hash);
  const extracted = await extractSpecificArchiveEntries(archivePath, [innerPath], viewDir);
  const tempPath = extracted[0] || path.join(viewDir, ...String(innerPath).split('/'));
  let isDirectory = false;
  try {
    const st = await fs.stat(tempPath);
    isDirectory = st.isDirectory();
  } catch {}
  return { tempPath, isDirectory };
});

let shellNewCache = null;

ipcMain.handle('fs:getShellNewItems', async () => {
  if (process.platform !== 'win32') return [];
  if (shellNewCache) return shellNewCache;

  const psScript = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$cr = [Microsoft.Win32.Registry]::ClassesRoot
$items = @()
foreach ($ext in $cr.GetSubKeyNames()) {
  if (-not $ext.StartsWith('.')) { continue }
  $extKey = $cr.OpenSubKey($ext)
  if (-not $extKey) { continue }
  $progId = [string]$extKey.GetValue('')
  $snKey = $extKey.OpenSubKey('ShellNew')
  if (-not $snKey -and $progId) {
    $snKey = $extKey.OpenSubKey("$progId\\ShellNew")
  }
  if (-not $snKey) { $extKey.Dispose(); continue }

  $valNames = $snKey.GetValueNames()
  $kind = $null
  $templateFile = $null
  $dataBase64 = $null

  if ($valNames -contains 'FileName') {
    $kind = 'filename'
    $templateFile = [string]$snKey.GetValue('FileName')
  } elseif ($valNames -contains 'Data') {
    $kind = 'data'
    $raw = $snKey.GetValue('Data')
    if ($raw -is [byte[]]) {
      $dataBase64 = [Convert]::ToBase64String($raw)
    } else {
      $dataBase64 = [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes([string]$raw))
    }
  } elseif ($valNames -contains 'NullFile') {
    $kind = 'nullfile'
  } elseif ($valNames -contains 'Command') {
    $kind = 'command'
  }

  if ($kind) {
    $label = $null
    $itemName = [string]$snKey.GetValue('ItemName')
    if ($itemName -and -not $itemName.StartsWith('@')) {
      $label = $itemName
    }
    if (-not $label -and $progId) {
      $pKey = $cr.OpenSubKey($progId)
      if ($pKey) {
        $friendly = [string]$pKey.GetValue('')
        if ($friendly) { $label = $friendly }
        $pKey.Dispose()
      }
    }
    if (-not $label) {
      $label = ($ext.TrimStart('.').ToUpper() + '-Datei')
    }
    $items += [PSCustomObject]@{
      id = "shellnew-$ext"
      extension = $ext
      label = "$label ($ext)"
      kind = $kind
      templateFile = $templateFile
      dataBase64 = $dataBase64
    }
  }
  $snKey.Dispose()
  $extKey.Dispose()
}
$items | Sort-Object label | ConvertTo-Json -Compress
`;

  return new Promise((resolve) => {
    const encoded = Buffer.from(psScript, 'utf16le').toString('base64');
    exec(
      `powershell -NoProfile -EncodedCommand ${encoded}`,
      { maxBuffer: 4 * 1024 * 1024 },
      (error, stdout) => {
        if (error || !stdout.trim()) {
          resolve([]);
          return;
        }
        try {
          const parsed = JSON.parse(stdout.trim());
          shellNewCache = Array.isArray(parsed) ? parsed : [parsed];
          resolve(shellNewCache);
        } catch {
          resolve([]);
        }
      }
    );
  });
});

ipcMain.handle('fs:createFromShellNew', async (_event, targetDir, item) => {
  const cleanLabel = String(item.label || 'Neue Datei')
    .replace(/\s*\([^)]*\)$/, '')
    .replace(/[<>:"/\\|?*]/g, '')
    .trim();
  const base = cleanLabel.startsWith('Neu') ? cleanLabel : `Neu ${cleanLabel}`;
  const ext = item.extension || '';

  const arcCtx = await resolveArchiveContext(targetDir);
  if (arcCtx.isArchive && arcCtx.archivePath) {
    if (!arcCtx.writable) throw new Error('Dieses Archivformat ist schreibgeschützt.');
    const { allLower } = await getArchiveIndexSets(arcCtx.archivePath);
    const uniqueInner = getUniqueArchiveInnerPath(allLower, arcCtx.innerPath || '', `${base}${ext}`);
    const stageDir = path.join(os.tmpdir(), `QuickFiles-ShellNew-${Date.now()}`);
    await ensureDirSafe(stageDir);
    const stagedFile = path.join(stageDir, path.posix.basename(uniqueInner));
    try {
      if (item.kind === 'filename' && item.templateFile) {
        const candidates = [
          item.templateFile,
          path.join(process.env.WINDIR || 'C:\\Windows', 'ShellNew', item.templateFile),
          path.join(process.env.APPDATA || '', 'Microsoft', 'Windows', 'Templates', item.templateFile),
          path.join(process.env.ProgramData || 'C:\\ProgramData', 'Microsoft', 'Windows', 'Templates', item.templateFile),
        ];
        const found = candidates.find((c) => c && fsSync.existsSync(c));
        if (found) await fs.copyFile(found, stagedFile);
        else await fs.writeFile(stagedFile, '');
      } else if (item.kind === 'data' && item.dataBase64) {
        await fs.writeFile(stagedFile, Buffer.from(item.dataBase64, 'base64'));
      } else {
        await fs.writeFile(stagedFile, '');
      }
      await archiveAddFilesDirect(arcCtx.archivePath, [{ srcPath: stagedFile, innerPath: uniqueInner }]);
      return path.join(targetDir, path.posix.basename(uniqueInner));
    } finally {
      fs.rm(stageDir, { recursive: true, force: true }).catch(() => {});
    }
  }

  let fileName = `${base}${ext}`;
  let idx = 2;
  while (fsSync.existsSync(path.join(targetDir, fileName))) {
    fileName = `${base} (${idx})${ext}`;
    idx++;
  }
  const destPath = path.join(targetDir, fileName);

  if (item.kind === 'filename' && item.templateFile) {
    const candidates = [
      item.templateFile,
      path.join(process.env.WINDIR || 'C:\\Windows', 'ShellNew', item.templateFile),
      path.join(process.env.APPDATA || '', 'Microsoft', 'Windows', 'Templates', item.templateFile),
      path.join(process.env.ProgramData || 'C:\\ProgramData', 'Microsoft', 'Windows', 'Templates', item.templateFile),
    ];
    const found = candidates.find((c) => c && fsSync.existsSync(c));
    if (found) {
      await fs.copyFile(found, destPath);
      return destPath;
    }
  }

  if (item.kind === 'data' && item.dataBase64) {
    await fs.writeFile(destPath, Buffer.from(item.dataBase64, 'base64'));
    return destPath;
  }

  await fs.writeFile(destPath, '');
  return destPath;
});

/* ---------------- Windows System Clipboard (CF_HDROP + Virtual Archive Streams) ---------------- */
let lastQfClipboardState = { seq: 0, mode: 'copy', paths: [] };

const CLIPBOARD_READER_CSHARP = `
using System;
using System.IO;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Runtime.InteropServices.ComTypes;
using System.Windows.Forms;

public static class QFClipboardNative {
  [DllImport("user32.dll")]
  public static extern uint GetClipboardSequenceNumber();

  [DllImport("ole32.dll")]
  private static extern void ReleaseStgMedium(ref STGMEDIUM pmedium);

  [DllImport("kernel32.dll")]
  private static extern IntPtr GlobalLock(IntPtr hMem);

  [DllImport("kernel32.dll")]
  [return: MarshalAs(UnmanagedType.Bool)]
  private static extern bool GlobalUnlock(IntPtr hMem);

  [DllImport("kernel32.dll")]
  private static extern UIntPtr GlobalSize(IntPtr hMem);

  public static string[] ReadVirtualFileDescriptors(string stageDir, out bool found) {
    found = false;
    var results = new List<string>();
    var rootSet = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

    var doObj = Clipboard.GetDataObject();
    if (doObj == null) return results.ToArray();

    bool isUnicode = doObj.GetDataPresent("FileGroupDescriptorW");
    bool isAnsi = !isUnicode && doObj.GetDataPresent("FileGroupDescriptor");
    if (!isUnicode && !isAnsi) return results.ToArray();

    var descStream = doObj.GetData(isUnicode ? "FileGroupDescriptorW" : "FileGroupDescriptor") as MemoryStream;
    if (descStream == null) return results.ToArray();

    byte[] descBytes = descStream.ToArray();
    if (descBytes.Length < 4) return results.ToArray();

    int count = BitConverter.ToInt32(descBytes, 0);
    if (count <= 0 || count > 20000) return results.ToArray();

    var comDo = doObj as System.Runtime.InteropServices.ComTypes.IDataObject;
    if (comDo == null) return results.ToArray();

    Directory.CreateDirectory(stageDir);
    found = true;

    int itemSize = isUnicode ? 592 : 332;
    short cfContents = (short)(DataFormats.GetFormat("FileContents").Id);

    for (int i = 0; i < count; i++) {
      int offset = 4 + i * itemSize;
      if (offset + itemSize > descBytes.Length) break;

      uint dwFlags = BitConverter.ToUInt32(descBytes, offset);
      uint dwAttrs = BitConverter.ToUInt32(descBytes, offset + 4);

      string relRaw;
      if (isUnicode) {
        int nameOffset = offset + 72;
        int maxBytes = 520;
        int lenBytes = 0;
        while (lenBytes + 1 < maxBytes && (descBytes[nameOffset + lenBytes] != 0 || descBytes[nameOffset + lenBytes + 1] != 0)) {
          lenBytes += 2;
        }
        relRaw = Encoding.Unicode.GetString(descBytes, nameOffset, lenBytes);
      } else {
        int nameOffset = offset + 72;
        int lenBytes = 0;
        while (lenBytes < 260 && descBytes[nameOffset + lenBytes] != 0) lenBytes++;
        relRaw = Encoding.Default.GetString(descBytes, nameOffset, lenBytes);
      }

      if (string.IsNullOrWhiteSpace(relRaw)) continue;
      string cleanRel = relRaw.Replace('/', '\\\\').TrimStart('\\\\');
      if (cleanRel.Contains("..")) continue;

      string outPath = Path.Combine(stageDir, cleanRel);
      string firstSeg = cleanRel.Split('\\\\')[0];
      if (!string.IsNullOrEmpty(firstSeg)) {
        string topRoot = Path.Combine(stageDir, firstSeg);
        if (rootSet.Add(topRoot)) results.Add(topRoot);
      }

      bool isDir = ((dwFlags & 0x04) != 0 && (dwAttrs & 0x10) != 0) || relRaw.EndsWith("\\\\") || relRaw.EndsWith("/");
      if (isDir) {
        Directory.CreateDirectory(outPath);
        continue;
      }

      string parentDir = Path.GetDirectoryName(outPath);
      if (!string.IsNullOrEmpty(parentDir)) Directory.CreateDirectory(parentDir);

      var fmt = new FORMATETC {
        cfFormat = cfContents,
        ptd = IntPtr.Zero,
        dwAspect = DVASPECT.DVASPECT_CONTENT,
        lindex = i,
        tymed = TYMED.TYMED_ISTREAM | TYMED.TYMED_HGLOBAL
      };

      var stg = new STGMEDIUM();
      try {
        comDo.GetData(ref fmt, out stg);
        if (stg.tymed == TYMED.TYMED_ISTREAM && stg.unionmember != IntPtr.Zero) {
          var istream = Marshal.GetObjectForIUnknown(stg.unionmember) as IStream;
          if (istream != null) {
            using (var fs = new FileStream(outPath, FileMode.Create, FileAccess.Write)) {
              byte[] buf = new byte[65536];
              IntPtr pcbRead = Marshal.AllocCoTaskMem(4);
              try {
                while (true) {
                  Marshal.WriteInt32(pcbRead, 0);
                  istream.Read(buf, buf.Length, pcbRead);
                  int read = Marshal.ReadInt32(pcbRead);
                  if (read <= 0) break;
                  fs.Write(buf, 0, read);
                }
              } finally {
                Marshal.FreeCoTaskMem(pcbRead);
              }
            }
          }
        } else if (stg.tymed == TYMED.TYMED_HGLOBAL && stg.unionmember != IntPtr.Zero) {
          IntPtr ptr = GlobalLock(stg.unionmember);
          if (ptr != IntPtr.Zero) {
            try {
              int len = (int)GlobalSize(stg.unionmember).ToUInt64();
              byte[] buf = new byte[len];
              Marshal.Copy(ptr, buf, 0, len);
              File.WriteAllBytes(outPath, buf);
            } finally {
              GlobalUnlock(stg.unionmember);
            }
          }
        }
      } catch {
        // fallback create empty only if stream failed completely
      } finally {
        ReleaseStgMedium(ref stg);
      }
    }

    return results.ToArray();
  }
}
`;

function runPowerShellSta(psBody, envVars = {}) {
  if (process.platform !== 'win32') return Promise.resolve('');
  const encoded = Buffer.from(psBody, 'utf16le').toString('base64');
  return new Promise((resolve) => {
    exec(
      `powershell -NoProfile -STA -EncodedCommand ${encoded}`,
      { env: { ...process.env, ...envVars }, maxBuffer: 8 * 1024 * 1024 },
      (_error, stdout) => resolve((stdout || '').trim())
    );
  });
}

ipcMain.handle('fs:getClipboardSeq', async () => {
  if (process.platform !== 'win32') return 0;
  const out = await runPowerShellSta(`
Add-Type -TypeDefinition 'using System.Runtime.InteropServices; public class QFClipSeq { [DllImport("user32.dll")] public static extern uint GetClipboardSequenceNumber(); }'
[QFClipSeq]::GetClipboardSequenceNumber()
`);
  return Number(out) || 0;
});

ipcMain.handle('fs:writeSystemClipboard', async (_event, filePaths, mode = 'copy') => {
  if (process.platform !== 'win32' || !Array.isArray(filePaths) || filePaths.length === 0) {
    return { ok: false, seq: 0 };
  }
  const psScript = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Windows.Forms
Add-Type -TypeDefinition 'using System.Runtime.InteropServices; public class QFClipSeqW { [DllImport("user32.dll")] public static extern uint GetClipboardSequenceNumber(); }'
$paths = ($env:QF_CLIP_PATHS | ConvertFrom-Json)
$isCut = $env:QF_CLIP_MODE -eq 'cut'
$sc = New-Object System.Collections.Specialized.StringCollection
foreach ($p in $paths) {
  if ($p) { [void]$sc.Add([string]$p) }
}
if ($sc.Count -gt 0) {
  $do = New-Object System.Windows.Forms.DataObject
  $do.SetFileDropList($sc)
  $effByte = if ($isCut) { [byte]2 } else { [byte]5 }
  $ms = New-Object System.IO.MemoryStream(,([byte[]]@($effByte, 0, 0, 0)))
  $do.SetData('Preferred DropEffect', $ms)
  [System.Windows.Forms.Clipboard]::SetDataObject($do, $true)
}
[QFClipSeqW]::GetClipboardSequenceNumber()
`;
  const out = await runPowerShellSta(psScript, {
    QF_CLIP_PATHS: JSON.stringify(filePaths),
    QF_CLIP_MODE: mode === 'cut' || mode === 'move' ? 'cut' : 'copy',
  });
  const seq = Number(out) || 0;
  lastQfClipboardState = {
    seq,
    mode: mode === 'cut' || mode === 'move' ? 'move' : 'copy',
    paths: filePaths,
  };
  return { ok: seq > 0, seq };
});

ipcMain.handle('fs:readSystemClipboard', async () => {
  if (process.platform !== 'win32') {
    return { kind: 'none', paths: [], mode: 'copy', seq: 0 };
  }

  const stageDir = path.join(os.tmpdir(), `QuickFiles-Clip-${Date.now()}`);
  const psScript = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Windows.Forms
Add-Type -ReferencedAssemblies System.Windows.Forms -TypeDefinition @'
${CLIPBOARD_READER_CSHARP}
'@

$seq = [QFClipboardNative]::GetClipboardSequenceNumber()
$mode = 'copy'
$doObj = [System.Windows.Forms.Clipboard]::GetDataObject()
if ($doObj -ne $null -and $doObj.GetDataPresent('Preferred DropEffect')) {
  try {
    $effStream = $doObj.GetData('Preferred DropEffect')
    if ($effStream -is [System.IO.Stream]) {
      $buf = New-Object byte[] 4
      $read = $effStream.Read($buf, 0, 4)
      if ($read -ge 1 -and (($buf[0] -band 2) -ne 0)) { $mode = 'move' }
    }
  } catch {}
}

$paths = @()
$stagedDir = $null

if ([System.Windows.Forms.Clipboard]::ContainsFileDropList()) {
  $dropList = [System.Windows.Forms.Clipboard]::GetFileDropList()
  foreach ($item in $dropList) {
    if ($item) { $paths += [string]$item }
  }
} else {
  $foundVirtual = $false
  $virtualPaths = [QFClipboardNative]::ReadVirtualFileDescriptors($env:QF_STAGE_DIR, [ref]$foundVirtual)
  if ($foundVirtual -and $virtualPaths.Length -gt 0) {
    foreach ($vp in $virtualPaths) { $paths += [string]$vp }
    $stagedDir = $env:QF_STAGE_DIR
  }
}

[PSCustomObject]@{
  kind = if ($paths.Count -gt 0) { 'files' } else { 'none' }
  paths = $paths
  mode = $mode
  seq = [long]$seq
  stagedTempDir = $stagedDir
} | ConvertTo-Json -Compress
`;

  const stdout = await runPowerShellSta(psScript, { QF_STAGE_DIR: stageDir });
  if (!stdout) {
    return { kind: 'none', paths: [], mode: 'copy', seq: 0 };
  }
  try {
    const parsed = JSON.parse(stdout);
    const paths = Array.isArray(parsed.paths)
      ? parsed.paths.filter(Boolean)
      : parsed.paths
      ? [parsed.paths]
      : [];
    const seq = Number(parsed.seq) || 0;
    let mode = parsed.mode === 'move' ? 'move' : 'copy';
    if (seq > 0 && seq === lastQfClipboardState.seq && lastQfClipboardState.mode === 'move') {
      mode = 'move';
    }
    return {
      kind: paths.length > 0 ? 'files' : 'none',
      paths,
      mode,
      seq,
      stagedTempDir: parsed.stagedTempDir || undefined,
    };
  } catch {
    return { kind: 'none', paths: [], mode: 'copy', seq: 0 };
  }
});

ipcMain.handle('fs:cleanupTempDir', async (_event, dirPath) => {
  if (typeof dirPath !== 'string' || !dirPath || !isTempExtractPath(dirPath)) return false;
  try {
    await fs.rm(dirPath, { recursive: true, force: true });
    return true;
  } catch {
    return false;
  }
});

ipcMain.handle('fs:deleteWithProgress', async (event, id, targetPaths) => {
  const pathsList = Array.isArray(targetPaths) ? targetPaths.filter(Boolean) : [];
  const taskId = id || `del-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const state = { cancelled: false };
  activeTransfers.set(taskId, state);

  const firstParent = pathsList[0] ? path.dirname(pathsList[0]) : '';
  const task = {
    id: taskId,
    mode: 'delete',
    status: 'scanning',
    destDir: firstParent,
    destLabel: path.basename(firstParent) || firstParent || 'Papierkorb',
    currentFile: 'Vorbereiten…',
    transferredBytes: 0,
    totalBytes: 0,
    processedFiles: 0,
    totalFiles: pathsList.length,
    bytesPerSec: 0,
    startedAt: Date.now(),
  };

  let lastEmitAt = 0;
  const emitProgress = (force = false) => {
    const now = Date.now();
    if (!force && now - lastEmitAt < 90) return;
    lastEmitAt = now;
    try {
      if (!event.sender.isDestroyed()) {
        event.sender.send('fs:transferProgress', { ...task });
      }
    } catch {}
  };
  emitProgress(true);

  try {
    // Check if deleting archive entries
    const archiveBatches = new Map();
    const diskTargets = [];
    for (const tp of pathsList) {
      const arcCtx = await resolveArchiveContext(tp);
      if (arcCtx.isArchive && arcCtx.archivePath && arcCtx.innerPath) {
        if (!arcCtx.writable) throw new Error('Dieses Archivformat ist schreibgeschützt.');
        const arr = archiveBatches.get(arcCtx.archivePath) || [];
        arr.push(arcCtx.innerPath);
        archiveBatches.set(arcCtx.archivePath, arr);
      } else {
        diskTargets.push(tp);
      }
    }

    task.status = 'running';
    task.totalFiles = archiveBatches.size + diskTargets.length;
    emitProgress(true);

    for (const [arcPath, innerList] of archiveBatches.entries()) {
      if (state.cancelled) {
        task.status = 'cancelled';
        emitProgress(true);
        return { ...task };
      }
      task.currentFile = `${path.basename(arcPath)} (${innerList.length} Einträge)`;
      emitProgress(true);
      await archiveDeleteEntries(arcPath, innerList);
      task.processedFiles += 1;
    }

    for (const tp of diskTargets) {
      if (state.cancelled) {
        task.status = 'cancelled';
        emitProgress(true);
        return { ...task };
      }
      task.currentFile = path.basename(tp) || tp;
      emitProgress();
      try {
        await shell.trashItem(tp);
      } catch {
        await fs.rm(tp, { recursive: true, force: true });
      }
      task.processedFiles += 1;
      emitProgress();
    }

    task.status = 'done';
    task.currentFile = '';
    emitProgress(true);
    return { ...task };
  } catch (err) {
    task.status = 'error';
    task.error = err && err.message ? err.message : String(err);
    emitProgress(true);
    return { ...task };
  } finally {
    activeTransfers.delete(taskId);
  }
});

const activeGlobalSearches = new Map();

ipcMain.handle('fs:cancelGlobalSearch', (_event, searchId) => {
  const s = activeGlobalSearches.get(searchId);
  if (s) {
    s.cancelled = true;
    return true;
  }
  return false;
});

function matchSearchPattern(name, query, caseSensitive) {
  if (!query) return true;
  const src = caseSensitive ? name : name.toLowerCase();
  const q = caseSensitive ? query : query.toLowerCase();
  if (q.includes('*') || q.includes('?')) {
    const escaped = q.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.');
    try {
      return new RegExp(`^${escaped}$`, caseSensitive ? '' : 'i').test(name);
    } catch {
      return src.includes(q);
    }
  }
  return src.includes(q);
}

ipcMain.handle('fs:startGlobalSearch', async (event, options) => {
  const opts = options || {};
  const searchId = opts.id || `gs-${Date.now()}`;
  const state = { cancelled: false };
  activeGlobalSearches.set(searchId, state);

  const roots = Array.isArray(opts.roots) && opts.roots.length > 0 ? opts.roots : [];
  const query = String(opts.query || '').trim();
  const extensions = (Array.isArray(opts.extensions) ? opts.extensions : [])
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)
    .map((e) => (e.startsWith('.') ? e : `.${e}`));
  const includeFiles = opts.includeFiles !== false;
  const includeFolders = opts.includeFolders !== false;
  const includeHidden = Boolean(opts.includeHidden);
  const caseSensitive = Boolean(opts.caseSensitive);
  const minSizeBytes = typeof opts.minSizeBytes === 'number' ? opts.minSizeBytes : undefined;
  const maxSizeBytes = typeof opts.maxSizeBytes === 'number' ? opts.maxSizeBytes : undefined;
  const modifiedAfterMs = typeof opts.modifiedAfterMs === 'number' ? opts.modifiedAfterMs : undefined;
  const maxResults = Math.min(Math.max(Number(opts.maxResults) || 500, 10), 2000);

  const progress = {
    id: searchId,
    status: 'running',
    scannedDirs: 0,
    scannedFiles: 0,
    currentPath: '',
    results: [],
    error: undefined,
  };

  let lastEmitAt = 0;
  const emitSearch = (force = false) => {
    const now = Date.now();
    if (!force && now - lastEmitAt < 140) return;
    lastEmitAt = now;
    try {
      if (!event.sender.isDestroyed()) {
        event.sender.send('fs:globalSearchProgress', {
          ...progress,
          results: [...progress.results],
        });
      }
    } catch {}
  };

  const skipDirs = new Set([
    '$recycle.bin',
    'system volume information',
    'recovery',
    'config.msi',
    'winsxs',
  ]);

  const queue = [...roots];
  const WORKERS = 12;

  const worker = async () => {
    while (!state.cancelled && progress.results.length < maxResults) {
      const current = queue.shift();
      if (!current) break;
      progress.scannedDirs += 1;
      progress.currentPath = current;

      let dirents;
      try {
        dirents = await fs.readdir(current, { withFileTypes: true });
      } catch {
        continue;
      }

      for (const d of dirents) {
        if (state.cancelled || progress.results.length >= maxResults) break;
        const nameLower = d.name.toLowerCase();
        if (d.isDirectory() && skipDirs.has(nameLower)) continue;
        if (!includeHidden && d.name.startsWith('.')) continue;

        const fullPath = path.join(current, d.name);
        const isDir = d.isDirectory();
        if (isDir && !d.isSymbolicLink()) {
          queue.push(fullPath);
        }

        if ((isDir && !includeFolders) || (!isDir && !includeFiles)) {
          if (!isDir) progress.scannedFiles += 1;
          continue;
        }

        if (!isDir) progress.scannedFiles += 1;

        if (!matchSearchPattern(d.name, query, caseSensitive)) {
          emitSearch();
          continue;
        }

        const ext = isDir ? '' : path.extname(d.name).toLowerCase();
        if (extensions.length > 0) {
          if (isDir || !extensions.includes(ext)) {
            emitSearch();
            continue;
          }
        }

        let st = null;
        try {
          st = await fs.stat(fullPath);
        } catch {
          continue;
        }

        if (!isDir) {
          if (minSizeBytes !== undefined && st.size < minSizeBytes) continue;
          if (maxSizeBytes !== undefined && st.size > maxSizeBytes) continue;
        }
        const mtimeMs = st.mtimeMs || Date.now();
        if (modifiedAfterMs !== undefined && mtimeMs < modifiedAfterMs) continue;

        progress.results.push({
          id: fullPath,
          name: d.name,
          path: fullPath,
          parentPath: current,
          isDirectory: isDir,
          extension: ext,
          size: isDir ? 0 : st.size,
          createdAt: st.birthtimeMs || mtimeMs,
          modifiedAt: mtimeMs,
          isHidden: d.name.startsWith('.'),
          permissions: 'Lokal (Lese-/Schreibzugriff)',
        });
        emitSearch();
      }
      emitSearch();
    }
  };

  try {
    emitSearch(true);
    while (queue.length > 0 && queue.length < WORKERS && !state.cancelled) {
      await worker();
    }
    if (queue.length > 0 && !state.cancelled && progress.results.length < maxResults) {
      await Promise.all(Array.from({ length: WORKERS }, () => worker()));
    }
    progress.status = state.cancelled ? 'cancelled' : 'done';
    emitSearch(true);
    return { ...progress, results: [...progress.results] };
  } catch (err) {
    progress.status = 'error';
    progress.error = err && err.message ? err.message : String(err);
    emitSearch(true);
    return { ...progress, results: [...progress.results] };
  } finally {
    activeGlobalSearches.delete(searchId);
  }
});

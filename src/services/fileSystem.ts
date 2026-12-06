import JSZip from 'jszip';
import { INITIAL_DRIVES, INITIAL_VFS_ENTRIES } from '../data/initialVfs';
import type {
  ArchiveContextInfo,
  CompressOptions,
  ConflictItem,
  ConflictResolutionAction,
  DriveInfo,
  FileEntry,
  FolderSizeInfo,
  TerminalLaunchMode,
  TransferTask,
} from '../types/files';
import { getBaseName, getParentPath, isArchivePathName, joinPath } from '../utils/formatters';

const VFS_STORAGE_KEY = 'quick-files-vfs-v1';

export function isElectronEnv(): boolean {
  return typeof window !== 'undefined' && Boolean(window.quickFilesDesktop?.isElectron);
}

class VirtualFileSystemStore {
  private entries: FileEntry[] = [];

  constructor() {
    this.load();
  }

  private load() {
    try {
      const raw = localStorage.getItem(VFS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const initialIcons = new Map(
            INITIAL_VFS_ENTRIES.filter((e) => e.iconUrl).map((e) => [e.path.toLowerCase(), e.iconUrl])
          );
          this.entries = parsed.map((e: FileEntry) => {
            if (!e.iconUrl && e.path) {
              const icon = initialIcons.get(e.path.toLowerCase());
              if (icon) return { ...e, iconUrl: icon };
            }
            return e;
          });
          return;
        }
      }
    } catch {
      // ignore corrupted storage
    }
    this.entries = INITIAL_VFS_ENTRIES.map((e) => ({ ...e }));
    this.save();
  }

  private save() {
    try {
      localStorage.setItem(VFS_STORAGE_KEY, JSON.stringify(this.entries));
    } catch {
      // quota exceeded fallback
    }
  }

  reset() {
    this.entries = INITIAL_VFS_ENTRIES.map((e) => ({ ...e }));
    this.save();
  }

  listDrives(): DriveInfo[] {
    return INITIAL_DRIVES;
  }

  resolveArchiveContext(targetPath: string): ArchiveContextInfo {
    const clean = targetPath.replace(/[\\/]+$/, '');
    const exact = this.findByPath(clean);
    if (exact && !exact.isDirectory && isArchivePathName(exact.name)) {
      return {
        isArchive: true,
        archivePath: exact.path,
        innerPath: '',
        writable: exact.name.toLowerCase().endsWith('.zip'),
      };
    }
    let cur = clean;
    const segs: string[] = [];
    while (true) {
      const parent = getParentPath(cur);
      if (!parent || parent === cur) break;
      segs.unshift(getBaseName(cur));
      cur = parent;
      const anc = this.findByPath(cur);
      if (anc && !anc.isDirectory && isArchivePathName(anc.name)) {
        return {
          isArchive: true,
          archivePath: anc.path,
          innerPath: segs.join('/'),
          writable: anc.name.toLowerCase().endsWith('.zip'),
        };
      }
    }
    return { isArchive: false };
  }

  readDir(targetPath: string): FileEntry[] {
    const arc = this.resolveArchiveContext(targetPath);
    if (arc.isArchive && arc.archivePath) {
      const arcEntry = this.findByPath(arc.archivePath);
      const list = arcEntry?.archiveEntries ?? [];
      const perm = arc.writable ? 'Archiv-Eintrag (Bearbeitbar)' : 'Archiv-Eintrag (Schreibgeschützt)';
      const prefix = arc.innerPath ? `${arc.innerPath}/` : '';
      const folderMap = new Map<string, { size: number }>();
      const files: FileEntry[] = [];
      for (const item of list) {
        const clean = item.name.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
        if (!clean || (prefix && !clean.startsWith(prefix))) continue;
        const rest = prefix ? clean.slice(prefix.length) : clean;
        if (!rest) continue;
        const slash = rest.indexOf('/');
        if (slash >= 0) {
          const fname = rest.slice(0, slash);
          const prev = folderMap.get(fname) ?? { size: 0 };
          prev.size += item.size || 0;
          folderMap.set(fname, prev);
        } else if (item.name.endsWith('/')) {
          if (!folderMap.has(rest)) folderMap.set(rest, { size: 0 });
        } else {
          const dot = rest.lastIndexOf('.');
          const full = joinPath(targetPath, rest);
          files.push({
            id: full,
            name: rest,
            path: full,
            parentPath: targetPath,
            isDirectory: false,
            extension: dot > 0 ? rest.slice(dot).toLowerCase() : '',
            size: item.size || 0,
            createdAt: arcEntry?.createdAt ?? Date.now(),
            modifiedAt: arcEntry?.modifiedAt ?? Date.now(),
            content: item.content,
            permissions: perm,
            isArchiveEntry: true,
            archivePath: arc.archivePath,
            archiveInnerPath: clean,
          });
        }
      }
      const folders: FileEntry[] = Array.from(folderMap.entries()).map(([fname, meta]) => {
        const full = joinPath(targetPath, fname);
        return {
          id: full,
          name: fname,
          path: full,
          parentPath: targetPath,
          isDirectory: true,
          extension: '',
          size: meta.size,
          createdAt: arcEntry?.createdAt ?? Date.now(),
          modifiedAt: arcEntry?.modifiedAt ?? Date.now(),
          permissions: perm,
          isArchiveEntry: true,
          archivePath: arc.archivePath,
          archiveInnerPath: prefix ? `${prefix}${fname}` : fname,
        };
      });
      return [...folders, ...files];
    }

    const norm = this.normalize(targetPath);
    return this.entries.filter((e) => this.normalize(e.parentPath) === norm);
  }

  search(rootPath: string, query: string): FileEntry[] {
    const q = query.trim().toLowerCase();
    if (!q) return this.readDir(rootPath);
    const norm = this.normalize(rootPath);
    return this.entries.filter((e) => {
      const inScope =
        norm === 'c:\\' || norm === 'd:\\'
          ? this.normalize(e.path).startsWith(norm)
          : this.normalize(e.parentPath).startsWith(norm);
      return inScope && e.name.toLowerCase().includes(q);
    });
  }

  findByPath(targetPath: string): FileEntry | undefined {
    const norm = this.normalize(targetPath);
    return this.entries.find((e) => this.normalize(e.path) === norm);
  }

  private normalize(p: string): string {
    const trimmed = p.trim();
    if (/^[A-Za-z]+:$/.test(trimmed)) return `${trimmed}\\`.toLowerCase();
    if (trimmed.endsWith(':\\')) return trimmed.toLowerCase();
    return trimmed.replace(/[\\/]+$/, '').toLowerCase();
  }

  private uniqueName(parentPath: string, baseName: string): string {
    const existing = new Set(this.readDir(parentPath).map((e) => e.name.toLowerCase()));
    if (!existing.has(baseName.toLowerCase())) return baseName;
    const dot = baseName.lastIndexOf('.');
    const stem = dot > 0 ? baseName.slice(0, dot) : baseName;
    const ext = dot > 0 ? baseName.slice(dot) : '';
    let i = 2;
    while (existing.has(`${stem} (${i})${ext}`.toLowerCase())) {
      i++;
    }
    return `${stem} (${i})${ext}`;
  }

  mkdir(parentPath: string, folderName: string): FileEntry {
    const name = this.uniqueName(parentPath, folderName);
    const fullPath = joinPath(parentPath, name);
    const arc = this.resolveArchiveContext(parentPath);
    if (arc.isArchive && arc.archivePath) {
      const arcEntry = this.findByPath(arc.archivePath);
      if (arcEntry) {
        arcEntry.archiveEntries = arcEntry.archiveEntries ?? [];
        const inner = arc.innerPath ? `${arc.innerPath}/${name}/` : `${name}/`;
        arcEntry.archiveEntries.push({ name: inner, size: 0 });
        arcEntry.modifiedAt = Date.now();
        this.save();
      }
      return {
        id: fullPath,
        name,
        path: fullPath,
        parentPath,
        isDirectory: true,
        extension: '',
        size: 0,
        createdAt: Date.now(),
        modifiedAt: Date.now(),
        permissions: 'Archiv-Eintrag (Bearbeitbar)',
        isArchiveEntry: true,
        archivePath: arc.archivePath,
        archiveInnerPath: arc.innerPath ? `${arc.innerPath}/${name}` : name,
      };
    }

    const now = Date.now();
    const created: FileEntry = {
      id: fullPath,
      name,
      path: fullPath,
      parentPath,
      isDirectory: true,
      extension: '',
      size: 0,
      createdAt: now,
      modifiedAt: now,
      permissions: 'Administrator (Vollzugriff)',
    };
    this.entries.push(created);
    this.save();
    return created;
  }

  createFile(
    parentPath: string,
    fileName: string,
    content = '',
    extra: Partial<FileEntry> = {}
  ): FileEntry {
    const name = this.uniqueName(parentPath, fileName);
    const fullPath = joinPath(parentPath, name);
    const dot = name.lastIndexOf('.');
    const extension = dot > 0 ? name.slice(dot).toLowerCase() : '';
    const arc = this.resolveArchiveContext(parentPath);
    if (arc.isArchive && arc.archivePath) {
      const arcEntry = this.findByPath(arc.archivePath);
      const byteSize = extra.size ?? new Blob([content]).size;
      const inner = arc.innerPath ? `${arc.innerPath}/${name}` : name;
      if (arcEntry) {
        arcEntry.archiveEntries = arcEntry.archiveEntries ?? [];
        arcEntry.archiveEntries.push({ name: inner, size: byteSize, content });
        arcEntry.size += byteSize;
        arcEntry.modifiedAt = Date.now();
        this.save();
      }
      return {
        id: fullPath,
        name,
        path: fullPath,
        parentPath,
        isDirectory: false,
        extension,
        size: byteSize,
        createdAt: Date.now(),
        modifiedAt: Date.now(),
        content,
        permissions: 'Archiv-Eintrag (Bearbeitbar)',
        isArchiveEntry: true,
        archivePath: arc.archivePath,
        archiveInnerPath: inner,
      };
    }

    const now = Date.now();
    const created: FileEntry = {
      id: fullPath,
      name,
      path: fullPath,
      parentPath,
      isDirectory: false,
      extension,
      size: extra.size ?? new Blob([content]).size,
      createdAt: now,
      modifiedAt: now,
      content,
      permissions: 'Administrator (Vollzugriff)',
      ...extra,
    };
    this.entries.push(created);
    this.save();
    return created;
  }

  updateFileContent(targetPath: string, content: string) {
    const arc = this.resolveArchiveContext(targetPath);
    if (arc.isArchive && arc.archivePath && arc.innerPath) {
      const arcEntry = this.findByPath(arc.archivePath);
      if (!arcEntry) return;
      const list = arcEntry.archiveEntries ?? [];
      const targetLower = arc.innerPath.toLowerCase();
      const hit = list.find((e) => e.name.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '').toLowerCase() === targetLower);
      const newSize = new Blob([content]).size;
      if (hit) {
        hit.content = content;
        hit.size = newSize;
      } else {
        list.push({ name: arc.innerPath, size: newSize, content });
      }
      arcEntry.archiveEntries = list;
      arcEntry.modifiedAt = Date.now();
      this.save();
      return;
    }

    const item = this.findByPath(targetPath);
    if (!item || item.isDirectory) return;
    item.content = content;
    item.size = new Blob([content]).size;
    item.modifiedAt = Date.now();
    this.save();
  }

  rename(targetPath: string, newName: string): FileEntry | null {
    const cleanName = newName.trim();
    if (!cleanName) return null;

    const arc = this.resolveArchiveContext(targetPath);
    if (arc.isArchive && arc.archivePath && arc.innerPath) {
      const arcEntry = this.findByPath(arc.archivePath);
      if (!arcEntry || !arcEntry.archiveEntries) return null;
      const oldInner = arc.innerPath;
      const slash = oldInner.lastIndexOf('/');
      const newInner = slash >= 0 ? `${oldInner.slice(0, slash + 1)}${cleanName}` : cleanName;
      const oldLower = oldInner.toLowerCase();
      arcEntry.archiveEntries = arcEntry.archiveEntries.map((item) => {
        const norm = item.name.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
        const lower = norm.toLowerCase();
        if (lower === oldLower) {
          return { ...item, name: item.name.endsWith('/') ? `${newInner}/` : newInner };
        }
        if (lower.startsWith(`${oldLower}/`)) {
          const suffix = norm.slice(oldInner.length);
          return { ...item, name: item.name.endsWith('/') ? `${newInner}${suffix}/` : `${newInner}${suffix}` };
        }
        return item;
      });
      arcEntry.modifiedAt = Date.now();
      this.save();
      return null;
    }

    const item = this.findByPath(targetPath);
    if (!item) return null;
    const oldNorm = this.normalize(item.path);
    const newPath = joinPath(item.parentPath, cleanName);
    const dot = cleanName.lastIndexOf('.');
    const ext = item.isDirectory || dot <= 0 ? '' : cleanName.slice(dot).toLowerCase();

    item.name = cleanName;
    item.path = newPath;
    item.id = newPath;
    item.extension = ext;
    item.modifiedAt = Date.now();

    if (item.isDirectory) {
      this.entries.forEach((child) => {
        const childParentNorm = this.normalize(child.parentPath);
        if (childParentNorm === oldNorm || childParentNorm.startsWith(oldNorm + '\\')) {
          const rel = child.path.slice(targetPath.length);
          child.path = newPath + rel;
          child.id = child.path;
          child.parentPath = getParentPath(child.path) || newPath;
        }
      });
    }

    this.save();
    return item;
  }

  delete(targetPaths: string[]) {
    for (const tp of targetPaths) {
      const arc = this.resolveArchiveContext(tp);
      if (arc.isArchive && arc.archivePath && arc.innerPath) {
        const arcEntry = this.findByPath(arc.archivePath);
        if (arcEntry && arcEntry.archiveEntries) {
          const targetLower = arc.innerPath.toLowerCase();
          arcEntry.archiveEntries = arcEntry.archiveEntries.filter((item) => {
            const norm = item.name.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '').toLowerCase();
            return norm !== targetLower && !norm.startsWith(`${targetLower}/`);
          });
          arcEntry.modifiedAt = Date.now();
        }
      }
    }
    const norms = targetPaths
      .filter((p) => !this.resolveArchiveContext(p).isArchive)
      .map((p) => this.normalize(p));
    if (norms.length > 0) {
      this.entries = this.entries.filter((entry) => {
        const pNorm = this.normalize(entry.path);
        return !norms.some((n) => pNorm === n || pNorm.startsWith(n + '\\'));
      });
    }
    this.save();
  }

  checkConflicts(sources: FileEntry[], destDir: string): ConflictItem[] {
    const conflicts: ConflictItem[] = [];
    const existing = this.readDir(destDir);
    const byName = new Map(existing.map((e) => [e.name.toLowerCase(), e]));
    for (const src of sources) {
      const hit = byName.get(src.name.toLowerCase());
      if (hit) {
        conflicts.push({
          id: `${src.path}::${hit.path}`,
          name: src.name,
          relativePath: src.name,
          srcPath: src.path,
          destPath: hit.path,
          isDirectory: src.isDirectory,
          srcSize: src.size,
          srcMtime: src.modifiedAt,
          destSize: hit.size,
          destMtime: hit.modifiedAt,
        });
      }
    }
    return conflicts;
  }

  copy(
    sources: FileEntry[],
    destDir: string,
    conflictPolicy: ConflictResolutionAction = 'rename',
    conflictDecisions: Record<string, ConflictResolutionAction> = {}
  ) {
    for (const src of sources) {
      this.copySingle(src, destDir, conflictDecisions[src.path] ?? conflictPolicy);
    }
    this.save();
  }

  private copySingle(
    src: FileEntry,
    destDir: string,
    policy: ConflictResolutionAction = 'rename'
  ) {
    const existingHit = this.readDir(destDir).find(
      (e) => e.name.toLowerCase() === src.name.toLowerCase()
    );
    if (existingHit) {
      if (policy === 'skip') return;
      if (policy === 'replace') {
        this.delete([existingHit.path]);
      }
    }
    const name = existingHit && policy === 'rename' ? this.uniqueName(destDir, src.name) : src.name;
    const newPath = joinPath(destDir, name);

    const destArc = this.resolveArchiveContext(destDir);
    if (destArc.isArchive && destArc.archivePath) {
      if (src.isDirectory) {
        const folder = this.mkdir(destDir, name);
        const children = this.readDir(src.path);
        for (const child of children) {
          this.copySingle(child, folder.path, policy);
        }
      } else {
        this.createFile(destDir, name, src.content ?? '', { size: src.size });
      }
      return;
    }

    const now = Date.now();
    const cloned: FileEntry = {
      ...src,
      id: newPath,
      name,
      path: newPath,
      parentPath: destDir,
      createdAt: now,
      modifiedAt: now,
      isArchiveEntry: false,
      archivePath: undefined,
      archiveInnerPath: undefined,
    };
    this.entries.push(cloned);
    if (src.isDirectory) {
      const children = this.readDir(src.path);
      for (const child of children) {
        this.copySingle(child, newPath, policy);
      }
    }
  }

  move(
    sources: FileEntry[],
    destDir: string,
    conflictPolicy: ConflictResolutionAction = 'rename',
    conflictDecisions: Record<string, ConflictResolutionAction> = {}
  ) {
    const destNorm = this.normalize(destDir);
    for (const src of sources) {
      if (this.normalize(src.parentPath) === destNorm) continue;
      if (destNorm.startsWith(this.normalize(src.path) + '\\')) continue;
      const decision = conflictDecisions[src.path] ?? conflictPolicy;
      const existingHit = this.readDir(destDir).find(
        (e) => e.name.toLowerCase() === src.name.toLowerCase()
      );
      if (existingHit && decision === 'skip') continue;
      this.copySingle(src, destDir, decision);
      this.delete([src.path]);
    }
    this.save();
  }

  async compressToZip(sources: FileEntry[], destDir: string, archiveName: string): Promise<FileEntry> {
    return this.compressWithOptions(sources, destDir, {
      archiveName,
      format: 'zip',
      level: 'normal',
      includeHidden: false,
      flattenPaths: false,
      deleteSourcesAfter: false,
    });
  }

  async compressWithOptions(
    sources: FileEntry[],
    destDir: string,
    options: CompressOptions
  ): Promise<FileEntry> {
    const zip = new JSZip();
    const archiveEntries: { name: string; size: number; content?: string }[] = [];

    const addRecursive = (entry: FileEntry, prefix: string) => {
      if (!options.includeHidden && entry.isHidden) return;
      if (entry.isDirectory) {
        const folderPrefix = options.flattenPaths
          ? ''
          : prefix
          ? `${prefix}/${entry.name}`
          : entry.name;
        const children = this.readDir(entry.path);
        if (children.length === 0 && !options.flattenPaths && folderPrefix) {
          zip.folder(folderPrefix);
        } else {
          children.forEach((c) => addRecursive(c, folderPrefix));
        }
      } else {
        const rel = options.flattenPaths
          ? entry.name
          : prefix
          ? `${prefix}/${entry.name}`
          : entry.name;
        const text = entry.content ?? `Quick Files Archiv-Eintrag: ${entry.name}`;
        zip.file(rel, text);
        archiveEntries.push({ name: rel, size: entry.size || text.length, content: text });
      }
    };

    sources.forEach((s) => addRecursive(s, ''));

    const compression = options.level === 'store' ? 'STORE' : 'DEFLATE';
    const compressionLevel =
      options.level === 'fast' ? 1 : options.level === 'maximum' ? 9 : 6;

    const blob = await zip.generateAsync(
      compression === 'STORE'
        ? { type: 'blob', compression: 'STORE' }
        : { type: 'blob', compression: 'DEFLATE', compressionOptions: { level: compressionLevel } }
    );

    const extSuffix = `.${options.format}`;
    const finalName = options.archiveName.toLowerCase().endsWith(extSuffix)
      ? options.archiveName
      : `${options.archiveName}${extSuffix}`;

    const ratio =
      options.level === 'store'
        ? 1
        : options.level === 'fast'
        ? 0.78
        : options.level === 'maximum'
        ? 0.48
        : 0.62;
    const rawTotal = archiveEntries.reduce((acc, e) => acc + e.size, 0);
    const simulatedSize =
      options.format === 'zip'
        ? Math.max(blob.size, 256)
        : Math.max(Math.round(rawTotal * ratio), blob.size, 256);

    const created = this.createFile(destDir, finalName, '', {
      size: simulatedSize,
      archiveEntries,
    });

    if (options.deleteSourcesAfter && sources.length > 0) {
      this.delete(sources.map((s) => s.path));
    }

    return created;
  }

  extractZip(archive: FileEntry, targetDir: string): FileEntry[] {
    const items = archive.archiveEntries?.length
      ? archive.archiveEntries
      : [
          {
            name: `${archive.name.replace(/\.[^.]+$/, '')}-readme.txt`,
            size: 420,
            content: `Extrahiert aus ${archive.name} am ${new Date().toLocaleString('de-DE')}`,
          },
        ];

    const created: FileEntry[] = [];
    for (const item of items) {
      const parts = item.name.split('/').filter(Boolean);
      let currentParent = targetDir;
      for (let i = 0; i < parts.length - 1; i++) {
        const existingFolder = this.readDir(currentParent).find(
          (e) => e.isDirectory && e.name.toLowerCase() === parts[i].toLowerCase()
        );
        if (existingFolder) {
          currentParent = existingFolder.path;
        } else {
          const folder = this.mkdir(currentParent, parts[i]);
          currentParent = folder.path;
        }
      }
      const fileName = parts[parts.length - 1] || 'extracted.txt';
      created.push(
        this.createFile(currentParent, fileName, item.content ?? '', {
          size: item.size || 256,
        })
      );
    }
    return created;
  }

  getFolderPreviewInfo(folderPath: string): { count: number; thumbnailUrl?: string; hasCode?: boolean } {
    const children = this.readDir(folderPath);
    const thumb = children.find((c) => c.thumbnailUrl)?.thumbnailUrl;
    const hasCode = children.some((c) =>
      ['.ts', '.tsx', '.js', '.json', '.md', '.html', '.qnote'].includes(c.extension)
    );
    return { count: children.length, thumbnailUrl: thumb, hasCode };
  }

  getFolderSize(folderPath: string): FolderSizeInfo {
    const norm = this.normalize(folderPath);
    const prefix = norm.endsWith('\\') ? norm : `${norm}\\`;
    let totalBytes = 0;
    let fileCount = 0;
    let folderCount = 0;
    for (const e of this.entries) {
      const pNorm = this.normalize(e.path);
      if (pNorm.startsWith(prefix)) {
        if (e.isDirectory) {
          folderCount++;
        } else {
          fileCount++;
          totalBytes += e.size;
        }
      }
    }
    return { totalBytes, fileCount, folderCount };
  }
}

export const vfs = new VirtualFileSystemStore();

export const fileSystemService = {
  isNative(): boolean {
    return isElectronEnv();
  },

  async getInitialPath(): Promise<string> {
    if (isElectronEnv()) {
      const paths = await window.quickFilesDesktop!.fs.getUserPaths();
      return paths.downloads || paths.home;
    }
    return 'C:\\Users\\QuickFiles\\Downloads';
  },

  async listDrives(): Promise<DriveInfo[]> {
    if (isElectronEnv()) {
      return window.quickFilesDesktop!.fs.listDrives();
    }
    return vfs.listDrives();
  },

  async readDir(targetPath: string): Promise<FileEntry[]> {
    if (isElectronEnv()) {
      return window.quickFilesDesktop!.fs.readDir(targetPath);
    }
    return vfs.readDir(targetPath);
  },

  async mkdir(parentPath: string, name: string): Promise<void> {
    if (isElectronEnv()) {
      await window.quickFilesDesktop!.fs.mkdir(joinPath(parentPath, name));
      return;
    }
    vfs.mkdir(parentPath, name);
  },

  async createFile(parentPath: string, name: string, content = ''): Promise<void> {
    if (isElectronEnv()) {
      await window.quickFilesDesktop!.fs.writeFileText(joinPath(parentPath, name), content);
      return;
    }
    vfs.createFile(parentPath, name, content);
  },

  async readFileText(entry: FileEntry): Promise<string> {
    if (isElectronEnv()) {
      return window.quickFilesDesktop!.fs.readFileText(entry.path);
    }
    return entry.content ?? `// ${entry.name}\nPfad: ${entry.path}`;
  },

  async writeFileText(entry: FileEntry, content: string): Promise<void> {
    if (isElectronEnv()) {
      await window.quickFilesDesktop!.fs.writeFileText(entry.path, content);
      return;
    }
    vfs.updateFileContent(entry.path, content);
  },

  async rename(entry: FileEntry, newName: string): Promise<void> {
    if (isElectronEnv()) {
      const target = joinPath(entry.parentPath, newName);
      await window.quickFilesDesktop!.fs.rename(entry.path, target);
      return;
    }
    vfs.rename(entry.path, newName);
  },

  async checkConflicts(sources: FileEntry[] | string[], destDir: string): Promise<ConflictItem[]> {
    if (isElectronEnv()) {
      const paths = (sources as (FileEntry | string)[]).map((s) =>
        typeof s === 'string' ? s : s.path
      );
      return window.quickFilesDesktop!.fs.checkTransferConflicts(paths, destDir);
    }
    const entries = (sources as (FileEntry | string)[]).filter(
      (s): s is FileEntry => typeof s !== 'string'
    );
    return vfs.checkConflicts(entries, destDir);
  },

  async copy(
    entries: FileEntry[],
    destDir: string,
    transferId?: string,
    conflictOptions?: {
      conflictPolicy?: ConflictResolutionAction;
      conflictDecisions?: Record<string, ConflictResolutionAction>;
    }
  ): Promise<TransferTask | null> {
    if (isElectronEnv()) {
      return window.quickFilesDesktop!.fs.startTransfer({
        id: transferId || `cp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        sources: entries.map((e) => e.path),
        destDir,
        mode: 'copy',
        conflictPolicy: conflictOptions?.conflictPolicy,
        conflictDecisions: conflictOptions?.conflictDecisions,
      });
    }
    vfs.copy(
      entries,
      destDir,
      conflictOptions?.conflictPolicy ?? 'rename',
      conflictOptions?.conflictDecisions ?? {}
    );
    return null;
  },

  async move(
    entries: FileEntry[],
    destDir: string,
    transferId?: string,
    conflictOptions?: {
      conflictPolicy?: ConflictResolutionAction;
      conflictDecisions?: Record<string, ConflictResolutionAction>;
    }
  ): Promise<TransferTask | null> {
    if (isElectronEnv()) {
      return window.quickFilesDesktop!.fs.startTransfer({
        id: transferId || `mv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        sources: entries.map((e) => e.path),
        destDir,
        mode: 'move',
        conflictPolicy: conflictOptions?.conflictPolicy,
        conflictDecisions: conflictOptions?.conflictDecisions,
      });
    }
    vfs.move(
      entries,
      destDir,
      conflictOptions?.conflictPolicy ?? 'rename',
      conflictOptions?.conflictDecisions ?? {}
    );
    return null;
  },

  async delete(entries: FileEntry[]): Promise<void> {
    if (isElectronEnv()) {
      const id = `del-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const res = await window.quickFilesDesktop!.fs.deleteWithProgress(
        id,
        entries.map((e) => e.path)
      );
      if (res?.status === 'error') {
        throw new Error(res.error || 'Löschen fehlgeschlagen');
      }
      return;
    }
    vfs.delete(entries.map((e) => e.path));
  },

  async openEntryNative(entry: FileEntry): Promise<string | null> {
    if (isElectronEnv()) {
      const err = await window.quickFilesDesktop!.fs.openPath(entry.path);
      return err || null;
    }
    return null;
  },

  async compressToArchive(entries: FileEntry[], destDir: string, archiveName: string): Promise<void> {
    if (isElectronEnv()) {
      const outPath = joinPath(destDir, archiveName);
      await window.quickFilesDesktop!.fs.compressZip(
        entries.map((e) => e.path),
        outPath
      );
      return;
    }
    await vfs.compressToZip(entries, destDir, archiveName);
  },

  async compressWithOptions(
    entries: FileEntry[],
    destDir: string,
    options: CompressOptions
  ): Promise<void> {
    if (isElectronEnv()) {
      await window.quickFilesDesktop!.fs.compressArchive(
        entries.map((e) => e.path),
        destDir,
        options
      );
      return;
    }
    await vfs.compressWithOptions(entries, destDir, options);
  },

  async extractArchive(archive: FileEntry, mode: 'here' | 'folder'): Promise<string> {
    const baseStem = archive.name.replace(/\.(tar\.gz|zip|rar|7z|tar|gz|tgz)$/i, '') || 'Entpackt';
    const destDir =
      mode === 'here' ? archive.parentPath : joinPath(archive.parentPath, baseStem);
    if (isElectronEnv()) {
      await window.quickFilesDesktop!.fs.extractArchive(archive.path, destDir);
      return destDir;
    }
    if (mode === 'folder') {
      const folder = vfs.mkdir(archive.parentPath, baseStem);
      vfs.extractZip(archive, folder.path);
      return folder.path;
    }
    vfs.extractZip(archive, archive.parentPath);
    return archive.parentPath;
  },

  async listArchive(entry: FileEntry): Promise<{ name: string; size: number }[]> {
    if (isElectronEnv()) {
      return window.quickFilesDesktop!.fs.listArchive(entry.path);
    }
    return entry.archiveEntries ?? [];
  },

  async isInsideArchive(targetPath: string): Promise<ArchiveContextInfo> {
    if (isElectronEnv()) {
      return window.quickFilesDesktop!.fs.isInsideArchive(targetPath);
    }
    return vfs.resolveArchiveContext(targetPath);
  },

  async openTerminal(targetDir: string, mode: TerminalLaunchMode): Promise<boolean> {
    if (isElectronEnv()) {
      return window.quickFilesDesktop!.fs.openTerminal(targetDir, mode);
    }
    return false;
  },

  async getFolderSize(folderPath: string, requestId: string): Promise<FolderSizeInfo> {
    if (isElectronEnv()) {
      return window.quickFilesDesktop!.fs.getFolderSize(folderPath, requestId);
    }
    return vfs.getFolderSize(folderPath);
  },

  cancelFolderSize(requestId: string): void {
    if (isElectronEnv()) {
      window.quickFilesDesktop!.fs.cancelFolderSize(requestId).catch(() => {});
    }
  },

  getDisplayName(path: string): string {
    return getBaseName(path) || path;
  },
};

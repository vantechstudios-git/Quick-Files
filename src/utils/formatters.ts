import type { FileEntry, GroupByMode, SortDirection, SortField } from '../types/files';

export function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / Math.pow(1024, i);
  return `${value >= 100 || i === 0 ? Math.round(value) : value.toFixed(1).replace('.', ',')} ${units[i]}`;
}

export function formatDateTime(ts: number): string {
  return new Intl.DateTimeFormat('de-DE', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ts));
}

export function getFileTypeLabel(entry: FileEntry): string {
  if (entry.isDirectory) return 'Dateiordner';
  const ext = entry.extension.toLowerCase();
  switch (ext) {
    case '.zip':
    case '.rar':
    case '.7z':
    case '.tar':
    case '.gz':
      return `${ext.slice(1).toUpperCase()}-Archiv`;
    case '.qnote':
      return 'Quick Note-Dokument';
    case '.qdproj':
      return 'Quick Draw-Projekt';
    case '.exe':
      return 'Anwendung (.exe)';
    case '.msi':
    case '.msix':
      return 'Installationspaket';
    case '.bat':
    case '.cmd':
    case '.ps1':
      return 'Skriptdatei';
    case '.aab':
      return 'Android App Bundle';
    case '.webp':
    case '.png':
    case '.jpg':
    case '.jpeg':
    case '.svg':
      return `${ext.slice(1).toUpperCase()}-Bild`;
    case '.md':
      return 'Markdown-Dokument';
    case '.json':
      return 'JSON-Konfiguration';
    case '.ts':
    case '.tsx':
      return 'TypeScript-Datei';
    case '.pdf':
      return 'PDF-Dokument';
    case '.mp3':
    case '.wav':
      return 'Audiodatei';
    case '.lnk':
      return 'Verknüpfung';
    case '.url':
      return 'Internetverknüpfung';
    default:
      return ext ? `${ext.slice(1).toUpperCase()}-Datei` : 'Datei';
  }
}

export function isArchivePathName(nameOrPath: string): boolean {
  const lower = nameOrPath.toLowerCase();
  if (lower.endsWith('.tar.gz')) return true;
  const dot = lower.lastIndexOf('.');
  if (dot < 0) return false;
  return ['.zip', '.rar', '.7z', '.tar', '.gz', '.tgz'].includes(lower.slice(dot));
}

export function isArchiveFile(entry: FileEntry): boolean {
  if (entry.isDirectory || entry.isArchiveEntry) return false;
  return isArchivePathName(entry.name);
}

export function isImageFile(entry: FileEntry): boolean {
  if (entry.isDirectory) return false;
  return ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg', '.bmp', '.ico', '.avif'].includes(
    entry.extension.toLowerCase()
  );
}

export function isProgramOrShortcutFile(entry: FileEntry): boolean {
  if (entry.isDirectory) return false;
  return [
    '.exe',
    '.msi',
    '.msix',
    '.appx',
    '.lnk',
    '.url',
    '.appref-ms',
    '.com',
    '.scr',
    '.bat',
    '.cmd',
    '.ps1',
    '.vbs',
    '.wsf',
    '.jar',
    '.app',
    '.appimage',
    '.desktop',
    '.cpl',
    '.msc',
  ].includes(entry.extension.toLowerCase());
}

export function isTextEditable(entry: FileEntry): boolean {
  if (entry.isDirectory) return false;
  return [
    '.txt',
    '.md',
    '.qnote',
    '.qdproj',
    '.json',
    '.ts',
    '.tsx',
    '.js',
    '.jsx',
    '.html',
    '.css',
    '.bat',
    '.ps1',
    '.svg',
    '.lnk',
  ].includes(entry.extension.toLowerCase());
}

export function joinPath(base: string, child: string): string {
  if (!base) return child;
  const usesBackslash = base.includes('\\') || /^[A-Za-z]:/.test(base);
  const sep = usesBackslash ? '\\' : '/';
  if (base.endsWith('\\') || base.endsWith('/')) {
    return `${base}${child}`;
  }
  return `${base}${sep}${child}`;
}

export function getParentPath(targetPath: string): string | null {
  const trimmed = targetPath.replace(/[\\/]+$/, '');
  if (!trimmed || /^[A-Za-z]+:$/.test(trimmed)) return null;
  const lastBack = trimmed.lastIndexOf('\\');
  const lastFwd = trimmed.lastIndexOf('/');
  const idx = Math.max(lastBack, lastFwd);
  if (idx < 0) return null;
  const parent = trimmed.slice(0, idx);
  if (/^[A-Za-z]+:$/.test(parent)) return `${parent}\\`;
  return parent || '/';
}

export function getBaseName(targetPath: string): string {
  const trimmed = targetPath.replace(/[\\/]+$/, '');
  if (/^[A-Za-z]+:$/.test(trimmed)) return trimmed;
  const idx = Math.max(trimmed.lastIndexOf('\\'), trimmed.lastIndexOf('/'));
  return idx >= 0 ? trimmed.slice(idx + 1) : trimmed;
}

export function parseBreadcrumbs(targetPath: string): { label: string; path: string }[] {
  if (!targetPath) return [];
  const isWinLike = targetPath.includes('\\') || /^[A-Za-z]+:/.test(targetPath);
  if (isWinLike) {
    const parts = targetPath.split('\\').filter(Boolean);
    const crumbs: { label: string; path: string }[] = [];
    parts.forEach((part, idx) => {
      if (idx === 0 && part.endsWith(':')) {
        crumbs.push({ label: part, path: `${part}\\` });
      } else {
        const prefix = crumbs[idx - 1]?.path || '';
        crumbs.push({ label: part, path: joinPath(prefix, part) });
      }
    });
    return crumbs;
  }
  const parts = targetPath.split('/').filter(Boolean);
  const crumbs: { label: string; path: string }[] = [{ label: '/', path: '/' }];
  let acc = '';
  for (const part of parts) {
    acc += `/${part}`;
    crumbs.push({ label: part, path: acc });
  }
  return crumbs;
}

const NAME_COLLATOR = new Intl.Collator('de', { numeric: true, sensitivity: 'base' });
const TYPE_COLLATOR = new Intl.Collator('de');

export function sortEntries(
  entries: FileEntry[],
  field: SortField,
  direction: SortDirection
): FileEntry[] {
  const mult = direction === 'asc' ? 1 : -1;
  return [...entries].sort((a, b) => {
    // Folders always grouped before files for crisp Explorer ergonomics
    if (a.isDirectory !== b.isDirectory) {
      return a.isDirectory ? -1 : 1;
    }
    switch (field) {
      case 'name':
        return NAME_COLLATOR.compare(a.name, b.name) * mult;
      case 'modifiedAt':
        return (a.modifiedAt - b.modifiedAt) * mult;
      case 'size':
        return (a.size - b.size) * mult;
      case 'type':
        return TYPE_COLLATOR.compare(getFileTypeLabel(a), getFileTypeLabel(b)) * mult;
      default:
        return 0;
    }
  });
}

export function groupEntries(
  entries: FileEntry[],
  groupBy: GroupByMode
): { key: string; label: string; items: FileEntry[] }[] {
  if (groupBy === 'none') {
    return [{ key: 'all', label: '', items: entries }];
  }

  const groups = new Map<string, FileEntry[]>();
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const oneDay = 86400 * 1000;

  for (const item of entries) {
    let groupLabel = 'Sonstige';
    if (groupBy === 'date') {
      if (item.modifiedAt >= startOfToday) {
        groupLabel = 'Heute';
      } else if (item.modifiedAt >= startOfToday - oneDay) {
        groupLabel = 'Gestern';
      } else if (item.modifiedAt >= startOfToday - 7 * oneDay) {
        groupLabel = 'Diese Woche';
      } else if (item.modifiedAt >= startOfToday - 30 * oneDay) {
        groupLabel = 'Letzten Monat';
      } else {
        groupLabel = 'Älter';
      }
    } else if (groupBy === 'type') {
      groupLabel = item.isDirectory ? 'Ordner' : getFileTypeLabel(item);
    } else if (groupBy === 'name') {
      const ch = item.name.charAt(0).toUpperCase();
      groupLabel = /[A-ZÄÖÜ]/.test(ch) ? ch : '0–9 / Symbole';
    }

    const list = groups.get(groupLabel) ?? [];
    list.push(item);
    groups.set(groupLabel, list);
  }

  return Array.from(groups.entries()).map(([label, items]) => ({
    key: label,
    label,
    items,
  }));
}

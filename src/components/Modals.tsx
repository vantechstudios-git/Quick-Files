import React, { useEffect, useRef, useState } from 'react';
import {
  Archive,
  Code,
  FileText,
  Image as ImageIcon,
  Lock,
  Save,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  X,
} from 'lucide-react';
import type {
  ArchiveFormat,
  CompressOptions,
  CompressionLevel,
  FileEntry,
  FolderSizeInfo,
  TerminalLaunchMode,
} from '../types/files';
import { fileSystemService, vfs } from '../services/fileSystem';
import {
  formatBytes,
  formatDateTime,
  getFileTypeLabel,
  isImageFile,
  isTextEditable,
} from '../utils/formatters';
import { FileIcon } from './FileIcon';

/* 1. Properties Modal */
interface PropertiesModalProps {
  entry: FileEntry | null;
  onClose: () => void;
}

export const PropertiesModal: React.FC<PropertiesModalProps> = ({ entry, onClose }) => {
  const [tab, setTab] = useState<'general' | 'security' | 'details'>('general');
  const [folderInfo, setFolderInfo] = useState<FolderSizeInfo | null>(null);
  const [folderLoading, setFolderLoading] = useState(false);

  useEffect(() => {
    setFolderInfo(null);
    if (!entry || !entry.isDirectory) {
      setFolderLoading(false);
      return;
    }
    let cancelled = false;
    const reqId = `prop-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setFolderLoading(true);
    fileSystemService
      .getFolderSize(entry.path, reqId)
      .then((info) => {
        if (!cancelled) {
          setFolderInfo(info);
          setFolderLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) setFolderLoading(false);
      });
    return () => {
      cancelled = true;
      fileSystemService.cancelFolderSize(reqId);
    };
  }, [entry]);

  if (!entry) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
      onMouseDown={onClose}
    >
      <div
        className="w-full max-w-md rounded-xl overflow-hidden"
        style={{
          background: 'var(--qf-bg-elevated)',
          border: '1px solid var(--qf-border-strong)',
          boxShadow: 'var(--qf-shadow-popover)',
        }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-center justify-between px-4 py-3 border-b"
          style={{ borderColor: 'var(--qf-border)', background: 'var(--qf-bg-titlebar)' }}
        >
          <span className="text-xs font-semibold truncate">
            Eigenschaften: {entry.name}
          </span>
          <button onClick={onClose} className="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex gap-1 px-4 pt-3 border-b" style={{ borderColor: 'var(--qf-border)' }}>
          {(
            [
              { id: 'general', label: 'Allgemein' },
              { id: 'security', label: 'Sicherheit & Zugriff' },
              { id: 'details', label: 'Details' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className="px-3 py-1.5 text-xs font-medium rounded-t-md transition-colors"
              style={{
                background: tab === t.id ? 'var(--qf-bg-toolbar)' : 'transparent',
                color: tab === t.id ? 'var(--qf-text-primary)' : 'var(--qf-text-muted)',
                borderBottom:
                  tab === t.id ? '2px solid var(--qf-accent-primary)' : '2px solid transparent',
              }}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="p-4 space-y-3 text-xs">
          {tab === 'general' && (
            <>
              <div className="flex items-center gap-3 pb-3 border-b" style={{ borderColor: 'var(--qf-border)' }}>
                <FileIcon entry={entry} size={44} />
                <div className="min-w-0">
                  <div className="font-semibold text-sm truncate">{entry.name}</div>
                  <div style={{ color: 'var(--qf-text-muted)' }}>{getFileTypeLabel(entry)}</div>
                </div>
              </div>
              <div className="grid grid-cols-[110px_1fr] gap-y-2">
                <span style={{ color: 'var(--qf-text-muted)' }}>Ort:</span>
                <span className="font-mono-tabular break-all">{entry.parentPath || entry.path}</span>
                <span style={{ color: 'var(--qf-text-muted)' }}>Größe:</span>
                <span className="tabular-nums">
                  {entry.isDirectory
                    ? folderInfo
                      ? `${formatBytes(folderInfo.totalBytes)} (${folderInfo.totalBytes.toLocaleString('de-DE')} Bytes)`
                      : folderLoading
                      ? 'Wird berechnet…'
                      : 'Ordner'
                    : `${formatBytes(entry.size)} (${entry.size.toLocaleString('de-DE')} Bytes)`}
                </span>
                {entry.isDirectory && (
                  <>
                    <span style={{ color: 'var(--qf-text-muted)' }}>Inhalt:</span>
                    <span className="tabular-nums">
                      {folderInfo
                        ? `${folderInfo.fileCount.toLocaleString('de-DE')} Dateien, ${folderInfo.folderCount.toLocaleString('de-DE')} Ordner`
                        : folderLoading
                        ? 'Wird gezählt…'
                        : '—'}
                    </span>
                  </>
                )}
                <span style={{ color: 'var(--qf-text-muted)' }}>Erstellt:</span>
                <span className="tabular-nums">{formatDateTime(entry.createdAt)}</span>
                <span style={{ color: 'var(--qf-text-muted)' }}>Geändert:</span>
                <span className="tabular-nums">{formatDateTime(entry.modifiedAt)}</span>
              </div>
            </>
          )}

          {tab === 'security' && (
            <div className="space-y-3">
              <div
                className="flex items-center gap-2.5 p-3 rounded-lg"
                style={{ background: 'var(--qf-bg-toolbar)', border: '1px solid var(--qf-border)' }}
              >
                <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0" />
                <div>
                  <div className="font-semibold">Hohe Zugriffsstufe aktiv</div>
                  <div className="text-[11px]" style={{ color: 'var(--qf-text-muted)' }}>
                    {entry.permissions || 'Administrator (Vollzugriff)'}
                  </div>
                </div>
              </div>
              <div className="space-y-1.5">
                {['Lesen & Ausführen', 'Ordnerinhalt anzeigen', 'Schreiben & Umbenennen', 'Vollzugriff'].map(
                  (perm) => (
                    <div
                      key={perm}
                      className="flex items-center justify-between px-2.5 py-1.5 rounded"
                      style={{ background: 'var(--qf-bg-toolbar)' }}
                    >
                      <span>{perm}</span>
                      <span className="text-emerald-400 font-medium">Zugelassen</span>
                    </div>
                  )
                )}
              </div>
            </div>
          )}

          {tab === 'details' && (
            <div className="grid grid-cols-[115px_1fr] gap-y-2">
              <span style={{ color: 'var(--qf-text-muted)' }}>Dateiname:</span>
              <span className="break-all">{entry.name}</span>
              <span style={{ color: 'var(--qf-text-muted)' }}>Erweiterung:</span>
              <span className="font-mono-tabular">{entry.extension || '—'}</span>
              <span style={{ color: 'var(--qf-text-muted)' }}>Vollständiger Pfad:</span>
              <span className="font-mono-tabular break-all">{entry.path}</span>
              <span style={{ color: 'var(--qf-text-muted)' }}>Attribut Versteckt:</span>
              <span>{entry.isHidden ? 'Ja' : 'Nein'}</span>
            </div>
          )}
        </div>

        <div
          className="flex justify-end px-4 py-2.5 border-t"
          style={{ borderColor: 'var(--qf-border)', background: 'var(--qf-bg-toolbar)' }}
        >
          <button
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg text-xs font-medium text-white"
            style={{ background: 'var(--qf-accent-primary)' }}
          >
            OK
          </button>
        </div>
      </div>
    </div>
  );
};

/* 2. Preview / Quick Editor Modal */
interface FileViewerModalProps {
  entry: FileEntry | null;
  initialText: string;
  readOnly?: boolean;
  onClose: () => void;
  onSaveText: (entry: FileEntry, content: string) => Promise<void>;
}

export const FileViewerModal: React.FC<FileViewerModalProps> = ({
  entry,
  initialText,
  readOnly = false,
  onClose,
  onSaveText,
}) => {
  const [text, setText] = useState(initialText);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setText(initialText);
  }, [initialText, entry]);

  if (!entry) return null;

  const isImg = isImageFile(entry);
  const editable = isTextEditable(entry);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4"
      onMouseDown={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[85vh] flex flex-col rounded-xl overflow-hidden"
        style={{
          background: 'var(--qf-bg-elevated)',
          border: '1px solid var(--qf-border-strong)',
          boxShadow: 'var(--qf-shadow-popover)',
        }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-center justify-between px-4 py-3 border-b shrink-0"
          style={{ borderColor: 'var(--qf-border)', background: 'var(--qf-bg-titlebar)' }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <FileIcon entry={entry} size={20} />
            <span className="text-xs font-semibold truncate">{entry.name}</span>
            <span className="text-[11px] tabular-nums opacity-60">
              ({formatBytes(entry.size)})
            </span>
          </div>
          <div className="flex items-center gap-2">
            {editable && !readOnly && (
              <button
                onClick={async () => {
                  setSaving(true);
                  await onSaveText(entry, text);
                  setSaving(false);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-medium text-white"
                style={{ background: 'var(--qf-accent-primary)' }}
              >
                <Save className="w-3.5 h-3.5" />
                <span>{saving ? 'Speichert…' : 'Speichern'}</span>
              </button>
            )}
            <button onClick={onClose} className="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-auto p-4" style={{ background: 'var(--qf-bg-canvas)' }}>
          {isImg && entry.thumbnailUrl ? (
            <div className="flex items-center justify-center min-h-[300px]">
              <img
                src={entry.thumbnailUrl}
                alt={entry.name}
                referrerPolicy="no-referrer"
                className="max-w-full max-h-[65vh] rounded-lg shadow-lg"
              />
            </div>
          ) : editable ? (
            <textarea
              value={text}
              readOnly={readOnly}
              onChange={(e) => setText(e.target.value)}
              className="w-full h-[55vh] p-3 rounded-lg font-mono-tabular text-xs outline-none resize-none leading-relaxed"
              style={{
                background: 'var(--qf-bg-toolbar)',
                border: '1px solid var(--qf-border)',
                color: 'var(--qf-text-primary)',
              }}
            />
          ) : (
            <div className="py-12 text-center space-y-2">
              <FileIcon entry={entry} size={64} />
              <div className="text-sm font-semibold pt-2">{entry.name}</div>
              <p className="text-xs" style={{ color: 'var(--qf-text-muted)' }}>
                Typ: {getFileTypeLabel(entry)} · Pfad: {entry.path}
              </p>
              <p className="text-xs" style={{ color: 'var(--qf-text-secondary)' }}>
                {entry.content || 'Binär- oder Paketdatei. In der Electron-Desktop-App direkt über Windows-Standardprogramm startbar.'}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

/* 3. Öffnen mit Modal */
interface OpenWithModalProps {
  entry: FileEntry | null;
  onClose: () => void;
  onPickHandler: (handler: 'viewer' | 'terminal' | 'native', entry: FileEntry) => void;
}

export const OpenWithModal: React.FC<OpenWithModalProps> = ({
  entry,
  onClose,
  onPickHandler,
}) => {
  if (!entry) return null;

  const handlers = [
    {
      id: 'viewer' as const,
      title: 'Quick Files Editor / Vorschau',
      desc: 'Integrierter Text-, Code- und Medien-Viewer',
      icon: <Code className="w-4 h-4 text-purple-400" />,
    },
    {
      id: 'native' as const,
      title: 'System-Standardanwendung',
      desc: 'Öffnet mit verknüpftem Windows-Programm (Electron IPC / Fallback)',
      icon: <FileText className="w-4 h-4 text-sky-400" />,
    },
    {
      id: 'terminal' as const,
      title: 'Windows Terminal / CMD',
      desc: 'In Konsole inspizieren oder ausführen',
      icon: <Terminal className="w-4 h-4 text-emerald-400" />,
    },
    {
      id: 'viewer' as const,
      title: 'Bild- & Asset-Inspektor',
      desc: 'Vorschau mit Metadaten',
      icon: <ImageIcon className="w-4 h-4 text-amber-400" />,
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
      onMouseDown={onClose}
    >
      <div
        className="w-full max-w-sm rounded-xl overflow-hidden"
        style={{
          background: 'var(--qf-bg-elevated)',
          border: '1px solid var(--qf-border-strong)',
          boxShadow: 'var(--qf-shadow-popover)',
        }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-center justify-between px-4 py-3 border-b"
          style={{ borderColor: 'var(--qf-border)' }}
        >
          <span className="text-xs font-semibold truncate">Öffnen mit — {entry.name}</span>
          <button onClick={onClose} className="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-2.5 space-y-1.5">
          {handlers.map((h, i) => (
            <button
              key={i}
              onClick={() => {
                onPickHandler(h.id, entry);
                onClose();
              }}
              className="w-full flex items-center gap-3 p-2.5 rounded-lg text-left transition-colors hover:bg-black/10 dark:hover:bg-white/10"
              style={{ background: 'var(--qf-bg-toolbar)' }}
            >
              {h.icon}
              <div className="min-w-0">
                <div className="text-xs font-semibold">{h.title}</div>
                <div className="text-[11px] truncate" style={{ color: 'var(--qf-text-muted)' }}>
                  {h.desc}
                </div>
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};

/* 4. Interactive Browser Terminal Drawer (for CMD / Admin CMD / Terminal in Web Preview) */
interface TerminalDrawerProps {
  session: { mode: TerminalLaunchMode; cwd: string } | null;
  onClose: () => void;
  onRefreshDir: () => void;
}

export const TerminalDrawer: React.FC<TerminalDrawerProps> = ({
  session,
  onClose,
  onRefreshDir,
}) => {
  const [cwd, setCwd] = useState(session?.cwd || 'C:\\Users\\QuickFiles\\Downloads');
  const [lines, setLines] = useState<string[]>([]);
  const [cmd, setCmd] = useState('');
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!session) return;
    setCwd(session.cwd);
    const header =
      session.mode === 'admin-cmd'
        ? 'Administrator: Eingabeaufforderung [Quick Files Elevated Shell]'
        : session.mode === 'terminal'
        ? 'Windows Terminal — PowerShell 7 [Quick Files]'
        : 'Microsoft Windows Eingabeaufforderung [Quick Files Shell]';
    setLines([
      header,
      'Befehle: dir, ls, mkdir <name>, type <datei>, whoami, pwd, cls, help',
      '',
    ]);
  }, [session]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [lines]);

  if (!session) return null;

  const runCommand = (raw: string) => {
    const trimmed = raw.trim();
    const prompt = session.mode === 'terminal' ? `PS ${cwd}> ` : `${cwd}>`;
    if (!trimmed) {
      setLines((p) => [...p, prompt]);
      return;
    }

    const [verb, ...rest] = trimmed.split(' ');
    const arg = rest.join(' ');
    const out: string[] = [`${prompt}${trimmed}`];

    switch (verb.toLowerCase()) {
      case 'cls':
      case 'clear':
        setLines([]);
        return;
      case 'help':
        out.push('dir / ls        Ordnerinhalt anzeigen');
        out.push('mkdir <Name>    Neuen Ordner erstellen');
        out.push('type <Datei>    Dateiinhalt ausgeben');
        out.push('whoami          Aktueller Benutzer & Zugriffsstufe');
        out.push('pwd             Aktuellen Pfad anzeigen');
        out.push('cls             Ausgabe leeren');
        break;
      case 'pwd':
        out.push(cwd);
        break;
      case 'whoami':
        out.push(
          session.mode === 'admin-cmd'
            ? 'quickfiles\\administrator (Hohe Zugriffsstufe / Admin)'
            : 'quickfiles\\benutzer (Standard)'
        );
        break;
      case 'dir':
      case 'ls': {
        const items = vfs.readDir(cwd);
        if (items.length === 0) {
          out.push('  <Verzeichnis ist leer>');
        } else {
          items.forEach((i) => {
            const tag = i.isDirectory ? '<DIR>     ' : formatBytes(i.size).padStart(10, ' ');
            out.push(`  ${tag}  ${i.name}`);
          });
        }
        break;
      }
      case 'mkdir':
      case 'md':
        if (!arg) {
          out.push('Syntaxfehler: mkdir <Ordnername>');
        } else {
          vfs.mkdir(cwd, arg);
          onRefreshDir();
          out.push(`Ordner "${arg}" erstellt.`);
        }
        break;
      case 'type':
      case 'cat': {
        const match = vfs.readDir(cwd).find((i) => i.name.toLowerCase() === arg.toLowerCase());
        if (!match) out.push(`Datei nicht gefunden: ${arg}`);
        else if (match.isDirectory) out.push('Zugriff verweigert: Ziel ist ein Verzeichnis.');
        else out.push(match.content || '<Binärdatei>');
        break;
      }
      default:
        out.push(`"${verb}" ausgeführt (Web-Shell-Simulation; in Electron wird native Konsole gestartet).`);
    }

    setLines((prev) => [...prev, ...out, '']);
  };

  return (
    <div
      className="h-52 shrink-0 flex flex-col border-t"
      style={{
        background: '#0d0d11',
        borderColor: 'var(--qf-border-strong)',
        color: '#e4e4e7',
      }}
    >
      <div
        className="flex items-center justify-between px-3 py-1.5 border-b text-xs"
        style={{ borderColor: 'rgba(255,255,255,0.08)', background: '#15151b' }}
      >
        <div className="flex items-center gap-2">
          {session.mode === 'admin-cmd' ? (
            <ShieldAlert className="w-3.5 h-3.5 text-amber-400" />
          ) : (
            <Terminal className="w-3.5 h-3.5 text-purple-400" />
          )}
          <span className="font-semibold">
            {session.mode === 'admin-cmd'
              ? 'Administrator: CMD'
              : session.mode === 'terminal'
              ? 'Windows Terminal'
              : 'CMD'}
          </span>
          <span className="font-mono-tabular text-[11px] opacity-60">{cwd}</span>
        </div>
        <button onClick={onClose} className="p-1 rounded hover:bg-white/10">
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto qf-scroll p-2.5 font-mono-tabular text-xs space-y-0.5 select-text">
        {lines.map((line, i) => (
          <div key={i} className="whitespace-pre-wrap leading-snug">
            {line}
          </div>
        ))}
        <div ref={endRef} />
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          runCommand(cmd);
          setCmd('');
        }}
        className="flex items-center gap-2 px-3 py-1.5 border-t font-mono-tabular text-xs"
        style={{ borderColor: 'rgba(255,255,255,0.08)' }}
      >
        <span className="text-purple-400 shrink-0">
          {session.mode === 'terminal' ? `PS ${cwd}>` : `${cwd}>`}
        </span>
        <input
          autoFocus
          value={cmd}
          onChange={(e) => setCmd(e.target.value)}
          placeholder="Befehl eingeben (z. B. dir, help, mkdir Test)..."
          className="flex-1 bg-transparent outline-none text-zinc-100"
        />
      </form>
    </div>
  );
};

/* 5. Verpacken / Komprimieren Einstellungs-Popup */
interface CompressModalProps {
  targets: FileEntry[];
  initialFormat: ArchiveFormat;
  currentPath: string;
  onClose: () => void;
  onConfirm: (options: CompressOptions) => Promise<void>;
}

export const CompressModal: React.FC<CompressModalProps> = ({
  targets,
  initialFormat,
  currentPath,
  onClose,
  onConfirm,
}) => {
  const [baseName, setBaseName] = useState('Archiv');
  const [format, setFormat] = useState<ArchiveFormat>(initialFormat);
  const [level, setLevel] = useState<CompressionLevel>('normal');
  const [preserveFolders, setPreserveFolders] = useState(true);
  const [includeHidden, setIncludeHidden] = useState(false);
  const [deleteSourcesAfter, setDeleteSourcesAfter] = useState(false);
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (targets.length === 0) return;
    const defaultStem =
      targets.length === 1
        ? targets[0].isDirectory
          ? targets[0].name
          : targets[0].name.replace(/\.[^.]+$/, '') || targets[0].name
        : 'Archiv';
    setBaseName(defaultStem);
    setFormat(initialFormat);
    setLevel('normal');
    setPreserveFolders(true);
    setIncludeHidden(false);
    setDeleteSourcesAfter(false);
    setPassword('');
    setError(null);
    setSubmitting(false);
  }, [targets, initialFormat]);

  if (targets.length === 0) return null;

  const totalSize = targets.reduce((acc, item) => acc + item.size, 0);
  const cleanStem = baseName.trim().replace(/\.(tar\.gz|zip|7z|tar)$/i, '') || 'Archiv';
  const finalArchiveName = `${cleanStem}.${format}`;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await onConfirm({
        archiveName: finalArchiveName,
        format,
        level,
        includeHidden,
        flattenPaths: !preserveFolders,
        deleteSourcesAfter,
        password: format === '7z' && password.trim() ? password.trim() : undefined,
      });
      onClose();
    } catch (err) {
      setError(String(err || 'Fehler beim Erstellen des Archivs.'));
      setSubmitting(false);
    }
  };

  const formats: { id: ArchiveFormat; label: string; hint: string }[] = [
    { id: 'zip', label: 'ZIP', hint: 'Universal (.zip)' },
    { id: '7z', label: '7Z', hint: 'Hohe Ratio (7-Zip)' },
    { id: 'tar.gz', label: 'TAR.GZ', hint: 'Gzip-Kompression' },
    { id: 'tar', label: 'TAR', hint: 'Container ohne Kompression' },
  ];

  const levels: { id: CompressionLevel; label: string; desc: string }[] = [
    { id: 'store', label: 'Keine (Speichern)', desc: 'Schnellstes Verpacken ohne Komprimierung' },
    { id: 'fast', label: 'Schnell', desc: 'Leichte Kompression, sehr zügig' },
    { id: 'normal', label: 'Normal', desc: 'Ausgewogen zwischen Tempo & Größe' },
    { id: 'maximum', label: 'Maximal', desc: 'Kleinstmögliche Dateigröße' },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
      onMouseDown={onClose}
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-xl overflow-hidden"
        style={{
          background: 'var(--qf-bg-elevated)',
          border: '1px solid var(--qf-border-strong)',
          boxShadow: 'var(--qf-shadow-popover)',
        }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-center justify-between px-4 py-3 border-b"
          style={{ borderColor: 'var(--qf-border)', background: 'var(--qf-bg-titlebar)' }}
        >
          <span className="inline-flex items-center gap-2 text-xs font-semibold">
            <Archive className="w-4 h-4 text-amber-400" />
            <span>Archiv erstellen & Komprimierung</span>
          </span>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-black/10 dark:hover:bg-white/10"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-4 text-xs">
          {/* Archivname */}
          <div className="space-y-1.5">
            <label className="block text-[11px] font-semibold" style={{ color: 'var(--qf-text-secondary)' }}>
              Archivname
            </label>
            <div
              className="flex items-center rounded-lg overflow-hidden"
              style={{ background: 'var(--qf-bg-toolbar)', border: '1px solid var(--qf-border)' }}
            >
              <input
                autoFocus
                value={baseName}
                onChange={(e) => setBaseName(e.target.value)}
                className="flex-1 px-3 py-2 text-xs bg-transparent outline-none"
                placeholder="Archivname"
              />
              <span
                className="px-2.5 py-2 text-[11px] font-mono-tabular font-semibold border-l"
                style={{
                  borderColor: 'var(--qf-border)',
                  color: 'var(--qf-accent-primary)',
                  background: 'var(--qf-bg-canvas)',
                }}
              >
                .{format}
              </span>
            </div>
            <div className="flex justify-between text-[11px] tabular-nums" style={{ color: 'var(--qf-text-muted)' }}>
              <span>
                {targets.length} {targets.length === 1 ? 'Element' : 'Elemente'} ({formatBytes(totalSize)})
              </span>
              <span className="truncate max-w-[200px]" title={currentPath}>
                Ziel: {currentPath}
              </span>
            </div>
          </div>

          {/* Archivformat */}
          <div className="space-y-1.5">
            <label className="block text-[11px] font-semibold" style={{ color: 'var(--qf-text-secondary)' }}>
              Archivformat
            </label>
            <div className="grid grid-cols-4 gap-1.5">
              {formats.map((f) => {
                const active = format === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => {
                      setFormat(f.id);
                      if (f.id === 'tar') setLevel('store');
                    }}
                    className="py-1.5 px-2 rounded-lg text-xs font-semibold transition-all"
                    style={{
                      background: active ? 'var(--qf-accent-primary)' : 'var(--qf-bg-toolbar)',
                      color: active ? '#ffffff' : 'var(--qf-text-primary)',
                      border: `1px solid ${active ? 'var(--qf-accent-primary)' : 'var(--qf-border)'}`,
                    }}
                  >
                    {f.label}
                  </button>
                );
              })}
            </div>
            <p className="text-[11px]" style={{ color: 'var(--qf-text-muted)' }}>
              {formats.find((f) => f.id === format)?.hint} · Hinweis: .rar-Erstellung ist proprietär (WinRAR); .rar-Dateien lassen sich aber direkt öffnen &amp; entpacken.
            </p>
          </div>

          {/* Kompressionsstufe */}
          <div className="space-y-1.5">
            <label className="block text-[11px] font-semibold" style={{ color: 'var(--qf-text-secondary)' }}>
              Kompressionsstärke
            </label>
            <div className="grid grid-cols-2 gap-1.5">
              {levels.map((l) => {
                const active = level === l.id;
                const disabled = format === 'tar' && l.id !== 'store';
                return (
                  <button
                    key={l.id}
                    type="button"
                    disabled={disabled}
                    onClick={() => setLevel(l.id)}
                    className={`p-2 rounded-lg text-left transition-all ${disabled ? 'opacity-40 cursor-not-allowed' : ''}`}
                    style={{
                      background: active ? 'var(--qf-accent-soft)' : 'var(--qf-bg-toolbar)',
                      border: `1px solid ${active ? 'var(--qf-accent-primary)' : 'var(--qf-border)'}`,
                    }}
                  >
                    <div className="font-semibold text-[11px]">{l.label}</div>
                    <div className="text-[10px] leading-tight mt-0.5" style={{ color: 'var(--qf-text-muted)' }}>
                      {l.desc}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Erweiterte Optionen */}
          <div
            className="rounded-lg p-3 space-y-2"
            style={{ background: 'var(--qf-bg-toolbar)', border: '1px solid var(--qf-border)' }}
          >
            <label className="flex items-center justify-between gap-2 cursor-pointer">
              <span>Ordnerstruktur beibehalten</span>
              <input
                type="checkbox"
                checked={preserveFolders}
                onChange={(e) => setPreserveFolders(e.target.checked)}
                className="accent-purple-600"
              />
            </label>
            <label className="flex items-center justify-between gap-2 cursor-pointer">
              <span>Versteckte Dateien einschließen</span>
              <input
                type="checkbox"
                checked={includeHidden}
                onChange={(e) => setIncludeHidden(e.target.checked)}
                className="accent-purple-600"
              />
            </label>
            <label className="flex items-center justify-between gap-2 cursor-pointer">
              <span className={deleteSourcesAfter ? 'text-amber-400 font-medium' : ''}>
                Quelldateien nach Erstellung löschen
              </span>
              <input
                type="checkbox"
                checked={deleteSourcesAfter}
                onChange={(e) => setDeleteSourcesAfter(e.target.checked)}
                className="accent-purple-600"
              />
            </label>

            {format === '7z' && (
              <div className="pt-2 border-t space-y-1" style={{ borderColor: 'var(--qf-border)' }}>
                <label className="flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--qf-text-secondary)' }}>
                  <Lock className="w-3 h-3" />
                  <span>Passwort (optional, AES-256 via 7-Zip)</span>
                </label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Leer lassen für unverschlüsseltes Archiv"
                  className="w-full px-2.5 py-1.5 rounded text-xs outline-none"
                  style={{
                    background: 'var(--qf-bg-canvas)',
                    border: '1px solid var(--qf-border)',
                  }}
                />
              </div>
            )}
          </div>

          {error && (
            <div className="p-2.5 rounded-lg text-[11px] bg-red-500/15 text-red-300 border border-red-500/30">
              {error}
            </div>
          )}
        </div>

        <div
          className="flex items-center justify-end gap-2 px-4 py-3 border-t"
          style={{ borderColor: 'var(--qf-border)', background: 'var(--qf-bg-toolbar)' }}
        >
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-lg text-xs font-medium hover:bg-black/10 dark:hover:bg-white/10"
          >
            Abbrechen
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="px-4 py-1.5 rounded-lg text-xs font-semibold text-white disabled:opacity-60"
            style={{ background: 'var(--qf-accent-primary)' }}
          >
            {submitting ? 'Verpackt…' : 'Archiv erstellen'}
          </button>
        </div>
      </form>
    </div>
  );
};

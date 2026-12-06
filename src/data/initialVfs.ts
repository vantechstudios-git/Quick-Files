import type { DriveInfo, FileEntry, PinnedItem } from '../types/files';

const now = Date.now();
const hour = 3600 * 1000;
const day = 24 * hour;

// Embedded SVG data-URI landscape thumbnail (zero external network dependency)
export const SAMPLE_MOUNTAIN_SVG =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 200">
    <defs>
      <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#1e3a5f"/>
        <stop offset="60%" stop-color="#4c83b6"/>
        <stop offset="100%" stop-color="#a6c8e4"/>
      </linearGradient>
      <linearGradient id="m1" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#2c4968"/>
        <stop offset="100%" stop-color="#172436"/>
      </linearGradient>
    </defs>
    <rect width="320" height="200" fill="url(#sky)"/>
    <circle cx="248" cy="48" r="18" fill="#fef3c7" opacity="0.88"/>
    <path d="M0 142 L58 84 L112 126 L186 58 L254 118 L320 76 L320 200 L0 200 Z" fill="url(#m1)"/>
    <path d="M0 165 L86 112 L152 152 L226 102 L320 156 L320 200 L0 200 Z" fill="#182b24"/>
    <path d="M186 58 L169 78 L182 75 L196 81 L204 75 Z" fill="#f1f5f9" opacity="0.85"/>
  </svg>`);

export const SAMPLE_UI_THUMB_SVG =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 200">
    <rect width="320" height="200" fill="#141418"/>
    <rect x="22" y="24" width="84" height="152" rx="8" fill="#1f1f26" stroke="#3b3b49"/>
    <rect x="118" y="24" width="180" height="44" rx="8" fill="#6d28d9" opacity="0.85"/>
    <rect x="118" y="80" width="84" height="96" rx="8" fill="#23232c"/>
    <rect x="214" y="80" width="84" height="96" rx="8" fill="#23232c"/>
  </svg>`);

export const ICON_QF_APP =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" fill="none">
    <defs>
      <linearGradient id="qfa-bg" x1="24" y1="38" x2="232" y2="220" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="#140F22"/>
        <stop offset="55%" stop-color="#0B0912"/>
        <stop offset="100%" stop-color="#06050A"/>
      </linearGradient>
      <linearGradient id="qfa-rim" x1="20" y1="38" x2="236" y2="220" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="#C084FC"/>
        <stop offset="50%" stop-color="#9333EA"/>
        <stop offset="100%" stop-color="#7E22CE"/>
      </linearGradient>
      <linearGradient id="qfa-txt" x1="128" y1="100" x2="128" y2="184" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stop-color="#E9D5FF"/>
        <stop offset="55%" stop-color="#C084FC"/>
        <stop offset="100%" stop-color="#9333EA"/>
      </linearGradient>
    </defs>
    <path d="M18 64C18 49.6406 29.6406 38 44 38H92C98.9 38 105.5 40.7 110.4 45.6L123.6 58.8C125.9 61.1 129 62.4 132.2 62.4H212C226.359 62.4 238 74.0406 238 88.4V194C238 208.359 226.359 220 212 220H44C29.6406 220 18 208.359 18 194V64Z" fill="url(#qfa-bg)" stroke="url(#qfa-rim)" stroke-width="12" stroke-linejoin="round"/>
    <path d="M26 84H230" stroke="#A855F7" stroke-opacity="0.28" stroke-width="4" stroke-linecap="round"/>
    <path fill-rule="evenodd" clip-rule="evenodd" d="M90 106C70.1177 106 54 122.118 54 142C54 161.882 70.1177 178 90 178C97.8 178 105 175.5 110.9 171.3L118.4 178.8C121.6 182 126.8 182 130 178.8C133.2 175.6 133.2 170.4 130 167.2L122.3 159.5C124.7 154.2 126 148.3 126 142C126 122.118 109.882 106 90 106ZM90 122.5C100.77 122.5 109.5 131.23 109.5 142C109.5 152.77 100.77 161.5 90 161.5C79.2304 161.5 70.5 152.77 70.5 142C70.5 131.23 79.2304 122.5 90 122.5Z" fill="url(#qfa-txt)"/>
    <rect x="145" y="106" width="17" height="72" rx="8.5" fill="url(#qfa-txt)"/>
    <rect x="145" y="106" width="53" height="16.5" rx="8.25" fill="url(#qfa-txt)"/>
    <rect x="145" y="134" width="43" height="15.5" rx="7.75" fill="url(#qfa-txt)"/>
  </svg>`);

export const ICON_SIMPLE_CLICKER =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <defs>
      <linearGradient id="sca" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#f97316"/>
        <stop offset="100%" stop-color="#dc2626"/>
      </linearGradient>
    </defs>
    <rect x="6" y="6" width="52" height="52" rx="14" fill="url(#sca)"/>
    <circle cx="32" cy="32" r="15" fill="#fff" opacity="0.2"/>
    <path d="M27 20L43 32L35 34L39 43L34 45L30 36L24 41V20Z" fill="#ffffff"/>
  </svg>`);

export const ICON_FROST_ENGINE =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <defs>
      <linearGradient id="fea" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#0ea5e9"/>
        <stop offset="100%" stop-color="#1e3a8a"/>
      </linearGradient>
    </defs>
    <rect x="6" y="6" width="52" height="52" rx="14" fill="url(#fea)"/>
    <path d="M32 14V50M16 23L48 41M48 23L16 41" stroke="#e0f2fe" stroke-width="3.5" stroke-linecap="round"/>
    <circle cx="32" cy="32" r="6" fill="#38bdf8" stroke="#ffffff" stroke-width="2"/>
  </svg>`);

export const INITIAL_DRIVES: DriveInfo[] = [
  {
    id: 'C:\\',
    name: 'Lokaler Datenträger (C:)',
    letter: 'C',
    path: 'C:\\',
    totalBytes: 512 * 1024 ** 3,
    freeBytes: 184 * 1024 ** 3,
    kind: 'local',
  },
  {
    id: 'D:\\',
    name: 'Projekte & Apps (D:)',
    letter: 'D',
    path: 'D:\\',
    totalBytes: 1000 * 1024 ** 3,
    freeBytes: 428 * 1024 ** 3,
    kind: 'local',
  },
  {
    id: 'F:\\',
    name: 'Work Export (F:)',
    letter: 'F',
    path: 'F:\\',
    totalBytes: 2000 * 1024 ** 3,
    freeBytes: 912 * 1024 ** 3,
    kind: 'export',
  },
  {
    id: 'OneDrive:\\',
    name: 'OneDrive - Persönlich',
    letter: 'O',
    path: 'OneDrive:\\',
    totalBytes: 1024 * 1024 ** 3,
    freeBytes: 840 * 1024 ** 3,
    kind: 'cloud',
  },
];

export const INITIAL_PINNED_ITEMS: PinnedItem[] = [
  { id: 'pin-onedrive', label: 'OneDrive - Persönlich', path: 'OneDrive:\\', iconKey: 'cloud', isPinned: true },
  { id: 'pin-desktop', label: 'Desktop', path: 'C:\\Users\\QuickFiles\\Desktop', iconKey: 'desktop', isPinned: true },
  { id: 'pin-downloads', label: 'Downloads', path: 'C:\\Users\\QuickFiles\\Downloads', iconKey: 'downloads', isPinned: true },
  { id: 'pin-docs', label: 'Dokumente', path: 'C:\\Users\\QuickFiles\\Dokumente', iconKey: 'documents', isPinned: true },
  { id: 'pin-pics', label: 'Bilder', path: 'C:\\Users\\QuickFiles\\Bilder', iconKey: 'pictures', isPinned: true },
  { id: 'pin-music', label: 'Musik', path: 'C:\\Users\\QuickFiles\\Musik', iconKey: 'music', isPinned: true },
];

function entry(
  parentPath: string,
  name: string,
  isDirectory: boolean,
  size: number,
  offsetMs: number,
  extra: Partial<FileEntry> = {}
): FileEntry {
  const sep = parentPath.endsWith('\\') ? '' : '\\';
  const fullPath = `${parentPath}${sep}${name}`;
  const dotIdx = name.lastIndexOf('.');
  const extension = isDirectory || dotIdx <= 0 ? '' : name.slice(dotIdx).toLowerCase();
  return {
    id: fullPath,
    name,
    path: fullPath,
    parentPath,
    isDirectory,
    extension,
    size,
    createdAt: now - offsetMs - hour * 4,
    modifiedAt: now - offsetMs,
    isHidden: name.startsWith('.'),
    permissions: 'Administrator (Vollzugriff)',
    ...extra,
  };
}

export const INITIAL_VFS_ENTRIES: FileEntry[] = [
  // Root structure C:\
  entry('C:\\', 'Users', true, 0, day * 20),
  entry('C:\\', 'Program Files', true, 0, day * 45),
  entry('C:\\', 'Windows', true, 0, day * 90),
  entry('C:\\', 'Tools', true, 0, day * 5),
  entry('C:\\Tools', 'QuickFiles.exe', false, 68_420_112, day * 1, {
    content: 'Quick Files Desktop Executable v1.0.0 (Electron x64)',
    iconUrl: ICON_QF_APP,
  }),
  entry('C:\\Tools', 'clean-cache.bat', false, 1420, day * 2, {
    content: '@echo off\necho Quick Files Cache wird bereinigt...\ndel /q /s "%TEMP%\\qf_*"\necho Fertig.\n',
  }),

  entry('C:\\Users', 'QuickFiles', true, 0, day * 18),
  entry('C:\\Users\\QuickFiles', 'Start', true, 0, hour * 1),
  entry('C:\\Users\\QuickFiles', 'Desktop', true, 0, hour * 2),
  entry('C:\\Users\\QuickFiles', 'Downloads', true, 0, hour * 0.2),
  entry('C:\\Users\\QuickFiles', 'Dokumente', true, 0, day * 1),
  entry('C:\\Users\\QuickFiles', 'Bilder', true, 0, day * 3),
  entry('C:\\Users\\QuickFiles', 'Musik', true, 0, day * 6),

  // Start folder
  entry('C:\\Users\\QuickFiles\\Start', 'Quick Files Roadmap.qnote', false, 4820, hour * 2, {
    content: '# Quick Files — Workspace\n\n- Schneller Explorer ohne Bloat\n- Aufgeräumtes Rechtsklick-Menü\n- Discord-Style Fenster-Shell\n- Individuelles Farb-Studio',
  }),
  entry('C:\\Users\\QuickFiles\\Start', 'System-Check.ps1', false, 2140, hour * 8, {
    content: 'Get-PSDrive -PSProvider FileSystem | Format-Table Name, Used, Free',
  }),

  // Desktop
  entry('C:\\Users\\QuickFiles\\Desktop', 'Quick Files.lnk', false, 2048, hour * 3, {
    content: 'Shortcut -> C:\\Tools\\QuickFiles.exe',
    iconUrl: ICON_QF_APP,
  }),
  entry('C:\\Users\\QuickFiles\\Desktop', 'Release Notes v1.0.md', false, 3920, day * 1, {
    content: '# Release Notes Quick Files 1.0\n\nAlle Kernmodule aktiv.',
  }),

  // Downloads (Inspired directly by the user's Windows 11 screenshot!)
  entry('C:\\Users\\QuickFiles\\Downloads', 'prompt für apps quick files.qnote', false, 6420, hour * 0.5, {
    content:
      'Quick Files Brief:\n- Aufgeräumter Win11-Explorer ohne Bloat\n- Große Icons als Standard\n- Links: Sortieren, Ansicht, Design + Tabs + Schnellzugriff\n- Rechts: Aufklappbare Detailansicht\n- Rechtsklick-Menü für Leerbereich & Dateien/Programme',
  }),
  entry('C:\\Users\\QuickFiles\\Downloads', 'todorn.qnote', false, 3180, hour * 1.2, {
    content:
      '[x] Rahmenlose Titelleiste & Window Controls\n[x] Farb-Studio mit HSV-Rad & Verläufen\n[x] Rechtsklick-Kontextmenü mit Extrahieren & Terminal\n[ ] Windows Installer testen',
  }),
  entry('C:\\Users\\QuickFiles\\Downloads', 'SimpleClicker1.2.aab', false, 24_810_496, hour * 2.1, {
    content: 'Android App Bundle (SimpleClicker v1.2 Release Build)',
  }),
  entry('C:\\Users\\QuickFiles\\Downloads', 'quick-draw (4).zip', false, 14_620_000, hour * 2.5, {
    archiveEntries: [
      { name: 'src/App.tsx', size: 8420, content: 'export function App() { return "Quick Draw"; }' },
      { name: 'src/canvas.ts', size: 12400, content: '// Vector stroke engine' },
      { name: 'package.json', size: 680, content: '{"name":"quick-draw","version":"1.4.0"}' },
    ],
  }),
  entry('C:\\Users\\QuickFiles\\Downloads', '1.sm.webp', false, 482_310, hour * 3.0, {
    thumbnailUrl: SAMPLE_MOUNTAIN_SVG,
    content: '1280 × 800 px · WebP Landschaftsaufnahme',
  }),
  entry('C:\\Users\\QuickFiles\\Downloads', 'Unbenannt 4.qdproj', false, 1_940_200, hour * 3.8, {
    content: '{"project":"Unbenannt 4","layers":6,"resolution":"1920x1080"}',
  }),
  entry('C:\\Users\\QuickFiles\\Downloads', 'quick-draw (3).zip', false, 14_210_000, hour * 4.5, {
    archiveEntries: [
      { name: 'README.md', size: 1200, content: '# Quick Draw v1.3' },
      { name: 'dist/index.html', size: 4200, content: '<!doctype html>' },
    ],
  }),
  entry('C:\\Users\\QuickFiles\\Downloads', 'quick-draw (2).zip', false, 13_980_000, day * 2, {
    archiveEntries: [{ name: 'index.ts', size: 2200, content: 'console.log("qd2");' }],
  }),
  entry('C:\\Users\\QuickFiles\\Downloads', 'quick-draw (1).zip', false, 13_410_000, day * 3, {
    archiveEntries: [{ name: 'index.ts', size: 1900, content: 'console.log("qd1");' }],
  }),
  entry('C:\\Users\\QuickFiles\\Downloads', 'quick-draw.zip', false, 12_880_000, day * 5, {
    archiveEntries: [{ name: 'main.tsx', size: 3400, content: '// Quick Draw initial release' }],
  }),
  entry('C:\\Users\\QuickFiles\\Downloads', 'prompt für apps quick draw.qnote', false, 4910, hour * 5.2, {
    content: 'Quick Draw: Schnelle Zeichen-App mit Ebenen und SVG-Export.',
  }),
  entry('C:\\Users\\QuickFiles\\Downloads', 'prompt für apps.qnote', false, 5340, hour * 6.0, {
    content: 'Sammlung der App-Konzepte: Quick Files, Quick Draw, Vantech Notes.',
  }),
  entry('C:\\Users\\QuickFiles\\Downloads', 'quick-note (4).zip', false, 8_420_000, day * 1.4, {
    archiveEntries: [
      { name: 'notes.json', size: 4100, content: '{"notes":12}' },
      { name: 'theme.css', size: 1850, content: ':root { --accent: #9333ea; }' },
    ],
  }),
  entry('C:\\Users\\QuickFiles\\Downloads', 'SimpleClicker_Setup.exe', false, 42_150_000, day * 2.8, {
    content: 'Windows Executable Binary (x64)',
    iconUrl: ICON_SIMPLE_CLICKER,
  }),

  // Subfolders inside Downloads
  entry('C:\\Users\\QuickFiles\\Downloads', 'Quick Draw', true, 0, hour * 1.6, {
    previewKind: 'code',
  }),
  entry('C:\\Users\\QuickFiles\\Downloads\\Quick Draw', 'App.tsx', false, 8420, hour * 1.6, {
    content: 'export default function QuickDraw() {\n  return <canvas />;\n}',
  }),
  entry('C:\\Users\\QuickFiles\\Downloads\\Quick Draw', 'brush-engine.ts', false, 5120, hour * 2, {
    content: 'export const strokeSmooth = (pts: number[]) => pts;',
  }),

  entry('C:\\Users\\QuickFiles\\Downloads', 'AAP Mainpage', true, 0, hour * 3.1, {
    previewKind: 'image',
    thumbnailUrl: SAMPLE_UI_THUMB_SVG,
  }),
  entry('C:\\Users\\QuickFiles\\Downloads\\AAP Mainpage', 'hero-mockup.png', false, 942_000, hour * 3.1, {
    thumbnailUrl: SAMPLE_UI_THUMB_SVG,
  }),
  entry('C:\\Users\\QuickFiles\\Downloads\\AAP Mainpage', 'index.html', false, 4820, hour * 4, {
    content: '<!doctype html><html><title>AAP Mainpage</title></html>',
  }),

  entry('C:\\Users\\QuickFiles\\Downloads', 'Vantech Notes', true, 0, day * 1.1, {
    previewKind: 'code',
  }),
  entry('C:\\Users\\QuickFiles\\Downloads\\Vantech Notes', 'Architektur.md', false, 7310, day * 1.1, {
    content: '# Vantech Notes\nSynchronisierte Markdown-Notizen mit Offline-Cache.',
  }),

  entry('C:\\Users\\QuickFiles\\Downloads', 'qnote', true, 0, day * 3.2, {
    previewKind: 'code',
  }),
  entry('C:\\Users\\QuickFiles\\Downloads\\qnote', 'schema.json', false, 2810, day * 3.2, {
    content: '{\n  "format": "qnote/v2",\n  "encryption": "aes-256-gcm"\n}',
  }),

  // Dokumente, Bilder, Musik
  entry('C:\\Users\\QuickFiles\\Dokumente', 'Steuererklaerung_2026.pdf', false, 1_482_900, day * 4),
  entry('C:\\Users\\QuickFiles\\Dokumente', 'Projektplan_Q4.md', false, 6420, day * 2, {
    content: '# Projektplan Q4\nMeilensteine für Quick Files Electron & Web.',
  }),
  entry('C:\\Users\\QuickFiles\\Bilder', 'Alpen_Panorama.webp', false, 2_840_120, day * 2, {
    thumbnailUrl: SAMPLE_MOUNTAIN_SVG,
  }),
  entry('C:\\Users\\QuickFiles\\Bilder', 'UI_Konzept_Dark.png', false, 1_120_400, day * 1, {
    thumbnailUrl: SAMPLE_UI_THUMB_SVG,
  }),
  entry('C:\\Users\\QuickFiles\\Musik', 'Focus_Ambient_Mix.mp3', false, 18_400_000, day * 9),

  // D:\ folders
  entry('D:\\', 'Assets', true, 0, day * 2, { thumbnailUrl: SAMPLE_UI_THUMB_SVG }),
  entry('D:\\', 'Quick Draw', true, 0, day * 1),
  entry('D:\\', 'Vantech Notes', true, 0, day * 3),
  entry('D:\\', 'Project Frost', true, 0, day * 4),
  entry('D:\\Assets', 'Brand_Icon_QF.svg', false, 3420, day * 2, {
    content: '<svg>QF Purple & Black Vector Mark</svg>',
  }),
  entry('D:\\Quick Draw', 'README.md', false, 1980, day * 1, {
    content: '# Quick Draw Workspace on D:',
  }),
  entry('D:\\Vantech Notes', 'Sprint_Board.qnote', false, 4120, day * 3, {
    content: 'Sprint 14: File Explorer Context Menu & Electron Build.',
  }),
  entry('D:\\Project Frost', 'frost-engine.exe', false, 64_920_000, day * 4, {
    iconUrl: ICON_FROST_ENGINE,
  }),

  // F:\ Work Export
  entry('F:\\', 'Builds', true, 0, day * 2),
  entry('F:\\', 'Backups', true, 0, day * 8),
  entry('F:\\Builds', 'QuickFiles-Setup-1.0.0.exe', false, 78_410_200, day * 1, {
    iconUrl: ICON_QF_APP,
  }),
  entry('F:\\Builds', 'QuickFiles-Portable-1.0.0.exe', false, 76_120_800, day * 1, {
    iconUrl: ICON_QF_APP,
  }),

  // OneDrive
  entry('OneDrive:\\', 'Geteilte Projekte', true, 0, day * 3),
  entry('OneDrive:\\', 'Cloud-Notizen.qnote', false, 5120, day * 1, {
    content: 'Cloud-synchronisierte Notizen.',
  }),
];

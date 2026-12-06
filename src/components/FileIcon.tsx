import React, { useEffect, useRef, useState } from 'react';
import { vfs, isElectronEnv } from '../services/fileSystem';
import type { FileEntry } from '../types/files';
import { isImageFile, isProgramOrShortcutFile } from '../utils/formatters';

interface FileIconProps {
  entry: FileEntry;
  size?: number;
  showThumbnail?: boolean;
}

const MAX_THUMB_CACHE = 180;
const MAX_PROGRAM_ICON_CACHE = 250;
const electronThumbnailCache = new Map<string, string>();
const electronProgramIconCache = new Map<string, string | null>();

function setBoundedCache<T>(cache: Map<string, T>, key: string, value: T, maxEntries: number) {
  if (cache.has(key)) {
    cache.delete(key);
  } else if (cache.size >= maxEntries) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, value);
}

// Concurrency queue so opening large folders never fires hundreds of simultaneous IPC image/icon loads
const MAX_CONCURRENT_IPC = 6;
let activeIpcTasks = 0;
const pendingIpcQueue: Array<() => void> = [];

function runLimitedIpc<T>(task: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const execute = () => {
      activeIpcTasks++;
      task()
        .then(resolve, reject)
        .finally(() => {
          activeIpcTasks--;
          const next = pendingIpcQueue.shift();
          if (next) next();
        });
    };

    if (activeIpcTasks < MAX_CONCURRENT_IPC) {
      execute();
    } else {
      pendingIpcQueue.push(execute);
    }
  });
}

export const FileIcon: React.FC<FileIconProps> = ({
  entry,
  size = 56,
  showThumbnail = true,
}) => {
  const ext = entry.extension.toLowerCase();
  const isImage = isImageFile(entry);
  const isProgramOrShortcut = !entry.isDirectory && isProgramOrShortcutFile(entry);
  const cacheKey = `${entry.path}:${entry.modifiedAt}`;
  const thumbMaxDim = Math.max(96, Math.min(256, Math.round(size * 2)));
  const needsAsyncMedia =
    isElectronEnv() &&
    ((showThumbnail && isImage && !entry.thumbnailUrl) || (isProgramOrShortcut && !entry.iconUrl));

  const containerRef = useRef<HTMLDivElement>(null);
  const [isVisible, setIsVisible] = useState(!needsAsyncMedia);
  const [nativeThumb, setNativeThumb] = useState<string | null>(() =>
    isImage ? electronThumbnailCache.get(cacheKey) ?? null : null
  );
  const [nativeProgramIcon, setNativeProgramIcon] = useState<string | null>(() =>
    isProgramOrShortcut ? electronProgramIconCache.get(cacheKey) ?? null : null
  );

  useEffect(() => {
    if (!needsAsyncMedia) {
      setIsVisible(true);
      return;
    }
    if (
      (isImage && electronThumbnailCache.has(cacheKey)) ||
      (isProgramOrShortcut && electronProgramIconCache.has(cacheKey))
    ) {
      setIsVisible(true);
      return;
    }
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setIsVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setIsVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: '200px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [needsAsyncMedia, isImage, isProgramOrShortcut, cacheKey]);

  useEffect(() => {
    if (!isVisible || !showThumbnail || !isImage || entry.thumbnailUrl || !isElectronEnv()) return;
    if (entry.size > 50 * 1024 * 1024) return;
    const cached = electronThumbnailCache.get(cacheKey);
    if (cached) {
      setNativeThumb(cached);
      return;
    }
    let cancelled = false;
    runLimitedIpc(() =>
      cancelled
        ? Promise.resolve('')
        : window.quickFilesDesktop!.fs.readImageDataUrl(entry.path, thumbMaxDim)
    )
      .then((dataUrl) => {
        if (cancelled || !dataUrl) return;
        setBoundedCache(electronThumbnailCache, cacheKey, dataUrl, MAX_THUMB_CACHE);
        setNativeThumb(dataUrl);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isVisible, showThumbnail, isImage, entry.path, entry.thumbnailUrl, entry.size, cacheKey, thumbMaxDim]);

  useEffect(() => {
    if (!isProgramOrShortcut) {
      setNativeProgramIcon(null);
      return;
    }
    if (entry.iconUrl || !isElectronEnv()) return;
    if (electronProgramIconCache.has(cacheKey)) {
      setNativeProgramIcon(electronProgramIconCache.get(cacheKey) ?? null);
      return;
    }
    if (!isVisible) return;
    setNativeProgramIcon(null);
    let cancelled = false;
    runLimitedIpc(() =>
      cancelled
        ? Promise.resolve(null)
        : window.quickFilesDesktop!.fs.getFileIcon(entry.path)
    )
      .then((dataUrl) => {
        if (cancelled) return;
        setBoundedCache(electronProgramIconCache, cacheKey, dataUrl || null, MAX_PROGRAM_ICON_CACHE);
        if (dataUrl) {
          setNativeProgramIcon(dataUrl);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setBoundedCache(electronProgramIconCache, cacheKey, null, MAX_PROGRAM_ICON_CACHE);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [isVisible, isProgramOrShortcut, entry.path, entry.iconUrl, cacheKey]);

  // Folder with Windows 11 layered style + inner miniature preview
  if (entry.isDirectory) {
    const preview = !isElectronEnv() ? vfs.getFolderPreviewInfo(entry.path) : null;
    const thumb = showThumbnail ? entry.thumbnailUrl || preview?.thumbnailUrl : undefined;
    const hasCode = entry.previewKind === 'code' || preview?.hasCode;

    return (
      <div
        className="relative flex items-center justify-center shrink-0 select-none"
        style={{ width: size, height: size }}
      >
        <svg viewBox="0 0 64 64" className="w-full h-full drop-shadow-[0_4px_8px_rgba(0,0,0,0.28)]">
          <defs>
            <linearGradient id={`f-back-${entry.name.length}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#eab308" />
              <stop offset="100%" stopColor="#ca8a04" />
            </linearGradient>
            <linearGradient id={`f-front-${entry.name.length}`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#fde047" />
              <stop offset="55%" stopColor="#facc15" />
              <stop offset="100%" stopColor="#eab308" />
            </linearGradient>
          </defs>
          {/* Back plate */}
          <path
            d="M6 15C6 12.2386 8.23858 10 11 10H24L29 15H53C55.7614 15 58 17.2386 58 20V49C58 51.7614 55.7614 54 53 54H11C8.23858 54 6 51.7614 6 49V15Z"
            fill={`url(#f-back-${entry.name.length})`}
          />
          {/* Inner document sheet */}
          {!thumb && (
            <g>
              <rect x="13" y="18" width="38" height="20" rx="2.5" fill="#ffffff" opacity="0.94" />
              {hasCode ? (
                <g opacity="0.72">
                  <rect x="17" y="22" width="12" height="2.2" rx="1" fill="#7c3aed" />
                  <rect x="31" y="22" width="14" height="2.2" rx="1" fill="#64748b" />
                  <rect x="17" y="26.5" width="22" height="2.2" rx="1" fill="#94a3b8" />
                </g>
              ) : (
                <g opacity="0.45">
                  <rect x="17" y="22" width="20" height="2" rx="1" fill="#64748b" />
                  <rect x="17" y="26" width="26" height="2" rx="1" fill="#94a3b8" />
                </g>
              )}
            </g>
          )}
          {/* Front flap */}
          <path
            d="M6 25C6 22.7909 7.79086 21 10 21H23L27.5 17H54C56.2091 17 58 18.7909 58 21V49C58 51.7614 55.7614 54 53 54H11C8.23858 54 6 51.7614 6 49V25Z"
            fill={`url(#f-front-${entry.name.length})`}
            opacity={thumb ? 0.88 : 1}
          />
        </svg>
        {thumb && (
          <img
            src={thumb}
            alt={entry.name}
            decoding="async"
            referrerPolicy="no-referrer"
            className="absolute rounded-[3px] object-cover shadow-sm border border-black/20"
            style={{
              width: size * 0.62,
              height: size * 0.36,
              top: size * 0.25,
            }}
          />
        )}
      </div>
    );
  }

  // Image preview directly as icon (when enabled) or clean Image vector icon (when disabled)
  const resolvedThumb = entry.thumbnailUrl || nativeThumb;
  if (isImage) {
    if (showThumbnail && resolvedThumb) {
      return (
        <div
          ref={containerRef}
          className="relative flex items-center justify-center shrink-0 overflow-hidden rounded-md"
          style={{ width: size, height: size }}
        >
          <img
            src={resolvedThumb}
            alt={entry.name}
            decoding="async"
            loading="lazy"
            referrerPolicy="no-referrer"
            className="max-w-full max-h-full object-contain rounded-[5px] drop-shadow-[0_4px_10px_rgba(0,0,0,0.34)]"
          />
        </div>
      );
    }

    const imgBadge = ext ? ext.slice(1, 5).toUpperCase() : 'IMG';
    return (
      <div
        ref={containerRef}
        className="relative flex items-center justify-center shrink-0 select-none"
        style={{ width: size, height: size }}
      >
        <svg
          viewBox="0 0 64 64"
          className="w-full h-full drop-shadow-[0_4px_8px_rgba(0,0,0,0.28)]"
        >
          <rect x="8" y="10" width="48" height="44" rx="7" fill="#1e2433" stroke="#3b82f6" strokeWidth="2" />
          <circle cx="22" cy="24" r="4.5" fill="#facc15" />
          <path d="M12 45L26 31L36 41L44 33L52 45V47C52 49.2 50.2 51 48 51H16C13.8 51 12 49.2 12 47V45Z" fill="#60a5fa" opacity="0.88" />
          <rect x="33" y="15" width="18" height="10" rx="2.5" fill="#2563eb" />
          <text
            x="42"
            y="22.3"
            textAnchor="middle"
            fill="#ffffff"
            fontFamily="JetBrains Mono, monospace"
            fontWeight="700"
            fontSize="6.5"
          >
            {imgBadge}
          </text>
        </svg>
      </div>
    );
  }

  // Belted Archive icon (.zip, .rar, .7z, .tar, .gz)
  if (['.zip', '.rar', '.7z', '.tar', '.gz'].includes(ext)) {
    return (
      <svg
        viewBox="0 0 64 64"
        style={{ width: size, height: size }}
        className="shrink-0 drop-shadow-[0_4px_8px_rgba(0,0,0,0.3)]"
      >
        {/* Top Crimson Book/Layer */}
        <rect x="11" y="9" width="42" height="15" rx="3" fill="#dc2626" />
        <rect x="11" y="20" width="42" height="4" fill="#991b1b" />
        {/* Middle Cobalt Layer */}
        <rect x="11" y="25" width="42" height="14" rx="2.5" fill="#2563eb" />
        <rect x="11" y="36" width="42" height="3.5" fill="#1e40af" />
        {/* Bottom Emerald Layer */}
        <rect x="11" y="40" width="42" height="15" rx="3" fill="#16a34a" />
        <rect x="11" y="51" width="42" height="4" fill="#166534" />
        {/* Vertical Belt */}
        <rect x="27" y="8" width="10" height="48" rx="1.5" fill="#b45309" />
        <rect x="29" y="8" width="6" height="48" fill="#d97706" />
        {/* Metallic Buckle */}
        <rect x="24" y="25" width="16" height="14" rx="2.5" fill="#e5e7eb" stroke="#6b7280" strokeWidth="1.5" />
        <rect x="28" y="29" width="8" height="6" rx="1" fill="#374151" />
      </svg>
    );
  }

  // .qnote (dark rounded sheet with purple rim & clean note lines)
  if (ext === '.qnote') {
    return (
      <svg
        viewBox="0 0 64 64"
        style={{ width: size, height: size }}
        className="shrink-0 drop-shadow-[0_4px_8px_rgba(0,0,0,0.32)]"
      >
        <path
          d="M14 8H40L52 20V54C52 56.2091 50.2091 58 48 58H14C11.7909 58 10 56.2091 10 54V12C10 9.79086 11.7909 8 14 8Z"
          fill="#18181f"
          stroke="#7e22ce"
          strokeWidth="2.5"
        />
        <path d="M40 8V20H52" fill="#2e1065" />
        <rect x="17" y="25" width="24" height="3.5" rx="1.75" fill="#e2e8f0" />
        <rect x="17" y="33" width="28" height="3.5" rx="1.75" fill="#a855f7" />
        <rect x="17" y="41" width="22" height="3.5" rx="1.75" fill="#cbd5e1" />
        <rect x="17" y="49" width="16" height="3.5" rx="1.75" fill="#94a3b8" />
      </svg>
    );
  }

  // .qdproj (purple badge with QD)
  if (ext === '.qdproj') {
    return (
      <svg
        viewBox="0 0 64 64"
        style={{ width: size, height: size }}
        className="shrink-0 drop-shadow-[0_4px_8px_rgba(0,0,0,0.32)]"
      >
        <defs>
          <linearGradient id="qd-grad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#9333ea" />
            <stop offset="100%" stopColor="#581c87" />
          </linearGradient>
        </defs>
        <rect x="10" y="8" width="44" height="48" rx="9" fill="url(#qd-grad)" />
        <text
          x="32"
          y="39"
          textAnchor="middle"
          fill="#ffffff"
          fontFamily="Plus Jakarta Sans, sans-serif"
          fontWeight="800"
          fontSize="20"
        >
          QD
        </text>
      </svg>
    );
  }

  // Programs, Executables & Shortcuts (.exe, .lnk, .url, .msi, .bat, .ps1, etc.)
  if (isProgramOrShortcut) {
    const resolvedProgramIcon = entry.iconUrl || nativeProgramIcon;
    const isShortcut = ['.lnk', '.url', '.appref-ms'].includes(ext);
    const isScript = ['.bat', '.cmd', '.ps1', '.vbs', '.wsf'].includes(ext);
    const badgeSize = Math.max(10, Math.round(size * 0.34));

    const shortcutBadge =
      isShortcut && size >= 22 ? (
        <span
          className="absolute bottom-0 left-0 flex items-center justify-center rounded-[3px] bg-white/95 shadow-sm border border-black/25 pointer-events-none"
          style={{ width: badgeSize, height: badgeSize }}
        >
          <svg viewBox="0 0 16 16" className="w-[75%] h-[75%]">
            <path
              d="M3 13C3 9.2 5.4 6.8 9.2 6.5V3.5L13.5 7.75L9.2 12V9C6.8 9.1 5.1 10.3 4.2 13H3Z"
              fill="#1d4ed8"
            />
          </svg>
        </span>
      ) : null;

    if (resolvedProgramIcon) {
      return (
        <div
          ref={containerRef}
          className="relative flex items-center justify-center shrink-0 select-none"
          style={{ width: size, height: size }}
        >
          <img
            src={resolvedProgramIcon}
            alt={entry.name}
            decoding="async"
            referrerPolicy="no-referrer"
            className="w-full h-full object-contain drop-shadow-[0_3px_8px_rgba(0,0,0,0.32)]"
          />
          {shortcutBadge}
        </div>
      );
    }

    if (isScript) {
      const accent = ext === '.ps1' ? '#38bdf8' : '#22c55e';
      return (
        <div
          ref={containerRef}
          className="relative flex items-center justify-center shrink-0 select-none"
          style={{ width: size, height: size }}
        >
          <svg
            viewBox="0 0 64 64"
            className="w-full h-full drop-shadow-[0_4px_8px_rgba(0,0,0,0.28)]"
          >
            <rect x="8" y="12" width="48" height="40" rx="6" fill="#181b22" stroke="#3f4656" strokeWidth="2" />
            <rect x="8" y="12" width="48" height="9" rx="4" fill="#272c38" />
            <path d="M18 31L26 36L18 41" stroke={accent} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" fill="none" />
            <rect x="30" y="39" width="15" height="3" rx="1.5" fill="#cbd5e1" />
          </svg>
        </div>
      );
    }

    // Generic Windows application window fallback (no fake terminal dots)
    return (
      <div
        ref={containerRef}
        className="relative flex items-center justify-center shrink-0 select-none"
        style={{ width: size, height: size }}
      >
        <svg
          viewBox="0 0 64 64"
          className="w-full h-full drop-shadow-[0_4px_8px_rgba(0,0,0,0.26)]"
        >
          <rect x="8" y="11" width="48" height="42" rx="6" fill="#f8fafc" stroke="#64748b" strokeWidth="2" />
          <path d="M8 17C8 13.6863 10.6863 11 14 11H50C53.3137 11 56 13.6863 56 17V21H8V17Z" fill="#2563eb" />
          <rect x="44" y="14.5" width="7" height="3" rx="1" fill="#dbeafe" />
          <rect x="16" y="28" width="14" height="14" rx="3" fill="#3b82f6" opacity="0.9" />
          <rect x="34" y="29" width="14" height="3.5" rx="1.5" fill="#64748b" />
          <rect x="34" y="36" width="10" height="3.5" rx="1.5" fill="#94a3b8" />
        </svg>
        {shortcutBadge}
      </div>
    );
  }

  // .pdf
  if (ext === '.pdf') {
    return (
      <svg viewBox="0 0 64 64" style={{ width: size, height: size }} className="shrink-0 drop-shadow-md">
        <path d="M14 8H40L52 20V54C52 56.2 50.2 58 48 58H14C11.8 58 10 56.2 10 54V12C10 9.8 11.8 8 14 8Z" fill="#f8fafc" />
        <path d="M40 8V20H52" fill="#cbd5e1" />
        <rect x="14" y="33" width="34" height="14" rx="3" fill="#dc2626" />
        <text x="31" y="43.5" textAnchor="middle" fill="#fff" fontWeight="700" fontSize="10">
          PDF
        </text>
      </svg>
    );
  }

  // Default crisp document page (matching SimpleClicker1.2.aab / generic files)
  const badgeText = ext ? ext.slice(1, 5).toUpperCase() : 'FILE';
  const badgeColor =
    ext === '.ts' || ext === '.tsx'
      ? '#2563eb'
      : ext === '.json'
      ? '#d97706'
      : ext === '.md'
      ? '#0d9488'
      : '#52525b';

  return (
    <svg
      viewBox="0 0 64 64"
      style={{ width: size, height: size }}
      className="shrink-0 drop-shadow-[0_4px_8px_rgba(0,0,0,0.22)]"
    >
      <path
        d="M15 8H40L52 20V53C52 55.2091 50.2091 57 48 57H15C12.7909 57 11 55.2091 11 53V12C11 9.79086 12.7909 8 15 8Z"
        fill="#f1f5f9"
      />
      <path d="M40 8V20H52" fill="#cbd5e1" />
      <rect x="16" y="36" width="30" height="12" rx="3" fill={badgeColor} />
      <text
        x="31"
        y="45"
        textAnchor="middle"
        fill="#ffffff"
        fontFamily="JetBrains Mono, monospace"
        fontWeight="700"
        fontSize="8.5"
      >
        {badgeText}
      </text>
    </svg>
  );
};

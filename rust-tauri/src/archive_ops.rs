use crate::fs_ops::{ensure_dir_safe, now_millis};
use crate::models::{
    ArchiveContextInfo, ArchiveListItem, CompressOptions, FileEntry, FolderSizeInfo,
    OpenArchiveEntryResult, TransferTask,
};
use chrono::NaiveDate;
use std::collections::{HashMap, HashSet};
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::Command;
use tauri::{AppHandle, Emitter};
use walkdir::WalkDir;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

const ARCHIVE_EXTS: &[&str] = &[".tar.gz", ".zip", ".7z", ".rar", ".tar", ".tgz", ".gz"];

pub fn is_archive_name(name: &str) -> bool {
    let lower = name.to_lowercase();
    ARCHIVE_EXTS.iter().any(|ext| lower.ends_with(ext))
}

pub fn find_7z_exe() -> Option<String> {
    let candidates = [
        "C:\\Program Files\\7-Zip\\7z.exe",
        "C:\\Program Files (x86)\\7-Zip\\7z.exe",
    ];
    for c in candidates {
        if Path::new(c).exists() {
            return Some(c.to_string());
        }
    }
    None
}

pub fn find_rar_exe() -> Option<String> {
    let candidates = [
        "C:\\Program Files\\WinRAR\\Rar.exe",
        "C:\\Program Files\\WinRAR\\WinRAR.exe",
        "C:\\Program Files (x86)\\WinRAR\\Rar.exe",
        "C:\\Program Files (x86)\\WinRAR\\WinRAR.exe",
    ];
    for c in candidates {
        if Path::new(c).exists() {
            return Some(c.to_string());
        }
    }
    None
}

pub fn is_archive_writable(archive_path: &str) -> bool {
    let lower = archive_path.to_lowercase();
    if lower.ends_with(".zip") {
        true
    } else if lower.ends_with(".7z") {
        find_7z_exe().is_some()
    } else if lower.ends_with(".rar") {
        find_rar_exe().is_some()
    } else {
        false
    }
}

pub fn resolve_archive_context_sync(target_path: &str) -> ArchiveContextInfo {
    let trimmed = target_path.trim().trim_end_matches(&['\\', '/'][..]);
    if trimmed.is_empty() {
        return ArchiveContextInfo {
            is_archive: false,
            archive_path: None,
            inner_path: None,
            writable: None,
        };
    }

    let exact = Path::new(trimmed);
    if exact.is_file() && is_archive_name(trimmed) {
        return ArchiveContextInfo {
            is_archive: true,
            archive_path: Some(trimmed.to_string()),
            inner_path: Some(String::new()),
            writable: Some(is_archive_writable(trimmed)),
        };
    }

    let mut cur = PathBuf::from(trimmed);
    let mut segs: Vec<String> = Vec::new();
    while let (Some(name), Some(parent)) = (cur.file_name(), cur.parent()) {
        segs.push(name.to_string_lossy().to_string());
        let parent_str = parent.to_string_lossy().to_string();
        if parent.is_file() && is_archive_name(&parent_str) {
            segs.reverse();
            return ArchiveContextInfo {
                is_archive: true,
                archive_path: Some(parent_str.clone()),
                inner_path: Some(segs.join("/")),
                writable: Some(is_archive_writable(&parent_str)),
            };
        }
        cur = parent.to_path_buf();
    }

    ArchiveContextInfo {
        is_archive: false,
        archive_path: None,
        inner_path: None,
        writable: None,
    }
}

fn zip_datetime_to_millis(dt: Option<zip::DateTime>) -> u64 {
    if let Some(d) = dt {
        if let Some(naive_date) =
            NaiveDate::from_ymd_opt(d.year() as i32, d.month() as u32, d.day() as u32)
        {
            if let Some(naive_dt) =
                naive_date.and_hms_opt(d.hour() as u32, d.minute() as u32, d.second() as u32)
            {
                return naive_dt.and_utc().timestamp_millis().max(0) as u64;
            }
        }
    }
    now_millis()
}

pub fn list_archive_sync(archive_path: &str) -> Result<Vec<ArchiveListItem>, String> {
    let lower = archive_path.to_lowercase();
    if lower.ends_with(".zip") {
        let file = File::open(archive_path).map_err(|e| format!("Archiv nicht lesbar: {e}"))?;
        let mut archive = ZipArchive::new(file).map_err(|e| format!("ZIP-Fehler: {e}"))?;
        let mut items = Vec::with_capacity(archive.len());
        for i in 0..archive.len() {
            if let Ok(entry) = archive.by_index(i) {
                let raw_name = entry.name().replace('\\', "/");
                let is_dir = entry.is_dir() || raw_name.ends_with('/');
                let clean = raw_name.trim_matches('/').to_string();
                if clean.is_empty() {
                    continue;
                }
                items.push(ArchiveListItem {
                    name: if is_dir { format!("{clean}/") } else { clean },
                    size: entry.size(),
                    is_directory: is_dir,
                    modified_at: zip_datetime_to_millis(entry.last_modified()),
                });
            }
        }
        return Ok(items);
    }

    if let Some(exe) = find_7z_exe() {
        let output = Command::new(exe)
            .args(["l", "-slt", archive_path])
            .output()
            .map_err(|e| format!("7-Zip Fehler: {e}"))?;
        let stdout = String::from_utf8_lossy(&output.stdout);
        let mut items = Vec::new();
        let mut cur_path: Option<String> = None;
        let mut cur_size: u64 = 0;
        let mut cur_dir = false;

        for line in stdout.lines() {
            let line = line.trim();
            if line.is_empty() {
                if let Some(p) = cur_path.take() {
                    let clean = p.replace('\\', "/").trim_matches('/').to_string();
                    if !clean.is_empty() {
                        items.push(ArchiveListItem {
                            name: if cur_dir { format!("{clean}/") } else { clean },
                            size: cur_size,
                            is_directory: cur_dir,
                            modified_at: now_millis(),
                        });
                    }
                }
                cur_size = 0;
                cur_dir = false;
            } else if let Some(rest) = line.strip_prefix("Path = ") {
                if rest != archive_path {
                    cur_path = Some(rest.to_string());
                }
            } else if let Some(rest) = line.strip_prefix("Size = ") {
                cur_size = rest.parse::<u64>().unwrap_or(0);
            } else if let Some(rest) = line.strip_prefix("Folder = ") {
                cur_dir = rest == "+";
            } else if let Some(rest) = line.strip_prefix("Attributes = ") {
                if rest.starts_with('D') {
                    cur_dir = true;
                }
            }
        }
        if let Some(p) = cur_path.take() {
            let clean = p.replace('\\', "/").trim_matches('/').to_string();
            if !clean.is_empty() {
                items.push(ArchiveListItem {
                    name: if cur_dir { format!("{clean}/") } else { clean },
                    size: cur_size,
                    is_directory: cur_dir,
                    modified_at: now_millis(),
                });
            }
        }
        return Ok(items);
    }

    Err("Archiv-Format benötigt 7-Zip oder WinRAR für diese Operation.".to_string())
}

pub fn read_archive_dir(
    archive_path: &str,
    inner_path: &str,
    full_virtual_path: &str,
) -> Result<Vec<FileEntry>, String> {
    let entries = list_archive_sync(archive_path)?;
    let writable = is_archive_writable(archive_path);
    let perm = if writable {
        "Archiv-Eintrag (Bearbeitbar)".to_string()
    } else {
        "Archiv-Eintrag (Schreibgeschützt)".to_string()
    };

    let clean_prefix = inner_path.replace('\\', "/").trim_matches('/').to_string();
    let prefix = if clean_prefix.is_empty() {
        String::new()
    } else {
        format!("{clean_prefix}/")
    };

    let mut folder_sizes: HashMap<String, (u64, u64)> = HashMap::new();
    let mut files: Vec<FileEntry> = Vec::new();
    let parent_norm = full_virtual_path.trim_end_matches(&['\\', '/'][..]).to_string();

    for item in entries {
        let clean = item.name.replace('\\', "/").trim_matches('/').to_string();
        if clean.is_empty() {
            continue;
        }
        if !prefix.is_empty() && !clean.starts_with(&prefix) {
            continue;
        }
        let rest = if prefix.is_empty() {
            clean.as_str()
        } else {
            &clean[prefix.len()..]
        };
        if rest.is_empty() {
            continue;
        }
        if let Some(slash) = rest.find('/') {
            let fname = rest[..slash].to_string();
            let entry = folder_sizes.entry(fname).or_insert((0, item.modified_at));
            entry.0 += item.size;
        } else if item.is_directory {
            folder_sizes.entry(rest.to_string()).or_insert((0, item.modified_at));
        } else {
            let full = format!("{}\\{}", parent_norm, rest);
            let ext = Path::new(rest)
                .extension()
                .and_then(|s| s.to_str())
                .map(|s| format!(".{}", s.to_lowercase()))
                .unwrap_or_default();
            files.push(FileEntry {
                id: full.clone(),
                name: rest.to_string(),
                path: full,
                parent_path: parent_norm.clone(),
                is_directory: false,
                extension: ext.clone(),
                size: item.size,
                created_at: item.modified_at,
                modified_at: item.modified_at,
                is_hidden: Some(false),
                permissions: Some(perm.clone()),
                preview_kind: crate::fs_ops::detect_preview_kind(&ext),
                is_archive_entry: Some(true),
                archive_path: Some(archive_path.to_string()),
                archive_inner_path: Some(clean),
            });
        }
    }

    let mut result: Vec<FileEntry> = folder_sizes
        .into_iter()
        .map(|(fname, (size, mtime))| {
            let full = format!("{}\\{}", parent_norm, fname);
            let inner = if prefix.is_empty() {
                fname.clone()
            } else {
                format!("{}{}", prefix, fname)
            };
            FileEntry {
                id: full.clone(),
                name: fname,
                path: full,
                parent_path: parent_norm.clone(),
                is_directory: true,
                extension: String::new(),
                size,
                created_at: mtime,
                modified_at: mtime,
                is_hidden: Some(false),
                permissions: Some(perm.clone()),
                preview_kind: None,
                is_archive_entry: Some(true),
                archive_path: Some(archive_path.to_string()),
                archive_inner_path: Some(inner),
            }
        })
        .collect();

    result.extend(files);
    Ok(result)
}

pub fn archive_folder_size(archive_path: &str, inner_path: &str) -> Result<FolderSizeInfo, String> {
    let items = list_archive_sync(archive_path)?;
    let prefix = if inner_path.is_empty() {
        String::new()
    } else {
        format!("{}/", inner_path.trim_matches('/'))
    };
    let mut total_bytes = 0u64;
    let mut file_count = 0u64;
    let mut folders = HashSet::new();

    for item in items {
        let clean = item.name.trim_matches('/');
        if !prefix.is_empty() && !clean.starts_with(&prefix) {
            continue;
        }
        let rest = if prefix.is_empty() {
            clean
        } else {
            &clean[prefix.len()..]
        };
        if rest.is_empty() {
            continue;
        }
        if item.is_directory {
            folders.insert(rest.to_string());
        } else {
            file_count += 1;
            total_bytes += item.size;
            if let Some(pos) = rest.rfind('/') {
                folders.insert(rest[..pos].to_string());
            }
        }
    }

    Ok(FolderSizeInfo {
        total_bytes,
        file_count,
        folder_count: folders.len() as u64,
    })
}

pub fn archive_read_text(archive_path: &str, inner_path: &str) -> Result<String, String> {
    let clean_target = inner_path.replace('\\', "/").trim_matches('/').to_string();
    if archive_path.to_lowercase().ends_with(".zip") {
        let file = File::open(archive_path).map_err(|e| e.to_string())?;
        let mut archive = ZipArchive::new(file).map_err(|e| e.to_string())?;
        let mut entry = archive.by_name(&clean_target).map_err(|e| e.to_string())?;
        let mut buf = Vec::new();
        entry.read_to_end(&mut buf).map_err(|e| e.to_string())?;
        return Ok(String::from_utf8_lossy(&buf).to_string());
    }
    Err("Nur .zip wird nativ direkt im Speicher gelesen.".to_string())
}

fn rewrite_zip<F>(archive_path: &str, mut transform: F) -> Result<(), String>
where
    F: FnMut(&mut ZipArchive<File>, &mut ZipWriter<File>) -> Result<(), String>,
{
    let src_path = Path::new(archive_path);
    let tmp_path = src_path.with_extension("zip.qftmp");
    {
        let in_file = File::open(src_path).map_err(|e| e.to_string())?;
        let mut archive = ZipArchive::new(in_file).map_err(|e| e.to_string())?;
        let out_file = File::create(&tmp_path).map_err(|e| e.to_string())?;
        let mut writer = ZipWriter::new(out_file);
        transform(&mut archive, &mut writer)?;
        writer.finish().map_err(|e| e.to_string())?;
    }
    if fs::rename(&tmp_path, src_path).is_err() {
        fs::copy(&tmp_path, src_path).map_err(|e| e.to_string())?;
        let _ = fs::remove_file(&tmp_path);
    }
    Ok(())
}

pub fn archive_create_directory(archive_path: &str, inner_dir: &str) -> Result<(), String> {
    if !archive_path.to_lowercase().ends_with(".zip") {
        return Err("Ordner direkt anlegen wird aktuell nativ für .zip unterstützt.".to_string());
    }
    let clean = format!("{}/", inner_dir.replace('\\', "/").trim_matches('/'));
    rewrite_zip(archive_path, |archive, writer| {
        for i in 0..archive.len() {
            let entry = archive.by_index(i).map_err(|e| e.to_string())?;
            if entry.name() != clean {
                writer.raw_copy_file(entry).map_err(|e| e.to_string())?;
            }
        }
        writer
            .add_directory(clean.as_str(), SimpleFileOptions::default())
            .map_err(|e| e.to_string())
    })
}

pub fn archive_write_bytes(
    archive_path: &str,
    inner_path: &str,
    data: &[u8],
) -> Result<(), String> {
    if !archive_path.to_lowercase().ends_with(".zip") {
        return Err("Direktes Speichern im Archiv wird nativ für .zip unterstützt.".to_string());
    }
    let clean = inner_path.replace('\\', "/").trim_matches('/').to_string();
    rewrite_zip(archive_path, |archive, writer| {
        for i in 0..archive.len() {
            let entry = archive.by_index(i).map_err(|e| e.to_string())?;
            if entry.name().trim_matches('/') != clean {
                writer.raw_copy_file(entry).map_err(|e| e.to_string())?;
            }
        }
        let opts = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
        writer.start_file(clean.as_str(), opts).map_err(|e| e.to_string())?;
        writer.write_all(data).map_err(|e| e.to_string())
    })
}

pub fn archive_add_disk_paths(
    archive_path: &str,
    dest_inner_dir: &str,
    items: &[(PathBuf, String)],
    replace_existing: bool,
) -> Result<(), String> {
    if !archive_path.to_lowercase().ends_with(".zip") {
        return Err("Direktes Hinzufügen wird nativ für .zip unterstützt.".to_string());
    }
    let prefix = dest_inner_dir.replace('\\', "/").trim_matches('/').to_string();
    let mut staged_files: Vec<(String, PathBuf)> = Vec::new();
    let mut staged_dirs: Vec<String> = Vec::new();

    for (src, target_name) in items {
        let base_inner = if prefix.is_empty() {
            target_name.clone()
        } else {
            format!("{prefix}/{target_name}")
        };
        if src.is_dir() {
            staged_dirs.push(format!("{base_inner}/"));
            for entry in WalkDir::new(src).into_iter().flatten() {
                if entry.depth() == 0 {
                    continue;
                }
                let rel = entry
                    .path()
                    .strip_prefix(src)
                    .map_err(|e| e.to_string())?
                    .to_string_lossy()
                    .replace('\\', "/");
                let full_inner = format!("{base_inner}/{rel}");
                if entry.file_type().is_dir() {
                    staged_dirs.push(format!("{full_inner}/"));
                } else {
                    staged_files.push((full_inner, entry.path().to_path_buf()));
                }
            }
        } else if src.is_file() {
            staged_files.push((base_inner, src.clone()));
        }
    }

    let replace_keys: HashSet<String> = staged_files
        .iter()
        .map(|(k, _)| k.to_lowercase())
        .chain(staged_dirs.iter().map(|d| d.to_lowercase()))
        .collect();

    rewrite_zip(archive_path, |archive, writer| {
        for i in 0..archive.len() {
            let entry = archive.by_index(i).map_err(|e| e.to_string())?;
            let key = entry.name().replace('\\', "/").to_lowercase();
            if replace_existing && replace_keys.contains(&key) {
                continue;
            }
            writer.raw_copy_file(entry).map_err(|e| e.to_string())?;
        }
        let opts = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
        for d in &staged_dirs {
            let _ = writer.add_directory(d.as_str(), opts);
        }
        for (inner, disk_path) in &staged_files {
            writer.start_file(inner.as_str(), opts).map_err(|e| e.to_string())?;
            let mut f = File::open(disk_path).map_err(|e| e.to_string())?;
            std::io::copy(&mut f, writer).map_err(|e| e.to_string())?;
        }
        Ok(())
    })
}

pub fn archive_delete_entries(archive_path: &str, inner_paths: &[String]) -> Result<(), String> {
    if !archive_path.to_lowercase().ends_with(".zip") {
        return Err("Direktes Löschen wird nativ für .zip unterstützt.".to_string());
    }
    let targets: Vec<String> = inner_paths
        .iter()
        .map(|p| p.replace('\\', "/").trim_matches('/').to_lowercase())
        .collect();

    rewrite_zip(archive_path, |archive, writer| {
        for i in 0..archive.len() {
            let entry = archive.by_index(i).map_err(|e| e.to_string())?;
            let cur = entry.name().replace('\\', "/").trim_matches('/').to_lowercase();
            let hit = targets
                .iter()
                .any(|t| cur == *t || cur.starts_with(&format!("{t}/")));
            if !hit {
                writer.raw_copy_file(entry).map_err(|e| e.to_string())?;
            }
        }
        Ok(())
    })
}

pub fn archive_rename_entry(
    archive_path: &str,
    old_inner: &str,
    new_inner: &str,
) -> Result<(), String> {
    if !archive_path.to_lowercase().ends_with(".zip") {
        return Err("Direktes Umbenennen wird nativ für .zip unterstützt.".to_string());
    }
    let old_clean = old_inner.replace('\\', "/").trim_matches('/').to_string();
    let new_clean = new_inner.replace('\\', "/").trim_matches('/').to_string();
    let old_prefix = format!("{old_clean}/");

    rewrite_zip(archive_path, |archive, writer| {
        let opts = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
        for i in 0..archive.len() {
            let mut entry = archive.by_index(i).map_err(|e| e.to_string())?;
            let raw = entry.name().replace('\\', "/");
            let is_dir = entry.is_dir() || raw.ends_with('/');
            let trimmed = raw.trim_matches('/');
            if trimmed == old_clean || trimmed.starts_with(&old_prefix) {
                let suffix = &trimmed[old_clean.len()..];
                let target = format!("{new_clean}{suffix}");
                if is_dir {
                    writer
                        .add_directory(format!("{target}/"), opts)
                        .map_err(|e| e.to_string())?;
                } else {
                    writer.start_file(target.as_str(), opts).map_err(|e| e.to_string())?;
                    std::io::copy(&mut entry, writer).map_err(|e| e.to_string())?;
                }
            } else {
                writer.raw_copy_file(entry).map_err(|e| e.to_string())?;
            }
        }
        Ok(())
    })
}

#[tauri::command]
pub async fn list_archive(archive_path: String) -> Result<Vec<ArchiveListItem>, String> {
    tokio::task::spawn_blocking(move || list_archive_sync(&archive_path))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn is_inside_archive(target_path: String) -> ArchiveContextInfo {
    resolve_archive_context_sync(&target_path)
}

#[tauri::command]
pub async fn open_archive_entry(
    archive_path: String,
    inner_path: String,
) -> Result<OpenArchiveEntryResult, String> {
    tokio::task::spawn_blocking(move || {
        let temp_dir = std::env::temp_dir().join(format!("QuickFiles-Open-{}", now_millis()));
        ensure_dir_safe(&temp_dir)?;
        let clean = inner_path.replace('\\', "/").trim_matches('/').to_string();
        let file_name = clean.rsplit('/').next().unwrap_or("entry");
        let out_path = temp_dir.join(file_name);

        if archive_path.to_lowercase().ends_with(".zip") {
            let file = File::open(&archive_path).map_err(|e| e.to_string())?;
            let mut archive = ZipArchive::new(file).map_err(|e| e.to_string())?;
            let mut entry = archive.by_name(&clean).map_err(|e| e.to_string())?;
            let mut out = File::create(&out_path).map_err(|e| e.to_string())?;
            std::io::copy(&mut entry, &mut out).map_err(|e| e.to_string())?;
            return Ok(OpenArchiveEntryResult {
                temp_path: out_path.to_string_lossy().to_string(),
                is_directory: false,
            });
        }
        Err("Eintrag konnte nicht direkt geöffnet werden.".to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn extract_archive_entries(
    archive_path: String,
    inner_paths: Vec<String>,
    dest_dir: String,
) -> Result<Vec<String>, String> {
    tokio::task::spawn_blocking(move || {
        let base_dest = if dest_dir.trim().is_empty() {
            std::env::temp_dir().join(format!("QuickFiles-Clip-{}", now_millis()))
        } else {
            PathBuf::from(&dest_dir)
        };
        ensure_dir_safe(&base_dest)?;

        let mut extracted_top = Vec::new();
        if archive_path.to_lowercase().ends_with(".zip") {
            let file = File::open(&archive_path).map_err(|e| e.to_string())?;
            let mut archive = ZipArchive::new(file).map_err(|e| e.to_string())?;
            for req in &inner_paths {
                let clean = req.replace('\\', "/").trim_matches('/').to_string();
                let name = clean.rsplit('/').next().unwrap_or("entry");
                let top_out = base_dest.join(name);
                let mut matched = false;
                for i in 0..archive.len() {
                    let mut entry = archive.by_index(i).map_err(|e| e.to_string())?;
                    let cur = entry.name().replace('\\', "/").trim_matches('/').to_string();
                    if cur == clean || cur.starts_with(&format!("{clean}/")) {
                        matched = true;
                        let rel = if cur == clean {
                            name.to_string()
                        } else {
                            format!("{name}/{}", &cur[clean.len() + 1..])
                        };
                        let target = base_dest.join(rel.replace('/', "\\"));
                        if entry.is_dir() {
                            ensure_dir_safe(&target)?;
                        } else {
                            if let Some(p) = target.parent() {
                                ensure_dir_safe(p)?;
                            }
                            let mut out = File::create(&target).map_err(|e| e.to_string())?;
                            std::io::copy(&mut entry, &mut out).map_err(|e| e.to_string())?;
                        }
                    }
                }
                if matched {
                    extracted_top.push(top_out.to_string_lossy().to_string());
                }
            }
            return Ok(extracted_top);
        }
        Err("Archiv-Extraktion benötigt .zip oder 7-Zip.".to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn extract_archive(
    app: AppHandle,
    archive_path: String,
    dest_dir: String,
) -> Result<bool, String> {
    let task_id = format!("extract-{}", now_millis());
    let dest_label = Path::new(&dest_dir)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or(&dest_dir)
        .to_string();
    let arc_name = Path::new(&archive_path)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or(&archive_path)
        .to_string();
    let started_at = now_millis();

    let _ = app.emit(
        "fs:transferProgress",
        TransferTask {
            id: task_id.clone(),
            mode: "extract".to_string(),
            status: "running".to_string(),
            dest_dir: dest_dir.clone(),
            dest_label: dest_label.clone(),
            current_file: arc_name.clone(),
            transferred_bytes: 0,
            total_bytes: 1,
            processed_files: 0,
            total_files: 1,
            bytes_per_sec: 0,
            error: None,
            started_at,
        },
    );

    let arc_clone = archive_path.clone();
    let dest_clone = dest_dir.clone();
    let res = tokio::task::spawn_blocking(move || {
        ensure_dir_safe(Path::new(&dest_clone))?;
        if arc_clone.to_lowercase().ends_with(".zip") {
            let file = File::open(&arc_clone).map_err(|e| e.to_string())?;
            let mut archive = ZipArchive::new(file).map_err(|e| e.to_string())?;
            archive
                .extract(&dest_clone)
                .map_err(|e| format!("Entpacken fehlgeschlagen: {e}"))?;
            return Ok(true);
        }
        if let Some(exe) = find_7z_exe() {
            let status = Command::new(exe)
                .args(["x", &arc_clone, &format!("-o{dest_clone}"), "-y"])
                .status()
                .map_err(|e| e.to_string())?;
            if status.success() {
                return Ok(true);
            }
        }
        Err("Entpacken für dieses Format benötigt 7-Zip.".to_string())
    })
    .await
    .map_err(|e| e.to_string())?;

    match &res {
        Ok(_) => {
            let _ = app.emit(
                "fs:transferProgress",
                TransferTask {
                    id: task_id,
                    mode: "extract".to_string(),
                    status: "done".to_string(),
                    dest_dir,
                    dest_label,
                    current_file: arc_name,
                    transferred_bytes: 1,
                    total_bytes: 1,
                    processed_files: 1,
                    total_files: 1,
                    bytes_per_sec: 0,
                    error: None,
                    started_at,
                },
            );
        }
        Err(err_msg) => {
            let _ = app.emit(
                "fs:transferProgress",
                TransferTask {
                    id: task_id,
                    mode: "extract".to_string(),
                    status: "error".to_string(),
                    dest_dir,
                    dest_label,
                    current_file: arc_name,
                    transferred_bytes: 0,
                    total_bytes: 1,
                    processed_files: 0,
                    total_files: 1,
                    bytes_per_sec: 0,
                    error: Some(err_msg.clone()),
                    started_at,
                },
            );
        }
    }
    res
}

#[tauri::command]
pub async fn extract_zip(
    app: AppHandle,
    zip_path: String,
    dest_dir: String,
) -> Result<bool, String> {
    extract_archive(app, zip_path, dest_dir).await
}

#[tauri::command]
pub async fn compress_zip(source_paths: Vec<String>, out_zip_path: String) -> Result<bool, String> {
    tokio::task::spawn_blocking(move || {
        let out_file = File::create(&out_zip_path).map_err(|e| e.to_string())?;
        let mut writer = ZipWriter::new(out_file);
        let opts = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);

        for src_str in &source_paths {
            let src = Path::new(src_str);
            let root_name = src
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or("item");
            if src.is_dir() {
                writer
                    .add_directory(format!("{root_name}/"), opts)
                    .map_err(|e| e.to_string())?;
                for entry in WalkDir::new(src).into_iter().flatten() {
                    if entry.depth() == 0 {
                        continue;
                    }
                    let rel = entry
                        .path()
                        .strip_prefix(src)
                        .map_err(|e| e.to_string())?
                        .to_string_lossy()
                        .replace('\\', "/");
                    let inner = format!("{root_name}/{rel}");
                    if entry.file_type().is_dir() {
                        writer
                            .add_directory(format!("{inner}/"), opts)
                            .map_err(|e| e.to_string())?;
                    } else {
                        writer.start_file(&inner, opts).map_err(|e| e.to_string())?;
                        let mut f = File::open(entry.path()).map_err(|e| e.to_string())?;
                        std::io::copy(&mut f, &mut writer).map_err(|e| e.to_string())?;
                    }
                }
            } else if src.is_file() {
                writer
                    .start_file(root_name, opts)
                    .map_err(|e| e.to_string())?;
                let mut f = File::open(src).map_err(|e| e.to_string())?;
                std::io::copy(&mut f, &mut writer).map_err(|e| e.to_string())?;
            }
        }
        writer.finish().map_err(|e| e.to_string())?;
        Ok(true)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn compress_archive(
    app: AppHandle,
    source_paths: Vec<String>,
    dest_dir: String,
    options: CompressOptions,
) -> Result<String, String> {
    let ext = format!(".{}", options.format.trim_start_matches('.'));
    let file_name = if options.archive_name.to_lowercase().ends_with(&ext) {
        options.archive_name.clone()
    } else {
        format!("{}{}", options.archive_name, ext)
    };
    let out_path = Path::new(&dest_dir)
        .join(&file_name)
        .to_string_lossy()
        .to_string();

    let task_id = format!("compress-{}", now_millis());
    let dest_label = Path::new(&dest_dir)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or(&dest_dir)
        .to_string();
    let started_at = now_millis();
    let total_files = source_paths.len().max(1) as u64;

    let _ = app.emit(
        "fs:transferProgress",
        TransferTask {
            id: task_id.clone(),
            mode: "compress".to_string(),
            status: "running".to_string(),
            dest_dir: dest_dir.clone(),
            dest_label: dest_label.clone(),
            current_file: file_name.clone(),
            transferred_bytes: 0,
            total_bytes: total_files,
            processed_files: 0,
            total_files,
            bytes_per_sec: 0,
            error: None,
            started_at,
        },
    );

    let work_res: Result<(), String> = if options.format == "zip"
        && options.password.as_deref().unwrap_or("").is_empty()
    {
        compress_zip(source_paths.clone(), out_path.clone())
            .await
            .map(|_| ())
    } else if let Some(exe) = find_7z_exe() {
        let mut args = vec!["a".to_string(), out_path.clone()];
        args.extend(source_paths.clone());
        let status = Command::new(exe)
            .args(&args)
            .status()
            .map_err(|e| e.to_string());
        match status {
            Ok(s) if s.success() => Ok(()),
            Ok(_) => Err("Archivierung über 7-Zip fehlgeschlagen.".to_string()),
            Err(e) => Err(e),
        }
    } else {
        Err("Dieses Archivformat benötigt installiertes 7-Zip.".to_string())
    };

    if let Err(err_msg) = work_res {
        let _ = app.emit(
            "fs:transferProgress",
            TransferTask {
                id: task_id,
                mode: "compress".to_string(),
                status: "error".to_string(),
                dest_dir,
                dest_label,
                current_file: file_name,
                transferred_bytes: 0,
                total_bytes: total_files,
                processed_files: 0,
                total_files,
                bytes_per_sec: 0,
                error: Some(err_msg.clone()),
                started_at,
            },
        );
        return Err(err_msg);
    }

    if options.delete_sources_after {
        for s in source_paths {
            let p = Path::new(&s);
            if p.is_dir() {
                let _ = fs::remove_dir_all(p);
            } else {
                let _ = fs::remove_file(p);
            }
        }
    }

    let _ = app.emit(
        "fs:transferProgress",
        TransferTask {
            id: task_id,
            mode: "compress".to_string(),
            status: "done".to_string(),
            dest_dir,
            dest_label,
            current_file: file_name,
            transferred_bytes: total_files,
            total_bytes: total_files,
            processed_files: total_files,
            total_files,
            bytes_per_sec: 0,
            error: None,
            started_at,
        },
    );

    Ok(out_path)
}

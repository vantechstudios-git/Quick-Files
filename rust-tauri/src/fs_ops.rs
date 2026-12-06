use crate::archive_ops;
use crate::models::{AppState, DriveInfo, FileEntry, FolderSizeInfo, UserPaths};
use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use serde::Serialize;
use std::collections::hash_map::DefaultHasher;
use std::fs;
use std::hash::{Hash, Hasher};
use std::io::Cursor;
use std::path::{Path, PathBuf};
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc,
};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use sysinfo::Disks;
use tauri::{AppHandle, Emitter, Manager, State};
use walkdir::WalkDir;

pub fn now_millis() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

pub fn system_time_to_millis(st: std::io::Result<SystemTime>) -> u64 {
    st.ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

pub fn normalize_win_path(p: &str) -> String {
    let trimmed = p.trim();
    if trimmed.len() == 2 && trimmed.ends_with(':') {
        format!("{}\\", trimmed)
    } else if trimmed.len() > 3 && (trimmed.ends_with('\\') || trimmed.ends_with('/')) {
        trimmed.trim_end_matches(&['\\', '/'][..]).to_string()
    } else {
        trimmed.to_string()
    }
}

pub fn ensure_dir_safe(dir_path: &Path) -> Result<(), String> {
    if dir_path.exists() {
        return Ok(());
    }
    fs::create_dir_all(dir_path).map_err(|e| format!("Ordner konnte nicht erstellt werden: {e}"))
}

pub fn is_hidden_metadata(meta: &fs::Metadata, name: &str) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        if (meta.file_attributes() & 0x2) != 0 {
            return true;
        }
    }
    name.starts_with('.')
}

pub fn detect_preview_kind(ext: &str) -> Option<String> {
    let e = ext.to_lowercase();
    if [".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".svg", ".ico"].contains(&e.as_str()) {
        Some("image".to_string())
    } else if [
        ".txt", ".md", ".json", ".ts", ".tsx", ".js", ".jsx", ".rs", ".toml", ".css", ".html",
        ".xml", ".yml", ".yaml", ".log", ".ini", ".cfg", ".cmd", ".bat", ".ps1", ".qnote",
    ]
    .contains(&e.as_str())
    {
        Some("code".to_string())
    } else if archive_ops::is_archive_name(&format!("f{e}")) {
        Some("archive".to_string())
    } else {
        None
    }
}

pub fn copy_path_recursive(src: &Path, dest: &Path) -> Result<(), String> {
    if src.is_dir() {
        ensure_dir_safe(dest)?;
        for entry in fs::read_dir(src).map_err(|e| e.to_string())? {
            let entry = entry.map_err(|e| e.to_string())?;
            copy_path_recursive(&entry.path(), &dest.join(entry.file_name()))?;
        }
        Ok(())
    } else {
        if let Some(parent) = dest.parent() {
            ensure_dir_safe(parent)?;
        }
        fs::copy(src, dest).map(|_| ()).map_err(|e| e.to_string())
    }
}

pub fn move_path_safe(src: &Path, dest: &Path) -> Result<(), String> {
    if let Some(parent) = dest.parent() {
        ensure_dir_safe(parent)?;
    }
    match fs::rename(src, dest) {
        Ok(()) => Ok(()),
        Err(_) => {
            copy_path_recursive(src, dest)?;
            if src.is_dir() {
                fs::remove_dir_all(src).map_err(|e| e.to_string())
            } else {
                fs::remove_file(src).map_err(|e| e.to_string())
            }
        }
    }
}

#[tauri::command]
pub fn get_user_paths() -> UserPaths {
    let home = dirs::home_dir()
        .unwrap_or_else(|| PathBuf::from("C:\\Users\\Public"))
        .to_string_lossy()
        .to_string();
    let desktop = dirs::desktop_dir()
        .unwrap_or_else(|| Path::new(&home).join("Desktop"))
        .to_string_lossy()
        .to_string();
    let downloads = dirs::download_dir()
        .unwrap_or_else(|| Path::new(&home).join("Downloads"))
        .to_string_lossy()
        .to_string();
    let documents = dirs::document_dir()
        .unwrap_or_else(|| Path::new(&home).join("Documents"))
        .to_string_lossy()
        .to_string();
    let pictures = dirs::picture_dir()
        .unwrap_or_else(|| Path::new(&home).join("Pictures"))
        .to_string_lossy()
        .to_string();
    let music = dirs::audio_dir()
        .unwrap_or_else(|| Path::new(&home).join("Music"))
        .to_string_lossy()
        .to_string();

    let one_drive = std::env::var("OneDriveCommercial")
        .or_else(|_| std::env::var("OneDriveConsumer"))
        .or_else(|_| std::env::var("OneDrive"))
        .ok()
        .filter(|p| Path::new(p).exists());

    let platform = if cfg!(windows) {
        "win32"
    } else if cfg!(target_os = "macos") {
        "darwin"
    } else {
        "linux"
    }
    .to_string();

    UserPaths {
        home,
        desktop,
        downloads,
        documents,
        pictures,
        music,
        one_drive,
        platform,
    }
}

#[tauri::command]
pub fn list_drives() -> Vec<DriveInfo> {
    let disks = Disks::new_with_refreshed_list();
    let mut result = Vec::new();
    let mut seen = std::collections::HashSet::new();

    for disk in disks.list() {
        let mount = disk.mount_point().to_string_lossy().to_string();
        let norm_mount = normalize_win_path(&mount);
        if !seen.insert(norm_mount.to_lowercase()) {
            continue;
        }
        let letter = norm_mount
            .chars()
            .next()
            .map(|c| c.to_ascii_uppercase().to_string())
            .unwrap_or_else(|| "D".to_string());
        let label = disk.name().to_string_lossy().trim().to_string();
        let name = if label.is_empty() {
            format!("Lokaler Datenträger ({}:)", letter)
        } else {
            format!("{} ({}:)", label, letter)
        };
        result.push(DriveInfo {
            id: norm_mount.clone(),
            name,
            letter,
            path: norm_mount,
            total_bytes: disk.total_space(),
            free_bytes: disk.available_space(),
            kind: "local".to_string(),
        });
    }

    if result.is_empty() {
        result.push(DriveInfo {
            id: "C:\\".to_string(),
            name: "Lokaler Datenträger (C:)".to_string(),
            letter: "C".to_string(),
            path: "C:\\".to_string(),
            total_bytes: 0,
            free_bytes: 0,
            kind: "local".to_string(),
        });
    }

    result.sort_by(|a, b| a.letter.cmp(&b.letter));
    result
}

#[tauri::command]
pub async fn read_dir(target_path: String) -> Result<Vec<FileEntry>, String> {
    tokio::task::spawn_blocking(move || {
        let ctx = archive_ops::resolve_archive_context_sync(&target_path);
        if ctx.is_archive {
            return archive_ops::read_archive_dir(
                ctx.archive_path.as_deref().unwrap_or(""),
                ctx.inner_path.as_deref().unwrap_or(""),
                &target_path,
            );
        }

        let norm = normalize_win_path(&target_path);
        let dir = Path::new(&norm);
        let read = fs::read_dir(dir).map_err(|e| format!("Verzeichnis nicht lesbar: {e}"))?;
        let mut out = Vec::new();

        for item in read.flatten() {
            let name = item.file_name().to_string_lossy().to_string();
            let path = item.path();
            let path_str = path.to_string_lossy().to_string();
            let meta = match item.metadata() {
                Ok(m) => m,
                Err(_) => continue,
            };
            let is_dir = meta.is_dir();
            let ext = if is_dir {
                String::new()
            } else {
                path.extension()
                    .and_then(|s| s.to_str())
                    .map(|s| format!(".{}", s.to_lowercase()))
                    .unwrap_or_default()
            };
            let created_at = system_time_to_millis(meta.created());
            let modified_at = system_time_to_millis(meta.modified());
            let is_hidden = is_hidden_metadata(&meta, &name);

            out.push(FileEntry {
                id: path_str.clone(),
                name,
                path: path_str,
                parent_path: norm.clone(),
                is_directory: is_dir,
                extension: ext.clone(),
                size: if is_dir { 0 } else { meta.len() },
                created_at,
                modified_at,
                is_hidden: Some(is_hidden),
                permissions: Some("Lokal (Lese-/Schreibzugriff)".to_string()),
                preview_kind: if is_dir { None } else { detect_preview_kind(&ext) },
                is_archive_entry: None,
                archive_path: None,
                archive_inner_path: None,
            });
        }
        Ok(out)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn mkdir(dir_path: String) -> Result<bool, String> {
    tokio::task::spawn_blocking(move || {
        let ctx = archive_ops::resolve_archive_context_sync(&dir_path);
        if ctx.is_archive {
            archive_ops::archive_create_directory(
                ctx.archive_path.as_deref().unwrap_or(""),
                ctx.inner_path.as_deref().unwrap_or(""),
            )?;
            return Ok(true);
        }
        ensure_dir_safe(Path::new(&dir_path))?;
        Ok(true)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn write_file_text(file_path: String, content: String) -> Result<bool, String> {
    tokio::task::spawn_blocking(move || {
        let ctx = archive_ops::resolve_archive_context_sync(&file_path);
        if ctx.is_archive {
            archive_ops::archive_write_bytes(
                ctx.archive_path.as_deref().unwrap_or(""),
                ctx.inner_path.as_deref().unwrap_or(""),
                content.as_bytes(),
            )?;
            return Ok(true);
        }
        let p = Path::new(&file_path);
        if let Some(parent) = p.parent() {
            ensure_dir_safe(parent)?;
        }
        fs::write(p, content.as_bytes()).map_err(|e| e.to_string())?;
        Ok(true)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn read_file_text(file_path: String) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        let ctx = archive_ops::resolve_archive_context_sync(&file_path);
        if ctx.is_archive {
            return archive_ops::archive_read_text(
                ctx.archive_path.as_deref().unwrap_or(""),
                ctx.inner_path.as_deref().unwrap_or(""),
            );
        }
        let bytes = fs::read(&file_path).map_err(|e| e.to_string())?;
        Ok(String::from_utf8_lossy(&bytes).to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn write_file_bytes(
    dest_dir: String,
    file_name: String,
    data: Vec<u8>,
) -> Result<Option<String>, String> {
    tokio::task::spawn_blocking(move || {
        let ctx = archive_ops::resolve_archive_context_sync(&dest_dir);
        if ctx.is_archive {
            let inner_dir = ctx.inner_path.as_deref().unwrap_or("");
            let target_inner = if inner_dir.is_empty() {
                file_name.clone()
            } else {
                format!("{}/{}", inner_dir.trim_end_matches('/'), file_name)
            };
            let arc_path = ctx.archive_path.as_deref().unwrap_or("");
            archive_ops::archive_write_bytes(arc_path, &target_inner, &data)?;
            let joined = Path::new(&dest_dir).join(&file_name);
            return Ok(Some(joined.to_string_lossy().to_string()));
        }

        let dir = Path::new(&dest_dir);
        ensure_dir_safe(dir)?;
        let mut target = dir.join(&file_name);
        if target.exists() {
            let stem = Path::new(&file_name)
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("Datei");
            let ext = Path::new(&file_name)
                .extension()
                .and_then(|s| s.to_str())
                .map(|s| format!(".{s}"))
                .unwrap_or_default();
            let mut idx = 2usize;
            loop {
                let candidate = dir.join(format!("{stem} ({idx}){ext}"));
                if !candidate.exists() {
                    target = candidate;
                    break;
                }
                idx += 1;
            }
        }
        fs::write(&target, &data).map_err(|e| e.to_string())?;
        Ok(Some(target.to_string_lossy().to_string()))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn read_image_data_url(
    file_path: String,
    max_size: Option<u32>,
) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        let p = Path::new(&file_path);
        let ext = p
            .extension()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_lowercase();

        if ext == "svg" {
            let raw = fs::read(p).map_err(|e| e.to_string())?;
            return Ok(format!("data:image/svg+xml;base64,{}", BASE64.encode(raw)));
        }

        if let Some(limit) = max_size {
            if let Ok(reader) = image::ImageReader::open(p) {
                if let Ok(guessed) = reader.with_guessed_format() {
                    if let Ok(img) = guessed.decode() {
                        let thumb = img.thumbnail(limit, limit);
                        let mut buf = Vec::new();
                        if thumb
                            .write_to(&mut Cursor::new(&mut buf), image::ImageFormat::Png)
                            .is_ok()
                        {
                            return Ok(format!("data:image/png;base64,{}", BASE64.encode(buf)));
                        }
                    }
                }
            }
        }

        let raw = fs::read(p).map_err(|e| e.to_string())?;
        let mime = match ext.as_str() {
            "png" => "image/png",
            "jpg" | "jpeg" => "image/jpeg",
            "gif" => "image/gif",
            "webp" => "image/webp",
            "bmp" => "image/bmp",
            "ico" => "image/x-icon",
            _ => "application/octet-stream",
        };
        Ok(format!("data:{mime};base64,{}", BASE64.encode(raw)))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn rename(old_path: String, new_path: String) -> Result<bool, String> {
    tokio::task::spawn_blocking(move || {
        let ctx = archive_ops::resolve_archive_context_sync(&old_path);
        if ctx.is_archive {
            let new_ctx = archive_ops::resolve_archive_context_sync(&new_path);
            if !new_ctx.is_archive {
                return Err("Ziel liegt außerhalb des Archivs.".to_string());
            }
            archive_ops::archive_rename_entry(
                ctx.archive_path.as_deref().unwrap_or(""),
                ctx.inner_path.as_deref().unwrap_or(""),
                new_ctx.inner_path.as_deref().unwrap_or(""),
            )?;
            return Ok(true);
        }
        fs::rename(&old_path, &new_path).map_err(|e| e.to_string())?;
        Ok(true)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn copy(src_path: String, dest_path: String) -> Result<bool, String> {
    tokio::task::spawn_blocking(move || {
        copy_path_recursive(Path::new(&src_path), Path::new(&dest_path))?;
        Ok(true)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn move_path(src_path: String, dest_path: String) -> Result<bool, String> {
    tokio::task::spawn_blocking(move || {
        move_path_safe(Path::new(&src_path), Path::new(&dest_path))?;
        Ok(true)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn delete(target_path: String) -> Result<bool, String> {
    tokio::task::spawn_blocking(move || {
        let ctx = archive_ops::resolve_archive_context_sync(&target_path);
        if ctx.is_archive {
            archive_ops::archive_delete_entries(
                ctx.archive_path.as_deref().unwrap_or(""),
                &[ctx.inner_path.unwrap_or_default()],
            )?;
            return Ok(true);
        }
        let p = Path::new(&target_path);
        if p.is_dir() {
            fs::remove_dir_all(p).map_err(|e| e.to_string())?;
        } else if p.exists() {
            fs::remove_file(p).map_err(|e| e.to_string())?;
        }
        Ok(true)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn get_folder_size(
    state: State<'_, AppState>,
    folder_path: String,
    request_id: String,
) -> Result<FolderSizeInfo, String> {
    let cancel = Arc::new(AtomicBool::new(false));
    {
        let mut map = state.folder_size_cancels.lock().map_err(|e| e.to_string())?;
        map.insert(request_id.clone(), cancel.clone());
    }

    let res = tokio::task::spawn_blocking(move || {
        let ctx = archive_ops::resolve_archive_context_sync(&folder_path);
        if ctx.is_archive {
            return archive_ops::archive_folder_size(
                ctx.archive_path.as_deref().unwrap_or(""),
                ctx.inner_path.as_deref().unwrap_or(""),
            );
        }

        let mut total_bytes = 0u64;
        let mut file_count = 0u64;
        let mut folder_count = 0u64;

        for entry in WalkDir::new(&folder_path).into_iter().flatten() {
            if cancel.load(Ordering::Relaxed) {
                break;
            }
            if entry.depth() == 0 {
                continue;
            }
            if entry.file_type().is_dir() {
                folder_count += 1;
            } else if let Ok(meta) = entry.metadata() {
                file_count += 1;
                total_bytes += meta.len();
            }
        }
        Ok(FolderSizeInfo {
            total_bytes,
            file_count,
            folder_count,
        })
    })
    .await
    .map_err(|e| e.to_string())?;

    if let Ok(mut map) = state.folder_size_cancels.lock() {
        map.remove(&request_id);
    }
    res
}

#[tauri::command]
pub fn cancel_folder_size(state: State<'_, AppState>, request_id: String) -> bool {
    if let Ok(map) = state.folder_size_cancels.lock() {
        if let Some(flag) = map.get(&request_id) {
            flag.store(true, Ordering::Relaxed);
            return true;
        }
    }
    false
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DirChangedPayload {
    pub path: String,
    pub deleted: bool,
}

#[tauri::command]
pub fn watch_dir(state: State<'_, AppState>, target_path: String) -> bool {
    if let Ok(mut w) = state.watched_dir.lock() {
        *w = Some(target_path);
    }
    state.watcher_wake.store(true, Ordering::Relaxed);
    true
}

#[tauri::command]
pub fn unwatch_dir(state: State<'_, AppState>) -> bool {
    if let Ok(mut w) = state.watched_dir.lock() {
        *w = None;
    }
    true
}

fn time_to_nanos(st: std::io::Result<SystemTime>) -> u128 {
    st.ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_nanos())
        .unwrap_or(0)
}

fn compute_dir_fingerprint(target_path: &str) -> Option<(u64, u64)> {
    let ctx = archive_ops::resolve_archive_context_sync(target_path);
    if ctx.is_archive {
        let arc_path = ctx.archive_path?;
        let meta = fs::metadata(Path::new(&arc_path)).ok()?;
        let mut h = DefaultHasher::new();
        meta.len().hash(&mut h);
        time_to_nanos(meta.modified()).hash(&mut h);
        return Some((1, h.finish()));
    }

    let norm = normalize_win_path(target_path);
    let p = Path::new(&norm);
    if !p.exists() {
        return None;
    }
    let read = fs::read_dir(p).ok()?;
    let mut count = 0u64;
    let mut xor_acc = 0u64;
    let mut sum_acc = 0u64;

    for item in read.flatten() {
        count += 1;
        let mut h = DefaultHasher::new();
        item.file_name().to_string_lossy().hash(&mut h);
        if let Ok(meta) = item.metadata() {
            meta.is_dir().hash(&mut h);
            meta.len().hash(&mut h);
            time_to_nanos(meta.modified()).hash(&mut h);
        }
        let v = h.finish();
        xor_acc ^= v;
        sum_acc = sum_acc.wrapping_add(v);
    }
    Some((count, xor_acc.wrapping_mul(31).wrapping_add(sum_acc)))
}

fn compute_drives_fingerprint(drives: &[DriveInfo]) -> u64 {
    let mut h = DefaultHasher::new();
    drives.len().hash(&mut h);
    for d in drives {
        d.id.hash(&mut h);
        d.name.hash(&mut h);
        d.total_bytes.hash(&mut h);
        // Quantize free space to 16 KB buckets so tiny OS log writes don't spam events
        (d.free_bytes >> 14).hash(&mut h);
    }
    h.finish()
}

pub fn start_background_watchers(app: AppHandle) {
    let _ = std::thread::Builder::new()
        .name("qf-bg-watcher".to_string())
        .spawn(move || {
            let mut last_watched_path = String::new();
            let mut last_dir_fp: Option<(u64, u64)> = None;
            let mut last_drives_fp: Option<u64> = None;
            let mut last_dir_check = Instant::now()
                .checked_sub(Duration::from_secs(10))
                .unwrap_or_else(Instant::now);
            let mut last_drive_check = Instant::now()
                .checked_sub(Duration::from_secs(10))
                .unwrap_or_else(Instant::now);

            loop {
                std::thread::sleep(Duration::from_millis(250));

                let state = app.state::<AppState>();
                let woken = state.watcher_wake.swap(false, Ordering::Relaxed);
                let current_watched = state
                    .watched_dir
                    .lock()
                    .ok()
                    .and_then(|g| g.clone());

                // 1. Active folder watcher (~850ms cadence, or immediate when woken)
                if let Some(dir_path) = current_watched {
                    if dir_path != last_watched_path {
                        last_watched_path = dir_path.clone();
                        last_dir_fp = compute_dir_fingerprint(&dir_path);
                        last_dir_check = Instant::now();
                    } else if woken || last_dir_check.elapsed() >= Duration::from_millis(850) {
                        last_dir_check = Instant::now();
                        let next_fp = compute_dir_fingerprint(&dir_path);
                        match (last_dir_fp, next_fp) {
                            (Some(_), None) => {
                                last_dir_fp = None;
                                if let Ok(mut w) = state.watched_dir.lock() {
                                    if w.as_deref() == Some(dir_path.as_str()) {
                                        *w = None;
                                    }
                                }
                                let _ = app.emit(
                                    "fs:dirChanged",
                                    DirChangedPayload {
                                        path: dir_path,
                                        deleted: true,
                                    },
                                );
                            }
                            (prev, Some(curr)) if prev != Some(curr) => {
                                last_dir_fp = Some(curr);
                                let _ = app.emit(
                                    "fs:dirChanged",
                                    DirChangedPayload {
                                        path: dir_path,
                                        deleted: false,
                                    },
                                );
                            }
                            _ => {}
                        }
                    }
                } else {
                    last_watched_path.clear();
                    last_dir_fp = None;
                }

                // 2. Drive fill & hotplug watcher (~3200ms cadence, or immediate on focus wake)
                if woken || last_drive_check.elapsed() >= Duration::from_millis(3200) {
                    last_drive_check = Instant::now();
                    let drives = list_drives();
                    let fp = compute_drives_fingerprint(&drives);
                    if let Some(prev_fp) = last_drives_fp {
                        if prev_fp != fp {
                            last_drives_fp = Some(fp);
                            let _ = app.emit("fs:drivesChanged", &drives);
                        }
                    } else {
                        last_drives_fp = Some(fp);
                    }
                }
            }
        });
}

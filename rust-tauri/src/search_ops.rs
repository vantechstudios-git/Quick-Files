use crate::fs_ops::{detect_preview_kind, is_hidden_metadata, system_time_to_millis};
use crate::models::{AppState, FileEntry};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::Path;
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc,
};
use std::time::Instant;
use tauri::{AppHandle, Emitter, State};
use walkdir::WalkDir;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GlobalSearchOptions {
    pub id: String,
    pub query: String,
    pub roots: Vec<String>,
    pub extensions: Vec<String>,
    pub include_files: bool,
    pub include_folders: bool,
    pub include_hidden: bool,
    pub case_sensitive: bool,
    pub min_size_bytes: Option<u64>,
    pub max_size_bytes: Option<u64>,
    pub modified_after_ms: Option<u64>,
    pub max_results: Option<usize>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GlobalSearchProgress {
    pub id: String,
    pub status: String,
    pub scanned_dirs: u64,
    pub scanned_files: u64,
    pub current_path: String,
    pub results: Vec<FileEntry>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

fn match_pattern(name: &str, query: &str, case_sensitive: bool) -> bool {
    if query.is_empty() {
        return true;
    }
    let hay = if case_sensitive {
        name.to_string()
    } else {
        name.to_lowercase()
    };
    let pat = if case_sensitive {
        query.to_string()
    } else {
        query.to_lowercase()
    };

    if pat.contains('*') {
        let parts: Vec<&str> = pat.split('*').collect();
        let mut pos = 0usize;
        for (idx, part) in parts.iter().enumerate() {
            if part.is_empty() {
                continue;
            }
            if idx == 0 && !pat.starts_with('*') {
                if !hay.starts_with(part) {
                    return false;
                }
                pos = part.len();
            } else if idx == parts.len() - 1 && !pat.ends_with('*') {
                return hay[pos..].ends_with(part);
            } else if let Some(found) = hay[pos..].find(part) {
                pos += found + part.len();
            } else {
                return false;
            }
        }
        true
    } else {
        hay.contains(&pat)
    }
}

fn should_skip_dir(name: &str) -> bool {
    matches!(
        name.to_lowercase().as_str(),
        "$recycle.bin" | "system volume information" | "recovery" | "config.msi" | "winsxs"
    )
}

#[tauri::command]
pub fn cancel_global_search(state: State<'_, AppState>, search_id: String) -> bool {
    if let Ok(map) = state.search_cancels.lock() {
        if let Some(flag) = map.get(&search_id) {
            flag.store(true, Ordering::Relaxed);
            return true;
        }
    }
    false
}

#[tauri::command]
pub async fn start_global_search(
    app: AppHandle,
    state: State<'_, AppState>,
    options: GlobalSearchOptions,
) -> Result<GlobalSearchProgress, String> {
    let cancel = Arc::new(AtomicBool::new(false));
    {
        let mut map = state.search_cancels.lock().map_err(|e| e.to_string())?;
        map.insert(options.id.clone(), cancel.clone());
    }

    let search_id = options.id.clone();
    let app_clone = app.clone();

    let res = tokio::task::spawn_blocking(move || {
        let query = options.query.trim().to_string();
        let exts: Vec<String> = options
            .extensions
            .iter()
            .map(|e| e.trim().to_lowercase())
            .filter(|e| !e.is_empty())
            .map(|e| if e.starts_with('.') { e } else { format!(".{e}") })
            .collect();
        let max_results = options.max_results.unwrap_or(500).clamp(10, 2000);

        let mut progress = GlobalSearchProgress {
            id: options.id.clone(),
            status: "running".to_string(),
            scanned_dirs: 0,
            scanned_files: 0,
            current_path: String::new(),
            results: Vec::new(),
            error: None,
        };
        let _ = app_clone.emit("fs:globalSearchProgress", &progress);

        let mut last_emit = Instant::now();
        for root in &options.roots {
            if cancel.load(Ordering::Relaxed) || progress.results.len() >= max_results {
                break;
            }
            let walker = WalkDir::new(root)
                .follow_links(false)
                .into_iter()
                .filter_entry(|e| {
                    if e.depth() == 0 {
                        return true;
                    }
                    let name = e.file_name().to_string_lossy();
                    if e.file_type().is_dir() && should_skip_dir(&name) {
                        return false;
                    }
                    if !options.include_hidden && name.starts_with('.') {
                        return false;
                    }
                    true
                });

            for entry in walker.flatten() {
                if cancel.load(Ordering::Relaxed) || progress.results.len() >= max_results {
                    break;
                }
                if entry.depth() == 0 {
                    continue;
                }
                let is_dir = entry.file_type().is_dir();
                if is_dir {
                    progress.scanned_dirs += 1;
                    progress.current_path = entry.path().to_string_lossy().to_string();
                } else {
                    progress.scanned_files += 1;
                }

                if (is_dir && !options.include_folders) || (!is_dir && !options.include_files) {
                    continue;
                }

                let name = entry.file_name().to_string_lossy().to_string();
                if !match_pattern(&name, &query, options.case_sensitive) {
                    if last_emit.elapsed().as_millis() >= 150 {
                        let _ = app_clone.emit("fs:globalSearchProgress", &progress);
                        last_emit = Instant::now();
                    }
                    continue;
                }

                let ext = if is_dir {
                    String::new()
                } else {
                    entry
                        .path()
                        .extension()
                        .and_then(|s| s.to_str())
                        .map(|s| format!(".{}", s.to_lowercase()))
                        .unwrap_or_default()
                };

                if !exts.is_empty() && (is_dir || !exts.contains(&ext)) {
                    continue;
                }

                let meta = match entry.metadata() {
                    Ok(m) => m,
                    Err(_) => continue,
                };
                let is_hidden = is_hidden_metadata(&meta, &name);
                if !options.include_hidden && is_hidden {
                    continue;
                }
                let size = if is_dir { 0 } else { meta.len() };
                if !is_dir {
                    if let Some(min_b) = options.min_size_bytes {
                        if size < min_b {
                            continue;
                        }
                    }
                    if let Some(max_b) = options.max_size_bytes {
                        if size > max_b {
                            continue;
                        }
                    }
                }
                let modified_at = system_time_to_millis(meta.modified());
                if let Some(after_ms) = options.modified_after_ms {
                    if modified_at < after_ms {
                        continue;
                    }
                }

                let full = entry.path().to_string_lossy().to_string();
                let parent = entry
                    .path()
                    .parent()
                    .map(|p| p.to_string_lossy().to_string())
                    .unwrap_or_default();

                progress.results.push(FileEntry {
                    id: full.clone(),
                    name,
                    path: full,
                    parent_path: parent,
                    is_directory: is_dir,
                    extension: ext.clone(),
                    size,
                    created_at: system_time_to_millis(meta.created()),
                    modified_at,
                    is_hidden: Some(is_hidden),
                    permissions: Some("Lokal (Lese-/Schreibzugriff)".to_string()),
                    preview_kind: if is_dir {
                        None
                    } else {
                        detect_preview_kind(&ext)
                    },
                    is_archive_entry: None,
                    archive_path: None,
                    archive_inner_path: None,
                });

                if last_emit.elapsed().as_millis() >= 150 {
                    let _ = app_clone.emit("fs:globalSearchProgress", &progress);
                    last_emit = Instant::now();
                }
            }
        }

        progress.status = if cancel.load(Ordering::Relaxed) {
            "cancelled".to_string()
        } else {
            "done".to_string()
        };
        let _ = app_clone.emit("fs:globalSearchProgress", &progress);
        progress
    })
    .await
    .map_err(|e| e.to_string())?;

    if let Ok(mut map) = state.search_cancels.lock() {
        map.remove(&search_id);
    }
    Ok(res)
}

#[allow(dead_code)]
fn _keep_hashmap(_: HashMap<String, String>) {}

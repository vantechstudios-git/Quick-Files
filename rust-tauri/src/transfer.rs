use crate::archive_ops;
use crate::fs_ops::{ensure_dir_safe, now_millis, system_time_to_millis};
use crate::models::{AppState, ConflictItem, StartTransferPayload, TransferTask};
use std::collections::{HashMap, HashSet, VecDeque};
use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::{
    atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering},
    Arc, Condvar, Mutex,
};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, State};
use walkdir::WalkDir;

fn unique_dest_name(dest_dir: &Path, base_name: &str) -> String {
    let candidate = dest_dir.join(base_name);
    if !candidate.exists() {
        return base_name.to_string();
    }
    let stem = Path::new(base_name)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or(base_name);
    let ext = Path::new(base_name)
        .extension()
        .and_then(|s| s.to_str())
        .map(|s| format!(".{s}"))
        .unwrap_or_default();
    let mut i = 2usize;
    loop {
        let name = format!("{stem} ({i}){ext}");
        if !dest_dir.join(&name).exists() {
            return name;
        }
        i += 1;
    }
}

fn unique_archive_name(existing: &HashSet<String>, base_name: &str) -> String {
    if !existing.contains(&base_name.to_lowercase()) {
        return base_name.to_string();
    }
    let stem = Path::new(base_name)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or(base_name);
    let ext = Path::new(base_name)
        .extension()
        .and_then(|s| s.to_str())
        .map(|s| format!(".{s}"))
        .unwrap_or_default();
    let mut i = 2usize;
    loop {
        let name = format!("{stem} ({i}){ext}");
        if !existing.contains(&name.to_lowercase()) {
            return name;
        }
        i += 1;
    }
}

#[tauri::command]
pub async fn check_transfer_conflicts(
    sources: Vec<String>,
    dest_dir: String,
) -> Result<Vec<ConflictItem>, String> {
    tokio::task::spawn_blocking(move || {
        let mut conflicts = Vec::new();
        let ctx = archive_ops::resolve_archive_context_sync(&dest_dir);
        if ctx.is_archive {
            let arc_path = ctx.archive_path.as_deref().unwrap_or("");
            let items = archive_ops::list_archive_sync(arc_path).unwrap_or_default();
            let prefix = ctx
                .inner_path
                .as_deref()
                .unwrap_or("")
                .trim_matches('/')
                .to_string();
            let prefix_slash = if prefix.is_empty() {
                String::new()
            } else {
                format!("{prefix}/")
            };

            let mut direct_map: HashMap<String, (bool, u64, u64)> = HashMap::new();
            for item in items {
                let clean = item.name.trim_matches('/');
                if !prefix_slash.is_empty() && !clean.starts_with(&prefix_slash) {
                    continue;
                }
                let rest = if prefix_slash.is_empty() {
                    clean
                } else {
                    &clean[prefix_slash.len()..]
                };
                if rest.is_empty() {
                    continue;
                }
                if let Some(slash) = rest.find('/') {
                    direct_map
                        .entry(rest[..slash].to_lowercase())
                        .or_insert((true, 0, item.modified_at));
                } else {
                    direct_map.insert(rest.to_lowercase(), (item.is_directory, item.size, item.modified_at));
                }
            }

            for src_str in sources {
                let src = Path::new(&src_str);
                let name = src
                    .file_name()
                    .and_then(|s| s.to_str())
                    .unwrap_or("")
                    .to_string();
                if let Some((dest_is_dir, dest_size, dest_mtime)) = direct_map.get(&name.to_lowercase()) {
                    let meta = fs::metadata(src).ok();
                    conflicts.push(ConflictItem {
                        id: src_str.clone(),
                        name: name.clone(),
                        relative_path: name.clone(),
                        src_path: src_str.clone(),
                        dest_path: Path::new(&dest_dir).join(&name).to_string_lossy().to_string(),
                        is_directory: meta.as_ref().map(|m| m.is_dir()).unwrap_or(*dest_is_dir),
                        src_size: meta.as_ref().map(|m| m.len()).unwrap_or(0),
                        src_mtime: meta
                            .as_ref()
                            .map(|m| system_time_to_millis(m.modified()))
                            .unwrap_or(0),
                        dest_size: *dest_size,
                        dest_mtime: *dest_mtime,
                    });
                }
            }
            return Ok(conflicts);
        }

        let dest = Path::new(&dest_dir);
        for src_str in sources {
            let src = Path::new(&src_str);
            let name = src
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or("")
                .to_string();
            if name.is_empty() {
                continue;
            }
            let target = dest.join(&name);
            if target.exists() && src != target {
                let src_meta = fs::metadata(src).ok();
                let dest_meta = fs::metadata(&target).ok();
                conflicts.push(ConflictItem {
                    id: src_str.clone(),
                    name: name.clone(),
                    relative_path: name,
                    src_path: src_str,
                    dest_path: target.to_string_lossy().to_string(),
                    is_directory: src_meta.as_ref().map(|m| m.is_dir()).unwrap_or(false),
                    src_size: src_meta.as_ref().map(|m| m.len()).unwrap_or(0),
                    src_mtime: src_meta
                        .as_ref()
                        .map(|m| system_time_to_millis(m.modified()))
                        .unwrap_or(0),
                    dest_size: dest_meta.as_ref().map(|m| m.len()).unwrap_or(0),
                    dest_mtime: dest_meta
                        .as_ref()
                        .map(|m| system_time_to_millis(m.modified()))
                        .unwrap_or(0),
                });
            }
        }
        Ok(conflicts)
    })
    .await
    .map_err(|e| e.to_string())?
}

fn remove_empty_dirs_bottom_up(root: &Path) {
    let mut dirs = Vec::new();
    for entry in WalkDir::new(root).contents_first(true).into_iter().flatten() {
        if entry.file_type().is_dir() {
            dirs.push(entry.path().to_path_buf());
        }
    }
    for d in dirs {
        let _ = fs::remove_dir(d);
    }
}

struct FileCopyOp {
    src: PathBuf,
    dst: PathBuf,
    size: u64,
    name: String,
    delete_src: bool,
}

struct WorkQueueState {
    items: VecDeque<FileCopyOp>,
    finished: bool,
    aborted: bool,
}

struct HugeSlotGuard<'a>(&'a AtomicUsize);
impl<'a> Drop for HugeSlotGuard<'a> {
    fn drop(&mut self) {
        self.0.fetch_sub(1, Ordering::Relaxed);
    }
}

#[tauri::command]
pub async fn start_transfer(
    app: AppHandle,
    state: State<'_, AppState>,
    payload: StartTransferPayload,
) -> Result<TransferTask, String> {
    let cancel_flag = Arc::new(AtomicBool::new(false));
    {
        let mut map = state.transfer_cancels.lock().map_err(|e| e.to_string())?;
        map.insert(payload.id.clone(), cancel_flag.clone());
    }

    let started_at = now_millis();
    let dest_label = Path::new(&payload.dest_dir)
        .file_name()
        .and_then(|s| s.to_str())
        .map(|s| s.to_string())
        .unwrap_or_else(|| payload.dest_dir.clone());

    let mut task = TransferTask {
        id: payload.id.clone(),
        mode: payload.mode.clone(),
        status: "running".to_string(),
        dest_dir: payload.dest_dir.clone(),
        dest_label,
        current_file: String::new(),
        transferred_bytes: 0,
        total_bytes: 0,
        processed_files: 0,
        total_files: payload.sources.len() as u64,
        bytes_per_sec: 0,
        error: None,
        started_at,
    };
    let _ = app.emit("fs:transferProgress", &task);

    let dest_ctx = archive_ops::resolve_archive_context_sync(&payload.dest_dir);
    if dest_ctx.is_archive {
        let arc_path = dest_ctx.archive_path.unwrap_or_default();
        let inner_dir = dest_ctx.inner_path.unwrap_or_default();
        let arc_sources = payload.sources.clone();
        let arc_policy = payload
            .conflict_policy
            .clone()
            .unwrap_or_else(|| "rename".to_string());
        let arc_decisions = payload.conflict_decisions.clone().unwrap_or_default();
        let arc_mode = payload.mode.clone();

        let res = tokio::task::spawn_blocking(move || {
            let existing: HashSet<String> = archive_ops::list_archive_sync(&arc_path)
                .unwrap_or_default()
                .into_iter()
                .map(|i| {
                    let clean = i.name.trim_matches('/');
                    let pref = if inner_dir.is_empty() {
                        String::new()
                    } else {
                        format!("{}/", inner_dir.trim_matches('/'))
                    };
                    let rest = if pref.is_empty() {
                        clean
                    } else {
                        clean.strip_prefix(&pref).unwrap_or("")
                    };
                    rest.split('/').next().unwrap_or("").to_lowercase()
                })
                .filter(|s| !s.is_empty())
                .collect();

            let mut items: Vec<(PathBuf, String)> = Vec::new();
            let mut replace_any = false;

            for src_str in &arc_sources {
                let p = PathBuf::from(src_str);
                let orig = p
                    .file_name()
                    .and_then(|s| s.to_str())
                    .unwrap_or("item")
                    .to_string();
                let dec = arc_decisions
                    .get(src_str)
                    .map(|s| s.as_str())
                    .unwrap_or(arc_policy.as_str());
                if existing.contains(&orig.to_lowercase()) {
                    if dec == "skip" {
                        continue;
                    } else if dec == "replace" {
                        replace_any = true;
                        items.push((p, orig));
                    } else {
                        items.push((p, unique_archive_name(&existing, &orig)));
                    }
                } else {
                    items.push((p, orig));
                }
            }
            if !items.is_empty() {
                archive_ops::archive_add_disk_paths(&arc_path, &inner_dir, &items, replace_any)?;
            }
            if arc_mode == "move" {
                for (p, _) in items {
                    if p.is_dir() {
                        let _ = fs::remove_dir_all(p);
                    } else {
                        let _ = fs::remove_file(p);
                    }
                }
            }
            Ok::<(), String>(())
        })
        .await
        .map_err(|e| e.to_string())?;

        if let Some(dirs) = payload.cleanup_temp_dirs {
            for d in dirs {
                let _ = fs::remove_dir_all(d);
            }
        }
        if let Ok(mut map) = state.transfer_cancels.lock() {
            map.remove(&payload.id);
        }
        match res {
            Ok(()) => {
                task.status = "done".to_string();
                task.processed_files = task.total_files;
            }
            Err(e) => {
                task.status = "error".to_string();
                task.error = Some(e);
            }
        }
        let _ = app.emit("fs:transferProgress", &task);
        return Ok(task);
    }


    let dest_root = PathBuf::from(&payload.dest_dir);
    let transfer_id = payload.id.clone();
    let transfer_mode = payload.mode.clone();
    let dest_dir_str = payload.dest_dir.clone();
    let dest_label_str = task.dest_label.clone();
    let sources = payload.sources.clone();
    let policy = payload
        .conflict_policy
        .clone()
        .unwrap_or_else(|| "rename".to_string());
    let decisions = payload.conflict_decisions.clone().unwrap_or_default();
    let cleanup_dirs = payload.cleanup_temp_dirs.clone();
    let cancel_for_bg = cancel_flag.clone();
    let app_for_bg = app.clone();

    let final_task = tokio::task::spawn_blocking(move || -> Result<TransferTask, String> {
        ensure_dir_safe(&dest_root)?;

        const WORKER_COUNT: usize = 6;
        const COPY_BUF_SIZE: usize = 4 * 1024 * 1024;
        const FAST_COPY_THRESHOLD: u64 = 8 * 1024 * 1024;
        const HUGE_FILE_THRESHOLD: u64 = 64 * 1024 * 1024;
        const MAX_HUGE_CONCURRENT: usize = 2;

        let queue_pair = (
            Mutex::new(WorkQueueState {
                items: VecDeque::new(),
                finished: false,
                aborted: false,
            }),
            Condvar::new(),
        );
        let total_files = AtomicU64::new(0);
        let total_bytes = AtomicU64::new(0);
        let processed_files = AtomicU64::new(0);
        let transferred_bytes = AtomicU64::new(0);
        let active_huge = AtomicUsize::new(0);
        let first_error: Mutex<Option<String>> = Mutex::new(None);
        let current_file: Mutex<String> = Mutex::new(String::from("Vorbereiten…"));
        let last_emit = Mutex::new(Instant::now() - Duration::from_secs(1));

        let emit_progress = |force: bool, status_override: Option<&str>| {
            let should_emit = if force {
                if let Ok(mut guard) = last_emit.lock() {
                    *guard = Instant::now();
                }
                true
            } else if let Ok(mut guard) = last_emit.try_lock() {
                if guard.elapsed() >= Duration::from_millis(90) {
                    *guard = Instant::now();
                    true
                } else {
                    false
                }
            } else {
                false
            };
            if !should_emit {
                return;
            }
            let elapsed = ((now_millis().saturating_sub(started_at)) as f64 / 1000.0).max(0.15);
            let t_bytes = transferred_bytes.load(Ordering::Relaxed);
            let tot_bytes = total_bytes.load(Ordering::Relaxed).max(t_bytes);
            let p_files = processed_files.load(Ordering::Relaxed);
            let tot_files = total_files.load(Ordering::Relaxed).max(p_files);
            let cur_name = current_file
                .try_lock()
                .map(|g| g.clone())
                .unwrap_or_default();
            let err_msg = if status_override == Some("error") {
                first_error.lock().ok().and_then(|g| g.clone())
            } else {
                None
            };

            let snapshot = TransferTask {
                id: transfer_id.clone(),
                mode: transfer_mode.clone(),
                status: status_override.unwrap_or("running").to_string(),
                dest_dir: dest_dir_str.clone(),
                dest_label: dest_label_str.clone(),
                current_file: cur_name,
                transferred_bytes: t_bytes,
                total_bytes: tot_bytes,
                processed_files: p_files,
                total_files: tot_files,
                bytes_per_sec: (t_bytes as f64 / elapsed) as u64,
                error: err_msg,
                started_at,
            };
            let _ = app_for_bg.emit("fs:transferProgress", &snapshot);
        };

        let move_roots_to_prune = std::thread::scope(|scope| {
            let queue_ref = &queue_pair;
            let total_files_ref = &total_files;
            let total_bytes_ref = &total_bytes;
            let processed_files_ref = &processed_files;
            let transferred_bytes_ref = &transferred_bytes;
            let active_huge_ref = &active_huge;
            let first_error_ref = &first_error;
            let current_file_ref = &current_file;
            let emit_ref = &emit_progress;
            let cancel_ref = &cancel_for_bg;
            let dest_root_ref = &dest_root;
            let sources_ref = &sources;
            let policy_ref = &policy;
            let decisions_ref = &decisions;
            let mode_ref = &transfer_mode;

            // Producer thread: scans directories, handles fast same-volume renames, and streams files into queue
            let scanner_handle = scope.spawn(move || -> Vec<PathBuf> {
                let mut move_roots: Vec<PathBuf> = Vec::new();
                let mut created_dirs: HashSet<String> = HashSet::new();
                let mut seen_sources: HashSet<String> = HashSet::new();

                let mut ensure_dir_cached = |dir: &Path| -> Result<(), String> {
                    let key = dir.to_string_lossy().to_lowercase();
                    if created_dirs.contains(&key) {
                        return Ok(());
                    }
                    ensure_dir_safe(dir)?;
                    created_dirs.insert(key);
                    Ok(())
                };

                let push_op = |op: FileCopyOp| {
                    total_files_ref.fetch_add(1, Ordering::Relaxed);
                    total_bytes_ref.fetch_add(op.size, Ordering::Relaxed);
                    if let Ok(mut q) = queue_ref.0.lock() {
                        q.items.push_back(op);
                        queue_ref.1.notify_one();
                    }
                    emit_ref(false, None);
                };

                let check_aborted = || -> bool {
                    cancel_ref.load(Ordering::Relaxed)
                        || queue_ref.0.lock().map(|q| q.aborted).unwrap_or(false)
                };

                for src_str in sources_ref {
                    if check_aborted() {
                        break;
                    }
                    let src = PathBuf::from(src_str);
                    if !src.exists() {
                        continue;
                    }
                    let src_key = src.to_string_lossy().to_lowercase();
                    if !seen_sources.insert(src_key) {
                        continue;
                    }

                    // Guard: cannot copy/move folder into itself
                    if dest_root_ref == &src || dest_root_ref.starts_with(&src) {
                        continue;
                    }

                    let orig_name = src
                        .file_name()
                        .and_then(|s| s.to_str())
                        .unwrap_or("item")
                        .to_string();
                    let target_candidate = dest_root_ref.join(&orig_name);
                    let dec = decisions_ref
                        .get(src_str)
                        .or_else(|| decisions_ref.get(&src_str.to_lowercase()))
                        .map(|s| s.as_str())
                        .unwrap_or(policy_ref.as_str());

                    let final_name = if target_candidate.exists() {
                        if src == target_candidate {
                            if mode_ref == "copy" {
                                unique_dest_name(dest_root_ref, &orig_name)
                            } else {
                                continue;
                            }
                        } else if dec == "skip" {
                            continue;
                        } else if dec == "replace" {
                            orig_name.clone()
                        } else {
                            unique_dest_name(dest_root_ref, &orig_name)
                        }
                    } else {
                        orig_name.clone()
                    };

                    let target_root = dest_root_ref.join(&final_name);

                    if src.is_dir() {
                        if mode_ref == "move" && !target_root.exists() {
                            if fs::rename(&src, &target_root).is_ok() {
                                total_files_ref.fetch_add(1, Ordering::Relaxed);
                                processed_files_ref.fetch_add(1, Ordering::Relaxed);
                                emit_ref(false, None);
                                continue;
                            }
                        }
                        if mode_ref == "move" {
                            move_roots.push(src.clone());
                        }
                        if target_root.is_file() && dec == "replace" {
                            let _ = fs::remove_file(&target_root);
                        }
                        if let Err(err) = ensure_dir_cached(&target_root) {
                            if let Ok(mut e) = first_error_ref.lock() {
                                if e.is_none() {
                                    *e = Some(err);
                                }
                            }
                            if let Ok(mut q) = queue_ref.0.lock() {
                                q.aborted = true;
                                queue_ref.1.notify_all();
                            }
                            break;
                        }

                        for entry in WalkDir::new(&src).into_iter().flatten() {
                            if check_aborted() {
                                break;
                            }
                            if entry.depth() == 0 || entry.path_is_symlink() {
                                continue;
                            }
                            let Ok(rel) = entry.path().strip_prefix(&src) else {
                                continue;
                            };
                            let mut dst = target_root.join(rel);
                            if entry.file_type().is_dir() {
                                let _ = ensure_dir_cached(&dst);
                            } else if let Ok(meta) = entry.metadata() {
                                if meta.is_dir() {
                                    let _ = ensure_dir_cached(&dst);
                                    continue;
                                }
                                if dst.exists() {
                                    let entry_str = entry.path().to_string_lossy().to_string();
                                    let child_dec = decisions_ref
                                        .get(&entry_str)
                                        .or_else(|| decisions_ref.get(&entry_str.to_lowercase()))
                                        .map(|s| s.as_str())
                                        .unwrap_or(policy_ref.as_str());
                                    if child_dec == "skip" {
                                        continue;
                                    } else if child_dec == "rename" {
                                        let parent_dir = dst.parent().unwrap_or(&target_root);
                                        let child_name = entry
                                            .file_name()
                                            .to_str()
                                            .unwrap_or("file");
                                        dst = parent_dir.join(unique_dest_name(parent_dir, child_name));
                                    } else if dst.is_dir() {
                                        let _ = fs::remove_dir_all(&dst);
                                    }
                                }
                                if let Some(parent) = dst.parent() {
                                    let _ = ensure_dir_cached(parent);
                                }
                                let f_name = entry
                                    .file_name()
                                    .to_str()
                                    .unwrap_or("")
                                    .to_string();
                                push_op(FileCopyOp {
                                    src: entry.path().to_path_buf(),
                                    dst,
                                    size: meta.len(),
                                    name: f_name,
                                    delete_src: mode_ref == "move",
                                });
                            }
                        }
                    } else if let Ok(meta) = fs::metadata(&src) {
                        if mode_ref == "move" {
                            if dec == "replace" && target_root.exists() {
                                if target_root.is_dir() {
                                    let _ = fs::remove_dir_all(&target_root);
                                } else {
                                    let _ = fs::remove_file(&target_root);
                                }
                            }
                            if fs::rename(&src, &target_root).is_ok() {
                                total_files_ref.fetch_add(1, Ordering::Relaxed);
                                processed_files_ref.fetch_add(1, Ordering::Relaxed);
                                total_bytes_ref.fetch_add(meta.len(), Ordering::Relaxed);
                                transferred_bytes_ref.fetch_add(meta.len(), Ordering::Relaxed);
                                emit_ref(false, None);
                                continue;
                            }
                        }
                        if dec == "replace" && target_root.is_dir() {
                            let _ = fs::remove_dir_all(&target_root);
                        }
                        push_op(FileCopyOp {
                            src,
                            dst: target_root,
                            size: meta.len(),
                            name: orig_name,
                            delete_src: mode_ref == "move",
                        });
                    }
                }

                if let Ok(mut q) = queue_ref.0.lock() {
                    q.finished = true;
                    queue_ref.1.notify_all();
                }
                move_roots
            });

            // 6 parallel OS worker threads copying simultaneously with reusable 4MB buffers & pre-allocation
            for _ in 0..WORKER_COUNT {
                scope.spawn(move || {
                    let mut buf = vec![0u8; COPY_BUF_SIZE];
                    loop {
                        let op = {
                            let Ok(mut q) = queue_ref.0.lock() else {
                                return;
                            };
                            loop {
                                if cancel_ref.load(Ordering::Relaxed) || q.aborted {
                                    return;
                                }
                                if let Some(item) = q.items.pop_front() {
                                    break item;
                                }
                                if q.finished {
                                    return;
                                }
                                q = match queue_ref.1.wait(q) {
                                    Ok(guard) => guard,
                                    Err(_) => return,
                                };
                            }
                        };

                        let _huge_guard = if op.size > HUGE_FILE_THRESHOLD {
                            while active_huge_ref.load(Ordering::Relaxed) >= MAX_HUGE_CONCURRENT {
                                if cancel_ref.load(Ordering::Relaxed)
                                    || queue_ref.0.lock().map(|q| q.aborted).unwrap_or(false)
                                {
                                    return;
                                }
                                std::thread::sleep(Duration::from_millis(10));
                            }
                            active_huge_ref.fetch_add(1, Ordering::Relaxed);
                            Some(HugeSlotGuard(active_huge_ref))
                        } else {
                            None
                        };

                        if let Ok(mut cur) = current_file_ref.try_lock() {
                            *cur = op.name.clone();
                        }
                        emit_ref(false, None);

                        if let Some(parent) = op.dst.parent() {
                            let _ = ensure_dir_safe(parent);
                        }

                        let copy_res: Result<(), String> = if op.size <= FAST_COPY_THRESHOLD {
                            // Fast Win32 CopyFileExW path for files <= 8 MB
                            fs::copy(&op.src, &op.dst)
                                .map(|_| {
                                    transferred_bytes_ref.fetch_add(op.size, Ordering::Relaxed);
                                })
                                .map_err(|e| e.to_string())
                        } else {
                            // Pre-allocated 4 MB buffered streaming for large files
                            (|| -> Result<(), String> {
                                let mut reader =
                                    fs::File::open(&op.src).map_err(|e| e.to_string())?;
                                let mut writer =
                                    fs::File::create(&op.dst).map_err(|e| e.to_string())?;
                                if op.size > 0 {
                                    let _ = writer.set_len(op.size);
                                }
                                loop {
                                    if cancel_ref.load(Ordering::Relaxed)
                                        || queue_ref.0.lock().map(|q| q.aborted).unwrap_or(false)
                                    {
                                        drop(writer);
                                        let _ = fs::remove_file(&op.dst);
                                        return Err("CANCELLED".to_string());
                                    }
                                    let n = reader.read(&mut buf).map_err(|e| {
                                        let _ = fs::remove_file(&op.dst);
                                        e.to_string()
                                    })?;
                                    if n == 0 {
                                        break;
                                    }
                                    writer.write_all(&buf[..n]).map_err(|e| {
                                        let _ = fs::remove_file(&op.dst);
                                        e.to_string()
                                    })?;
                                    transferred_bytes_ref.fetch_add(n as u64, Ordering::Relaxed);
                                    emit_ref(false, None);
                                }
                                if let Ok(meta) = reader.metadata() {
                                    if let Ok(mtime) = meta.modified() {
                                        let _ = writer.set_modified(mtime);
                                    }
                                }
                                Ok(())
                            })()
                        };

                        match copy_res {
                            Ok(()) => {
                                if op.delete_src {
                                    let _ = fs::remove_file(&op.src);
                                }
                                processed_files_ref.fetch_add(1, Ordering::Relaxed);
                                emit_ref(false, None);
                            }
                            Err(err) => {
                                if err != "CANCELLED" {
                                    if let Ok(mut e) = first_error_ref.lock() {
                                        if e.is_none() {
                                            *e = Some(err);
                                        }
                                    }
                                    if let Ok(mut q) = queue_ref.0.lock() {
                                        q.aborted = true;
                                        queue_ref.1.notify_all();
                                    }
                                }
                                return;
                            }
                        }
                    }
                });
            }

            scanner_handle.join().unwrap_or_default()
        });

        let was_cancelled = cancel_for_bg.load(Ordering::Relaxed);
        let err_opt = first_error.lock().ok().and_then(|g| g.clone());

        if !was_cancelled && err_opt.is_none() && transfer_mode == "move" {
            for root in move_roots_to_prune {
                remove_empty_dirs_bottom_up(&root);
            }
        }

        if let Some(dirs) = cleanup_dirs {
            for d in dirs {
                let _ = fs::remove_dir_all(d);
            }
        }

        let elapsed = ((now_millis().saturating_sub(started_at)) as f64 / 1000.0).max(0.15);
        let final_total_files = total_files.load(Ordering::Relaxed);
        let final_total_bytes = total_bytes.load(Ordering::Relaxed);
        let final_proc = processed_files.load(Ordering::Relaxed);
        let final_bytes = transferred_bytes.load(Ordering::Relaxed);

        let (status_str, done_bytes, done_files) = if was_cancelled {
            ("cancelled", final_bytes, final_proc)
        } else if err_opt.is_some() {
            ("error", final_bytes, final_proc)
        } else {
            (
                "done",
                final_bytes.max(final_total_bytes),
                final_total_files,
            )
        };

        let result_task = TransferTask {
            id: transfer_id.clone(),
            mode: transfer_mode.clone(),
            status: status_str.to_string(),
            dest_dir: dest_dir_str.clone(),
            dest_label: dest_label_str.clone(),
            current_file: current_file
                .lock()
                .map(|g| g.clone())
                .unwrap_or_default(),
            transferred_bytes: done_bytes,
            total_bytes: final_total_bytes.max(done_bytes),
            processed_files: done_files,
            total_files: final_total_files.max(done_files),
            bytes_per_sec: (done_bytes as f64 / elapsed) as u64,
            error: err_opt,
            started_at,
        };
        let _ = app_for_bg.emit("fs:transferProgress", &result_task);
        Ok(result_task)
    })
    .await
    .map_err(|e| e.to_string())??;

    if let Ok(mut map) = state.transfer_cancels.lock() {
        map.remove(&payload.id);
    }
    Ok(final_task)
}

#[tauri::command]
pub fn cancel_transfer(state: State<'_, AppState>, transfer_id: String) -> bool {
    if let Ok(map) = state.transfer_cancels.lock() {
        if let Some(flag) = map.get(&transfer_id) {
            flag.store(true, Ordering::Relaxed);
            return true;
        }
    }
    false
}

#[tauri::command]
pub async fn import_external_paths(
    app: AppHandle,
    state: State<'_, AppState>,
    source_paths: Vec<String>,
    dest_dir: String,
    mode: Option<String>,
    conflict_policy: Option<String>,
    conflict_decisions: Option<HashMap<String, String>>,
    cleanup_temp_dirs: Option<Vec<String>>,
) -> Result<Vec<String>, String> {
    let payload = StartTransferPayload {
        id: format!("imp-{}", now_millis()),
        sources: source_paths.clone(),
        dest_dir: dest_dir.clone(),
        mode: mode.unwrap_or_else(|| "copy".to_string()),
        conflict_policy,
        conflict_decisions,
        cleanup_temp_dirs,
    };
    let task = start_transfer(app, state, payload).await?;
    if task.status == "error" {
        return Err(task.error.unwrap_or_else(|| "Import fehlgeschlagen".to_string()));
    }
    Ok(source_paths
        .iter()
        .filter_map(|p| Path::new(p).file_name().and_then(|s| s.to_str()))
        .map(|name| Path::new(&dest_dir).join(name).to_string_lossy().to_string())
        .collect())
}

#[tauri::command]
pub async fn delete_with_progress(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    target_paths: Vec<String>,
) -> Result<TransferTask, String> {
    let cancel_flag = Arc::new(AtomicBool::new(false));
    {
        let mut map = state.transfer_cancels.lock().map_err(|e| e.to_string())?;
        map.insert(id.clone(), cancel_flag.clone());
    }

    let first_parent = target_paths
        .first()
        .and_then(|p| Path::new(p).parent())
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_default();
    let dest_label = Path::new(&first_parent)
        .file_name()
        .and_then(|s| s.to_str())
        .map(|s| s.to_string())
        .unwrap_or_else(|| first_parent.clone());

    let mut task = TransferTask {
        id: id.clone(),
        mode: "delete".to_string(),
        status: "running".to_string(),
        dest_dir: first_parent,
        dest_label,
        current_file: "Vorbereiten…".to_string(),
        transferred_bytes: 0,
        total_bytes: 0,
        processed_files: 0,
        total_files: target_paths.len() as u64,
        bytes_per_sec: 0,
        error: None,
        started_at: now_millis(),
    };
    let _ = app.emit("fs:transferProgress", &task);

    let app_clone = app.clone();
    let mut task_clone = task.clone();
    let res_task = tokio::task::spawn_blocking(move || {
        let mut archive_batches: HashMap<String, Vec<String>> = HashMap::new();
        let mut disk_targets: Vec<String> = Vec::new();

        for tp in &target_paths {
            let ctx = archive_ops::resolve_archive_context_sync(tp);
            if ctx.is_archive {
                if !ctx.writable.unwrap_or(false) {
                    task_clone.status = "error".to_string();
                    task_clone.error = Some("Dieses Archivformat ist schreibgeschützt.".to_string());
                    let _ = app_clone.emit("fs:transferProgress", &task_clone);
                    return task_clone;
                }
                if let (Some(arc), Some(inner)) = (ctx.archive_path, ctx.inner_path) {
                    archive_batches.entry(arc).or_default().push(inner);
                }
            } else {
                disk_targets.push(tp.clone());
            }
        }

        task_clone.total_files = (archive_batches.len() + disk_targets.len()) as u64;
        for (arc_path, inner_list) in archive_batches {
            if cancel_flag.load(Ordering::Relaxed) {
                task_clone.status = "cancelled".to_string();
                let _ = app_clone.emit("fs:transferProgress", &task_clone);
                return task_clone;
            }
            task_clone.current_file = Path::new(&arc_path)
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or("")
                .to_string();
            let _ = app_clone.emit("fs:transferProgress", &task_clone);
            if let Err(err) = archive_ops::archive_delete_entries(&arc_path, &inner_list) {
                task_clone.status = "error".to_string();
                task_clone.error = Some(err);
                let _ = app_clone.emit("fs:transferProgress", &task_clone);
                return task_clone;
            }
            task_clone.processed_files += 1;
        }

        for tp in disk_targets {
            if cancel_flag.load(Ordering::Relaxed) {
                task_clone.status = "cancelled".to_string();
                let _ = app_clone.emit("fs:transferProgress", &task_clone);
                return task_clone;
            }
            let p = Path::new(&tp);
            task_clone.current_file = p
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or(&tp)
                .to_string();
            let _ = app_clone.emit("fs:transferProgress", &task_clone);

            let del_res = if p.is_dir() {
                fs::remove_dir_all(p)
            } else if p.exists() {
                fs::remove_file(p)
            } else {
                Ok(())
            };
            if let Err(err) = del_res {
                task_clone.status = "error".to_string();
                task_clone.error = Some(err.to_string());
                let _ = app_clone.emit("fs:transferProgress", &task_clone);
                return task_clone;
            }
            task_clone.processed_files += 1;
            let _ = app_clone.emit("fs:transferProgress", &task_clone);
        }

        task_clone.status = "done".to_string();
        task_clone.current_file.clear();
        let _ = app_clone.emit("fs:transferProgress", &task_clone);
        task_clone
    })
    .await
    .map_err(|e| e.to_string())?;

    if let Ok(mut map) = state.transfer_cancels.lock() {
        map.remove(&id);
    }
    task = res_task;
    Ok(task)
}

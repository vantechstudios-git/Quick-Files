use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::{
    atomic::AtomicBool,
    Arc, Mutex,
};

pub struct AppState {
    pub transfer_cancels: Mutex<HashMap<String, Arc<AtomicBool>>>,
    pub folder_size_cancels: Mutex<HashMap<String, Arc<AtomicBool>>>,
    pub search_cancels: Mutex<HashMap<String, Arc<AtomicBool>>>,
    pub watched_dir: Mutex<Option<String>>,
    pub watcher_wake: Arc<AtomicBool>,
}

impl Default for AppState {
    fn default() -> Self {
        Self {
            transfer_cancels: Mutex::new(HashMap::new()),
            folder_size_cancels: Mutex::new(HashMap::new()),
            search_cancels: Mutex::new(HashMap::new()),
            watched_dir: Mutex::new(None),
            watcher_wake: Arc::new(AtomicBool::new(false)),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileEntry {
    pub id: String,
    pub name: String,
    pub path: String,
    pub parent_path: String,
    pub is_directory: bool,
    pub extension: String,
    pub size: u64,
    pub created_at: u64,
    pub modified_at: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub is_hidden: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub permissions: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub preview_kind: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub is_archive_entry: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub archive_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub archive_inner_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DriveInfo {
    pub id: String,
    pub name: String,
    pub letter: String,
    pub path: String,
    pub total_bytes: u64,
    pub free_bytes: u64,
    pub kind: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UserPaths {
    pub home: String,
    pub desktop: String,
    pub downloads: String,
    pub documents: String,
    pub pictures: String,
    pub music: String,
    pub one_drive: Option<String>,
    pub platform: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuickAccessItem {
    pub label: String,
    pub path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderSizeInfo {
    pub total_bytes: u64,
    pub file_count: u64,
    pub folder_count: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TransferTask {
    pub id: String,
    pub mode: String,
    pub status: String,
    pub dest_dir: String,
    pub dest_label: String,
    pub current_file: String,
    pub transferred_bytes: u64,
    pub total_bytes: u64,
    pub processed_files: u64,
    pub total_files: u64,
    pub bytes_per_sec: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    pub started_at: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StartTransferPayload {
    pub id: String,
    pub sources: Vec<String>,
    pub dest_dir: String,
    pub mode: String,
    pub conflict_policy: Option<String>,
    pub conflict_decisions: Option<HashMap<String, String>>,
    pub cleanup_temp_dirs: Option<Vec<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConflictItem {
    pub id: String,
    pub name: String,
    pub relative_path: String,
    pub src_path: String,
    pub dest_path: String,
    pub is_directory: bool,
    pub src_size: u64,
    pub src_mtime: u64,
    pub dest_size: u64,
    pub dest_mtime: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemClipboardData {
    pub kind: String,
    pub paths: Vec<String>,
    pub mode: String,
    pub seq: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub staged_temp_dir: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipboardWriteResult {
    pub ok: bool,
    pub seq: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveContextInfo {
    pub is_archive: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub archive_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub inner_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub writable: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveListItem {
    pub name: String,
    pub size: u64,
    pub is_directory: bool,
    pub modified_at: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenArchiveEntryResult {
    pub temp_path: String,
    pub is_directory: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompressOptions {
    pub archive_name: String,
    pub format: String,
    pub level: String,
    pub include_hidden: bool,
    pub flatten_paths: bool,
    pub delete_sources_after: bool,
    pub password: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ShellNewItem {
    pub id: String,
    pub extension: String,
    pub label: String,
    pub kind: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub template_file: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub data_base64: Option<String>,
}

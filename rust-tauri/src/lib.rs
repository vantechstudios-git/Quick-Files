mod archive_ops;
mod fs_ops;
mod models;
mod search_ops;
mod transfer;
mod win_shell;

use models::AppState;
use std::sync::atomic::Ordering;
use tauri::{Emitter, Manager};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(AppState::default())
        .setup(|app| {
            fs_ops::start_background_watchers(app.handle().clone());
            Ok(())
        })
        .on_window_event(|window, event| match event {
            tauri::WindowEvent::Resized(_) => {
                if let Ok(max) = window.is_maximized() {
                    let _ = window.emit("window:maximizeChanged", max);
                }
            }
            tauri::WindowEvent::Focused(true) => {
                let state = window.state::<AppState>();
                state.watcher_wake.store(true, Ordering::Relaxed);
            }
            _ => {}
        })
        .invoke_handler(tauri::generate_handler![
            win_shell::window_minimize,
            win_shell::window_maximize_toggle,
            win_shell::window_close,
            win_shell::window_is_maximized,
            win_shell::show_open_dialog,
            win_shell::show_save_dialog,
            win_shell::open_path,
            win_shell::open_terminal,
            win_shell::cleanup_temp_dir,
            win_shell::get_quick_access,
            win_shell::get_file_icon,
            win_shell::get_clipboard_seq,
            win_shell::write_system_clipboard,
            win_shell::read_system_clipboard,
            win_shell::get_shell_new_items,
            win_shell::create_from_shell_new,
            fs_ops::get_user_paths,
            fs_ops::list_drives,
            fs_ops::read_dir,
            fs_ops::mkdir,
            fs_ops::write_file_text,
            fs_ops::read_file_text,
            fs_ops::write_file_bytes,
            fs_ops::read_image_data_url,
            fs_ops::rename,
            fs_ops::copy,
            fs_ops::move_path,
            fs_ops::delete,
            fs_ops::get_folder_size,
            fs_ops::cancel_folder_size,
            fs_ops::watch_dir,
            fs_ops::unwatch_dir,
            transfer::check_transfer_conflicts,
            transfer::start_transfer,
            transfer::cancel_transfer,
            transfer::import_external_paths,
            transfer::delete_with_progress,
            search_ops::start_global_search,
            search_ops::cancel_global_search,
            archive_ops::list_archive,
            archive_ops::is_inside_archive,
            archive_ops::open_archive_entry,
            archive_ops::extract_archive_entries,
            archive_ops::extract_archive,
            archive_ops::extract_zip,
            archive_ops::compress_zip,
            archive_ops::compress_archive,
        ])
        .run(tauri::generate_context!())
        .expect("Fehler beim Starten von Quick Files (Tauri)");
}

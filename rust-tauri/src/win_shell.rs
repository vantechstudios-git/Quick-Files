use crate::fs_ops::ensure_dir_safe;
use crate::models::{ClipboardWriteResult, QuickAccessItem, ShellNewItem, SystemClipboardData};
use base64::{engine::general_purpose::STANDARD as BASE64, Engine as _};
use std::fs;
use std::path::Path;
use std::process::Command;

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;

fn run_ps(script: &str) -> Result<String, String> {
    let encoded = {
        let utf16: Vec<u8> = script
            .encode_utf16()
            .flat_map(|u| u.to_le_bytes())
            .collect();
        BASE64.encode(utf16)
    };

    let mut cmd = Command::new("powershell");
    cmd.args([
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-EncodedCommand",
        &encoded,
    ]);
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let output = cmd.output().map_err(|e| e.to_string())?;
    if !output.status.success() {
        let err = String::from_utf8_lossy(&output.stderr).to_string();
        return Err(if err.is_empty() {
            "PowerShell-Befehl fehlgeschlagen".to_string()
        } else {
            err
        });
    }
    Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
}

#[tauri::command]
pub fn window_minimize(window: tauri::WebviewWindow) -> Result<(), String> {
    window.minimize().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn window_maximize_toggle(window: tauri::WebviewWindow) -> Result<bool, String> {
    let is_max = window.is_maximized().map_err(|e| e.to_string())?;
    if is_max {
        window.unmaximize().map_err(|e| e.to_string())?;
        Ok(false)
    } else {
        window.maximize().map_err(|e| e.to_string())?;
        Ok(true)
    }
}

#[tauri::command]
pub fn window_close(window: tauri::WebviewWindow) -> Result<(), String> {
    window.close().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn window_is_maximized(window: tauri::WebviewWindow) -> Result<bool, String> {
    window.is_maximized().map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn show_open_dialog() -> Result<Vec<String>, String> {
    let picked = rfd::AsyncFileDialog::new().pick_files().await;
    Ok(picked
        .unwrap_or_default()
        .into_iter()
        .map(|h| h.path().to_string_lossy().to_string())
        .collect())
}

#[tauri::command]
pub async fn show_save_dialog(default_name: String) -> Result<Option<String>, String> {
    let picked = rfd::AsyncFileDialog::new()
        .set_file_name(&default_name)
        .save_file()
        .await;
    Ok(picked.map(|h| h.path().to_string_lossy().to_string()))
}

#[tauri::command]
pub fn open_path(target_path: String) -> String {
    #[cfg(windows)]
    {
        let mut cmd = Command::new("cmd");
        cmd.args(["/C", "start", "", &target_path]);
        cmd.creation_flags(CREATE_NO_WINDOW);
        match cmd.spawn() {
            Ok(_) => String::new(),
            Err(e) => e.to_string(),
        }
    }
    #[cfg(not(windows))]
    {
        match Command::new("xdg-open").arg(&target_path).spawn() {
            Ok(_) => String::new(),
            Err(e) => e.to_string(),
        }
    }
}

#[tauri::command]
pub fn open_terminal(target_dir: String, mode: String) -> bool {
    let dir = if Path::new(&target_dir).is_dir() {
        target_dir
    } else {
        Path::new(&target_dir)
            .parent()
            .map(|p| p.to_string_lossy().to_string())
            .unwrap_or_else(|| "C:\\".to_string())
    };

    #[cfg(windows)]
    {
        let res = match mode.as_str() {
            "admin-cmd" => {
                let escaped = dir.replace('\'', "''");
                run_ps(&format!(
                    "Start-Process cmd.exe -Verb RunAs -ArgumentList '/K cd /d \"{escaped}\"'"
                ))
                .map(|_| ())
            }
            "terminal" => Command::new("wt.exe")
                .args(["-d", &dir])
                .spawn()
                .map(|_| ())
                .or_else(|_| {
                    Command::new("powershell.exe")
                        .args(["-NoExit", "-Command", &format!("Set-Location -LiteralPath '{dir}'")])
                        .spawn()
                        .map(|_| ())
                        .map_err(|e| e.to_string())
                }),
            _ => Command::new("cmd.exe")
                .args(["/K", &format!("cd /d \"{dir}\"")])
                .spawn()
                .map(|_| ())
                .map_err(|e| e.to_string()),
        };
        res.is_ok()
    }
    #[cfg(not(windows))]
    {
        let _ = (dir, mode);
        false
    }
}

#[tauri::command]
pub fn cleanup_temp_dir(dir_path: String) -> bool {
    if dir_path.trim().is_empty() {
        return false;
    }
    fs::remove_dir_all(dir_path).is_ok()
}

#[tauri::command]
pub async fn get_quick_access() -> Vec<QuickAccessItem> {
    tokio::task::spawn_blocking(|| {
        #[cfg(windows)]
        {
            let ps = r#"
$sh = New-Object -ComObject Shell.Application
$ns = $sh.Namespace('shell:::{679f85cb-0220-4080-b29b-5540cc05aab6}')
$items = @()
if ($ns) {
  foreach ($item in $ns.Items()) {
    if ($item.IsFolder -and $item.Path -and (Test-Path -LiteralPath $item.Path)) {
      $items += [PSCustomObject]@{ label = $item.Name; path = $item.Path }
    }
  }
}
$items | ConvertTo-Json -Compress
"#;
            if let Ok(raw) = run_ps(ps) {
                if raw.starts_with('[') {
                    if let Ok(parsed) = serde_json::from_str::<Vec<QuickAccessItem>>(&raw) {
                        return parsed;
                    }
                } else if raw.starts_with('{') {
                    if let Ok(one) = serde_json::from_str::<QuickAccessItem>(&raw) {
                        return vec![one];
                    }
                }
            }
        }
        Vec::new()
    })
    .await
    .unwrap_or_default()
}

#[tauri::command]
pub async fn get_file_icon(target_path: String) -> Option<String> {
    tokio::task::spawn_blocking(move || {
        #[cfg(windows)]
        {
            let escaped = target_path.replace('\'', "''");
            let ps = format!(
                r#"
Add-Type -AssemblyName System.Drawing
$p = '{escaped}'
if (-not (Test-Path -LiteralPath $p)) {{ return }}
$icon = [System.Drawing.Icon]::ExtractAssociatedIcon($p)
if ($icon) {{
  $bmp = $icon.ToBitmap()
  $ms = New-Object System.IO.MemoryStream
  $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
  'data:image/png;base64,' + [Convert]::ToBase64String($ms.ToArray())
  $ms.Dispose(); $bmp.Dispose(); $icon.Dispose()
}}
"#
            );
            run_ps(&ps).ok().filter(|s| s.starts_with("data:image/"))
        }
        #[cfg(not(windows))]
        {
            let _ = target_path;
            None
        }
    })
    .await
    .ok()
    .flatten()
}

#[tauri::command]
pub async fn get_clipboard_seq() -> u64 {
    tokio::task::spawn_blocking(|| {
        #[cfg(windows)]
        {
            let ps = r#"
Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class QFClip { [DllImport("user32.dll")] public static extern uint GetClipboardSequenceNumber(); }'
[QFClip]::GetClipboardSequenceNumber()
"#;
            run_ps(ps)
                .ok()
                .and_then(|s| s.trim().parse::<u64>().ok())
                .unwrap_or(0)
        }
        #[cfg(not(windows))]
        {
            0
        }
    })
    .await
    .unwrap_or(0)
}

#[tauri::command]
pub async fn write_system_clipboard(
    paths: Vec<String>,
    mode: String,
) -> Result<ClipboardWriteResult, String> {
    tokio::task::spawn_blocking(move || {
        #[cfg(windows)]
        {
            let quoted: Vec<String> = paths
                .iter()
                .map(|p| format!("'{}'", p.replace('\'', "''")))
                .collect();
            let effect: u8 = if mode == "move" { 2 } else { 5 };
            let ps = format!(
                r#"
Add-Type -AssemblyName System.Windows.Forms
$col = New-Object System.Collections.Specialized.StringCollection
@({}) | ForEach-Object {{ [void]$col.Add($_) }}
$data = New-Object System.Windows.Forms.DataObject
$data.SetFileDropList($col)
$ms = New-Object System.IO.MemoryStream
$ms.Write([byte[]]({},0,0,0), 0, 4)
$ms.Position = 0
$data.SetData('Preferred DropEffect', $ms)
[System.Windows.Forms.Clipboard]::SetDataObject($data, $true)
Add-Type -TypeDefinition 'using System.Runtime.InteropServices; public class QFClipW {{ [DllImport("user32.dll")] public static extern uint GetClipboardSequenceNumber(); }}'
[QFClipW]::GetClipboardSequenceNumber()
"#,
                quoted.join(","),
                effect
            );
            let seq = run_ps(&ps)
                .ok()
                .and_then(|s| s.trim().parse::<u64>().ok())
                .unwrap_or(0);
            Ok(ClipboardWriteResult { ok: true, seq })
        }
        #[cfg(not(windows))]
        {
            let _ = (paths, mode);
            Ok(ClipboardWriteResult { ok: false, seq: 0 })
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn read_system_clipboard() -> SystemClipboardData {
    tokio::task::spawn_blocking(|| {
        #[cfg(windows)]
        {
            let ps = r#"
Add-Type -AssemblyName System.Windows.Forms
Add-Type -TypeDefinition 'using System.Runtime.InteropServices; public class QFClipR { [DllImport("user32.dll")] public static extern uint GetClipboardSequenceNumber(); }'
$seq = [QFClipR]::GetClipboardSequenceNumber()
$mode = 'copy'
$paths = @()
if ([System.Windows.Forms.Clipboard]::ContainsFileDropList()) {
  $list = [System.Windows.Forms.Clipboard]::GetFileDropList()
  foreach ($p in $list) { $paths += $p }
  $eff = [System.Windows.Forms.Clipboard]::GetData('Preferred DropEffect')
  if ($eff -is [System.IO.MemoryStream]) {
    $bytes = $eff.ToArray()
    if ($bytes.Length -ge 1 -and ($bytes[0] -band 2) -ne 0 -and ($bytes[0] -band 1) -eq 0) { $mode = 'move' }
  }
}
[PSCustomObject]@{
  kind = if ($paths.Count -gt 0) { 'files' } else { 'none' }
  paths = $paths
  mode = $mode
  seq = $seq
  stagedTempDir = $null
} | ConvertTo-Json -Compress
"#;
            if let Ok(raw) = run_ps(ps) {
                if let Ok(parsed) = serde_json::from_str::<SystemClipboardData>(&raw) {
                    return parsed;
                }
            }
        }
        SystemClipboardData {
            kind: "none".to_string(),
            paths: Vec::new(),
            mode: "copy".to_string(),
            seq: 0,
            staged_temp_dir: None,
        }
    })
    .await
    .unwrap_or(SystemClipboardData {
        kind: "none".to_string(),
        paths: Vec::new(),
        mode: "copy".to_string(),
        seq: 0,
        staged_temp_dir: None,
    })
}

#[tauri::command]
pub async fn get_shell_new_items() -> Vec<ShellNewItem> {
    vec![
        ShellNewItem {
            id: "txt".to_string(),
            extension: ".txt".to_string(),
            label: "Textdokument".to_string(),
            kind: "nullfile".to_string(),
            template_file: None,
            data_base64: None,
        },
        ShellNewItem {
            id: "md".to_string(),
            extension: ".md".to_string(),
            label: "Markdown-Dokument".to_string(),
            kind: "nullfile".to_string(),
            template_file: None,
            data_base64: None,
        },
        ShellNewItem {
            id: "json".to_string(),
            extension: ".json".to_string(),
            label: "JSON-Datei".to_string(),
            kind: "nullfile".to_string(),
            template_file: None,
            data_base64: None,
        },
    ]
}

#[tauri::command]
pub async fn create_from_shell_new(
    target_dir: String,
    item: ShellNewItem,
) -> Result<String, String> {
    tokio::task::spawn_blocking(move || {
        let ext = if item.extension.starts_with('.') {
            item.extension.clone()
        } else {
            format!(".{}", item.extension)
        };
        let base_name = format!("Neu {}{}", item.label, ext);
        let dir = Path::new(&target_dir);
        ensure_dir_safe(dir)?;

        let mut candidate = dir.join(&base_name);
        let mut idx = 2usize;
        while candidate.exists() {
            candidate = dir.join(format!("Neu {} ({}){}", item.label, idx, ext));
            idx += 1;
        }
        fs::write(&candidate, b"").map_err(|e| e.to_string())?;
        Ok(candidate.to_string_lossy().to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

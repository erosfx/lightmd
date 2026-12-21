// LightMD 原生层：只做系统能力（文件读写、单实例、外部修改监听），不含 UI 逻辑
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use notify::{EventKind, RecursiveMode, Watcher};
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, State};

#[derive(Serialize)]
struct FileData {
    content: String,
    encoding: String,
    bom: bool,
    modified_ms: u64,
}

/// 双击 .md 启动 / 单实例转发时待打开的文件
#[derive(Default)]
struct PendingFiles(Mutex<Vec<String>>);

/// 当前文件监听器（保持存活，切换文件时替换）
#[derive(Default)]
struct FileWatcher(Mutex<Option<notify::RecommendedWatcher>>);

fn is_markdown_path(path: &Path) -> bool {
    matches!(
        path.extension()
            .and_then(|e| e.to_str())
            .map(|e| e.to_ascii_lowercase())
            .as_deref(),
        Some("md") | Some("markdown") | Some("txt")
    )
}

fn collect_file_args(args: &[String]) -> Vec<String> {
    args.iter()
        .skip(1)
        .filter(|a| {
            let p = Path::new(a);
            is_markdown_path(p) && p.is_file()
        })
        .cloned()
        .collect()
}

#[tauri::command]
fn read_text_file(path: String) -> Result<FileData, String> {
    let bytes = std::fs::read(&path).map_err(|e| format!("无法读取文件：{e}"))?;
    let modified_ms = std::fs::metadata(&path)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);

    let (bom, body) = if bytes.starts_with(&[0xEF, 0xBB, 0xBF]) {
        (true, &bytes[3..])
    } else {
        (false, &bytes[..])
    };

    // 优先 UTF-8；失败回退 GBK（兼容旧中文文本），保存时按原编码写回
    let (content, encoding) = match std::str::from_utf8(body) {
        Ok(s) => (s.to_string(), "utf-8".to_string()),
        Err(_) => {
            let (decoded, _, _) = encoding_rs::GBK.decode(body);
            (decoded.into_owned(), "gbk".to_string())
        }
    };

    Ok(FileData {
        content,
        encoding,
        bom,
        modified_ms,
    })
}

#[tauri::command]
fn write_text_file(
    path: String,
    content: String,
    encoding: String,
    bom: bool,
) -> Result<(), String> {
    let mut bytes: Vec<u8> = Vec::new();
    if bom {
        bytes.extend_from_slice(&[0xEF, 0xBB, 0xBF]);
    }
    if encoding == "gbk" {
        let (encoded, _, _) = encoding_rs::GBK.encode(&content);
        bytes.extend_from_slice(&encoded);
    } else {
        bytes.extend_from_slice(content.as_bytes());
    }
    std::fs::write(&path, bytes).map_err(|e| format!("无法写入文件：{e}"))
}

#[tauri::command]
fn take_pending_files(state: State<'_, PendingFiles>) -> Vec<String> {
    let mut pending = state.0.lock().unwrap();
    std::mem::take(&mut *pending)
}

/// 监听当前文件的外部修改（监听父目录，兼容其他编辑器的原子保存替换）
#[tauri::command]
fn watch_file(
    app: AppHandle,
    state: State<'_, FileWatcher>,
    path: Option<String>,
) -> Result<(), String> {
    let mut guard = state.0.lock().unwrap();
    *guard = None; // 先停掉旧监听

    let Some(path) = path else {
        return Ok(());
    };
    let target = PathBuf::from(&path);
    let parent = target
        .parent()
        .map(|p| p.to_path_buf())
        .unwrap_or_else(|| PathBuf::from("."));
    let target_name = target.file_name().map(|n| n.to_os_string());

    let emit_path = path.clone();
    let mut watcher = notify::recommended_watcher(move |res: notify::Result<notify::Event>| {
        let Ok(event) = res else { return };
        if matches!(event.kind, EventKind::Access(_)) {
            return;
        }
        let hit = event
            .paths
            .iter()
            .any(|p| p.file_name().map(|n| n.to_os_string()) == target_name);
        if hit {
            let _ = app.emit("external-change", emit_path.clone());
        }
    })
    .map_err(|e| format!("无法创建文件监听：{e}"))?;

    watcher
        .watch(&parent, RecursiveMode::NonRecursive)
        .map_err(|e| format!("无法监听文件所在目录：{e}"))?;
    *guard = Some(watcher);
    Ok(())
}

/// 打开 Windows「默认应用」设置页，让用户把 LightMD 设为 .md 默认打开方式
/// （Windows 10/11 不允许应用自行抢占默认关联，必须经系统设置确认）
#[tauri::command]
fn open_default_apps_settings() -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("cmd")
            .args(["/C", "start", "", "ms-settings:defaultapps"])
            .spawn()
            .map_err(|e| format!("无法打开系统设置：{e}"))?;
        Ok(())
    }
    #[cfg(not(target_os = "windows"))]
    {
        Err("仅 Windows 支持".to_string())
    }
}

fn main() {
    tauri::Builder::default()
        // 单实例必须最先注册：二次打开 .md 并入现有窗口
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            let files = collect_file_args(&argv);
            if !files.is_empty() {
                if let Some(state) = app.try_state::<PendingFiles>() {
                    state.0.lock().unwrap().extend(files.clone());
                }
                let _ = app.emit("open-files", files);
            }
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(PendingFiles::default())
        .manage(FileWatcher::default())
        .setup(|app| {
            let args: Vec<String> = std::env::args().collect();
            let files = collect_file_args(&args);
            if !files.is_empty() {
                app.state::<PendingFiles>().0.lock().unwrap().extend(files);
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            read_text_file,
            write_text_file,
            take_pending_files,
            watch_file,
            open_default_apps_settings
        ])
        .run(tauri::generate_context!())
        .expect("LightMD 启动失败");
}

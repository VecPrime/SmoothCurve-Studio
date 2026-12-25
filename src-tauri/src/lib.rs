mod bridge;
mod curve_math;
mod export;
mod presets;
mod updates;

use bridge::{Bridge, Host, PanelStatus};
use curve_math::{CurveSpec, Solved};
use export::{Format, Motion};
use presets::{Preset, Saved, Store};
use std::sync::Mutex;
use tauri::{AppHandle, LogicalSize, Manager, State, WebviewWindow};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_dialog::DialogExt;

const COMPACT: LogicalSize<f64> = LogicalSize { width: 392.0, height: 640.0 };

/// Window size from before switching to compact, so expanding restores it.
#[derive(Default)]
struct FullSize(Mutex<Option<LogicalSize<f64>>>);

fn text(e: impl std::fmt::Display) -> String {
    e.to_string()
}

#[tauri::command]
fn solve_curve(spec: CurveSpec, count: usize) -> Solved {
    curve_math::solve(&spec, count)
}

#[tauri::command]
fn export_code(motion: Motion, format: Format) -> Result<String, String> {
    export::export(&motion, format)
}

#[tauri::command]
fn copy_code(app: AppHandle, motion: Motion, format: Format) -> Result<(), String> {
    app.clipboard().write_text(export::export(&motion, format)?).map_err(text)
}

#[tauri::command]
fn load_saved(store: State<Store>) -> Saved {
    store.load()
}

#[tauri::command]
fn save_presets(store: State<Store>, presets: Vec<Preset>) -> Result<(), String> {
    store.save_presets(&presets)
}

#[tauri::command]
fn save_history(store: State<Store>, history: Vec<CurveSpec>) -> Result<(), String> {
    store.save_history(&history)
}

#[tauri::command]
fn save_prefs(store: State<Store>, prefs: serde_json::Value) -> Result<(), String> {
    store.save_prefs(&prefs)
}

// Dialog commands are async so the blocking dialog runs off the main thread.
// They return None or false when the user cancels.

#[tauri::command]
async fn export_pack(app: AppHandle, presets: Vec<Preset>) -> Result<bool, String> {
    let picked = app.dialog().file().add_filter("Preset pack", &["json"]).set_file_name("SmoothCurve presets.json").blocking_save_file();
    let Some(file) = picked else { return Ok(false) };
    presets::write_pack(&file.into_path().map_err(text)?, presets)?;
    Ok(true)
}

#[tauri::command]
async fn import_pack(app: AppHandle) -> Result<Option<Vec<Preset>>, String> {
    let picked = app.dialog().file().add_filter("Preset pack", &["json"]).blocking_pick_file();
    let Some(file) = picked else { return Ok(None) };
    presets::read_pack(&file.into_path().map_err(text)?).map(Some)
}

#[tauri::command]
async fn save_panel_file(app: AppHandle, host: Host) -> Result<bool, String> {
    let (name, bytes) = bridge::panel_file(host);
    let Some(file) = app.dialog().file().set_file_name(name).blocking_save_file() else { return Ok(false) };
    std::fs::write(file.into_path().map_err(text)?, bytes).map_err(|e| format!("Couldn't save that file: {e}"))?;
    Ok(true)
}

#[tauri::command]
fn install_panel(app: AppHandle, host: Host) -> Result<String, String> {
    let paths = app.path();
    bridge::install(host, &paths.config_dir().map_err(text)?, &paths.app_data_dir().map_err(text)?)
}

#[tauri::command]
fn publish_curve(bridge: State<Bridge>, motion: Motion, apply: Option<Host>) -> Result<u64, String> {
    bridge.publish(&motion, apply)
}

#[tauri::command]
fn panel_status(bridge: State<Bridge>) -> Vec<PanelStatus> {
    bridge.status()
}

#[tauri::command]
fn set_pinned(window: WebviewWindow, pinned: bool) -> Result<(), String> {
    window.set_always_on_top(pinned).map_err(text)
}

#[tauri::command]
fn set_compact(window: WebviewWindow, full: State<FullSize>, compact: bool) -> Result<(), String> {
    let mut saved = full.0.lock().map_err(text)?;
    if compact {
        let scale = window.scale_factor().map_err(text)?;
        *saved = Some(window.inner_size().map_err(text)?.to_logical(scale));
        window.set_size(COMPACT).map_err(text)
    } else {
        window.set_size(saved.take().unwrap_or(LogicalSize::new(1180.0, 760.0))).map_err(text)
    }
}

#[tauri::command]
fn minimize(window: WebviewWindow) -> Result<(), String> {
    window.minimize().map_err(text)
}

#[tauri::command]
fn close(window: WebviewWindow) -> Result<(), String> {
    window.close().map_err(text)
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            app.manage(Bridge::new(dir.join("bridge")));
            app.manage(Store::new(dir));
            app.manage(FullSize::default());
            app.manage(updates::Pending::default());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            solve_curve, export_code, copy_code, load_saved, save_presets, save_history, save_prefs, export_pack,
            import_pack, save_panel_file, install_panel, publish_curve, panel_status, set_pinned, set_compact, minimize, close,
            updates::check_update, updates::install_update
        ])
        .run(tauri::generate_context!())
        .expect("SmoothCurve Studio couldn't start");
}

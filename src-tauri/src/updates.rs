//! Checks GitHub Releases for a newer version and installs it when asked.
//! Every download has to match the public key in tauri.conf.json.

use serde::Serialize;
use tauri::{ipc::Channel, AppHandle, State};
use tauri_plugin_updater::{Update, UpdaterExt};
use tokio::sync::Mutex;

/// The update the user was last told about, so installing uses that same one.
#[derive(Default)]
pub struct Pending(Mutex<Option<Update>>);

#[derive(Serialize)]
pub struct Available {
    version: String,
    notes: String,
}

#[tauri::command]
pub async fn check_update(app: AppHandle, pending: State<'_, Pending>) -> Result<Option<Available>, String> {
    #[allow(unused_mut)]
    let mut builder = app.updater_builder();
    // Development builds stay quiet unless they're pointed at a test address.
    #[cfg(debug_assertions)]
    {
        let Some(url) = std::env::var("SMOOTHCURVE_UPDATE_URL").ok().and_then(|u| u.parse().ok()) else { return Ok(None) };
        builder = builder.endpoints(vec![url]).map_err(|e| e.to_string())?;
    }
    let found = builder.build().map_err(|e| e.to_string())?.check().await.map_err(|e| e.to_string())?;
    let available = found.as_ref().map(|u| Available { version: u.version.clone(), notes: u.body.clone().unwrap_or_default() });
    *pending.0.lock().await = found;
    Ok(available)
}

/// Downloads and installs the pending update, reporting progress from 0 to 1.
/// On Windows the installer closes the app and opens the new version.
#[tauri::command]
pub async fn install_update(app: AppHandle, pending: State<'_, Pending>, progress: Channel<f64>) -> Result<(), String> {
    let slot = pending.0.lock().await;
    let update = slot.as_ref().ok_or("There's no update to install.")?;
    let mut done = 0u64;
    let on_chunk = |chunk: usize, total: Option<u64>| {
        done += chunk as u64;
        if let Some(total) = total.filter(|t| *t > 0) {
            let _ = progress.send(done as f64 / total as f64);
        }
    };
    update.download_and_install(on_chunk, || {}).await.map_err(|e| format!("The update didn't install: {e}"))?;
    app.restart();
}

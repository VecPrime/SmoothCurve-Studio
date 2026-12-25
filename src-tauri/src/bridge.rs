//! Link to the Premiere and After Effects panels.
//!
//! The app and the panels share a folder instead of a network port: no
//! firewall prompt, and web pages can't reach it. The app writes `curve.json`;
//! each panel writes `ppro.json` or `ae.json` while it's open, carrying the
//! result of the last Apply.

use crate::{export::Motion, presets::write_atomic};
use serde::{Deserialize, Serialize};
use std::{
    fs,
    path::{Path, PathBuf},
    process::Command,
    time::{SystemTime, UNIX_EPOCH},
};

const PREMIERE_PANEL: &[u8] = include_bytes!("../../panels/dist/SmoothCurveStudio.ccx");
const AE_PANEL: &[u8] = include_bytes!("../../panels/dist/SmoothCurve Studio.jsx");
const AE_PANEL_NAME: &str = "SmoothCurve Studio.jsx";
/// Panels report every couple of seconds; a slow render can delay one.
const ALIVE_MS: u64 = 7000;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Host {
    Ppro,
    Ae,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PanelStatus {
    pub host: Host,
    pub seen: u64,
    pub apply_id: u64,
    pub ok: bool,
    pub message: String,
}

pub fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64)
}

pub struct Bridge {
    dir: PathBuf,
}

impl Bridge {
    pub fn new(dir: PathBuf) -> Self {
        Self { dir }
    }

    /// Publishes the current curve. With `apply`, that host's panel applies it
    /// as soon as it reads the file. Returns the id its answer will carry.
    pub fn publish(&self, motion: &Motion, apply: Option<Host>) -> Result<u64, String> {
        motion.check()?;
        let now = now_ms();
        let mut payload = motion.payload();
        payload["sentAt"] = now.into();
        payload["applyId"] = if apply.is_some() { now } else { 0 }.into();
        payload["applyHost"] = serde_json::to_value(apply).unwrap_or_default();
        write_atomic(&self.dir.join("curve.json"), &payload.to_string())
            .map_err(|e| format!("Couldn't reach the panel folder: {e}"))?;
        Ok(now)
    }

    /// Panels that are open right now.
    pub fn status(&self) -> Vec<PanelStatus> {
        let now = now_ms();
        ["ppro.json", "ae.json"].iter()
            .filter_map(|name| serde_json::from_str::<PanelStatus>(&fs::read_to_string(self.dir.join(name)).ok()?).ok())
            .filter(|p| now.saturating_sub(p.seen) < ALIVE_MS)
            .collect()
    }
}

/// Copies the panel into every After Effects version that has been run on this
/// account, the same place its own Install ScriptUI Panel command uses.
fn install_ae(config_dir: &Path) -> Result<String, String> {
    let root = config_dir.join("Adobe").join("After Effects");
    let mut installed = Vec::new();
    for entry in fs::read_dir(&root).into_iter().flatten().flatten() {
        let version = entry.file_name().to_string_lossy().into_owned();
        // Version folders are named like "26.0".
        if !entry.path().is_dir() || !version.starts_with(|c: char| c.is_ascii_digit()) {
            continue;
        }
        let dir = entry.path().join("Scripts").join("ScriptUI Panels");
        fs::create_dir_all(&dir).and_then(|_| fs::write(dir.join(AE_PANEL_NAME), AE_PANEL))
            .map_err(|e| format!("Couldn't write to the After Effects {version} folder: {e}"))?;
        installed.push(version);
    }
    if installed.is_empty() {
        return Err("After Effects wasn't found. Open it once, then try again.".into());
    }
    Ok(format!("Installed for After Effects {}. Restart it, then open Window > {AE_PANEL_NAME}.", installed.join(", ")))
}

/// Hands the plugin file to Creative Cloud, which installs it and asks the user to confirm.
fn install_premiere(dir: &Path) -> Result<String, String> {
    let file = dir.join("SmoothCurveStudio.ccx");
    fs::create_dir_all(dir).and_then(|_| fs::write(&file, PREMIERE_PANEL)).map_err(|e| format!("Couldn't save the plugin file: {e}"))?;
    #[cfg(windows)]
    let opened = Command::new("explorer").arg(&file).spawn();
    #[cfg(target_os = "macos")]
    let opened = Command::new("open").arg(&file).spawn();
    #[cfg(not(any(windows, target_os = "macos")))]
    let opened = Command::new("xdg-open").arg(&file).spawn();
    opened.map_err(|e| format!("Couldn't open the plugin file: {e}"))?;
    Ok("Creative Cloud will ask to install the plugin. Then open Window > UXP Plugins > SmoothCurve Studio in Premiere.".into())
}

pub fn install(host: Host, config_dir: &Path, app_dir: &Path) -> Result<String, String> {
    match host {
        Host::Ae => install_ae(config_dir),
        Host::Ppro => install_premiere(&app_dir.join("panel")),
    }
}

/// Lets the user save a panel file and install it by hand.
pub fn panel_file(host: Host) -> (&'static str, &'static [u8]) {
    match host {
        Host::Ppro => ("SmoothCurveStudio.ccx", PREMIERE_PANEL),
        Host::Ae => (AE_PANEL_NAME, AE_PANEL),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{curve_math::CurveSpec, export::Direction};

    fn temp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("smoothcurve-bridge-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn publishes_and_reads_live_panels() {
        let dir = temp("status");
        let bridge = Bridge::new(dir.clone());
        let motion = Motion { name: "A".into(), curves: vec![CurveSpec::default()], targets: vec!["scale".into()], direction: Direction::Both, step: 0, duration: 1.0, fps: 30.0, reduce: true };
        let id = bridge.publish(&motion, Some(Host::Ae)).unwrap();
        let sent: serde_json::Value = serde_json::from_str(&fs::read_to_string(dir.join("curve.json")).unwrap()).unwrap();
        assert_eq!((sent["applyId"].as_u64().unwrap(), sent["applyHost"].as_str().unwrap()), (id, "ae"));
        bridge.publish(&motion, None).unwrap();
        let sent: serde_json::Value = serde_json::from_str(&fs::read_to_string(dir.join("curve.json")).unwrap()).unwrap();
        assert_eq!(sent["applyId"], 0);

        let beat = |seen: u64| format!(r#"{{"host":"ae","seen":{seen},"applyId":5,"ok":true,"message":"hi"}}"#);
        fs::write(dir.join("ae.json"), beat(now_ms())).unwrap();
        fs::write(dir.join("ppro.json"), "{half").unwrap();
        assert_eq!(bridge.status().len(), 1);
        fs::write(dir.join("ae.json"), beat(now_ms() - 60_000)).unwrap();
        assert!(bridge.status().is_empty());
    }

    #[test]
    fn ae_panel_goes_into_version_folders_only() {
        let dir = temp("ae");
        assert!(install_ae(&dir).is_err());
        for name in ["25.0", "26.0", "aeft"] {
            fs::create_dir_all(dir.join("Adobe/After Effects").join(name)).unwrap();
        }
        install_ae(&dir).unwrap();
        let path = |v: &str| dir.join("Adobe/After Effects").join(v).join("Scripts/ScriptUI Panels").join(AE_PANEL_NAME);
        assert!(path("25.0").exists() && path("26.0").exists() && !path("aeft").exists());
    }
}

//! Presets, history and preferences, stored as JSON in the app data folder.

use crate::curve_math::CurveSpec;
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use std::{
    fs, io,
    path::{Path, PathBuf},
};

const BUILT_IN: &str = include_str!("../../shared/presets.json");
pub const HISTORY_LIMIT: usize = 8;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Preset {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub category: String,
    #[serde(default)]
    pub tags: Vec<String>,
    pub curve: CurveSpec,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct PresetPack {
    pub format: String,
    pub presets: Vec<Preset>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Saved {
    pub built_in: Vec<Preset>,
    pub custom: Vec<Preset>,
    pub history: Vec<CurveSpec>,
    pub prefs: serde_json::Value,
}

pub fn built_in() -> Vec<Preset> {
    serde_json::from_str(BUILT_IN).expect("shared/presets.json is valid")
}

/// Writes next to the target and renames, so a crash or a panel reading at the
/// same moment never sees half a file.
pub fn write_atomic(path: &Path, text: &str) -> io::Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let temp = path.with_extension("tmp");
    fs::write(&temp, text)?;
    // Windows refuses to replace a file another program has open for a moment.
    for _ in 0..5 {
        if fs::rename(&temp, path).is_ok() {
            return Ok(());
        }
        std::thread::sleep(std::time::Duration::from_millis(15));
    }
    fs::rename(&temp, path)
}

pub struct Store {
    dir: PathBuf,
}

impl Store {
    pub fn new(dir: PathBuf) -> Self {
        Self { dir }
    }

    /// Missing files give the default. Damaged ones are kept as `.damaged`
    /// so the next save doesn't destroy something recoverable.
    fn read<T: DeserializeOwned + Default>(&self, name: &str) -> T {
        let path = self.dir.join(name);
        let Ok(text) = fs::read_to_string(&path) else { return T::default() };
        serde_json::from_str(&text).unwrap_or_else(|_| {
            let _ = fs::rename(&path, path.with_extension("damaged"));
            T::default()
        })
    }

    fn write<T: Serialize>(&self, name: &str, value: &T) -> Result<(), String> {
        let text = serde_json::to_string_pretty(value).map_err(|e| e.to_string())?;
        write_atomic(&self.dir.join(name), &text).map_err(|e| format!("Couldn't save {name}: {e}"))
    }

    pub fn load(&self) -> Saved {
        Saved {
            built_in: built_in(),
            custom: self.read("presets.json"),
            history: self.read("history.json"),
            prefs: self.read("preferences.json"),
        }
    }

    pub fn save_presets(&self, presets: &[Preset]) -> Result<(), String> {
        self.write("presets.json", &presets)
    }

    pub fn save_history(&self, history: &[CurveSpec]) -> Result<(), String> {
        self.write("history.json", &&history[..history.len().min(HISTORY_LIMIT)])
    }

    pub fn save_prefs(&self, prefs: &serde_json::Value) -> Result<(), String> {
        self.write("preferences.json", prefs)
    }
}

pub fn write_pack(path: &Path, presets: Vec<Preset>) -> Result<(), String> {
    let pack = PresetPack { format: "smoothcurve-presets-1".into(), presets };
    let text = serde_json::to_string_pretty(&pack).map_err(|e| e.to_string())?;
    write_atomic(path, &text).map_err(|e| format!("Couldn't write that file: {e}"))
}

pub fn read_pack(path: &Path) -> Result<Vec<Preset>, String> {
    let text = fs::read_to_string(path).map_err(|e| format!("Couldn't read that file: {e}"))?;
    parse_pack(&text)
}

pub fn parse_pack(text: &str) -> Result<Vec<Preset>, String> {
    let pack: PresetPack = serde_json::from_str(text).map_err(|_| "That file isn't a SmoothCurve preset pack.".to_string())?;
    if !pack.format.starts_with("smoothcurve-presets") {
        return Err("That file isn't a SmoothCurve preset pack.".into());
    }
    let mut presets = pack.presets;
    for p in &mut presets {
        let c = &mut p.curve;
        c.x1 = c.x1.clamp(0.0, 1.0);
        c.x2 = c.x2.clamp(0.0, 1.0);
        c.y1 = c.y1.clamp(-1.0, 2.0);
        c.y2 = c.y2.clamp(-1.0, 2.0);
        c.stiffness = c.stiffness.clamp(10.0, 1000.0);
        c.damping = c.damping.clamp(1.0, 100.0);
        c.mass = c.mass.clamp(0.1, 10.0);
        p.name = p.name.chars().take(60).collect();
    }
    Ok(presets)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("smoothcurve-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        dir
    }

    #[test]
    fn built_ins_cover_every_category() {
        let all = built_in();
        for category in ["Smooth", "Snappy", "Overshoot", "Bounce", "Whip", "Ease in", "Ease out", "Linear"] {
            assert!(all.iter().any(|p| p.category == category), "{category}");
        }
    }

    #[test]
    fn packs_round_trip_and_reject_other_files() {
        let path = temp("pack").join("pack.json");
        write_pack(&path, built_in()).unwrap();
        assert_eq!(read_pack(&path).unwrap(), built_in());
        assert!(parse_pack("{\"hello\":1}").is_err());
        assert!(parse_pack("not json").is_err());
    }

    #[test]
    fn imported_values_are_clamped() {
        let text = r#"{"format":"smoothcurve-presets-1","presets":[{"id":"a","name":"A","curve":{"mode":"bezier","x1":9,"y1":-50}}]}"#;
        let p = &parse_pack(text).unwrap()[0];
        assert_eq!((p.curve.x1, p.curve.y1), (1.0, -1.0));
    }

    #[test]
    fn history_is_capped_and_damaged_files_are_kept() {
        let dir = temp("store");
        let store = Store::new(dir.clone());
        store.save_history(&vec![CurveSpec::default(); 20]).unwrap();
        assert_eq!(store.load().history.len(), HISTORY_LIMIT);
        fs::write(dir.join("presets.json"), "{broken").unwrap();
        assert!(store.load().custom.is_empty());
        assert!(dir.join("presets.damaged").exists());
    }
}

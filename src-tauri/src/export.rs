//! Copyable code for CSS, SwiftUI, Framer Motion, JSON and Adobe scripts.

use crate::curve_math::{bake, best_fit_bezier, BakedKey, Curve, CurveSpec, Mode};
use serde::{Deserialize, Serialize};
use serde_json::json;

const AE_CORE: &str = include_str!("../../panels/dist/ae-core.jsx");
const PREMIERE_SCRIPT: &str = include_str!("premiere_snippet.jsx");

/// Everything needed to export or apply the current curve.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Motion {
    pub name: String,
    /// One curve, or three when X, Y and Z are separate.
    pub curves: Vec<CurveSpec>,
    pub targets: Vec<String>,
    pub direction: Direction,
    /// Frames to hold each value for. 0 is smooth.
    pub step: usize,
    pub duration: f64,
    pub fps: f64,
    /// Skip baked keyframes a straight line already covers.
    pub reduce: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Direction {
    Both,
    In,
    Out,
}

#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Format {
    Css,
    CssLinear,
    AfterEffects,
    Premiere,
    Swiftui,
    Framer,
    Json,
}

impl Motion {
    pub fn check(&self) -> Result<(), String> {
        if !matches!(self.curves.len(), 1 | 3) {
            return Err("Expected one curve or three.".into());
        }
        if !(0.01..=60.0).contains(&self.duration) || !(1.0..=240.0).contains(&self.fps) {
            return Err("Duration or frame rate is out of range.".into());
        }
        Ok(())
    }

    fn keys(&self, curve: &CurveSpec) -> Vec<BakedKey> {
        bake(curve, self.duration, self.fps, self.step, self.reduce)
    }

    /// What the panels receive. The table lets them bake at the real length of
    /// each move, which the app doesn't know.
    pub fn payload(&self) -> serde_json::Value {
        let curves: Vec<_> = self.curves.iter().map(|c| {
            let lut: Vec<f64> = Curve::from(c).samples(1025).iter().map(|v| (v * 1e5).round() / 1e5).collect();
            let p = (c.mode == Mode::Bezier).then_some([c.x1, c.y1, c.x2, c.y2]);
            json!({ "p": p, "lut": lut })
        }).collect();
        json!({
            "v": 1, "name": self.name, "targets": self.targets, "separated": self.curves.len() > 1,
            "direction": self.direction, "step": self.step, "reduce": self.reduce, "curves": curves,
        })
    }
}

/// Up to three decimals, without trailing zeros.
fn n(value: f64) -> String {
    let text = format!("{value:.3}");
    let text = text.trim_end_matches('0').trim_end_matches('.');
    if text == "-0" { "0".into() } else { text.into() }
}

fn four(p: [f64; 4]) -> String {
    p.map(n).join(", ")
}

/// CSS can't step a custom curve, so stepped and spring motion use `linear()`.
fn css_linear(keys: &[BakedKey]) -> String {
    let last = keys.last().map_or(1, |k| k.frame).max(1) as f64;
    let mut stops = Vec::new();
    for (i, k) in keys.iter().enumerate() {
        let at = |frame: usize| n(frame as f64 / last * 100.0);
        if k.hold {
            stops.push(format!("{} {}% {}%", n(k.value), at(k.frame), at(keys[i + 1].frame)));
        } else {
            stops.push(format!("{} {}%", n(k.value), at(k.frame)));
        }
    }
    format!("linear({})", stops.join(", "))
}

/// Overshoot peaks of a bezier, so the JSON says where the value leaves 0..100%.
fn range(curve: &CurveSpec) -> (f64, f64) {
    Curve::from(curve).samples(501).into_iter().fold((0.0, 1.0), |(low, high): (f64, f64), v| (low.min(v), high.max(v)))
}

fn axis_label(motion: &Motion, i: usize) -> &'static str {
    if motion.targets.iter().any(|t| t == "scale") && !motion.targets.iter().any(|t| t == "position") {
        ["Width", "Height", "Depth"][i]
    } else {
        ["X", "Y", "Z"][i]
    }
}

pub fn export(motion: &Motion, format: Format) -> Result<String, String> {
    motion.check()?;
    let per_curve = |comment: &str, line: &dyn Fn(&CurveSpec) -> String| -> String {
        if motion.curves.len() == 1 {
            return line(&motion.curves[0]);
        }
        let rows: Vec<_> = motion.curves.iter().enumerate()
            .map(|(i, c)| format!("{comment} {}\n{}", axis_label(motion, i), line(c)))
            .collect();
        rows.join("\n")
    };
    let seconds = n(motion.duration);
    let smooth = motion.step == 0;

    Ok(match format {
        Format::Css => per_curve("//", &|c| format!("cubic-bezier({})", four(best_fit_bezier(c)))),
        Format::CssLinear => per_curve("//", &|c| css_linear(&motion.keys(c))),
        Format::Swiftui => per_curve("//", &|c| match c.mode {
            Mode::Bezier => format!(".timingCurve({}, duration: {seconds})", four([c.x1, c.y1, c.x2, c.y2])),
            Mode::Spring => format!(".interpolatingSpring(mass: {}, stiffness: {}, damping: {})", n(c.mass), n(c.stiffness), n(c.damping)),
        }),
        Format::Framer => per_curve("//", &|c| {
            if !smooth {
                let keys = motion.keys(c);
                let last = keys.last().map_or(1, |k| k.frame).max(1) as f64;
                let values: Vec<_> = keys.iter().map(|k| n(k.value)).collect();
                let times: Vec<_> = keys.iter().map(|k| n(k.frame as f64 / last)).collect();
                return format!("// Animate through these values: [{}]\ntransition={{{{ duration: {seconds}, times: [{}], ease: \"steps(1, end)\" }}}}", values.join(", "), times.join(", "));
            }
            match c.mode {
                Mode::Bezier => format!("transition={{{{ duration: {seconds}, ease: [{}] }}}}", four([c.x1, c.y1, c.x2, c.y2])),
                Mode::Spring => format!("transition={{{{ type: \"spring\", stiffness: {}, damping: {}, mass: {} }}}}", n(c.stiffness), n(c.damping), n(c.mass)),
            }
        }),
        Format::Json => {
            let curves: Vec<_> = motion.curves.iter().enumerate().map(|(i, c)| {
                let (low, high) = range(c);
                let r = |v: f64| (v * 1e5).round() / 1e5;
                let keys: Vec<_> = motion.keys(c).iter().map(|k| json!({
                    "frame": k.frame, "time": r(k.time), "value": r(k.value), "interpolation": if k.hold { "hold" } else { "linear" },
                })).collect();
                json!({
                    "axis": (motion.curves.len() > 1).then(|| axis_label(motion, i)),
                    "source": c, "min": r(low), "max": r(high), "keyframes": keys,
                })
            }).collect();
            serde_json::to_string_pretty(&json!({
                "name": motion.name, "duration": motion.duration, "fps": motion.fps, "properties": motion.targets, "curves": curves,
            })).map_err(|e| e.to_string())?
        }
        Format::AfterEffects => format!(
            "// {}: select keyframes in After Effects, then run this with File > Scripts > Run Script File.\n(function () {{\n{AE_CORE}\nvar result = scAeApply({}, []);\nif (!result.ok) alert(result.message);\n}})();\n",
            one_line(&motion.name), motion.payload()
        ),
        Format::Premiere => PREMIERE_SCRIPT
            .replace("/*NAME*/", &one_line(&motion.name))
            .replace("/*BAKE*/", AE_CORE.split("// Applies a SmoothCurve payload").next().unwrap_or(""))
            .replace("/*PAYLOAD*/", &motion.payload().to_string()),
    })
}

fn one_line(text: &str) -> String {
    text.chars().filter(|c| !c.is_control() && *c != '\u{2028}' && *c != '\u{2029}').collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn motion(curve: CurveSpec, step: usize) -> Motion {
        Motion { name: "Test".into(), curves: vec![curve], targets: vec!["position".into()], direction: Direction::Both, step, duration: 0.5, fps: 30.0, reduce: true }
    }
    fn pop() -> CurveSpec {
        CurveSpec { x1: 0.34, y1: 1.56, x2: 0.64, y2: 1.0, ..Default::default() }
    }
    fn bounce() -> CurveSpec {
        CurveSpec { mode: Mode::Spring, stiffness: 260.0, damping: 14.0, mass: 1.0, ..Default::default() }
    }

    #[test]
    fn text_formats() {
        let m = motion(pop(), 0);
        assert_eq!(export(&m, Format::Css).unwrap(), "cubic-bezier(0.34, 1.56, 0.64, 1)");
        assert_eq!(export(&m, Format::Swiftui).unwrap(), ".timingCurve(0.34, 1.56, 0.64, 1, duration: 0.5)");
        assert_eq!(export(&m, Format::Framer).unwrap(), "transition={{ duration: 0.5, ease: [0.34, 1.56, 0.64, 1] }}");
        let s = motion(bounce(), 0);
        assert_eq!(export(&s, Format::Swiftui).unwrap(), ".interpolatingSpring(mass: 1, stiffness: 260, damping: 14)");
        let linear = export(&s, Format::CssLinear).unwrap();
        assert!(linear.starts_with("linear(0 0%, ") && linear.ends_with("1 100%)"), "{linear}");
    }

    #[test]
    fn stepped_css_holds_each_value() {
        let css = export(&motion(CurveSpec::default(), 5), Format::CssLinear).unwrap();
        assert_eq!(css, "linear(0 0% 33.333%, 0.333 33.333% 66.667%, 0.667 66.667% 100%, 1 100%)");
    }

    #[test]
    fn json_reports_overshoot() {
        let v: serde_json::Value = serde_json::from_str(&export(&motion(pop(), 0), Format::Json).unwrap()).unwrap();
        assert!(v["curves"][0]["max"].as_f64().unwrap() > 1.05);
        assert_eq!(v["curves"][0]["keyframes"][0]["value"], 0.0);
    }

    #[test]
    fn scripts_are_filled_in() {
        for f in [Format::AfterEffects, Format::Premiere] {
            let text = export(&motion(pop(), 0), f).unwrap();
            assert!(text.contains("function scBakeFrames") && text.contains("\"lut\""));
            assert!(!text.contains("/*PAYLOAD*/") && !text.contains("/*BAKE*/"));
        }
    }

    #[test]
    fn separate_axes_are_labelled() {
        let mut m = motion(pop(), 0);
        m.curves = vec![pop(), CurveSpec::default(), pop()];
        assert!(export(&m, Format::Css).unwrap().contains("// Y\ncubic-bezier(0.33, 0.33, 0.67, 0.67)"));
        m.curves.pop();
        assert!(export(&m, Format::Css).is_err());
    }
}

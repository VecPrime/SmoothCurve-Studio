//! Curve maths: bezier and spring solving, velocity, keyframe baking.
//!
//! Every curve is normalised: time runs 0..1 and value runs 0..1, where 0 is
//! the first keyframe and 1 is the second. Values may leave 0..1 (overshoot).

use serde::{Deserialize, Serialize};

const NEWTON_STEPS: usize = 8;
const EPSILON: f64 = 1e-9;
/// A spring counts as settled once it stays within this distance of its target.
const SETTLE_THRESHOLD: f64 = 0.002;
const MAX_SPRING_SECONDS: f64 = 20.0;

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    Bezier,
    Spring,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct CurveSpec {
    pub mode: Mode,
    pub x1: f64,
    pub y1: f64,
    pub x2: f64,
    pub y2: f64,
    pub stiffness: f64,
    pub damping: f64,
    pub mass: f64,
}

impl Default for CurveSpec {
    fn default() -> Self {
        Self { mode: Mode::Bezier, x1: 0.33, y1: 0.33, x2: 0.67, y2: 0.67, stiffness: 170.0, damping: 18.0, mass: 1.0 }
    }
}

#[derive(Debug, Clone, Copy)]
pub struct Bezier {
    x1: f64,
    y1: f64,
    x2: f64,
    y2: f64,
}

impl Bezier {
    /// Time handles are clamped to 0..1 so the curve is always a function of time.
    pub fn new(x1: f64, y1: f64, x2: f64, y2: f64) -> Self {
        Self { x1: x1.clamp(0.0, 1.0), y1, x2: x2.clamp(0.0, 1.0), y2 }
    }

    fn component(a: f64, b: f64, s: f64) -> f64 {
        let inv = 1.0 - s;
        3.0 * inv * inv * s * a + 3.0 * inv * s * s * b + s * s * s
    }

    fn derivative(a: f64, b: f64, s: f64) -> f64 {
        let inv = 1.0 - s;
        3.0 * inv * inv * a + 6.0 * inv * s * (b - a) + 3.0 * s * s * (1.0 - b)
    }

    /// Curve parameter for a given time: Newton-Raphson, then bisection where
    /// the slope is too flat for Newton to converge.
    fn parameter_at(&self, x: f64) -> f64 {
        let mut s = x;
        for _ in 0..NEWTON_STEPS {
            let error = Self::component(self.x1, self.x2, s) - x;
            if error.abs() < EPSILON {
                return s;
            }
            let slope = Self::derivative(self.x1, self.x2, s);
            if slope.abs() < 1e-6 {
                break;
            }
            s -= error / slope;
            if !(0.0..=1.0).contains(&s) {
                break;
            }
        }
        let (mut low, mut high) = (0.0, 1.0);
        for _ in 0..60 {
            s = (low + high) / 2.0;
            if Self::component(self.x1, self.x2, s) < x {
                low = s;
            } else {
                high = s;
            }
        }
        s
    }

    pub fn value(&self, x: f64) -> f64 {
        if x <= 0.0 {
            return 0.0;
        }
        if x >= 1.0 {
            return 1.0;
        }
        Self::component(self.y1, self.y2, self.parameter_at(x))
    }

    /// Instantaneous speed (dy/dx). 1.0 is the speed of a linear move.
    pub fn velocity(&self, x: f64) -> f64 {
        let s = self.parameter_at(x.clamp(0.0, 1.0));
        let dx = Self::derivative(self.x1, self.x2, s);
        Self::derivative(self.y1, self.y2, s) / dx.max(1e-3)
    }
}

#[derive(Debug, Clone, Copy)]
pub struct Spring {
    omega: f64,
    zeta: f64,
    /// Seconds until the spring settles.
    pub settle: f64,
}

impl Spring {
    pub fn new(stiffness: f64, damping: f64, mass: f64) -> Self {
        let (k, c, m) = (stiffness.max(1.0), damping.max(0.1), mass.max(0.05));
        let omega = (k / m).sqrt();
        let mut spring = Self { omega, zeta: c / (2.0 * (k * m).sqrt()), settle: MAX_SPRING_SECONDS };
        spring.settle = spring.find_settle();
        spring
    }

    /// Displacement at `t` seconds for a unit step starting at rest.
    fn raw(&self, t: f64) -> f64 {
        let (w, z) = (self.omega, self.zeta);
        if (z - 1.0).abs() < 1e-4 {
            1.0 - (-w * t).exp() * (1.0 + w * t)
        } else if z < 1.0 {
            let wd = w * (1.0 - z * z).sqrt();
            1.0 - (-z * w * t).exp() * ((wd * t).cos() + z * w / wd * (wd * t).sin())
        } else {
            let root = w * (z * z - 1.0).sqrt();
            let (r1, r2) = (-z * w + root, -z * w - root);
            1.0 + (r2 * (r1 * t).exp() - r1 * (r2 * t).exp()) / (r1 - r2)
        }
    }

    fn find_settle(&self) -> f64 {
        // The envelope decays at this rate, so nothing is missed by walking
        // back from the moment the envelope itself is inside the threshold.
        let rate = if self.zeta < 1.0 {
            self.zeta * self.omega
        } else {
            self.omega * (self.zeta - (self.zeta * self.zeta - 1.0).max(0.0).sqrt())
        };
        let end = (10.0 / rate).min(MAX_SPRING_SECONDS);
        let steps = 4000;
        for i in (0..=steps).rev() {
            let t = end * i as f64 / steps as f64;
            if (self.raw(t) - 1.0).abs() > SETTLE_THRESHOLD {
                return (end * (i + 1) as f64 / steps as f64).min(end).max(0.05);
            }
        }
        end
    }

    /// Normalised to its own settle time and corrected to land exactly on 1.
    pub fn value(&self, x: f64) -> f64 {
        if x <= 0.0 {
            return 0.0;
        }
        if x >= 1.0 {
            return 1.0;
        }
        self.raw(x * self.settle) + (1.0 - self.raw(self.settle)) * x
    }
}

pub enum Curve {
    Bezier(Bezier),
    Spring(Spring),
}

impl From<&CurveSpec> for Curve {
    fn from(c: &CurveSpec) -> Self {
        match c.mode {
            Mode::Bezier => Curve::Bezier(Bezier::new(c.x1, c.y1, c.x2, c.y2)),
            Mode::Spring => Curve::Spring(Spring::new(c.stiffness, c.damping, c.mass)),
        }
    }
}

impl Curve {
    pub fn value(&self, x: f64) -> f64 {
        match self {
            Curve::Bezier(b) => b.value(x),
            Curve::Spring(s) => s.value(x),
        }
    }

    pub fn velocity(&self, x: f64) -> f64 {
        match self {
            Curve::Bezier(b) => b.velocity(x),
            Curve::Spring(s) => {
                let h = 1e-4;
                let (a, b) = ((x - h).max(0.0), (x + h).min(1.0));
                (s.value(b) - s.value(a)) / (b - a)
            }
        }
    }

    pub fn samples(&self, count: usize) -> Vec<f64> {
        let last = (count.max(2) - 1) as f64;
        (0..count.max(2)).map(|i| self.value(i as f64 / last)).collect()
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Solved {
    pub samples: Vec<f64>,
    pub velocity: Vec<f64>,
    /// Seconds a spring takes to settle by itself. Absent for beziers.
    pub natural_duration: Option<f64>,
}

pub fn solve(spec: &CurveSpec, count: usize) -> Solved {
    let curve = Curve::from(spec);
    let count = count.clamp(2, 2049);
    let last = (count - 1) as f64;
    Solved {
        samples: curve.samples(count),
        velocity: (0..count).map(|i| curve.velocity(i as f64 / last)).collect(),
        natural_duration: match curve {
            Curve::Spring(s) => Some(s.settle),
            Curve::Bezier(_) => None,
        },
    }
}

/// Closest single cubic-bezier to any curve, for formats that only take four numbers.
pub fn best_fit_bezier(spec: &CurveSpec) -> [f64; 4] {
    if spec.mode == Mode::Bezier {
        return [spec.x1, spec.y1, spec.x2, spec.y2];
    }
    let target = Curve::from(spec).samples(65);
    let cost = |p: &[f64; 4]| -> f64 {
        let b = Bezier::new(p[0], p[1], p[2], p[3]);
        target.iter().enumerate().map(|(i, y)| (b.value(i as f64 / 64.0) - y).powi(2)).sum()
    };
    // Several starting shapes, because the search only walks downhill.
    let mut best = [0.0; 4];
    let mut best_cost = f64::INFINITY;
    for start in [[0.2, 1.0, 0.4, 1.0], [0.4, 0.0, 0.2, 1.0], [0.2, 0.2, 0.2, 1.0], [0.3, 1.6, 0.6, 1.0]] {
        let (mut p, mut p_cost, mut step) = (start, cost(&start), 0.25);
        while step > 0.001 {
            let mut improved = false;
            for i in 0..4 {
                for direction in [-step, step] {
                    let mut next = p;
                    next[i] += direction;
                    next[i] = if i % 2 == 0 { next[i].clamp(0.0, 1.0) } else { next[i].clamp(-1.0, 3.0) };
                    let c = cost(&next);
                    if c < p_cost {
                        (p, p_cost, improved) = (next, c, true);
                    }
                }
            }
            if !improved {
                step /= 2.0;
            }
        }
        if p_cost < best_cost {
            (best, best_cost) = (p, p_cost);
        }
    }
    best
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BakedKey {
    pub frame: usize,
    pub time: f64,
    pub value: f64,
    pub hold: bool,
}

/// Largest error allowed when dropping keyframes, as a fraction of the move.
pub const BAKE_TOLERANCE: f64 = 0.0005;

/// Turns a curve into plain keyframes on whole frames. This is how a curve gets
/// into hosts that can't take custom handles, or that clamp values to 0..100%.
///
/// `step` > 0 holds each value for that many frames. `reduce` drops keyframes
/// that a straight line already covers, always keeping overshoot peaks.
///
/// `panels/shared/bake.js` is the same algorithm; `npm test` compares the two.
pub fn bake(spec: &CurveSpec, duration: f64, fps: f64, step: usize, reduce: bool) -> Vec<BakedKey> {
    let frames = ((duration * fps).round() as usize).max(1);
    let curve = Curve::from(spec);
    let y: Vec<f64> = (0..=frames).map(|i| curve.value(i as f64 / frames as f64)).collect();

    let keep: Vec<usize> = if step > 0 {
        (0..=frames).filter(|i| i % step == 0 || *i == frames).collect()
    } else if !reduce {
        (0..=frames).collect()
    } else {
        // Frames next to the ends are pinned so the host's own easing on the
        // original keyframes can't bend the baked motion.
        let mut anchors = vec![0, 1.min(frames), frames.saturating_sub(1), frames];
        for i in 1..frames {
            let peak = y[i] >= y[i - 1] && y[i] > y[i + 1];
            let dip = y[i] <= y[i - 1] && y[i] < y[i + 1];
            if peak || dip {
                anchors.push(i);
            }
        }
        anchors.sort_unstable();
        anchors.dedup();
        let mut keep = anchors.clone();
        for pair in anchors.windows(2) {
            simplify(&y, pair[0], pair[1], &mut keep);
        }
        keep.sort_unstable();
        keep
    };

    keep.into_iter()
        .map(|i| BakedKey { frame: i, time: i as f64 / fps, value: y[i], hold: step > 0 && i < frames })
        .collect()
}

fn simplify(y: &[f64], a: usize, b: usize, keep: &mut Vec<usize>) {
    let (mut worst, mut at) = (0.0, 0);
    for i in a + 1..b {
        let line = y[a] + (y[b] - y[a]) * (i - a) as f64 / (b - a) as f64;
        let error = (y[i] - line).abs();
        if error > worst {
            worst = error;
            at = i;
        }
    }
    if worst > BAKE_TOLERANCE {
        keep.push(at);
        simplify(y, a, at, keep);
        simplify(y, at, b, keep);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    pub fn bez(x1: f64, y1: f64, x2: f64, y2: f64) -> CurveSpec {
        CurveSpec { mode: Mode::Bezier, x1, y1, x2, y2, stiffness: 170.0, damping: 26.0, mass: 1.0 }
    }
    fn spring(stiffness: f64, damping: f64, mass: f64) -> CurveSpec {
        CurveSpec { mode: Mode::Spring, stiffness, damping, mass, ..bez(0.0, 0.0, 1.0, 1.0) }
    }

    #[test]
    fn linear_is_linear() {
        let b = Bezier::new(0.25, 0.25, 0.75, 0.75);
        for i in 0..=100 {
            let x = i as f64 / 100.0;
            assert!((b.value(x) - x).abs() < 1e-7);
            assert!((b.velocity(x) - 1.0).abs() < 1e-5);
        }
    }

    #[test]
    fn matches_known_css_values() {
        // Reference values for CSS `ease` and `ease-in-out`.
        assert!((Bezier::new(0.25, 0.1, 0.25, 1.0).value(0.5) - 0.8024).abs() < 1e-3);
        assert!((Bezier::new(0.42, 0.0, 0.58, 1.0).value(0.5) - 0.5).abs() < 1e-9);
    }

    #[test]
    fn solver_inverts_time_even_when_vertical() {
        for b in [Bezier::new(1.0, 0.0, 0.0, 1.0), Bezier::new(0.0, 1.0, 1.0, 0.0), Bezier::new(0.9, 0.0, 0.1, 1.0)] {
            for i in 0..=1000 {
                let x = i as f64 / 1000.0;
                let s = b.parameter_at(x);
                assert!((Bezier::component(b.x1, b.x2, s) - x).abs() < 1e-6);
            }
        }
    }

    #[test]
    fn springs_start_at_rest_and_land_exactly() {
        for s in [spring(170.0, 8.0, 1.0), spring(100.0, 20.0, 1.0), spring(100.0, 60.0, 1.0), spring(500.0, 5.0, 3.0)] {
            let c = Curve::from(&s);
            assert_eq!(c.value(0.0), 0.0);
            assert_eq!(c.value(1.0), 1.0);
            assert!((c.value(0.9999) - 1.0).abs() < 0.01);
            assert!(c.velocity(0.0001).abs() < 1.0);
        }
        let peak = |s| Curve::from(&s).samples(501).into_iter().fold(0.0, f64::max);
        assert!(peak(spring(170.0, 8.0, 1.0)) > 1.2, "underdamped overshoots");
        assert!(peak(spring(100.0, 40.0, 1.0)) <= 1.001, "overdamped does not");
    }

    #[test]
    fn spring_matches_numeric_integration() {
        let (k, c, m) = (180.0, 9.0, 1.4);
        let s = Spring::new(k, c, m);
        let (mut x, mut v, dt) = (0.0f64, 0.0f64, 1e-5);
        for i in 1..=100_000 {
            v += (k * (1.0 - x) - c * v) / m * dt;
            x += v * dt;
            if i % 20_000 == 0 {
                assert!((s.raw(i as f64 * dt) - x).abs() < 1e-3);
            }
        }
    }

    #[test]
    fn bake_keeps_peaks_and_stays_in_tolerance() {
        let spec = bez(0.34, 1.56, 0.64, 1.0);
        let full = bake(&spec, 1.0, 60.0, 0, false);
        let reduced = bake(&spec, 1.0, 60.0, 0, true);
        assert_eq!(full.len(), 61);
        assert!(reduced.len() < full.len());
        let top = |k: &[BakedKey]| k.iter().map(|k| k.value).fold(0.0, f64::max);
        assert_eq!(top(&full), top(&reduced));
        for f in &full {
            let i = reduced.partition_point(|k| k.frame < f.frame);
            let b = reduced[i];
            let v = if b.frame == f.frame { b.value } else {
                let a = reduced[i - 1];
                a.value + (b.value - a.value) * (f.frame - a.frame) as f64 / (b.frame - a.frame) as f64
            };
            assert!((v - f.value).abs() <= BAKE_TOLERANCE + 1e-12);
        }
    }

    #[test]
    fn stepped_bake_holds() {
        let keys = bake(&bez(0.4, 0.0, 0.2, 1.0), 0.5, 24.0, 3, true);
        assert_eq!(keys.iter().map(|k| k.frame).collect::<Vec<_>>(), [0, 3, 6, 9, 12]);
        assert!(keys[0].hold && !keys[4].hold);
        assert_eq!(keys[4].value, 1.0);
    }

    /// After Effects eases are built from these slopes.
    #[test]
    fn handle_slopes_are_the_end_speeds() {
        let b = Bezier::new(0.4, 0.8, 0.7, 0.4);
        assert!((b.velocity(1e-6) - 0.8 / 0.4).abs() < 1e-3);
        assert!((b.velocity(1.0 - 1e-6) - (1.0 - 0.4) / (1.0 - 0.7)).abs() < 1e-3);
    }

    #[test]
    fn tiny_durations_do_not_panic() {
        for d in [0.0, 0.01, 0.034, 0.07] {
            let keys = bake(&spring(300.0, 5.0, 1.0), d, 30.0, 0, true);
            assert_eq!(keys.first().unwrap().value, 0.0);
            assert_eq!(keys.last().unwrap().value, 1.0);
        }
    }

    #[test]
    fn fit_tracks_a_well_damped_spring() {
        let s = spring(170.0, 26.0, 1.0);
        let p = best_fit_bezier(&s);
        let (c, b) = (Curve::from(&s), Bezier::new(p[0], p[1], p[2], p[3]));
        for i in 0..=20 {
            let x = i as f64 / 20.0;
            assert!((c.value(x) - b.value(x)).abs() < 0.03, "at {x}");
        }
    }

    /// Writes reference values that the JavaScript tests compare against.
    #[test]
    fn write_fixture() {
        let specs = [bez(0.34, 1.56, 0.64, 1.0), bez(0.76, 0.0, 0.24, 1.0), bez(1.0, 0.0, 0.0, 1.0), spring(180.0, 9.0, 1.4), spring(100.0, 40.0, 1.0)];
        let cases: Vec<_> = specs.iter().map(|s| {
            let bakes: Vec<_> = [(0.5, 24.0, 0, true), (1.2, 30.0, 0, true), (1.0, 60.0, 0, false), (0.8, 24.0, 2, true)]
                .map(|(d, fps, step, reduce)| serde_json::json!({ "duration": d, "fps": fps, "step": step, "reduce": reduce, "keys": bake(s, d, fps, step, reduce) }))
                .to_vec();
            serde_json::json!({ "spec": s, "solved": solve(s, 65), "lut": Curve::from(s).samples(1025), "bakes": bakes })
        }).collect();
        let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../tests/fixture.json");
        std::fs::write(path, serde_json::to_string(&cases).unwrap()).unwrap();
    }
}

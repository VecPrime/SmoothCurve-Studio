// Curve maths for drawing. Dragging has to redraw every frame, so beziers are
// solved here as well as in Rust (curve_math.rs). Anything that leaves the app
// (exports, panel data, keyframes) is always computed in Rust.

export type Mode = "bezier" | "spring";
export type Direction = "both" | "in" | "out";

export interface Curve {
  mode: Mode;
  x1: number; y1: number; x2: number; y2: number;
  stiffness: number; damping: number; mass: number;
}

export type Handles = Pick<Curve, "x1" | "y1" | "x2" | "y2">;

export const LINEAR: Curve = { mode: "bezier", x1: 0.33, y1: 0.33, x2: 0.67, y2: 0.67, stiffness: 170, damping: 18, mass: 1 };
export const EASE_IN_OUT: Curve = { ...LINEAR, x1: 0.42, y1: 0, x2: 0.58, y2: 1 };

export const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v));
export const round = (v: number, places = 2) => Math.round(v * 10 ** places) / 10 ** places;

const point = (a: number, b: number, s: number) => 3 * (1 - s) ** 2 * s * a + 3 * (1 - s) * s * s * b + s ** 3;
const slope = (a: number, b: number, s: number) => 3 * (1 - s) ** 2 * a + 6 * (1 - s) * s * (b - a) + 3 * s * s * (1 - b);

function parameterAt(x1: number, x2: number, x: number) {
  let s = x;
  for (let i = 0; i < 8; i++) {
    const error = point(x1, x2, s) - x;
    if (Math.abs(error) < 1e-7) return s;
    const d = slope(x1, x2, s);
    if (Math.abs(d) < 1e-6) break;
    s -= error / d;
    if (s < 0 || s > 1) break;
  }
  let low = 0, high = 1;
  for (let i = 0; i < 40; i++) {
    s = (low + high) / 2;
    if (point(x1, x2, s) < x) low = s; else high = s;
  }
  return s;
}

function springAt(omega: number, zeta: number, t: number) {
  if (Math.abs(zeta - 1) < 1e-4) return 1 - Math.exp(-omega * t) * (1 + omega * t);
  if (zeta < 1) {
    const wd = omega * Math.sqrt(1 - zeta * zeta);
    return 1 - Math.exp(-zeta * omega * t) * (Math.cos(wd * t) + ((zeta * omega) / wd) * Math.sin(wd * t));
  }
  const root = omega * Math.sqrt(zeta * zeta - 1);
  const r1 = -zeta * omega + root, r2 = -zeta * omega - root;
  return 1 + (r2 * Math.exp(r1 * t) - r1 * Math.exp(r2 * t)) / (r1 - r2);
}

function springSettle(omega: number, zeta: number) {
  const rate = zeta < 1 ? zeta * omega : omega * (zeta - Math.sqrt(Math.max(0, zeta * zeta - 1)));
  const end = Math.min(10 / rate, 20);
  for (let i = 4000; i >= 0; i--) {
    if (Math.abs(springAt(omega, zeta, (end * i) / 4000) - 1) > 0.002) return Math.max(0.05, Math.min(end, (end * (i + 1)) / 4000));
  }
  return end;
}

export interface Solver {
  value: (x: number) => number;
  velocity: (x: number) => number;
  /** Seconds a spring needs to settle by itself. */
  natural?: number;
}

export function solver(c: Curve): Solver {
  if (c.mode === "spring") {
    const omega = Math.sqrt(c.stiffness / c.mass);
    const zeta = c.damping / (2 * Math.sqrt(c.stiffness * c.mass));
    const settle = springSettle(omega, zeta);
    const rest = 1 - springAt(omega, zeta, settle);
    const value = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : springAt(omega, zeta, x * settle) + rest * x);
    const velocity = (x: number) => {
      const a = Math.max(0, x - 1e-4), b = Math.min(1, x + 1e-4);
      return (value(b) - value(a)) / (b - a);
    };
    return { value, velocity, natural: settle };
  }
  const { x1, y1, x2, y2 } = c;
  return {
    value: (x) => (x <= 0 ? 0 : x >= 1 ? 1 : point(y1, y2, parameterAt(x1, x2, x))),
    velocity: (x) => {
      const s = parameterAt(x1, x2, clamp(x, 0, 1));
      return slope(y1, y2, s) / Math.max(1e-3, slope(x1, x2, s));
    },
  };
}

export const SAMPLES = 193;
export const sample = (f: (x: number) => number, count = SAMPLES) => Array.from({ length: count }, (_, i) => f(i / (count - 1)));

/** Holds a curve's value for `step` frames at a time. */
export function stepped(value: (x: number) => number, step: number, frames: number) {
  if (!step) return value;
  return (x: number) => (x >= 1 ? 1 : value((Math.floor((x * frames) / step + 1e-6) * step) / frames));
}

/** Direction lock: the other side gets a zero-length handle, which means no easing there. */
export function withDirection(c: Curve, direction: Direction): Curve {
  if (c.mode === "spring" || direction === "both") return c;
  return direction === "in" ? { ...c, x1: 0, y1: 0 } : { ...c, x2: 1, y2: 1 };
}

export const transforms = {
  mirror: (c: Handles): Handles => ({ x1: 1 - c.x2, y1: 1 - c.y2, x2: 1 - c.x1, y2: 1 - c.y1 }),
  /** Reflects each handle to the other side of the straight line. */
  flip: (c: Handles): Handles => ({ x1: c.x1, y1: clamp(2 * c.x1 - c.y1, -1, 2), x2: c.x2, y2: clamp(2 * c.x2 - c.y2, -1, 2) }),
  reverse: (c: Handles): Handles => ({ x1: c.x2, y1: c.y2, x2: c.x1, y2: c.y1 }),
  reset: (): Handles => ({ x1: LINEAR.x1, y1: LINEAR.y1, x2: LINEAR.x2, y2: LINEAR.y2 }),
};
export type Transform = keyof typeof transforms;

export const sameCurve = (a: Curve, b: Curve) =>
  a.mode === b.mode &&
  (a.mode === "bezier" ? (["x1", "y1", "x2", "y2"] as const) : (["stiffness", "damping", "mass"] as const)).every((k) => Math.abs(a[k] - b[k]) < 0.005);

const SNAPS = [0.25, 0.33, 0.5, 0.75, 0.85];
const MAGNET = 0.022;
const nearest = (v: number, stops: number[]) => stops.find((s) => Math.abs(v - s) < MAGNET) ?? v;

/** Pulls a handle onto influence stops, and onto the 0% and 100% lines. */
export function snapHandle(which: 1 | 2, x: number, y: number) {
  const influence = nearest(which === 1 ? x : 1 - x, [0, ...SNAPS, 1]);
  return { x: which === 1 ? influence : 1 - influence, y: nearest(y, [0, ...SNAPS, 1]) };
}
export const GRID = SNAPS;

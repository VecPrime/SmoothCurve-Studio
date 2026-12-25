import { animate } from "framer-motion";
import { create } from "zustand";
import { clamp, LINEAR, sameCurve, transforms, withDirection, type Curve, type Direction, type Handles, type Mode, type Transform } from "./curves";
import { native, type Host, type Motion, type PanelStatus, type Preset } from "./native";

export type Target = "position" | "scale" | "rotation" | "opacity" | "effect";
export type PreviewKind = "position" | "scale" | "rotation" | "opacity" | "combined" | "card";
export type Compare = "off" | "linear" | "ease" | "pinned";
export const ALL_TARGETS: Target[] = ["position", "scale", "rotation", "opacity", "effect"];

/** Settings remembered between sessions. */
interface Prefs {
  target: Target | "sync"; syncTargets: Target[]; preview: PreviewKind; direction: Direction;
  step: number; duration: number; fps: number; loop: boolean; sound: boolean; ghosts: boolean; velocity: boolean;
  snap: boolean; link: boolean; reduce: boolean; compare: Compare; pinned: boolean; host: Host;
}

interface Toast { id: number; text: string; bad: boolean }

export interface State extends Prefs {
  /** X, Y and Z. Only the first is used unless `separated` is on. */
  curves: [Curve, Curve, Curve];
  axis: 0 | 1 | 2;
  separated: boolean;
  name: string;
  playing: boolean;
  dragging: boolean;
  compact: boolean;
  baseline: Curve;
  builtIn: Preset[];
  custom: Preset[];
  history: Curve[];
  panels: PanelStatus[];
  toast: Toast | null;
  set: (patch: Partial<State>) => void;
  /** Immediate change, for dragging and sliders. */
  edit: (patch: Partial<Curve>) => void;
  /** Animated change, for transforms, presets and history. */
  morph: (to: Curve, name?: string) => void;
  transform: (kind: Transform) => void;
  setMode: (mode: Mode) => void;
  notify: (text: string, bad?: boolean) => void;
}

const CURVE_NAME = "Custom curve";
let running: ReturnType<typeof animate> | null = null;
let toastId = 0;

const START: Curve = { ...LINEAR, x1: 0.65, y1: 0, x2: 0.35, y2: 1 };

export const useStore = create<State>((set, get) => {
  const put = (curve: Curve, name: string) => {
    const curves = [...get().curves] as State["curves"];
    curves[get().separated ? get().axis : 0] = curve;
    set({ curves, name });
  };
  return {
    curves: [START, START, START], axis: 0, separated: false, name: "Smooth",
    target: "position", syncTargets: ["position", "scale", "rotation", "opacity"], preview: "position", direction: "both",
    step: 0, duration: 0.8, fps: 30, loop: true, sound: false, ghosts: true, velocity: true,
    snap: true, link: false, reduce: true, compare: "off", pinned: false, host: "ppro",
    playing: true, dragging: false, compact: false, baseline: LINEAR,
    builtIn: [], custom: [], history: [], panels: [], toast: null,
    set,
    edit: (patch) => {
      running?.stop();
      put({ ...current(get()), ...patch }, CURVE_NAME);
    },
    morph: (to, name = CURVE_NAME) => {
      running?.stop();
      const from = current(get());
      // The path itself blends when the mode changes, so the numbers can jump.
      if (from.mode !== to.mode) return put(to, name);
      const keys = ["x1", "y1", "x2", "y2", "stiffness", "damping", "mass"] as const;
      if (matchMedia("(prefers-reduced-motion: reduce)").matches) return put(to, name);
      running = animate(0, 1, {
        type: "spring", stiffness: 260, damping: 30,
        onUpdate: (t) => {
          const mid = { ...to };
          for (const k of keys) mid[k] = from[k] + (to[k] - from[k]) * t;
          mid.x1 = clamp(mid.x1, 0, 1);
          mid.x2 = clamp(mid.x2, 0, 1);
          put(mid, name);
        },
        onComplete: () => put(to, name),
      });
    },
    transform: (kind) => {
      const c = current(get());
      const next: Handles = transforms[kind](c);
      get().morph({ ...c, ...next }, kind === "reset" ? "Linear" : CURVE_NAME);
    },
    setMode: (mode) => {
      if (current(get()).mode === mode) return;
      running?.stop();
      put({ ...current(get()), mode }, CURVE_NAME);
    },
    notify: (text, bad = false) => set({ toast: { id: ++toastId, text, bad } }),
  };
});

/** The curve being edited. */
export const current = (s: State) => s.curves[s.separated ? s.axis : 0];
export const canSeparate = (s: State) => s.target === "position" || s.target === "scale";
export const isSeparated = (s: State) => s.separated && canSeparate(s);
export const targetsOf = (s: State): Target[] => (s.target === "sync" ? s.syncTargets : [s.target]);

/** The curves as they'll be applied, with the direction lock included. */
export const activeCurves = (s: State) => (isSeparated(s) ? s.curves : [current(s)]).map((c) => withDirection(c, s.direction));

export const motionOf = (s: State): Motion => ({
  name: s.name, curves: activeCurves(s), targets: targetsOf(s), direction: s.direction,
  step: s.step, duration: s.duration, fps: s.fps, reduce: s.reduce,
});

export const baselineOf = (s: State): Curve =>
  s.compare === "linear" ? LINEAR : s.compare === "ease" ? { ...LINEAR, x1: 0.42, y1: 0, x2: 0.58, y2: 1 } : s.baseline;

const PREF_KEYS: (keyof Prefs)[] = ["target", "syncTargets", "preview", "direction", "step", "duration", "fps", "loop", "sound", "ghosts", "velocity", "snap", "link", "reduce", "compare", "pinned", "host"];
const pick = (s: State) => Object.fromEntries(PREF_KEYS.map((k) => [k, s[k]]));

function debounce(ms: number, run: () => void) {
  let timer: ReturnType<typeof setTimeout>;
  return () => { clearTimeout(timer); timer = setTimeout(run, ms); };
}

/** Loads saved data, then keeps it saved and keeps open panels up to date. */
export async function start() {
  const saved = await native.load();
  const known = Object.fromEntries(Object.entries(saved.prefs ?? {}).filter(([k]) => (PREF_KEYS as string[]).includes(k)));
  useStore.setState({ builtIn: saved.builtIn, custom: saved.custom, history: saved.history, ...known });
  if (useStore.getState().pinned) native.pin(true);

  const savePrefs = debounce(500, () => native.savePrefs(pick(useStore.getState())));
  const publish = debounce(120, () => void native.publish(motionOf(useStore.getState()), null).catch(() => {}));
  const remember = debounce(1200, () => {
    const s = useStore.getState();
    if (s.dragging) return remember();
    const c = current(s);
    if (sameCurve(c, LINEAR) || s.history.some((h) => sameCurve(h, c))) return;
    const history = [c, ...s.history].slice(0, 8);
    useStore.setState({ history });
    native.saveHistory(history);
  });

  publish();
  useStore.subscribe((s, before) => {
    if (PREF_KEYS.some((k) => s[k] !== before[k])) savePrefs();
    if (s.curves !== before.curves) remember();
    if (s.curves !== before.curves || s.separated !== before.separated || s.axis !== before.axis || s.name !== before.name || PREF_KEYS.some((k) => s[k] !== before[k])) publish();
  });

  const poll = async () => {
    const panels = await native.panels().catch(() => []);
    if (JSON.stringify(panels) !== JSON.stringify(useStore.getState().panels)) useStore.setState({ panels });
    setTimeout(poll, 700);
  };
  void poll();
}

/** Sends the curve to a panel and waits for its answer. */
export async function applyTo(host: Host) {
  const { notify } = useStore.getState();
  try {
    const id = await native.publish(motionOf(useStore.getState()), host);
    for (let i = 0; i < 60; i++) {
      await new Promise((r) => setTimeout(r, 120));
      const panel = (await native.panels()).find((p) => p.host === host);
      if (panel && panel.applyId === id) return notify(panel.message, !panel.ok);
    }
    notify(`${host === "ppro" ? "Premiere" : "After Effects"} didn't answer. Make sure the SmoothCurve panel is open there.`, true);
  } catch (e) {
    notify(String(e), true);
  }
}

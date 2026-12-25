import { Channel, invoke, isTauri } from "@tauri-apps/api/core";
import builtIn from "../../shared/presets.json";
import { LINEAR, type Curve, type Direction } from "./curves";

export type Host = "ppro" | "ae";
export type Format = "css" | "css-linear" | "after-effects" | "premiere" | "swiftui" | "framer" | "json";

export interface Preset { id: string; name: string; category: string; tags: string[]; curve: Curve }
export interface Motion {
  name: string; curves: Curve[]; targets: string[]; direction: Direction;
  step: number; duration: number; fps: number; reduce: boolean;
}
export interface PanelStatus { host: Host; seen: number; applyId: number; ok: boolean; message: string }
export interface Saved { builtIn: Preset[]; custom: Preset[]; history: Curve[]; prefs: Record<string, unknown> | null }

/** False when the interface is open in a normal browser during development. */
export const desktop = isTauri();

const call = <T>(command: string, args?: Record<string, unknown>): Promise<T> =>
  desktop ? invoke<T>(command, args) : Promise.reject("This only works in the desktop app.");

const quiet = (promise: Promise<unknown>) => void promise.catch((e) => desktop && console.error(e));

export const native = {
  load: (): Promise<Saved> =>
    desktop
      ? invoke("load_saved")
      : Promise.resolve({ builtIn: builtIn.map((p) => ({ ...p, curve: { ...LINEAR, ...p.curve } as Curve })), custom: [], history: [], prefs: null }),
  solve: (spec: Curve, count: number) => call<{ samples: number[]; velocity: number[]; naturalDuration: number | null }>("solve_curve", { spec, count }),
  exportCode: (motion: Motion, format: Format) => call<string>("export_code", { motion, format }),
  copyCode: (motion: Motion, format: Format) => call<void>("copy_code", { motion, format }),
  savePresets: (presets: Preset[]) => call<void>("save_presets", { presets }),
  saveHistory: (history: Curve[]) => quiet(call("save_history", { history })),
  savePrefs: (prefs: object) => quiet(call("save_prefs", { prefs })),
  exportPack: (presets: Preset[]) => call<boolean>("export_pack", { presets }),
  importPack: () => call<Preset[] | null>("import_pack"),
  savePanelFile: (host: Host) => call<boolean>("save_panel_file", { host }),
  installPanel: (host: Host) => call<string>("install_panel", { host }),
  publish: (motion: Motion, apply: Host | null) => call<number>("publish_curve", { motion, apply }),
  panels: (): Promise<PanelStatus[]> => (desktop ? invoke("panel_status") : Promise.resolve([])),
  checkUpdate: () => call<{ version: string; notes: string } | null>("check_update"),
  installUpdate: (onProgress: (done: number) => void) => {
    const progress = new Channel<number>();
    progress.onmessage = onProgress;
    return call<void>("install_update", { progress });
  },
  pin: (pinned: boolean) => quiet(call("set_pinned", { pinned })),
  compact: (compact: boolean) => quiet(call("set_compact", { compact })),
  minimize: () => quiet(call("minimize")),
  close: () => quiet(call("close")),
};

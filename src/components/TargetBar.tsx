import { motion } from "framer-motion";
import { ALL_TARGETS, canSeparate, useStore, type PreviewKind, type State, type Target } from "../lib/store";
import { Tabs } from "./ui";

const NAMES: Record<Target, string> = { position: "Position", scale: "Scale", rotation: "Rotation", opacity: "Opacity", effect: "Effect" };
const PREVIEW: Record<State["target"], PreviewKind | null> = { position: "position", scale: "scale", rotation: "rotation", opacity: "opacity", effect: null, sync: "combined" };

/** Which property the curve is for, and whether each axis gets its own curve. */
export function TargetBar() {
  const s = useStore();
  const axes = s.target === "scale" ? ["Width", "Height", "Depth"] : ["X", "Y", "Z"];

  const chooseTarget = (target: State["target"]) => s.set({ target, preview: PREVIEW[target] ?? s.preview });
  const separate = (on: boolean) => {
    if (on === s.separated) return;
    // Every axis starts from the curve on screen, so nothing jumps.
    const from = s.curves[s.separated ? s.axis : 0];
    s.set({ separated: on, axis: 0, curves: [from, from, from] });
  };

  return (
    <div className="flex min-h-9 flex-wrap items-center gap-x-4 gap-y-2">
      <Tabs label="Property" value={s.target} onChange={chooseTarget}
        options={[...ALL_TARGETS.map((t) => ({ value: t as State["target"], label: NAMES[t], title: t === "effect" ? "Blur, exposure, glow and other effect sliders" : undefined })), { value: "sync", label: "Several" }]} />
      {s.target === "sync" && (
        <motion.div initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} className="flex gap-1.5">
          {ALL_TARGETS.map((t) => {
            const on = s.syncTargets.includes(t);
            return (
              <button key={t} aria-pressed={on} className={`rounded-full px-2.5 py-1 text-xs transition-colors ${on ? "bg-accent/25 text-ink ring-1 ring-accent/60" : "bg-lift text-dim ring-1 ring-line"}`}
                onClick={() => {
                  const next = on ? s.syncTargets.filter((x) => x !== t) : [...s.syncTargets, t];
                  if (next.length) s.set({ syncTargets: next });
                }}>{NAMES[t]}</button>
            );
          })}
        </motion.div>
      )}
      {canSeparate(s) && (
        <motion.div key={s.target} initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} className="flex items-center gap-2">
          <Tabs label="Axes" small value={s.separated ? 1 : 0} onChange={(v) => separate(v === 1)}
            options={s.target === "scale" ? [{ value: 0, label: "Uniform" }, { value: 1, label: "Width and height" }] : [{ value: 0, label: "One curve" }, { value: 1, label: "Separate axes" }]} />
          {s.separated && <Tabs label="Axis to edit" small value={s.axis} onChange={(axis) => s.set({ axis: axis as 0 | 1 | 2 })} options={axes.map((label, value) => ({ value, label }))} />}
        </motion.div>
      )}
    </div>
  );
}

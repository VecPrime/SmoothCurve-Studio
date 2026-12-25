import { AnimatePresence, motion } from "framer-motion";
import { useMemo, useState } from "react";
import { clamp, round, solver, type Transform } from "../lib/curves";
import { current, useStore } from "../lib/store";
import { Slider, Tabs, Toggle } from "./ui";

const TRANSFORMS: { kind: Transform; label: string; title: string }[] = [
  { kind: "mirror", label: "Mirror", title: "Swap ease in and ease out" },
  { kind: "flip", label: "Flip", title: "Flip the curve to the other side of the straight line" },
  { kind: "reverse", label: "Swap handles", title: "Exchange the two handles" },
  { kind: "reset", label: "Reset", title: "Back to linear" },
];

const percent = (v: number) => `${Math.round(v * 100)}%`;

function NumberField({ label, value, min, max, disabled, onChange }: { label: string; value: number; min: number; max: number; disabled?: boolean; onChange: (v: number) => void }) {
  // A draft only counts for the value it was typed over, so outside changes win.
  const [draft, setDraft] = useState<{ over: number; text: string } | null>(null);
  const text = draft?.over === value ? draft.text : null;
  const setText = (next: string | null) => setDraft(next === null ? null : { over: value, text: next });
  const commit = () => {
    const next = Number(text?.replace(",", "."));
    if (text?.trim() && Number.isFinite(next)) onChange(clamp(next, min, max));
    setText(null);
  };
  return (
    <label className="flex min-w-0 flex-1 items-center gap-1.5">
      <span className="text-xs text-dim">{label}</span>
      <input type="text" inputMode="decimal" className="field w-full disabled:opacity-40" disabled={disabled} value={text ?? String(round(value))}
        onChange={(e) => setText(e.target.value)} onFocus={(e) => e.target.select()} onBlur={commit} onKeyDown={(e) => e.key === "Enter" && commit()} />
    </label>
  );
}

export function CurveControls() {
  const s = useStore();
  const c = current(s);
  const natural = useMemo(() => (c.mode === "spring" ? solver(c).natural! : 0), [c]);
  const noOut = s.direction === "in", noIn = s.direction === "out";

  return (
    <div className="flex flex-col gap-3 border-t border-line p-3.5">
      <AnimatePresence mode="popLayout" initial={false}>
        {c.mode === "bezier" ? (
          <motion.div key="bezier" initial={{ opacity: 0, x: -16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -16 }} className="flex flex-col gap-3">
            <div className="grid grid-cols-2 gap-x-4 gap-y-1.5">
              <span className="flex justify-between text-xs"><span className="text-dim">Outgoing influence</span>{percent(noOut ? 0 : c.x1)}</span>
              <span className="flex justify-between text-xs"><span className="text-dim">Incoming influence</span>{percent(noIn ? 0 : 1 - c.x2)}</span>
              <span className="flex gap-2">
                <NumberField label="x1" value={c.x1} min={0} max={1} disabled={noOut} onChange={(x1) => s.edit({ x1 })} />
                <NumberField label="y1" value={c.y1} min={-1} max={2} disabled={noOut} onChange={(y1) => s.edit({ y1 })} />
              </span>
              <span className="flex gap-2">
                <NumberField label="x2" value={c.x2} min={0} max={1} disabled={noIn} onChange={(x2) => s.edit({ x2 })} />
                <NumberField label="y2" value={c.y2} min={-1} max={2} disabled={noIn} onChange={(y2) => s.edit({ y2 })} />
              </span>
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {TRANSFORMS.map((t) => <motion.button key={t.kind} whileTap={{ scale: 0.95 }} className="btn !px-1 text-xs" title={t.title} onClick={() => s.transform(t.kind)}>{t.label}</motion.button>)}
            </div>
            <div className="flex gap-4">
              <Slider label="Anticipation" min={0} max={0.8} step={0.01} value={clamp(-c.y1, 0, 0.8)} format={percent} onChange={(v) => s.edit({ y1: v ? -v : 0, x1: v && c.x1 < 0.2 ? 0.35 : c.x1 })} />
              <Slider label="Overshoot" min={0} max={1} step={0.01} value={clamp(c.y2 - 1, 0, 1)} format={percent} onChange={(v) => s.edit({ y2: 1 + v, x2: v && c.x2 > 0.8 ? 0.6 : c.x2 })} />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
              <Tabs label="Sides to ease" small value={s.direction} onChange={(direction) => s.set({ direction })}
                options={[{ value: "both", label: "Both sides" }, { value: "out", label: "Outgoing" }, { value: "in", label: "Incoming" }]} />
              <Toggle label="Snap" on={s.snap} title="Pull handles onto 25, 33, 50, 75 and 85%. Hold Alt to ignore." onChange={(snap) => s.set({ snap })} />
              <Toggle label="Link handles" on={s.link} title="Move both handles together. Hold Alt to move one." onChange={(link) => s.set({ link })} />
            </div>
          </motion.div>
        ) : (
          <motion.div key="spring" initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 16 }} className="flex flex-col gap-2.5">
            <Slider label="Stiffness" min={10} max={600} step={1} value={c.stiffness} format={(v) => String(Math.round(v))} onChange={(stiffness) => s.edit({ stiffness })} />
            <Slider label="Damping" min={2} max={60} step={0.5} value={c.damping} format={(v) => String(round(v, 1))} onChange={(damping) => s.edit({ damping })} />
            <Slider label="Mass" min={0.1} max={5} step={0.1} value={c.mass} format={(v) => String(round(v, 1))} onChange={(mass) => s.edit({ mass })} />
            <div className="flex items-center justify-between gap-3 text-xs text-dim">
              <span>Settles by itself in {natural.toFixed(2)} s</span>
              <button className="btn text-xs text-ink" onClick={() => s.set({ duration: clamp(round(natural, 1), 0.2, 3) })}>Use as duration</button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-line pt-3">
        <div className="flex items-center gap-2"><span className="text-xs text-dim">Motion</span>
          <Tabs label="Stepped motion" small value={s.step} onChange={(step) => s.set({ step })}
            options={[{ value: 0, label: "Smooth" }, { value: 2, label: "On 2s", title: "Hold every value for 2 frames" }, { value: 3, label: "On 3s", title: "Hold every value for 3 frames" }, { value: 4, label: "On 4s", title: "Hold every value for 4 frames" }]} />
        </div>
        <Toggle label="Speed graph" on={s.velocity} title="Shows how fast the motion is at each moment" onChange={(velocity) => s.set({ velocity })} />
      </div>
    </div>
  );
}

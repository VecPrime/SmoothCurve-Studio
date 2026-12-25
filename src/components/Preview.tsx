import { useEffect, useMemo, useRef } from "react";
import { onFrame, togglePlay } from "../lib/clock";
import { solver, stepped } from "../lib/curves";
import { drawScene, type Eased } from "../lib/scene";
import { updateSound } from "../lib/sound";
import { activeCurves, baselineOf, current, isSeparated, useStore, type Compare, type PreviewKind } from "../lib/store";
import { Icon, Slider, Tabs, Toggle } from "./ui";

const KINDS: { value: PreviewKind; label: string }[] = [
  { value: "position", label: "Move" }, { value: "scale", label: "Scale" }, { value: "rotation", label: "Spin" },
  { value: "opacity", label: "Fade" }, { value: "combined", label: "All" }, { value: "card", label: "Title" },
];
const COMPARE_NAME: Record<Compare, string> = { off: "", linear: "Linear", ease: "Ease in-out", pinned: "Pinned curve" };

export function Preview() {
  const s = useStore();
  const canvas = useRef<HTMLCanvasElement>(null);
  const frames = Math.max(1, Math.round(s.duration * s.fps));

  const curves = activeCurves(s);
  const signature = JSON.stringify(curves);
  const solvers = useMemo(() => curves.map(solver), [signature]);
  const base = useMemo(() => solver(baselineOf(s)), [s.compare, s.baseline]);

  const draw = useRef<(p: number, moving: boolean) => void>(() => {});
  draw.current = (progress, moving) => {
    const el = canvas.current;
    if (!el) return;
    const w = el.clientWidth, h = el.clientHeight, ratio = devicePixelRatio;
    if (el.width !== Math.round(w * ratio) || el.height !== Math.round(h * ratio)) { el.width = Math.round(w * ratio); el.height = Math.round(h * ratio); }
    const g = el.getContext("2d")!;
    g.setTransform(ratio, 0, 0, ratio, 0, 0);
    g.clearRect(0, 0, w, h);
    const values = solvers.map((v) => stepped(v.value, s.step, frames));
    const eased: Eased = (p) => {
      const x = values[0](p);
      return values.length > 1 ? [x, values[1](p), values[2](p)] : [x, x, x];
    };
    const common = { kind: s.preview, progress, frames, ghosts: s.ghosts };
    const comparing = s.compare !== "off";
    const lane = comparing ? h / 2 : h;
    drawScene(g, 0, 0, w, lane, { ...common, eased, separated: isSeparated(s), color: "#007aff" });
    if (comparing) {
      const other: Eased = (p) => { const v = base.value(p); return [v, v, v]; };
      drawScene(g, 0, lane, w, lane, { ...common, eased: other, separated: isSeparated(s), color: "#b9c1ce" });
      g.fillStyle = "rgba(255,255,255,0.1)";
      g.fillRect(16, lane, w - 32, 1);
    }
    updateSound(s.sound, moving, solvers[0].velocity(progress));
  };
  useEffect(() => onFrame((p, moving) => draw.current(p, moving)), []);

  return (
    <>
      {!s.compact && <div className="px-3.5 pt-3.5"><Tabs label="Preview object" fill small value={s.preview} onChange={(preview) => s.set({ preview })} options={KINDS} /></div>}
      <div className="relative min-h-0 flex-1">
        <canvas ref={canvas} className="absolute inset-0 size-full" role="img" aria-label={`Preview of the curve on ${s.preview}`} />
        {s.compare !== "off" && (
          <>
            <span className="pointer-events-none absolute top-2.5 left-3.5 text-xs text-accent-soft">Your curve</span>
            <span className="pointer-events-none absolute top-[calc(50%+8px)] left-3.5 text-xs text-dim">{COMPARE_NAME[s.compare]}</span>
          </>
        )}
      </div>
      <div className={`flex flex-col gap-3 border-t border-line ${s.compact ? "px-3 py-2" : "p-3.5"}`}>
        <div className="flex items-center gap-2.5">
          <button className="grid size-9 shrink-0 place-items-center rounded-full bg-white/12 hover:bg-white/20" aria-label={s.playing ? "Pause" : "Play"} onClick={togglePlay}><Icon name={s.playing ? "pause" : "play"} /></button>
          <Slider label="Duration" min={0.2} max={3} step={0.05} value={s.duration} format={(v) => `${v.toFixed(2)} s, ${Math.round(v * s.fps)} frames`} onChange={(duration) => s.set({ duration })} />
          <button className="icon-btn" aria-label="Loop" title="Loop" aria-pressed={s.loop} onClick={() => s.set({ loop: !s.loop })}><Icon name="loop" /></button>
          <button className="icon-btn" aria-label="Sound" title="Sound that follows the speed" aria-pressed={s.sound} onClick={() => s.set({ sound: !s.sound })}><Icon name={s.sound ? "sound" : "mute"} /></button>
        </div>
        {!s.compact && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
              <div className="flex items-center gap-2"><span className="text-xs text-dim">Frame rate</span>
                <Tabs label="Frame rate" small value={s.fps} onChange={(fps) => s.set({ fps })} options={[24, 25, 30, 60].map((v) => ({ value: v, label: String(v) }))} /></div>
              <Toggle label="Ghost frames" on={s.ghosts} title="One ghost per frame: close together is slow, far apart is fast" onChange={(ghosts) => s.set({ ghosts })} />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
              <div className="flex items-center gap-2"><span className="text-xs text-dim">Compare</span>
                <Tabs label="Compare with" small value={s.compare} onChange={(compare) => s.set({ compare })}
                  options={[{ value: "off", label: "Off" }, { value: "linear", label: "Linear" }, { value: "ease", label: "Ease" }, { value: "pinned", label: "Pinned" }]} /></div>
              <button className="btn text-xs" title="Keep this curve to compare against" onClick={() => s.set({ baseline: activeCurves(s)[isSeparated(s) ? s.axis : 0] ?? current(s), compare: "pinned" })}>Pin this curve</button>
            </div>
          </>
        )}
      </div>
    </>
  );
}

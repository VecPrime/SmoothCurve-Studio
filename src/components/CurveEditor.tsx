import { animate, motion } from "framer-motion";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { onFrame } from "../lib/clock";
import { clamp, GRID, round, sample, snapHandle, solver, stepped, withDirection, type Curve } from "../lib/curves";
import { native } from "../lib/native";
import { baselineOf, current, useStore } from "../lib/store";

const PAD = { x: 34, y: 22 };
const pathOf = (points: [number, number][]) => points.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(2)} ${y.toFixed(2)}`).join("");

/** Springs are solved in Rust. The local solver only fills in until the first answer arrives. */
function useSamples(curve: Curve) {
  const [rust, setRust] = useState<{ key: string; samples: number[]; velocity: number[] } | null>(null);
  const key = `${curve.stiffness}/${curve.damping}/${curve.mass}`;
  const spring = curve.mode === "spring";
  useEffect(() => {
    if (!spring) return;
    let live = true;
    native.solve(curve, 193).then((r) => live && setRust({ key, ...r }), () => {});
    return () => { live = false; };
  }, [spring, key]);
  const local = useMemo(() => {
    const s = solver(curve);
    return { samples: sample(s.value), velocity: sample(s.velocity) };
  }, [curve]);
  return spring && rust?.key === key ? rust : local;
}

export function CurveEditor() {
  const s = useStore();
  const raw = current(s);
  const curve = useMemo(() => withDirection(raw, s.direction), [raw, s.direction]);
  const { samples, velocity } = useSamples(curve);
  const box = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const dot = useRef<SVGCircleElement>(null);
  const line = useRef<SVGPathElement>(null);
  const [size, setSize] = useState({ w: 400, h: 340 });
  const [range, setRange] = useState<[number, number]>([-0.25, 1.25]);
  const [active, setActive] = useState<1 | 2 | null>(null);
  const [snapped, setSnapped] = useState(0);
  const bezier = curve.mode === "bezier";

  useLayoutEffect(() => {
    const watch = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    watch.observe(box.current!);
    return () => watch.disconnect();
  }, []);

  // Keep overshoot in view. The scale waits while dragging so the handle stays under the pointer.
  const extent = [...samples, ...(bezier ? [curve.y1, curve.y2] : [])];
  const low = Math.min(-0.2, Math.min(...extent) - 0.1), high = Math.max(1.2, Math.max(...extent) + 0.1);
  const goal = useRef({ low, high, wait: false, frame: 0 });
  Object.assign(goal.current, { low, high, wait: s.dragging });
  useEffect(() => {
    // Eases towards the goal from its own frame loop. Restarting an animation
    // on every change would fight the preset and transform animations.
    const g = goal.current;
    if (g.frame) return;
    const step = () => {
      if (!g.wait) setRange((r) => {
        const next: [number, number] = [r[0] + (g.low - r[0]) * 0.22, r[1] + (g.high - r[1]) * 0.22];
        return Math.abs(g.low - r[0]) + Math.abs(g.high - r[1]) < 0.002 ? r : next;
      });
      const settled = g.wait || Math.abs(g.low - rangeNow.current[0]) + Math.abs(g.high - rangeNow.current[1]) < 0.002;
      g.frame = settled ? 0 : requestAnimationFrame(step);
    };
    g.frame = requestAnimationFrame(step);
  }, [low, high, s.dragging]);
  const rangeNow = useRef(range);
  rangeNow.current = range;

  const plotW = Math.max(1, size.w - PAD.x * 2), plotH = Math.max(1, size.h - PAD.y * 2);
  const X = (v: number) => PAD.x + v * plotW;
  const Y = (v: number) => PAD.y + ((range[1] - v) / (range[1] - range[0])) * plotH;

  // Switching between Bezier and Spring blends the old line into the new one.
  const shown = useRef(samples);
  const blend = useRef<{ from: number[]; t: number } | null>(null);
  const [, redraw] = useState(0);
  const lastMode = useRef(curve.mode);
  useLayoutEffect(() => {
    if (lastMode.current === curve.mode) return;
    lastMode.current = curve.mode;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const state = { from: shown.current, t: 0 };
    blend.current = state;
    redraw((n) => n + 1);
    const run = animate(0, 1, { duration: 0.42, ease: [0.3, 0, 0.1, 1], onUpdate: (t) => { state.t = t; redraw((n) => n + 1); }, onComplete: () => { blend.current = null; redraw((n) => n + 1); } });
    return () => { run.stop(); blend.current = null; };
  }, [curve.mode]);
  const mix = blend.current;
  const line01 = mix ? samples.map((v, i) => mix.from[i] + (v - mix.from[i]) * mix.t) : samples;
  useEffect(() => { shown.current = line01; });

  const last = samples.length - 1;
  const curvePath = pathOf(line01.map((v, i) => [X(i / last), Y(v)]));
  const peak = Math.max(...velocity.map(Math.abs));
  const floor = PAD.y + plotH;
  const speedPath = `M${X(0)} ${floor}` + velocity.map((v, i) => `L${X(i / last).toFixed(1)} ${(floor - (Math.abs(v) / Math.max(1.2, peak)) * plotH * 0.62).toFixed(1)}`).join("") + `L${X(1)} ${floor}Z`;
  const compared = s.compare !== "off";
  const basePath = useMemo(() => (compared ? sample(solver(baselineOf(s)).value) : []), [compared, s.compare, s.baseline]);
  const frames = Math.max(1, Math.round(s.duration * s.fps));
  const held = useMemo(() => {
    if (!s.step) return "";
    const value = stepped(solver(curve).value, s.step, frames), points: [number, number][] = [];
    for (let f = 0; f < frames; f += s.step) {
      const v = value(f / frames);
      points.push([X(f / frames), Y(v)], [X(Math.min(1, (f + s.step) / frames)), Y(v)]);
    }
    points.push([X(1), Y(1)]);
    return pathOf(points);
  }, [s.step, frames, curve, size, range]);

  // The dot follows the preview clock directly, without re-rendering React.
  const place = useRef<(p: number) => void>(() => {});
  place.current = (p) => {
    const at = s.step ? (p >= 1 ? 1 : (Math.floor((p * frames) / s.step + 1e-6) * s.step) / frames) : p;
    const i = at * last, a = Math.floor(i), v = line01[a] + ((line01[a + 1] ?? line01[a]) - line01[a]) * (i - a);
    dot.current?.setAttribute("cx", String(X(p)));
    dot.current?.setAttribute("cy", String(Y(v)));
  };
  useEffect(() => onFrame((p) => place.current(p)), []);

  const locked = (which: 1 | 2) => s.direction !== "both" && (which === 1) === (s.direction === "in");

  const move = (which: 1 | 2, x: number, y: number, keys: { shift: boolean; alt: boolean }) => {
    x = clamp(x, 0, 1);
    y = clamp(y, -1, 2);
    if (s.snap && !keys.alt) {
      const to = snapHandle(which, x, y);
      if (to.x !== x || to.y !== y) setSnapped(Math.round(to.x * 100) * 1000 + Math.round(to.y * 100)); else setSnapped(0);
      ({ x, y } = to);
    } else setSnapped(0);
    if (keys.shift) y = which === 1 ? 0 : 1;
    x = round(x, 3);
    y = round(y, 3);
    const patch: Partial<Curve> = which === 1 ? { x1: x, y1: y } : { x2: x, y2: y };
    // Linked handles mirror each other. Alt breaks the link for this drag.
    if (s.link && !keys.alt) Object.assign(patch, which === 1 ? { x2: round(1 - x, 3), y2: round(1 - y, 3) } : { x1: round(1 - x, 3), y1: round(1 - y, 3) });
    s.edit(patch);
  };

  const grab = (which: 1 | 2) => (e: PointerEvent<SVGGElement>) => {
    if (locked(which)) return;
    e.preventDefault();
    e.currentTarget.focus();
    e.currentTarget.setPointerCapture(e.pointerId);
    setActive(which);
    s.set({ dragging: true });
  };
  const drag = (which: 1 | 2) => (e: PointerEvent<SVGGElement>) => {
    if (active !== which) return;
    const r = svg.current!.getBoundingClientRect();
    move(which, (e.clientX - r.left - PAD.x) / plotW, range[1] - ((e.clientY - r.top - PAD.y) / plotH) * (range[1] - range[0]), { shift: e.shiftKey, alt: e.altKey });
  };
  const drop = () => { setActive(null); setSnapped(0); s.set({ dragging: false }); };
  const nudge = (which: 1 | 2) => (e: KeyboardEvent) => {
    const by = e.shiftKey ? 0.1 : 0.01;
    const d = { ArrowLeft: [-by, 0], ArrowRight: [by, 0], ArrowUp: [0, by], ArrowDown: [0, -by] }[e.key];
    if (!d || locked(which)) return;
    e.preventDefault();
    const [x, y] = which === 1 ? [raw.x1, raw.y1] : [raw.x2, raw.y2];
    move(which, x + d[0], y + d[1], { shift: false, alt: true });
  };

  return (
    <div ref={box} className="relative min-h-0 flex-1">
      <svg ref={svg} width={size.w} height={size.h} className="absolute inset-0 touch-none overflow-visible" aria-label="Curve editor">
        <defs>
          <linearGradient id="speed" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#8fc4ff" stopOpacity="0.3" /><stop offset="1" stopColor="#8fc4ff" stopOpacity="0.04" /></linearGradient>
        </defs>
        {[0, ...GRID, 1].map((g) => <line key={`v${g}`} x1={X(g)} x2={X(g)} y1={PAD.y} y2={floor} stroke="#fff" strokeOpacity={g === 0 || g === 1 ? 0.13 : 0.05} />)}
        {[0, 0.5, 1].map((g) => <line key={`h${g}`} x1={X(0)} x2={X(1)} y1={Y(g)} y2={Y(g)} stroke="#fff" strokeOpacity={g === 0.5 ? 0.05 : 0.17} />)}
        {[0, 1].map((g) => <text key={g} x={X(0) - 7} y={Y(g) + 4} textAnchor="end" fontSize="11" fill="var(--color-dim)">{g * 100}%</text>)}

        {s.velocity && <path d={speedPath} fill="url(#speed)" stroke="#8fc4ff" strokeOpacity="0.35" />}
        {compared && <path d={pathOf(basePath.map((v, i) => [X(i / (basePath.length - 1)), Y(v)]))} fill="none" stroke="#fff" strokeOpacity="0.45" strokeWidth="1.5" strokeDasharray="5 5" />}
        <path ref={line} d={curvePath} fill="none" stroke="var(--color-accent)" strokeWidth="3.5" strokeLinecap="round" strokeOpacity={s.step ? 0.4 : 1} />
        {s.step > 0 && <path d={held} fill="none" stroke="var(--color-accent-soft)" strokeWidth="2.5" strokeLinejoin="round" />}
        <circle ref={dot} r="5" fill="#fff" stroke="var(--color-accent)" strokeWidth="2.5" />

        {bezier && ([1, 2] as const).map((which) => {
          const hx = X(which === 1 ? curve.x1 : curve.x2), hy = Y(which === 1 ? curve.y1 : curve.y2);
          const ax = X(which - 1), ay = Y(which - 1), off = locked(which);
          const [vx, vy] = which === 1 ? [raw.x1, raw.y1] : [raw.x2, raw.y2];
          if (off) return <circle key={which} cx={ax} cy={ay} r="5" fill="#4a5160" />;
          return (
            <motion.g key={which} initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
              <line x1={ax} y1={ay} x2={hx} y2={hy} stroke="#fff" strokeOpacity="0.55" strokeWidth="1.5" />
              <circle cx={ax} cy={ay} r="4" fill="#fff" />
              <motion.g role="slider" tabIndex={0} aria-label={which === 1 ? "Outgoing handle" : "Incoming handle"} aria-valuemin={0} aria-valuemax={100}
                aria-valuenow={Math.round((which === 1 ? vx : 1 - vx) * 100)} aria-valuetext={`${Math.round((which === 1 ? vx : 1 - vx) * 100)}% influence, value ${Math.round(vy * 100)}%`}
                onPointerDown={grab(which)} onPointerMove={drag(which)} onPointerUp={drop} onLostPointerCapture={drop} onKeyDown={nudge(which)}
                initial="rest" whileHover="hover" animate={active === which ? "held" : "rest"} className="outline-none [&:focus-visible>.ring]:opacity-100" style={{ cursor: active === which ? "grabbing" : "grab" }}>
                <circle cx={hx} cy={hy} r="22" fill="transparent" />
                <circle className="ring opacity-0" cx={hx} cy={hy} r="15" fill="none" stroke="var(--color-accent-soft)" strokeWidth="2" />
                <motion.circle cx={hx} cy={hy} fill="var(--color-accent)" variants={{ rest: { r: 8, opacity: 0 }, hover: { r: 15, opacity: 0.3 }, held: { r: [17, 22, 17], opacity: [0.4, 0.22, 0.4], transition: { repeat: Infinity, duration: 1.3 } } }} />
                <motion.circle cx={hx} cy={hy} fill="#fff" stroke="var(--color-accent)" strokeWidth="3" variants={{ rest: { r: 7 }, hover: { r: 8.5 }, held: { r: 9.5 } }} />
                {active === which && snapped > 0 && <motion.circle key={snapped} cx={hx} cy={hy} fill="none" stroke="var(--color-accent-soft)" strokeWidth="2" initial={{ r: 10, opacity: 0.9 }} animate={{ r: 24, opacity: 0 }} transition={{ duration: 0.35, ease: "easeOut" }} />}
              </motion.g>
            </motion.g>
          );
        })}
      </svg>
      {s.velocity && <span className="pointer-events-none absolute top-2.5 right-3.5 text-xs text-dim">Peak speed {peak >= 99 ? "99+" : round(peak, 1)}×</span>}
    </div>
  );
}

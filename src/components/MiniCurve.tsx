import { motion, useMotionValue, useTransform, animate } from "framer-motion";
import { useEffect, useMemo } from "react";
import { sample, solver, type Curve } from "../lib/curves";

/** Small curve picture. While `active`, a dot rides it and a square moves under it. */
export function MiniCurve({ curve, w, h, active = false, track = false }: { curve: Curve; w: number; h: number; active?: boolean; track?: boolean }) {
  const pad = 5;
  const { d, value, y } = useMemo(() => {
    const s = solver(curve), points = sample(s.value, 49);
    const low = Math.min(0, ...points), high = Math.max(1, ...points);
    const y = (v: number) => pad + ((high - v) / (high - low)) * (h - pad * 2);
    return { value: s.value, y, d: points.map((v, i) => `${i ? "L" : "M"}${(pad + (i / 48) * (w - pad * 2)).toFixed(1)} ${y(v).toFixed(1)}`).join("") };
  }, [curve, w, h]);
  const t = useMotionValue(0);
  const cx = useTransform(t, (p) => pad + p * (w - pad * 2));
  const cy = useTransform(t, (p) => y(value(p)));
  const x = useTransform(t, (p) => 4 + Math.min(1.15, Math.max(-0.05, value(p))) * (w * 0.72));
  useEffect(() => {
    if (!active) return t.set(0);
    const run = animate(t, 1, { duration: 0.85, ease: "linear", repeat: Infinity, repeatDelay: 0.35 });
    return () => run.stop();
  }, [active, curve]);
  return (
    <svg width={w} height={track ? h + 12 : h} aria-hidden className="shrink-0 overflow-visible">
      <path d={d} fill="none" stroke={active ? "var(--color-accent-soft)" : "#c9d2e0"} strokeWidth="2" strokeLinecap="round" />
      {active && <motion.circle cx={cx} cy={cy} r="3.5" fill="#fff" />}
      {track && active && <motion.rect x={x} y={h + 3} width="8" height="8" rx="2.5" fill="var(--color-accent)" />}
    </svg>
  );
}

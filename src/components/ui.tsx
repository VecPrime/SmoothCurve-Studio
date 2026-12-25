import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useId, useRef, type CSSProperties, type ReactNode } from "react";

/** Pill tabs with a highlight that slides to the chosen one. */
export function Tabs<T extends string | number>({ label, value, options, onChange, small, fill }: {
  label: string; value: T; options: { value: T; label: string; title?: string }[]; onChange: (v: T) => void; small?: boolean; fill?: boolean;
}) {
  const id = useId();
  return (
    <div role="radiogroup" aria-label={label} className={`flex rounded-[10px] bg-well p-[3px] ${fill ? "w-full" : ""}`}
      onKeyDown={(e) => {
        const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
        if (!step) return;
        e.preventDefault();
        const next = (options.findIndex((o) => o.value === value) + step + options.length) % options.length;
        onChange(options[next].value);
        (e.currentTarget.children[next] as HTMLElement).focus();
      }}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button key={o.value} type="button" role="radio" aria-checked={on} tabIndex={on ? 0 : -1} title={o.title} onClick={() => onChange(o.value)}
            className={`relative rounded-[7px] whitespace-nowrap transition-colors ${fill ? "flex-1" : ""} ${small ? "px-2 py-[3px] text-xs" : "px-3 py-[5px]"} ${on ? "text-white" : "text-dim hover:text-ink"}`}>
            {on && <motion.span layoutId={id} className="absolute inset-0 rounded-[7px] bg-white/16 shadow-[inset_0_1px_0_rgb(255_255_255/.14),0_1px_3px_rgb(0_0_0/.35)]" />}
            <span className="relative">{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export function Slider({ label, value, min, max, step, format, onChange }: {
  label: string; value: number; min: number; max: number; step: number; format: (v: number) => string; onChange: (v: number) => void;
}) {
  return (
    <label className="flex min-w-0 flex-1 flex-col">
      <span className="flex justify-between gap-2 text-xs"><span className="text-dim">{label}</span><span>{format(value)}</span></span>
      <input type="range" className="range" min={min} max={max} step={step} value={value} aria-valuetext={format(value)}
        style={{ "--fill": `${((value - min) / (max - min)) * 100}%` } as CSSProperties} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

export function Toggle({ label, on, title, onChange }: { label: string; on: boolean; title?: string; onChange: (on: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} title={title} onClick={() => onChange(!on)} className="toggle flex items-center gap-2 rounded-md text-xs">
      <span className={`flex h-[18px] w-[30px] shrink-0 items-center rounded-full p-[2px] transition-colors ${on ? "justify-end bg-accent" : "justify-start bg-white/18"}`}>
        <motion.span layout className="thumb h-[14px] w-[14px] rounded-full bg-white shadow" />
      </span>
      <span className={on ? "text-ink" : "text-dim"}>{label}</span>
    </button>
  );
}

/** Popover that closes on Escape or a click elsewhere, and hands focus back. */
export function Sheet({ open, onClose, label, className = "", children }: { open: boolean; onClose: () => void; label: string; className?: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    (box.current?.querySelector<HTMLElement>("input[type=text]") ?? box.current)?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    const onDown = (e: PointerEvent) => {
      // The button that opened it toggles it by itself.
      if (!box.current?.contains(e.target as Node) && !opener?.contains(e.target as Node)) onClose();
    };
    addEventListener("keydown", onKey);
    addEventListener("pointerdown", onDown);
    return () => {
      removeEventListener("keydown", onKey);
      removeEventListener("pointerdown", onDown);
      opener?.focus?.();
    };
  }, [open]);
  return (
    <AnimatePresence>
      {open && (
        <motion.div ref={box} role="dialog" aria-label={label} tabIndex={-1} initial={{ opacity: 0, scale: 0.94, y: 10 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.96, y: 6, transition: { duration: 0.12 } }}
          className={`sheet absolute z-40 outline-none ${className}`}>{children}</motion.div>
      )}
    </AnimatePresence>
  );
}

const PATHS = {
  pin: "M9 3h6l-1 6 4 4v2H6v-2l4-4zM12 15v6", shrink: "M4 14h6v6M20 10h-6V4M14 10l6-6M10 14l-6 6", grow: "M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7",
  min: "M5 12h14", close: "M6 6l12 12M18 6L6 18", play: "M8 5l11 7-11 7z", pause: "M8 5v14M16 5v14", loop: "M17 3l3 3-3 3M4 11V9a3 3 0 013-3h13M7 21l-3-3 3-3M20 13v2a3 3 0 01-3 3H4",
  plug: "M9 3v5M15 3v5M6 8h12v3a6 6 0 01-12 0zM12 17v4",
  sound: "M4 9v6h4l5 4V5L8 9zM16.5 8.5a5 5 0 010 7M19 6a8.5 8.5 0 010 12", mute: "M4 9v6h4l5 4V5L8 9zM17 9.5l5 5M22 9.5l-5 5", trash: "M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13", plus: "M12 5v14M5 12h14", check: "M5 13l4 4L19 7",
};
export const Icon = ({ name, size = 16 }: { name: keyof typeof PATHS; size?: number }) => (
  <svg key={name} className="icon-in" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={PATHS[name]} /></svg>
);

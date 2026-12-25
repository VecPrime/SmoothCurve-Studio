import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useState } from "react";
import { start } from "../lib/store";

/** Long enough for the curve to draw itself, short enough not to be in the way. */
const SHOW_MS = 1150;
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

let loading: Promise<void> | null = null;

/** Lets each control fade in after a delay set by where it is in the window. */
function reveal() {
  const root = document.getElementById("root")!;
  for (const el of root.querySelectorAll<HTMLElement | SVGElement>(".glass, header, [role=radiogroup], button, input, canvas, h1, h2, svg[aria-label]")) {
    const r = el.getBoundingClientRect();
    el.style.setProperty("--wait", String(Math.round((r.left * 0.6 + r.top) * 0.3)));
  }
  root.classList.add("reveal");
  setTimeout(() => root.classList.remove("reveal"), 1500);
}

/** Opening screen: the logo draws itself while saved data loads, then the app fades in around it. */
export function Splash({ onDone }: { onDone: () => void }) {
  const [open, setOpen] = useState(true);
  useEffect(() => {
    let live = true;
    // index.html paints the window dark until now. The app's own glass needs it clear.
    document.documentElement.style.background = "transparent";
    // The app still opens if saved data can't be read.
    loading ??= start().catch((e) => console.error(e));
    void Promise.all([loading, new Promise((r) => setTimeout(r, reduced ? 0 : SHOW_MS))]).then(() => {
      if (!live) return;
      if (!reduced) reveal();
      setOpen(false);
      onDone();
    });
    return () => { live = false; };
  }, [onDone]);

  return (
    <AnimatePresence>
      {open && (
        <motion.div role="status" aria-label="Opening SmoothCurve Studio" data-tauri-drag-region exit={{ opacity: 0 }} transition={{ duration: 0.35 }}
          className="splash absolute inset-0 z-[60] flex flex-col items-center justify-center gap-5">
          <motion.svg width="148" height="104" viewBox="0 0 148 104" aria-hidden exit={{ scale: 1.12 }} transition={{ duration: 0.35 }}>
            <motion.path d="M16 88C84 88 64 16 132 16" fill="none" stroke="var(--color-accent)" strokeWidth="9" strokeLinecap="round"
              pathLength={1} strokeDasharray="1 2" initial={{ strokeDashoffset: 1 }} animate={{ strokeDashoffset: 0 }} transition={{ duration: 0.72, ease: [0.65, 0, 0.2, 1], delay: 0.12 }} />
            <motion.circle cx="16" cy="88" r="10" fill="#fff" initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: "spring", stiffness: 480, damping: 20 }} />
            <motion.circle cx="132" cy="16" r="10" fill="#fff" initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: "spring", stiffness: 420, damping: 14, delay: 0.72 }} />
          </motion.svg>
          <motion.p className="m-0 text-[15px] font-semibold" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, delay: 0.35 }}>SmoothCurve Studio</motion.p>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

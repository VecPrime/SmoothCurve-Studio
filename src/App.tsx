import { AnimatePresence, motion, MotionConfig } from "framer-motion";
import { useCallback, useEffect, useState } from "react";
import { ActionBar } from "./components/ActionBar";
import { CurveControls } from "./components/CurveControls";
import { CurveEditor } from "./components/CurveEditor";
import { Preview } from "./components/Preview";
import { Presets } from "./components/Presets";
import { Splash } from "./components/Splash";
import { TargetBar } from "./components/TargetBar";
import { TitleBar } from "./components/TitleBar";
import { UpdatePrompt } from "./components/UpdatePrompt";
import { togglePlay } from "./lib/clock";
import { useStore } from "./lib/store";

export function App() {
  const compact = useStore((s) => s.compact);
  const [ready, setReady] = useState(false);
  const finish = useCallback(() => setReady(true), []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.code === "Space" && !el.closest("input, textarea, button, [role=slider]")) {
        e.preventDefault();
        togglePlay();
      }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);

  return (
    <MotionConfig reducedMotion="user" transition={{ type: "spring", stiffness: 420, damping: 34 }}>
      <div className="shell relative flex h-full flex-col">
        <TitleBar />
        {compact ? (
          <main className="flex min-h-0 flex-1 flex-col gap-2.5 px-3 pb-3">
            <section className="glass flex min-h-0 flex-[3] flex-col"><CurveEditor /></section>
            <section className="glass flex min-h-0 flex-[2] flex-col"><Preview /></section>
            <ActionBar />
          </main>
        ) : (
          <main className="flex min-h-0 flex-1 flex-col gap-3 px-3.5 pb-3.5">
            <TargetBar />
            <div className="grid min-h-0 flex-1 grid-cols-[minmax(320px,1.15fr)_minmax(300px,1fr)_minmax(210px,248px)] gap-3">
              <section aria-label="Curve" className="glass flex min-h-0 flex-col"><CurveEditor /><CurveControls /></section>
              <section aria-label="Preview" className="glass flex min-h-0 flex-col"><Preview /></section>
              <section aria-label="Presets" className="glass flex min-h-0 flex-col"><Presets /></section>
            </div>
            <ActionBar />
          </main>
        )}
        <Toast />
        {ready && <UpdatePrompt />}
        <Splash onDone={finish} />
      </div>
    </MotionConfig>
  );
}

function Toast() {
  const toast = useStore((s) => s.toast);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => useStore.setState({ toast: null }), toast.bad ? 7000 : 3500);
    return () => clearTimeout(timer);
  }, [toast]);
  return (
    <div role="status" className="pointer-events-none absolute inset-x-0 bottom-20 z-50 flex justify-center px-4">
      <AnimatePresence mode="popLayout">
        {toast && (
          <motion.div key={toast.id} initial={{ opacity: 0, y: 14, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, scale: 0.97 }}
            className={`sheet max-w-md px-4 py-2.5 ${toast.bad ? "text-bad" : ""}`}>{toast.text}</motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

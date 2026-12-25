import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useRef, useState } from "react";
import { native } from "../lib/native";

const AGAIN_MS = 4 * 60 * 60 * 1000;

/** Offers a new release when there is one. "Later" waits until the app is next opened. */
export function UpdatePrompt() {
  const [update, setUpdate] = useState<{ version: string; notes: string } | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState("");
  const dismissed = useRef("");
  const busy = useRef(false);

  useEffect(() => {
    // Being offline isn't worth interrupting anyone for.
    const check = () => {
      if (busy.current) return;
      native.checkUpdate().then((u) => { if (!busy.current) setUpdate(u && u.version !== dismissed.current ? u : null); }, () => {});
    };
    const first = setTimeout(check, 1500);
    const repeat = setInterval(check, AGAIN_MS);
    return () => { clearTimeout(first); clearInterval(repeat); };
  }, []);

  const install = async () => {
    busy.current = true;
    setError("");
    setProgress(0);
    try { await native.installUpdate((p) => setProgress(Math.min(1, p))); } catch (e) {
      busy.current = false;
      setProgress(null);
      setError(String(e));
    }
  };

  return (
    <AnimatePresence>
      {update && (
        <motion.section role="dialog" aria-label="Update available" initial={{ opacity: 0, y: 24, scale: 0.95 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 12, scale: 0.97 }}
          className="sheet absolute top-[60px] right-3.5 z-50 flex w-[340px] max-w-[calc(100%-28px)] flex-col gap-3 p-4">
          <div>
            <h2 className="m-0 text-[15px] font-semibold">Version {update.version} is ready</h2>
            <p className="m-0 mt-0.5 text-dim">{progress === null ? "The app closes, updates and opens again. Your presets stay." : progress < 1 ? `Downloading, ${Math.round(progress * 100)}%` : "Installing. The app will reopen by itself."}</p>
          </div>
          {update.notes && progress === null && <div className="scroll max-h-32 rounded-lg bg-well p-2.5 text-xs leading-relaxed whitespace-pre-line text-dim">{update.notes}</div>}
          {error && <p role="alert" className="m-0 text-xs text-bad">{error}</p>}
          {progress === null ? (
            <div className="flex justify-end gap-2">
              <button className="btn" onClick={() => { dismissed.current = update.version; setUpdate(null); }}>Later</button>
              <button className="btn btn-primary" onClick={install}>{error ? "Try again" : "Update now"}</button>
            </div>
          ) : (
            <div role="progressbar" aria-label="Download" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100} className="h-1.5 overflow-hidden rounded-full bg-white/15">
              <motion.div className="h-full rounded-full bg-accent" initial={{ width: "0%" }} animate={{ width: `${progress * 100}%` }} transition={{ duration: 0.2 }} />
            </div>
          )}
        </motion.section>
      )}
    </AnimatePresence>
  );
}

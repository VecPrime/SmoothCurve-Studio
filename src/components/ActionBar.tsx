import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useState } from "react";
import { sameCurve } from "../lib/curves";
import { native, type Format, type Host } from "../lib/native";
import { applyTo, current, motionOf, useStore } from "../lib/store";
import { MiniCurve } from "./MiniCurve";
import { Icon, Sheet, Tabs, Toggle } from "./ui";

const HOST_NAME: Record<Host, string> = { ppro: "Premiere", ae: "After Effects" };

export function ActionBar() {
  const { history, morph, compact, panels, host, set } = useStore();
  const curve = useStore(current);
  const [open, setOpen] = useState<"code" | "panels" | null>(null);
  const [busy, setBusy] = useState(false);
  const [hover, setHover] = useState(-1);

  // With one panel open there's nothing to choose.
  const live = panels.map((p) => p.host);
  const to: Host | null = live.includes(host) ? host : live[0] ?? null;

  return (
    <footer className="relative flex shrink-0 items-center gap-3">
      {!compact && (
        <div aria-label="Recent curves" className="glass flex h-[52px] min-w-0 flex-1 items-center gap-1 overflow-hidden px-2">
          {!history.length && <span className="px-2 text-dim">Curves you make show up here</span>}
          <AnimatePresence mode="popLayout" initial={false}>
            {history.map((c, i) => (
              <motion.button key={JSON.stringify(c)} layout initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.6 }} aria-label={`Recent curve ${i + 1}`}
                className={`rounded-lg p-0.5 ${sameCurve(c, curve) ? "bg-accent/25" : "hover:bg-lift"}`} onHoverStart={() => setHover(i)} onHoverEnd={() => setHover(-1)} onClick={() => morph(c)}>
                <MiniCurve curve={c} w={48} h={36} active={hover === i} />
              </motion.button>
            ))}
          </AnimatePresence>
        </div>
      )}
      <button className={`btn h-10 ${compact ? "flex-1" : "px-4"}`} aria-expanded={open === "code"} onClick={() => setOpen(open === "code" ? null : "code")}>Copy code</button>
      {live.length > 1 && !compact && <Tabs label="Send to" value={to!} onChange={(h) => set({ host: h })} options={live.map((h) => ({ value: h, label: HOST_NAME[h] }))} />}
      {to && <button className="icon-btn" aria-label="Panel setup" title="Panel setup" aria-expanded={open === "panels"} onClick={() => setOpen(open === "panels" ? null : "panels")}><Icon name="plug" /></button>}
      {to ? (
        <motion.button whileTap={{ scale: 0.97 }} className={`btn btn-primary h-10 ${compact ? "flex-1" : "px-5"}`} disabled={busy}
          onClick={async () => { setBusy(true); await applyTo(to); setBusy(false); }}>{busy ? "Applying" : `Apply to ${HOST_NAME[to]}`}</motion.button>
      ) : (
        <button className={`btn btn-primary h-10 ${compact ? "flex-1" : "px-5"}`} aria-expanded={open === "panels"} onClick={() => setOpen(open === "panels" ? null : "panels")}>{compact ? "Connect" : "Connect Premiere or After Effects"}</button>
      )}
      <CodeSheet open={open === "code"} onClose={() => setOpen(null)} />
      <PanelSheet open={open === "panels"} onClose={() => setOpen(null)} live={live} />
    </footer>
  );
}

const FORMATS: { value: Format; label: string }[] = [
  { value: "css", label: "CSS cubic-bezier" }, { value: "css-linear", label: "CSS linear()" }, { value: "framer", label: "Framer Motion" }, { value: "swiftui", label: "SwiftUI" },
  { value: "json", label: "JSON keyframes" }, { value: "after-effects", label: "After Effects script" }, { value: "premiere", label: "Premiere script" },
];

/** Formats that can't fully describe what's on screen say so. */
function caveat(format: Format, spring: boolean, step: number) {
  if (format === "css" && step) return "This format can't step. Use CSS linear() for stepped motion.";
  if (format === "css" && spring) return "Closest single bezier. It can't bounce, so use CSS linear() for the exact spring.";
  if (format === "swiftui" && step) return "This format can't step, so you get the smooth version.";
  if (format === "swiftui" && spring) return "SwiftUI runs springs at their own pace and ignores the duration.";
  if (format === "framer" && spring && !step) return "Framer Motion runs springs at their own pace and ignores the duration.";
  return "";
}

function CodeSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const s = useStore();
  const [format, setFormat] = useState<Format>("css");
  const [code, setCode] = useState("");
  const [copied, setCopied] = useState(false);
  const motionKey = JSON.stringify(motionOf(s));
  useEffect(() => {
    if (!open) return;
    let live = true;
    setCopied(false);
    native.exportCode(motionOf(useStore.getState()), format).then((c) => live && setCode(c), (e) => live && setCode(String(e)));
    return () => { live = false; };
  }, [open, format, motionKey]);
  const note = caveat(format, current(s).mode === "spring", s.step);
  return (
    <Sheet open={open} onClose={onClose} label="Copy code" className={`right-0 bottom-[62px] flex h-[340px] ${s.compact ? "left-0" : "w-[600px]"}`}>
      <div className="scroll flex w-[150px] shrink-0 flex-col gap-0.5 border-r border-line p-2">
        {FORMATS.map((f) => (
          <button key={f.value} aria-pressed={f.value === format} className={`relative rounded-lg px-2.5 py-1.5 text-left ${f.value === format ? "text-white" : "text-dim hover:text-ink"}`} onClick={() => setFormat(f.value)}>
            {f.value === format && <motion.span layoutId="format" className="absolute inset-0 rounded-lg bg-white/12" />}
            <span className="relative">{f.label}</span>
          </button>
        ))}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-2.5 p-3">
        <pre tabIndex={0} aria-label="Code" className="scroll m-0 min-h-0 flex-1 overflow-x-auto rounded-lg bg-well p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere] select-text">{code.length > 6000 ? `${code.slice(0, 6000)}\n\n(The rest is included when you copy.)` : code}</pre>
        {note && <p className="m-0 text-xs text-dim">{note}</p>}
        <div className="flex items-center justify-between gap-3">
          <Toggle label="Fewer keyframes" on={s.reduce} title="Leave out keyframes a straight line already covers. Peaks always stay." onChange={(reduce) => s.set({ reduce })} />
          <button className="btn btn-primary min-w-24" onClick={async () => {
            try { await native.copyCode(motionOf(s), format); setCopied(true); } catch (e) { s.notify(String(e), true); }
          }}>{copied ? <><Icon name="check" size={14} />Copied</> : "Copy"}</button>
        </div>
      </div>
    </Sheet>
  );
}

const ABOUT: Record<Host, string> = {
  ppro: "Select a clip with keyframes. The panel eases the move at the playhead, or every move.",
  ae: "Select keyframes in the timeline. The panel sets real ease handles you can still edit.",
};

function PanelSheet({ open, onClose, live }: { open: boolean; onClose: () => void; live: Host[] }) {
  const compact = useStore((s) => s.compact);
  const [message, setMessage] = useState<{ host: Host; text: string; bad: boolean } | null>(null);
  const run = async (host: Host, action: () => Promise<string>) => {
    try { setMessage({ host, text: await action(), bad: false }); } catch (e) { setMessage({ host, text: String(e), bad: true }); }
  };
  return (
    <Sheet open={open} onClose={onClose} label="Connect your editor" className={`right-0 bottom-[62px] p-4 ${compact ? "left-0" : "w-[420px]"}`}>
      <h2 className="m-0 mb-1 text-[15px] font-semibold">Connect your editor</h2>
      <p className="m-0 mb-3 text-dim">Install a small panel once, then apply curves from here.</p>
      {(["ppro", "ae"] as const).map((host) => (
        <div key={host} className="border-t border-line py-3 last:pb-0">
          <div className="flex items-center justify-between gap-3">
            <span className="font-semibold">{HOST_NAME[host]}</span>
            {live.includes(host) ? <span className="flex items-center gap-1.5 text-xs text-[#7fe0a2]"><Icon name="check" size={14} />Panel open</span> : (
              <span className="flex gap-1.5">
                <button className="btn text-xs" title="Save the panel file to install it yourself" onClick={() => run(host, async () => ((await native.savePanelFile(host)) ? "Panel file saved." : ""))}>Save file</button>
                <button className="btn btn-primary text-xs" onClick={() => run(host, () => native.installPanel(host))}>Install panel</button>
              </span>
            )}
          </div>
          <p className={`m-0 mt-1 text-xs ${message?.host === host && message.bad ? "text-bad" : "text-dim"}`}>{(message?.host === host && message.text) || ABOUT[host]}</p>
        </div>
      ))}
    </Sheet>
  );
}

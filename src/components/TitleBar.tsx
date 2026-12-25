import { native } from "../lib/native";
import { current, useStore } from "../lib/store";
import { Icon, Tabs } from "./ui";

export function TitleBar() {
  const mode = useStore((s) => current(s).mode);
  const { pinned, compact, set, setMode } = useStore();
  return (
    <header data-tauri-drag-region className="relative flex h-[52px] shrink-0 items-center gap-2.5 px-4">
      <svg data-tauri-drag-region width="20" height="20" viewBox="0 0 24 24" aria-hidden>
        <path d="M4 19C12 19 9 5 20 5" fill="none" stroke="var(--color-accent)" strokeWidth="3" strokeLinecap="round" />
        <circle cx="4" cy="19" r="3" fill="#fff" /><circle cx="20" cy="5" r="3" fill="#fff" />
      </svg>
      {!compact && <h1 data-tauri-drag-region className="text-[13px] font-semibold">SmoothCurve Studio</h1>}
      <div className={compact ? "ml-1" : "absolute left-1/2 -translate-x-1/2"}>
        <Tabs label="Curve type" value={mode} onChange={setMode} small={compact} options={[{ value: "bezier", label: "Bezier" }, { value: "spring", label: "Spring" }]} />
      </div>
      <div className="ml-auto flex items-center gap-0.5">
        <button className="icon-btn" aria-pressed={pinned} aria-label="Always on top" title="Always on top" onClick={() => { set({ pinned: !pinned }); native.pin(!pinned); }}><Icon name="pin" /></button>
        <button className="icon-btn" aria-label={compact ? "Full size" : "Mini window"} title={compact ? "Full size" : "Mini window"} onClick={() => { set({ compact: !compact }); native.compact(!compact); }}><Icon name={compact ? "grow" : "shrink"} /></button>
        <span className="mx-1 h-4 w-px bg-line" />
        <button className="icon-btn" aria-label="Minimize" onClick={native.minimize}><Icon name="min" /></button>
        <button className="icon-btn hover:!bg-[#c42b1c] hover:!text-white" aria-label="Close" onClick={native.close}><Icon name="close" /></button>
      </div>
    </header>
  );
}

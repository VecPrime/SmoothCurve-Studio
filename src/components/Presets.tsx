import { AnimatePresence, motion } from "framer-motion";
import { useMemo, useState } from "react";
import { sameCurve } from "../lib/curves";
import { native, type Preset } from "../lib/native";
import { current, useStore } from "../lib/store";
import { MiniCurve } from "./MiniCurve";
import { Icon, Sheet } from "./ui";

export function Presets() {
  const { builtIn, custom, morph, notify, set } = useStore();
  const curve = useStore(current);
  const [query, setQuery] = useState("");
  const [saving, setSaving] = useState(false);

  const groups = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const match = (p: Preset) => words.every((w) => (w.startsWith("#") ? p.tags.some((t) => `#${t}`.startsWith(w)) : `${p.name} ${p.category} ${p.tags.join(" ")}`.toLowerCase().includes(w)));
    const out = new Map<string, Preset[]>();
    for (const p of [...custom.map((c) => ({ ...c, category: "Yours" })), ...builtIn].filter(match)) out.set(p.category, [...(out.get(p.category) ?? []), p]);
    return [...out];
  }, [query, custom, builtIn]);

  const store = async (next: Preset[]) => {
    const before = custom;
    set({ custom: next });
    try { await native.savePresets(next); return true; } catch (e) { set({ custom: before }); notify(String(e), true); return false; }
  };

  const importPack = async () => {
    try {
      const found = await native.importPack();
      if (!found) return;
      const added = found.filter((p) => ![...custom, ...builtIn].some((c) => c.name === p.name && sameCurve(c.curve, p.curve)));
      if (await store([...added.map((p) => ({ ...p, id: crypto.randomUUID() })), ...custom])) notify(added.length ? `Added ${added.length} ${added.length === 1 ? "preset" : "presets"}` : "You already have every preset in that pack");
    } catch (e) { notify(String(e), true); }
  };
  const exportPack = async () => {
    try { if (await native.exportPack(custom)) notify("Preset pack saved"); } catch (e) { notify(String(e), true); }
  };

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div className="flex gap-2 p-3.5 pb-2.5">
        <input type="search" className="field flex-1" placeholder="Search or #tag" aria-label="Search presets" value={query} onChange={(e) => setQuery(e.target.value)} />
        <button className="btn !px-2" aria-label="Save this curve as a preset" title="Save this curve as a preset" onClick={() => setSaving(!saving)}><Icon name="plus" /></button>
      </div>
      <SaveSheet open={saving} onClose={() => setSaving(false)} onSave={async (name, tags) => {
        if (await store([{ id: crypto.randomUUID(), name, category: "", tags, curve }, ...custom])) { setSaving(false); notify(`Saved ${name}`); }
      }} />
      <div className="scroll min-h-0 flex-1 px-2 pb-2">
        {groups.map(([category, list]) => (
          <section key={category} className="mb-2">
            <h2 className="px-1.5 pb-1 text-xs text-dim">{category}</h2>
            <AnimatePresence initial={false} mode="popLayout">
              {list.map((p) => <Card key={p.id} preset={p} on={sameCurve(curve, p.curve)} onPick={() => morph(p.curve, p.name)} onDelete={category === "Yours" ? () => void store(custom.filter((c) => c.id !== p.id)) : undefined} />)}
            </AnimatePresence>
          </section>
        ))}
        {!groups.length && <p className="px-1.5 py-6 text-center text-dim">{query ? "No presets match that search." : "Loading presets"}</p>}
      </div>
      <div className="flex gap-2 border-t border-line p-2.5">
        <button className="btn flex-1 text-xs" onClick={importPack}>Import</button>
        <button className="btn flex-1 text-xs" disabled={!custom.length} title={custom.length ? "Save your presets as a JSON pack" : "Save a preset of your own first"} onClick={exportPack}>Export yours</button>
      </div>
    </div>
  );
}

function Card({ preset, on, onPick, onDelete }: { preset: Preset; on: boolean; onPick: () => void; onDelete?: () => void }) {
  const [hover, setHover] = useState(false);
  return (
    <motion.div layout="position" initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }} onHoverStart={() => setHover(true)} onHoverEnd={() => setHover(false)}
      className={`group relative rounded-[10px] transition-colors ${on ? "bg-accent/22 ring-1 ring-accent/60" : "hover:bg-lift"}`}>
      <button className="flex w-full items-center gap-3 rounded-[10px] px-2 py-1.5 text-left" onClick={onPick} onFocus={() => setHover(true)} onBlur={() => setHover(false)}>
        <MiniCurve curve={preset.curve} w={54} h={30} track active={hover} />
        <span className="min-w-0"><span className="block truncate">{preset.name}</span>
          {preset.tags.length > 0 && <span className="block truncate text-xs text-dim">{preset.tags.map((t) => `#${t}`).join(" ")}</span>}</span>
      </button>
      {onDelete && <button className="icon-btn absolute top-1/2 right-1.5 -translate-y-1/2 opacity-0 group-hover:opacity-100 focus-visible:opacity-100" aria-label={`Delete ${preset.name}`} onClick={onDelete}><Icon name="trash" size={14} /></button>}
    </motion.div>
  );
}

function SaveSheet({ open, onClose, onSave }: { open: boolean; onClose: () => void; onSave: (name: string, tags: string[]) => void }) {
  const [name, setName] = useState("");
  const [tags, setTags] = useState("");
  return (
    <Sheet open={open} onClose={onClose} label="Save preset" className="inset-x-2.5 top-[52px] p-3">
      <form className="flex flex-col gap-2" onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim()) return;
        onSave(name.trim(), [...new Set(tags.toLowerCase().split(/[\s,#]+/).filter(Boolean))]);
        setName(""); setTags("");
      }}>
        <input type="text" className="field" placeholder="Preset name" aria-label="Preset name" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
        <input type="text" className="field" placeholder="Tags, like text zoom" aria-label="Tags" value={tags} onChange={(e) => setTags(e.target.value)} />
        <button className="btn btn-primary" disabled={!name.trim()}>Save preset</button>
      </form>
    </Sheet>
  );
}

const ppro = require("premierepro");
const fs = require("fs");
const os = require("os");

const home = os.homedir().replace(/\\/g, "/").replace(/\/$/, "");
const mac = os.platform() === "darwin";
const bridge = `file:${home.startsWith("/") ? "" : "/"}${home}/${mac ? "Library/Application Support" : "AppData/Roaming"}/com.smoothcurve.studio/bridge/`;

const state = { payload: null, raw: "", handled: 0, range: "playhead", params: [], project: null, picked: {}, busy: false, last: { ok: true, message: "" }, beat: 0 };
let records = [];
try { records = JSON.parse(localStorage.getItem("baked") || "[]"); } catch (e) { records = []; }

const $ = (id) => document.getElementById(id);

function say(result) {
  $("note").textContent = result.message;
  $("note").className = result.ok ? "" : "bad";
}

function drawGraph() {
  const box = $("graph");
  box.innerHTML = "";
  const width = box.offsetWidth || 240;
  const all = state.payload.curves.flatMap((c) => c.lut);
  const low = Math.min(0, ...all.filter((_, i) => i % 8 === 0));
  const high = Math.max(1, ...all.filter((_, i) => i % 8 === 0));
  for (const { lut } of state.payload.curves) {
    for (let i = 0; i <= 90; i++) {
      const dot = document.createElement("div");
      dot.className = "dot";
      dot.style.left = `${10 + ((width - 23) * i) / 90}px`;
      dot.style.top = `${107 - (97 * (scValue(lut, i / 90) - low)) / (high - low)}px`;
      box.appendChild(dot);
    }
  }
}

/** A property is on if the user picked it here, otherwise if it matches the app's targets. */
function isOn(entry) {
  if (entry.key in state.picked) return state.picked[entry.key];
  return !!state.payload && state.payload.targets.includes(entry.type);
}

let shownList = "";
function drawProps() {
  const rows = [...new Map(state.params.map((p) => [p.key, p])).values()];
  const signature = JSON.stringify([state.clips, rows.map((p) => [p.key, p.name, isOn(p)])]);
  if (signature === shownList) return;
  shownList = signature;
  const box = $("props");
  box.innerHTML = "";
  if (!rows.length) {
    const empty = document.createElement("div");
    empty.className = "empty";
    empty.textContent = state.clips ? "This clip needs a property with at least two keyframes." : "Select a clip in the timeline.";
    box.appendChild(empty);
  }
  for (const entry of rows) {
    const row = document.createElement("div");
    row.className = isOn(entry) ? "prop on" : "prop";
    row.textContent = entry.name;
    row.addEventListener("click", () => {
      state.picked[entry.key] = !isOn(entry);
      drawProps();
    });
    box.appendChild(row);
  }
  $("apply").className = state.payload && rows.some(isOn) ? "" : "off";
}

async function refresh() {
  const found = await readSelection(ppro);
  Object.assign(state, found);
  drawProps();
}

async function apply() {
  let result;
  try {
    if (!state.payload) result = { ok: false, message: "Open SmoothCurve Studio and pick a curve first." };
    else {
      await refresh();
      const entries = state.params.filter(isOn);
      if (!state.clips) result = { ok: false, message: "Select a clip in the timeline first." };
      else if (!state.params.length) result = { ok: false, message: "This clip needs a property with at least two keyframes." };
      else if (!entries.length) result = { ok: false, message: "Choose which property to ease in the Premiere panel." };
      else result = await applyToPremiere(ppro, state.project, entries, state.payload, state.range, records);
      try { localStorage.setItem("baked", JSON.stringify(records)); } catch (e) { /* Only costs re-apply after a restart. */ }
    }
  } catch (e) {
    result = { ok: false, message: `Premiere couldn't apply this: ${e.message || e}` };
  }
  state.last = result;
  say(result);
  await heartbeat();
}

async function heartbeat() {
  state.beat = Date.now();
  const body = { host: "ppro", seen: Date.now(), applyId: state.handled, ...state.last };
  try { await fs.writeFile(`${bridge}ppro.json`, JSON.stringify(body), { encoding: "utf-8" }); } catch (e) { /* App has never been opened. */ }
}

async function readCurve() {
  let text;
  try { text = await fs.readFile(`${bridge}curve.json`, { encoding: "utf-8" }); } catch (e) { return; }
  if (text === state.raw) return;
  let next;
  try { next = JSON.parse(text); } catch (e) { return; } // Caught mid-write; the next tick reads it whole.
  state.raw = text;
  if (next.v !== 1) return;
  const first = !state.payload;
  const retargeted = first || String(next.targets) !== String(state.payload.targets);
  state.payload = next;
  if (retargeted) state.picked = {};
  $("name").textContent = next.name;
  if (first) say({ ok: true, message: "Select a clip, then apply." });
  drawGraph();
  drawProps();
}

async function tick() {
  if (state.busy) return;
  state.busy = true;
  try {
    await readCurve();
    const p = state.payload;
    if (p && p.applyHost === "ppro" && p.applyId > state.handled && Date.now() - p.applyId < 10000) {
      state.handled = p.applyId;
      await apply();
    } else if (Date.now() - state.beat > 1500) {
      await refresh();
      await heartbeat();
    }
  } catch (e) {
    console.log("SmoothCurve tick failed", e);
  } finally {
    state.busy = false;
  }
}

document.addEventListener("DOMContentLoaded", () => {
  $("apply").addEventListener("click", async () => {
    if (state.busy) return;
    state.busy = true;
    try { await apply(); } finally { state.busy = false; }
  });
  for (const choice of Array.from(document.querySelectorAll(".choice"))) {
    choice.addEventListener("click", () => {
      state.range = choice.getAttribute("data-range");
      for (const other of Array.from(document.querySelectorAll(".choice"))) other.className = other === choice ? "choice on" : "choice";
    });
  }
  setInterval(tick, 350);
});

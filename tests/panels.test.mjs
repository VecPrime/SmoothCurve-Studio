// Runs the real panel code against stand-ins for Adobe's scripting objects.
// These copy the documented behaviour; they are not Premiere or After Effects.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { parse } from "acorn";

const file = (path) => readFileSync(new URL(`../panels/${path}`, import.meta.url), "utf8");
const cases = JSON.parse(readFileSync(new URL("./fixture.json", import.meta.url)));
const [pop, smooth, , bounce] = cases;
const bez = (s) => ({ p: [s.spec.x1, s.spec.y1, s.spec.x2, s.spec.y2], lut: s.lut });
const payload = (over = {}) => ({ v: 1, name: "t", targets: ["position", "scale"], separated: false, direction: "both", step: 0, reduce: true, curves: [bez(smooth)], ...over });
const near = (a, b, tolerance = 0.01) => assert.ok(Math.abs(a - b) <= tolerance, `${a} is not close to ${b}`);

// ---------- After Effects ----------
const T = { OneD: 1, TwoD: 2, ThreeD: 3, TwoD_SPATIAL: 4, ThreeD_SPATIAL: 5, COLOR: 6 };
const I = { LINEAR: 1, BEZIER: 2, HOLD: 3 };
class CompItem {}
class KeyframeEase { constructor(speed, influence) { if (!(influence >= 0.1 && influence <= 100) || !Number.isFinite(speed)) throw new Error(`bad ease ${speed} ${influence}`); Object.assign(this, { speed, influence }); } }
function aeProp(type, keys, path) {
  const spatial = type === T.TwoD_SPATIAL || type === T.ThreeD_SPATIAL;
  const make = (t, v) => ({ t, v, i: I.LINEAR, o: I.LINEAR, sel: false, ie: null, oe: null, it: [0, 0], ot: [0, 0] });
  const dims = (v) => (spatial || typeof v === "number" ? 1 : v.length);
  const p = {
    propertyType: 10, propertyValueType: type, k: keys.map(([t, v, sel]) => ({ ...make(t, v), sel: sel !== false })),
    get numKeys() { return p.k.length; }, get selectedKeys() { return p.k.flatMap((k, i) => (k.sel ? [i + 1] : [])); },
    keyTime: (i) => p.k[i - 1].t, keyValue: (i) => p.k[i - 1].v,
    keyInTemporalEase: (i) => p.k[i - 1].ie ?? Array(dims(p.k[i - 1].v)).fill("old-in"), keyOutTemporalEase: (i) => p.k[i - 1].oe ?? Array(dims(p.k[i - 1].v)).fill("old-out"),
    setTemporalEaseAtKey: (i, a, b) => { assert.equal(a.length, dims(p.k[i - 1].v)); Object.assign(p.k[i - 1], { ie: a, oe: b }); },
    keyInInterpolationType: (i) => p.k[i - 1].i, keyOutInterpolationType: (i) => p.k[i - 1].o,
    setInterpolationTypeAtKey: (i, a, b) => Object.assign(p.k[i - 1], { i: a, o: b }),
    setTemporalContinuousAtKey() {}, setTemporalAutoBezierAtKey() {},
    setSpatialContinuousAtKey: () => assert.ok(spatial), setSpatialAutoBezierAtKey: () => assert.ok(spatial),
    keyInSpatialTangent: (i) => p.k[i - 1].it, keyOutSpatialTangent: (i) => p.k[i - 1].ot,
    setSpatialTangentsAtKey: (i, a, b) => Object.assign(p.k[i - 1], { it: a, ot: b }),
    setSelectedAtKey: (i, on) => { p.k[i - 1].sel = on; },
    removeKey: (i) => p.k.splice(i - 1, 1),
    setValuesAtTimes: (ts, vs) => { ts.forEach((t, n) => p.k.push(make(t, vs[n]))); p.k.sort((a, b) => a.t - b.t); },
    valueAtTime: (t) => {
      const i = Math.max(1, p.k.findIndex((k) => k.t >= t)), a = p.k[i - 1], b = p.k[i], u = (t - a.t) / (b.t - a.t);
      return path && p.k.length === 2 ? path(u) : typeof a.v === "number" ? a.v + (b.v - a.v) * u : a.v.map((v, d) => v + (b.v[d] - v) * u);
    },
  };
  return p;
}
function ae(props, load, records = []) {
  const comp = Object.assign(new CompItem(), { selectedProperties: props, frameRate: 30 });
  const context = vm.createContext({ app: { project: { activeItem: comp }, beginUndoGroup() {}, endUndoGroup() {} }, CompItem, KeyframeEase, PropertyType: { PROPERTY: 10 }, PropertyValueType: T, KeyframeInterpolationType: I });
  vm.runInContext(file("dist/ae-core.jsx"), context);
  return { result: context.scAeApply(load, records), records };
}

test("panel scripts are valid ES3 for After Effects", () => {
  for (const name of ["dist/SmoothCurve Studio.jsx", "dist/ae-core.jsx"]) parse(file(name), { ecmaVersion: 3, allowReserved: true });
});

test("AE: number gets native eases with the right speed and influence", () => {
  const p = aeProp(T.OneD, [[1, 0], [2, 100]]);
  const load = payload({ curves: [{ p: [0.4, 0.2, 0.7, 1], lut: smooth.lut }] });
  assert.ok(ae([p], load).result.ok);
  assert.equal(p.k.length, 2);
  near(p.k[0].oe[0].influence, 40); near(p.k[0].oe[0].speed, 0.2 / 0.4 * 100);
  near(p.k[1].ie[0].influence, 30); near(p.k[1].ie[0].speed, 0);
  assert.deepEqual([p.k[0].ie[0], p.k[1].oe[0]], ["old-in", "old-out"]);
});

test("AE: overshoot on a non-spatial property stays native; each scale axis can differ", () => {
  const p = aeProp(T.ThreeD, [[0, [0, 0, 0]], [1, [100, 50, 0]]]);
  ae([p], payload({ separated: true, curves: [bez(pop), bez(smooth), bez(smooth)] }));
  assert.equal(p.k.length, 2);
  near(p.k[0].oe[0].speed, 1.56 / 0.34 * 100, 0.1); near(p.k[0].oe[1].speed, 0);
});

test("AE: direction lock leaves the other side alone", () => {
  const p = aeProp(T.OneD, [[0, 0], [1, 1]]);
  ae([p], payload({ direction: "out" }));
  assert.ok(p.k[0].oe && !p.k[1].ie);
});

test("AE: overshoot on Position is baked past the end and can be applied again", () => {
  const p = aeProp(T.TwoD_SPATIAL, [[0, [0, 0]], [1, [300, 400]]]);
  const { records } = ae([p], payload({ curves: [bez(pop)] }));
  assert.ok(p.k.length > 5 && Math.max(...p.k.map((k) => k.v[0])) > 320);
  for (const k of p.k) near(k.v[1] / 4, k.v[0] / 3, 0.01);
  assert.equal(p.selectedKeys.length, 2);
  const count = p.k.length;
  ae([p], payload({ curves: [bez(pop)] }), records);
  assert.equal(p.k.length, count);
  ae([p], payload(), records);
  assert.equal(p.k.length, 2, "a smooth curve goes back to two keyframes");
  near(p.k[0].oe[0].influence, 76);
});

test("AE: springs follow a curved motion path", () => {
  const arc = (u) => [100 * Math.sin(u * Math.PI / 2), 100 - 100 * Math.cos(u * Math.PI / 2)];
  const p = aeProp(T.TwoD_SPATIAL, [[0, [0, 0]], [1, [100, 100]]], arc);
  ae([p], payload({ curves: [{ p: null, lut: smooth.lut }] }));
  for (const k of p.k) near(Math.hypot(k.v[0], k.v[1] - 100), 100, 0.5);
});

test("AE: springs and steps are baked, neighbours untouched", () => {
  const p = aeProp(T.OneD, [[0, 0, false], [1, 10], [2, 20], [3, 0, false]]);
  p.k[0].o = I.BEZIER; p.k[3].i = I.BEZIER;
  assert.ok(ae([p], payload({ step: 3, curves: [{ p: null, lut: bounce.lut }] })).result.ok);
  assert.equal(p.k.length, 4 + 9);
  assert.equal(p.k[1].o, I.HOLD); assert.equal(p.k[1].i, I.LINEAR);
  assert.deepEqual([p.k[0].o, p.k.at(-1).i], [I.BEZIER, I.BEZIER]);
});

test("AE: several pairs at once, and clear messages when nothing fits", () => {
  const p = aeProp(T.OneD, [[0, 0], [1, 10], [2, 0], [3, 10]]);
  assert.match(ae([p], payload({ curves: [{ p: null, lut: bounce.lut }] })).result.message, /3 moves/);
  assert.ok([0, 1, 2, 3].every((t) => p.k.some((k) => k.t === t)));
  assert.match(ae([], payload()).result.message, /Select at least two/);
  assert.match(ae([aeProp(T.OneD, [[0, 0], [1, 1, false], [2, 2]])], payload()).result.message, /next to each other/);
});

// ---------- Premiere ----------
const TPS = 254016000000, FRAME = TPS / 25;
const tick = (n) => ({ ticks: String(n), ticksNumber: Number(n), seconds: Number(n) / TPS });
class PointF { constructor(x, y) { this.x = x; this.y = y; } }
function world({ inPoint = 0, drop = false } = {}) {
  let inside = false, undo = 0;
  const guard = () => assert.ok(inside, "actions must be created inside the transaction");
  const param = (name, keys, varying = true) => {
    const p = {
      displayName: name, k: keys.map(([t, v]) => ({ t, v, mode: 0 })), isTimeVarying: () => varying,
      getKeyframeListAsTickTimes: () => p.k.map((k) => tick(k.t)),
      getKeyframePtr: (t) => { const k = p.k.find((x) => x.t === t.ticksNumber); return { value: { value: k.v } }; },
      createKeyframe: (v) => { if (Array.isArray(v)) throw new Error("Illegal Parameter type"); const isPoint = Array.isArray(p.k[0].v); assert.equal(v instanceof PointF, isPoint); return { v: isPoint ? [v.x, v.y] : v, mode: 0, setTemporalInterpolationMode(m) { this.mode = m; } }; },
      createAddKeyframeAction: (k) => { guard(); return () => { if (!drop) { p.k.push({ t: k.position.ticksNumber, v: k.v, mode: k.mode }); p.k.sort((a, b) => a.t - b.t); } }; },
      createRemoveKeyframeAction: (t) => { guard(); return () => { p.k = p.k.filter((k) => k.t !== t.ticksNumber); }; },
      createSetInterpolationAtKeyframeAction: (t, m) => { guard(); return () => { p.k.find((k) => k.t === t.ticksNumber).mode = m; }; },
    };
    return p;
  };
  const position = param("Position", [[inPoint, [0.5, 0.5]], [inPoint + 25 * FRAME, [0.7, 0.5]], [inPoint + 50 * FRAME, [0.7, 0.9]]]);
  const scale = param("Scale", [[inPoint, 100], [inPoint + 10 * FRAME, 200]]);
  const still = param("Scale Width", [[inPoint, 100]], false);
  const component = { getMatchName: async () => "AE.ADBE Motion", getParamCount: () => 3, getParam: (i) => [position, scale, still][i] };
  const item = {
    getComponentChain: async () => ({ getComponentCount: () => 1, getComponentAtIndex: () => component }),
    getStartTime: async () => tick(100 * FRAME), getInPoint: async () => tick(inPoint), getSpeed: async () => 1,
  };
  const state = { playhead: 100 * FRAME + 30 * FRAME, items: [item] };
  const project = {
    getActiveSequence: async () => ({ getSelection: async () => ({ getTrackItems: async () => state.items }), getPlayerPosition: async () => tick(state.playhead), getTimebase: async () => String(FRAME) }),
    lockedAccess: (f) => f(),
    executeTransaction: (f) => { inside = true; const actions = []; f({ addAction: (a) => actions.push(a) }); inside = false; actions.forEach((a) => a()); undo++; return true; },
  };
  const ppro = { Project: { getActiveProject: async () => project }, PointF, TickTime: { createWithTicks: (s) => { assert.match(s, /^\d+$/); return tick(s); } }, Constants: { InterpolationMode: { BEZIER: 0, HOLD: 1, LINEAR: 2 } } };
  const context = vm.createContext({});
  vm.runInContext(`${file("shared/bake.js")}\n${file("premiere-uxp/host.js")}\nthis.api = { readSelection, applyToPremiere };`, context);
  const run = async (load, range, types = ["position", "scale"], records = []) => {
    const found = await context.api.readSelection(ppro);
    return context.api.applyToPremiere(ppro, found.project, found.params.filter((p) => types.includes(p.type)), load, range, records);
  };
  return { position, scale, state, run, undos: () => undo, read: () => context.api.readSelection(ppro) };
}

for (const inPoint of [0, 3600 * TPS]) {
  test(`Premiere: eases only the move under the playhead (in point ${inPoint / TPS}s)`, async () => {
    const w = world({ inPoint });
    const result = await w.run(payload(), "playhead");
    assert.ok(result.ok, result.message);
    assert.equal(w.scale.k.length, 2, "scale has no move at the playhead");
    const added = w.position.k.slice(2, -1);
    assert.ok(added.length > 5 && added.every((k) => k.t > inPoint + 25 * FRAME && k.mode === 2));
    assert.ok(added.every((k) => (k.t - inPoint) % FRAME === 0), "keyframes sit on whole frames");
    assert.equal(w.undos(), 1);
  });
}

test("Premiere: all moves, then again without piling up keyframes", async () => {
  const w = world(), records = [];
  assert.match((await w.run(payload({ curves: [bez(pop)] }), "all", undefined, records)).message, /3 moves/);
  assert.ok(Math.max(...w.scale.k.map((k) => k.v)) > 105);
  const before = [w.position.k.length, w.scale.k.length];
  await w.run(payload({ curves: [bez(pop)] }), "all", undefined, records);
  assert.deepEqual([w.position.k.length, w.scale.k.length], before);
  await w.run(payload({ step: 5 }), "all", undefined, records);
  assert.deepEqual(w.scale.k.map((k) => k.mode), [1, 1, 0]);
});

test("Premiere: lists only keyframed properties and reports problems", async () => {
  const w = world();
  assert.equal((await w.read()).params.map((p) => p.type).join(), "position,scale");
  w.state.playhead = 0;
  assert.equal((await w.run(payload(), "playhead")).ok, false);
  assert.match((await world({ drop: true }).run(payload(), "all")).message, /didn't keep/);
});

// ---------- After Effects panel window ----------
test("AE panel: shows the curve, answers the app once, and survives a half-written file", () => {
  const files = new Map(), root = "/data/com.smoothcurve.studio/bridge";
  let clock = Date.now(), task;
  class FakeFile {
    constructor(path) { this.path = path; }
    get exists() { return files.has(this.path); }
    get length() { return files.get(this.path).text.length; }
    get modified() { return new Date(files.get(this.path).at); }
    open(mode) { this.mode = mode; return true; }
    read() { return files.get(this.path).text; }
    write(text) { files.set(this.path, { text, at: clock }); return true; }
    close() {}
  }
  class Folder { constructor(path) { this.fsName = path; this.exists = true; } }
  Folder.userData = { fsName: "/data" };
  class Panel { constructor() { this.items = []; this.layout = { layout() {}, resize() {} }; } add(type, _, text) { const item = { type, text, notify() {} }; this.items.push(item); return item; } }
  const p = aeProp(T.OneD, [[1, 0], [2, 100]]);
  const comp = Object.assign(new CompItem(), { selectedProperties: [p], frameRate: 30 });
  const panel = new Panel(), global = {};
  const context = vm.createContext({
    app: { project: { activeItem: comp }, beginUndoGroup() {}, endUndoGroup() {}, cancelTask() {}, scheduleTask: (code) => { task = code; return 1; } },
    $: { global }, File: FakeFile, Folder, Panel, Window: class {}, panel, CompItem, KeyframeEase, Date: class extends Date { constructor(...a) { super(...(a.length ? a : [clock])); } },
    PropertyType: { PROPERTY: 10 }, PropertyValueType: T, KeyframeInterpolationType: I,
  });
  vm.runInContext(`(function () {${file("dist/SmoothCurve Studio.jsx")}}).call(panel)`, context);
  const tick = (ms = 400) => { clock += ms; vm.runInContext(task, context); };
  const send = (over) => files.set(`${root}/curve.json`, { text: JSON.stringify(payload({ name: "Say \"hi\"", sentAt: clock, applyId: 0, applyHost: null, ...over })), at: clock });
  const answer = () => JSON.parse(files.get(`${root}/ae.json`).text);

  tick();
  send(); tick();
  assert.equal(panel.items[1].text, "Say \"hi\"");
  files.set(`${root}/curve.json`, { text: '{"v":1,"na', at: clock }); tick();
  assert.equal(panel.items[1].text, "Say \"hi\"");
  files.set(`${root}/curve.json`, { text: '(function(){ $.global.bad = 1 })()', at: clock }); tick();
  assert.equal(global.bad, undefined, "only JSON is accepted");

  const id = clock;
  send({ applyId: id, applyHost: "ppro" }); tick();
  assert.equal(p.k[0].oe, null, "ignores the other host");
  send({ applyId: id, applyHost: "ae" }); tick();
  assert.ok(p.k[0].oe);
  p.k[0].oe = null;
  tick(); tick(3000);
  assert.equal(p.k[0].oe, null, "applies once");
  assert.deepEqual([answer().applyId, answer().ok, answer().message], [id, true, "Eased 1 move"]);
});

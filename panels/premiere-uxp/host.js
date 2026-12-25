// Everything that touches Premiere's API. Premiere can't report which
// keyframes are selected and can't set custom bezier handles, so this works on
// the selected clips' keyframed properties and writes the curve as keyframes.

const TICKS_PER_SECOND = 254016000000;

/** Reads a keyframe's value as a number or [x, y], or null for types that can't be eased. */
function readValue(raw) {
  let v = raw;
  while (v && typeof v === "object" && !Array.isArray(v) && "value" in v) v = v.value;
  if (typeof v === "number" && isFinite(v)) return v;
  if (v && typeof v === "object" && "x" in v && "y" in v) v = [v.x, v.y];
  return Array.isArray(v) && v.length === 2 && v.every(Number.isFinite) ? [v[0], v[1]] : null;
}

const MOTION = { 0: "position", 1: "scale", 2: "scale", 4: "rotation" };

/** Which of the app's targets a property belongs to. */
function classify(matchName, index, name) {
  if (matchName === "AE.ADBE Motion") return MOTION[index] || "effect";
  if (matchName === "AE.ADBE Opacity") return index === 0 ? "opacity" : "effect";
  if (matchName === "AE.ADBE Geometry2") {
    const found = ["position", "scale", "rotation", "opacity"].find((t) => name.toLowerCase().startsWith(t));
    if (found) return found;
  }
  return "effect";
}

/** Keyframed properties on the selected clips. */
async function readSelection(ppro) {
  const project = await ppro.Project.getActiveProject();
  const sequence = project && (await project.getActiveSequence());
  if (!sequence) return { project: null, params: [], clips: 0 };
  const selection = await sequence.getSelection();
  const items = selection ? await selection.getTrackItems() : [];
  const playhead = await sequence.getPlayerPosition();
  const ticksPerFrame = Number(await sequence.getTimebase());
  const params = [];
  let clips = 0;
  for (const item of items) {
    const chain = await item.getComponentChain();
    if (!chain) continue;
    clips++;
    const start = await item.getStartTime();
    const inPoint = await item.getInPoint();
    const speed = Math.abs(await item.getSpeed().catch(() => 1)) || 1;
    // Keyframe times count from the start of the source, not the timeline.
    const local = inPoint.ticksNumber + (playhead.ticksNumber - start.ticksNumber) * speed;
    for (let c = 0; c < chain.getComponentCount(); c++) {
      const component = chain.getComponentAtIndex(c);
      const matchName = await component.getMatchName();
      for (let p = 0; p < component.getParamCount(); p++) {
        const param = component.getParam(p);
        let times;
        try {
          if (!param || !param.isTimeVarying()) continue;
          times = param.getKeyframeListAsTickTimes();
          if (!times || times.length < 2 || readValue(param.getKeyframePtr(times[0])) === null) continue;
        } catch (e) {
          continue; // Some effect parameters (curves, masks) refuse to be read.
        }
        const type = classify(matchName, p, param.displayName);
        params.push({
          param, times, type, playhead: local, frame: ticksPerFrame * speed,
          name: param.displayName || type,
          key: `${matchName}/${p}`,
        });
      }
    }
  }
  return { project, params, clips };
}

/** Works out every change for one property. Nothing is written yet. */
function planParam(entry, payload, range, records) {
  const ticks = entry.times.map((t) => t.ticksNumber);
  const order = ticks.map((_, i) => i).sort((a, b) => ticks[a] - ticks[b]);
  const times = order.map((i) => entry.times[i]);
  const at = order.map((i) => ticks[i]);
  let pairs = scLogicalPairs(at.map((t) => t / TICKS_PER_SECOND), records);
  if (range === "playhead") {
    const slack = entry.frame / 2;
    const under = pairs.filter(([a, b]) => entry.playhead >= at[a] - slack && entry.playhead <= at[b] + slack);
    // Sitting on a shared keyframe means the move that starts there.
    pairs = under.slice(-1);
  }
  const luts = payload.curves.map((c) => c.lut);
  return pairs.map(([a, b]) => {
    const from = readValue(entry.param.getKeyframePtr(times[a]));
    const to = readValue(entry.param.getKeyframePtr(times[b]));
    const frames = Math.max(1, Math.round((at[b] - at[a]) / entry.frame));
    const picked = scBakeFrames(luts, frames, payload.step, payload.reduce).slice(1, -1);
    return {
      first: times[a],
      remove: times.slice(a + 1, b),
      add: picked.map((f) => ({
        ticks: Math.round(at[a] + ((at[b] - at[a]) * f) / frames),
        value: scBlend(from, to, luts, f / frames),
      })),
    };
  });
}

/** Applies the payload to the given properties as one undo step. */
async function applyToPremiere(ppro, project, entries, payload, range, records) {
  const modes = (ppro.Constants && ppro.Constants.InterpolationMode) || {};
  const mode = payload.step > 0 ? modes.HOLD : modes.LINEAR;
  const jobs = [];
  for (const entry of entries) for (const move of planParam(entry, payload, range, records)) jobs.push({ entry, move });
  if (!jobs.length) return { ok: false, message: "Put the playhead between two keyframes, or choose All keyframes." };

  // Premiere needs actions to be created inside the lock and the transaction.
  let committed = false;
  project.lockedAccess(() => {
    committed = project.executeTransaction((compound) => {
      for (const { entry, move } of jobs) {
        const { param } = entry;
        for (const time of move.remove) compound.addAction(param.createRemoveKeyframeAction(time, false));
        if (payload.step > 0) compound.addAction(param.createSetInterpolationAtKeyframeAction(move.first, mode, false));
        for (const { ticks, value } of move.add) {
          const key = param.createKeyframe(Array.isArray(value) ? new ppro.PointF(value[0], value[1]) : value);
          key.position = ppro.TickTime.createWithTicks(String(ticks));
          if (mode !== undefined) key.setTemporalInterpolationMode(mode);
          compound.addAction(param.createAddKeyframeAction(key));
        }
      }
    }, "Apply SmoothCurve");
  });
  if (committed === false) return { ok: false, message: "Premiere refused the change. Check that the track isn't locked." };

  // Read the keyframes back, because Premiere can report success and still drop them.
  for (const { entry, move } of jobs) {
    const have = entry.param.getKeyframeListAsTickTimes().map((t) => t.ticksNumber);
    const missing = move.add.some(({ ticks }) => !have.some((t) => Math.abs(t - ticks) < entry.frame / 2));
    if (missing) return { ok: false, message: `Premiere didn't keep the keyframes on ${entry.name}. Undo, then try the same move with the Transform effect.` };
    scRemember(records, move.add.map(({ ticks }) => ticks / TICKS_PER_SECOND));
  }
  return { ok: true, message: `Eased ${jobs.length} ${jobs.length === 1 ? "move" : "moves"}. Undo reverts it in one step.` };
}

if (typeof module !== "undefined" && module.exports) module.exports = { readValue, classify, readSelection, planParam, applyToPremiere };

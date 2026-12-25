// Applies a SmoothCurve payload to the selected keyframes in After Effects.
// Uses native eases when After Effects can express the curve, and baked
// keyframes when it can't (springs, stepped motion, overshoot along a path).

function scAeIsSpatial(prop) {
  var t = prop.propertyValueType;
  return t === PropertyValueType.TwoD_SPATIAL || t === PropertyValueType.ThreeD_SPATIAL;
}

function scAeIsUsable(prop) {
  if (prop.propertyType !== PropertyType.PROPERTY || prop.numKeys < 2) return false;
  var t = prop.propertyValueType;
  return t === PropertyValueType.OneD || t === PropertyValueType.TwoD || t === PropertyValueType.ThreeD ||
    t === PropertyValueType.COLOR || scAeIsSpatial(prop);
}

function scAeDistance(a, b) {
  var sum = 0;
  for (var i = 0; i < a.length; i++) sum += (a[i] - b[i]) * (a[i] - b[i]);
  return Math.sqrt(sum);
}

/** The motion path between two keyframes as points with running length, or null if it's straight. */
function scAePath(prop, t0, t1, v0, v1) {
  var points = [v0], lengths = [0], total = 0, direct = scAeDistance(v0, v1), curved = false;
  for (var i = 1; i <= 200; i++) {
    var p = i === 200 ? v1 : prop.valueAtTime(t0 + (t1 - t0) * i / 200, true);
    total += scAeDistance(points[i - 1], p);
    points.push(p);
    lengths.push(total);
    // Distance from the straight line, so overshoot along a line isn't mistaken for a curve.
    if (direct > 0) {
      var dot = 0;
      for (var d = 0; d < p.length; d++) dot += (p[d] - v0[d]) * (v1[d] - v0[d]);
      var u = dot / (direct * direct), foot = [];
      for (d = 0; d < p.length; d++) foot.push(v0[d] + (v1[d] - v0[d]) * u);
      if (scAeDistance(p, foot) > Math.max(0.5, direct * 0.005)) curved = true;
    } else if (scAeDistance(p, v0) > 0.5) curved = true;
  }
  return { points: points, lengths: lengths, total: curved ? total : direct, curved: curved };
}

function scAePointOnPath(path, progress) {
  var want = progress * path.total, i = 1;
  while (i < path.lengths.length - 1 && path.lengths[i] < want) i++;
  // Past either end this keeps going in the direction of the last segment.
  while (i < path.lengths.length - 1 && path.lengths[i] === path.lengths[i - 1]) i++;
  while (i > 1 && path.lengths[i] === path.lengths[i - 1]) i--;
  var span = path.lengths[i] - path.lengths[i - 1] || 1;
  var u = (want - path.lengths[i - 1]) / span, a = path.points[i - 1], b = path.points[i], out = [];
  for (var d = 0; d < a.length; d++) out.push(a[d] + (b[d] - a[d]) * u);
  return out;
}

/** Can After Effects draw this with ordinary ease handles? */
function scAeIsNative(payload, spatial, isColor) {
  if (payload.step > 0 || isColor) return false;
  for (var i = 0; i < payload.curves.length; i++) if (!payload.curves[i].p) return false;
  if (!spatial) return true;
  if (payload.separated) return false;
  // Speed along a motion path can't go negative, so no overshoot there.
  var lut = payload.curves[0].lut;
  for (i = 0; i < lut.length; i++) if (lut[i] < -0.0005 || lut[i] > 1.0005) return false;
  for (i = 1; i < lut.length; i++) if (lut[i] < lut[i - 1] - 0.0005) return false;
  return true;
}

function scAeEase(prop, a, b, payload, spatial, path) {
  var t0 = prop.keyTime(a), t1 = prop.keyTime(b), v0 = prop.keyValue(a), v1 = prop.keyValue(b);
  var dims = prop.keyOutTemporalEase(a).length, out = [], into = [];
  for (var d = 0; d < dims; d++) {
    var p = payload.curves[Math.min(d, payload.curves.length - 1)].p;
    var delta = spatial ? path.total : (typeof v0 === "number" ? v1 - v0 : v1[d] - v0[d]);
    var rate = delta / (t1 - t0);
    var x1 = Math.max(0.001, Math.min(1, p[0])), x2 = Math.max(0.001, Math.min(1, 1 - p[2]));
    var s1 = p[1] / x1 * rate, s2 = (1 - p[3]) / x2 * rate;
    if (spatial) { s1 = Math.max(0, s1); s2 = Math.max(0, s2); }
    out.push(new KeyframeEase(s1, x1 * 100));
    into.push(new KeyframeEase(s2, x2 * 100));
  }
  if (payload.direction !== "in") {
    prop.setTemporalContinuousAtKey(a, false);
    prop.setTemporalAutoBezierAtKey(a, false);
    prop.setInterpolationTypeAtKey(a, prop.keyInInterpolationType(a), KeyframeInterpolationType.BEZIER);
    prop.setTemporalEaseAtKey(a, prop.keyInTemporalEase(a), out);
  }
  if (payload.direction !== "out") {
    prop.setTemporalContinuousAtKey(b, false);
    prop.setTemporalAutoBezierAtKey(b, false);
    prop.setInterpolationTypeAtKey(b, KeyframeInterpolationType.BEZIER, prop.keyOutInterpolationType(b));
    prop.setTemporalEaseAtKey(b, into, prop.keyOutTemporalEase(b));
  }
}

function scAeBake(prop, a, b, payload, spatial, path, frameRate, records) {
  var LINEAR = KeyframeInterpolationType.LINEAR, HOLD = KeyframeInterpolationType.HOLD;
  var t0 = prop.keyTime(a), t1 = prop.keyTime(b), v0 = prop.keyValue(a), v1 = prop.keyValue(b);
  var frames = Math.max(1, Math.round((t1 - t0) * frameRate)), luts = [], times = [], values = [], i;
  for (i = 0; i < payload.curves.length; i++) luts.push(payload.curves[i].lut);
  var picked = scBakeFrames(luts, frames, payload.step, payload.reduce), hold = payload.step > 0;
  for (i = 1; i < picked.length - 1; i++) {
    var x = picked[i] / frames;
    times.push(t0 + (t1 - t0) * x);
    values.push(spatial && path.curved && !payload.separated ?
      scAePointOnPath(path, scValue(luts[0], x)) : scBlend(v0, v1, luts, x));
  }
  if (spatial) {
    // The baked points already follow the path, so the spans between them are straight.
    var zero = [], inA = prop.keyInSpatialTangent(a), outB = prop.keyOutSpatialTangent(b);
    for (i = 0; i < v0.length; i++) zero.push(0);
    prop.setSpatialContinuousAtKey(a, false);
    prop.setSpatialAutoBezierAtKey(a, false);
    prop.setSpatialTangentsAtKey(a, inA, zero);
    prop.setSpatialContinuousAtKey(b, false);
    prop.setSpatialAutoBezierAtKey(b, false);
    prop.setSpatialTangentsAtKey(b, zero, outB);
  }
  if (times.length) prop.setValuesAtTimes(times, values);
  b = a + times.length + 1;
  for (i = a + 1; i < b; i++) {
    prop.setInterpolationTypeAtKey(i, hold ? HOLD : LINEAR, hold ? HOLD : LINEAR);
    if (spatial) {
      prop.setSpatialContinuousAtKey(i, false);
      prop.setSpatialAutoBezierAtKey(i, false);
      prop.setSpatialTangentsAtKey(i, zero, zero);
    }
  }
  prop.setInterpolationTypeAtKey(a, prop.keyInInterpolationType(a), hold ? HOLD : LINEAR);
  prop.setInterpolationTypeAtKey(b, hold ? HOLD : LINEAR, prop.keyOutInterpolationType(b));
  scRemember(records, times);
  return b;
}

/** Eases every selected pair of keyframes. Returns { ok, message }. `records` is updated in place. */
function scAeApply(payload, records) {
  var comp = app.project ? app.project.activeItem : null;
  if (!comp || !(comp instanceof CompItem)) return { ok: false, message: "Open a composition and select some keyframes first." };
  var props = comp.selectedProperties, done = 0, baked = 0, touched = 0;
  app.beginUndoGroup("Apply SmoothCurve");
  try {
    for (var n = 0; n < props.length; n++) {
      var prop = props[n];
      if (!scAeIsUsable(prop)) continue;
      var selected = prop.selectedKeys, times = [], ends = [], i, k;
      if (selected.length < 2) continue;
      for (i = 1; i <= prop.numKeys; i++) times.push(prop.keyTime(i));
      var pairs = scLogicalPairs(times, records), spatial = scAeIsSpatial(prop);
      var native = scAeIsNative(payload, spatial, prop.propertyValueType === PropertyValueType.COLOR);
      touched++;
      // Last to first, so adding and removing keyframes doesn't shift the ones still to do.
      for (var j = pairs.length - 1; j >= 0; j--) {
        var a = pairs[j][0] + 1, b = pairs[j][1] + 1, count = 0;
        for (k = 0; k < selected.length; k++) if (selected[k] >= a && selected[k] <= b) count++;
        if (count < 2) continue;
        var path = spatial ? scAePath(prop, prop.keyTime(a), prop.keyTime(b), prop.keyValue(a), prop.keyValue(b)) : null;
        var innerCount = b - a - 1;
        ends.push(prop.keyTime(a), prop.keyTime(b));
        for (i = b - 1; i > a; i--) prop.removeKey(i);
        b = a + 1;
        // A curved path that was baked only survives as its baked points, so bake it again.
        var rebake = path && path.curved && innerCount > 0;
        if (native && !rebake) scAeEase(prop, a, b, payload, spatial, path);
        else { scAeBake(prop, a, b, payload, spatial, path, comp.frameRate, records); baked++; }
        done++;
      }
      // Leave the real keyframes selected so the curve can be tweaked and applied again.
      for (i = 1; i <= prop.numKeys; i++) {
        var keepSelected = false;
        for (k = 0; k < ends.length; k++) if (Math.abs(prop.keyTime(i) - ends[k]) < 0.0001) keepSelected = true;
        prop.setSelectedAtKey(i, keepSelected);
      }
    }
  } finally {
    app.endUndoGroup();
  }
  if (!done) return { ok: false, message: touched ? "Select keyframes that sit next to each other." : "Select at least two keyframes in the timeline first." };
  return { ok: true, message: "Eased " + done + (done === 1 ? " move" : " moves") + (baked ? " with baked keyframes" : "") };
}

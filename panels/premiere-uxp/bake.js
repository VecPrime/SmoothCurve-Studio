// Shared by the Premiere and After Effects panels. Written in ES3 because
// After Effects scripting is ES3. Same baking algorithm as curve_math.rs.
var SC_TOLERANCE = 0.0005;
var SC_TIME_EPS = 0.002;

/** Curve value at x (0..1), read from the evenly spaced table the app sends. */
function scValue(lut, x) {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  var at = x * (lut.length - 1);
  var i = Math.floor(at);
  return lut[i] + (lut[i + 1] - lut[i]) * (at - i);
}

function scSimplify(y, a, b, keep) {
  var worst = 0, at = 0;
  for (var i = a + 1; i < b; i++) {
    var error = Math.abs(y[i] - (y[a] + (y[b] - y[a]) * (i - a) / (b - a)));
    if (error > worst) { worst = error; at = i; }
  }
  if (worst > SC_TOLERANCE) {
    keep[at] = true;
    scSimplify(y, a, at, keep);
    scSimplify(y, at, b, keep);
  }
}

/**
 * Frames that need a keyframe, first and last included. With several curves
 * (separate X/Y/Z) a frame is kept if any of them needs it.
 */
function scBakeFrames(luts, frames, step, reduce) {
  var keep = {}, i, out = [];
  if (step > 0) {
    for (i = 0; i < frames; i += step) keep[i] = true;
  } else if (!reduce) {
    for (i = 0; i < frames; i++) keep[i] = true;
  } else {
    for (var c = 0; c < luts.length; c++) {
      var y = [];
      for (i = 0; i <= frames; i++) y.push(scValue(luts[c], i / frames));
      var anchors = [0];
      for (i = 1; i < frames; i++) {
        var peak = y[i] >= y[i - 1] && y[i] > y[i + 1];
        var dip = y[i] <= y[i - 1] && y[i] < y[i + 1];
        if (i === 1 || i === frames - 1 || peak || dip) anchors.push(i);
      }
      anchors.push(frames);
      for (i = 0; i < anchors.length; i++) keep[anchors[i]] = true;
      for (i = 1; i < anchors.length; i++) scSimplify(y, anchors[i - 1], anchors[i], keep);
    }
  }
  keep[frames] = true;
  for (i = 0; i <= frames; i++) if (keep[i]) out.push(i);
  return out;
}

/** Blend two keyframe values (number or array). Each dimension can use its own curve. */
function scBlend(from, to, luts, x) {
  if (typeof from === "number") return from + (to - from) * scValue(luts[0], x);
  var out = [];
  for (var d = 0; d < from.length; d++) {
    out.push(from[d] + (to[d] - from[d]) * scValue(luts[Math.min(d, luts.length - 1)], x));
  }
  return out;
}

/**
 * Finds runs of keyframes that an earlier Apply baked, so applying again
 * replaces them and does not ease between the baked keyframes. `records` holds
 * the in-between times of past bakes; matching only those means a run is still
 * recognised after its first or last keyframe has been moved.
 * Returns [first, last] index pairs, one per real pair of keyframes.
 */
function scLogicalPairs(times, records) {
  var pairs = [], i = 0;
  while (i < times.length - 1) {
    var end = i + 1;
    for (var r = 0; r < records.length; r++) {
      var inner = records[r];
      var last = i + inner.length + 1;
      if (last <= end || last >= times.length) continue;
      var match = true;
      for (var k = 0; k < inner.length; k++) {
        if (Math.abs(times[i + 1 + k] - inner[k]) > SC_TIME_EPS) { match = false; break; }
      }
      if (match) end = last;
    }
    pairs.push([i, end]);
    i = end;
  }
  return pairs;
}

/** Remember a bake. Keeps the newest 400. */
function scRemember(records, inner) {
  if (inner.length) records.push(inner);
  while (records.length > 400) records.shift();
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { scValue: scValue, scBakeFrames: scBakeFrames, scBlend: scBlend, scLogicalPairs: scLogicalPairs, scRemember: scRemember };
}

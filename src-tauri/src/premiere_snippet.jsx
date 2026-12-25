// /*NAME*/ for Premiere Pro (ExtendScript).
// Select a clip whose property already has keyframes, then run this from the
// ExtendScript debugger. It eases every pair of keyframes. The SmoothCurve
// panel does the same job with a single undo step, so prefer that if you can.
(function () {
/*BAKE*/
  var payload = /*PAYLOAD*/;
  var sequence = app.project.activeSequence;
  var clips = sequence ? sequence.getSelection() : [];
  var LINEAR = 0, HOLD = 4, luts = [], done = 0, i;
  for (i = 0; i < payload.curves.length; i++) luts.push(payload.curves[i].lut);

  function targetOf(component, index) {
    if (component.matchName === "AE.ADBE Motion") return { 0: "position", 1: "scale", 2: "scale", 4: "rotation" }[index] || "effect";
    if (component.matchName === "AE.ADBE Opacity") return "opacity";
    return "effect";
  }
  function wanted(name) {
    for (var t = 0; t < payload.targets.length; t++) if (payload.targets[t] === name) return true;
    return false;
  }
  function usable(value) { return typeof value === "number" || (value instanceof Array && value.length === 2); }

  for (var c = 0; c < clips.length; c++) {
    for (var k = 0; k < clips[c].components.numItems; k++) {
      var component = clips[c].components[k];
      for (var p = 0; p < component.properties.numItems; p++) {
        var param = component.properties[p];
        if (!wanted(targetOf(component, p)) || !param.areKeyframesSupported() || !param.isTimeVarying()) continue;
        var keys = param.getKeys();
        if (!keys || keys.length < 2 || !usable(param.getValueAtKey(keys[0]))) continue;
        for (var j = keys.length - 2; j >= 0; j--) {
          var t0 = keys[j].seconds, t1 = keys[j + 1].seconds;
          var from = param.getValueAtKey(keys[j]), to = param.getValueAtKey(keys[j + 1]);
          var frames = Math.max(1, Math.round((t1 - t0) * 254016000000 / Number(sequence.timebase)));
          var picked = scBakeFrames(luts, frames, payload.step, payload.reduce);
          if (payload.step > 0) param.setInterpolationTypeAtKey(keys[j], HOLD, false);
          for (i = 1; i < picked.length - 1; i++) {
            var time = new Time();
            time.seconds = t0 + (t1 - t0) * picked[i] / frames;
            param.addKey(time);
            param.setValueAtKey(time, scBlend(from, to, luts, picked[i] / frames), 1);
            param.setInterpolationTypeAtKey(time, payload.step > 0 ? HOLD : LINEAR, false);
          }
          done++;
        }
      }
    }
  }
  if (!done) alert("Select a clip with at least two keyframes on: " + payload.targets.join(", "));
})();

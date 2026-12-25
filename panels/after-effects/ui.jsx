// Dockable panel: shows the app's current curve, applies it, and listens for
// Apply clicks made in SmoothCurve Studio. Talks to the app through small
// files in the app's data folder.
(function (host) {
  var folder = new Folder(Folder.userData.fsName + "/com.smoothcurve.studio/bridge");
  var state = { payload: null, records: [], handled: 0, stamp: 0, beat: 0, last: { ok: true, message: "" } };

  function read(name) {
    var file = new File(folder.fsName + "/" + name), text = null;
    if (!file.exists) return null;
    file.encoding = "UTF-8";
    if (file.open("r")) { text = file.read(); file.close(); }
    return text;
  }

  function write(name, text) {
    try {
      if (!folder.exists) folder.create();
      var file = new File(folder.fsName + "/" + name);
      file.encoding = "UTF-8";
      if (!file.open("w")) return false;
      var ok = file.write(text);
      file.close();
      return ok;
    } catch (e) { return false; }
  }

  // Only plain JSON gets through: strings are stripped, then anything but JSON punctuation and numbers fails.
  function parse(text) {
    if (!text) return null;
    var bare = text.replace(/"(?:[^"\\\r\n]|\\.)*"/g, "0").replace(/true|false|null/g, "0");
    if (/[^\d\s,:{}\[\]+\-.eE]/.test(bare)) return null;
    try { return eval("(" + text + ")"); } catch (e) { return null; }
  }

  function quote(text) {
    return '"' + String(text).replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/[\r\n]+/g, " ") + '"';
  }

  /** Tells the app this panel is open, and how the last Apply went. */
  function heartbeat() {
    var body = '{"host":"ae","seen":' + new Date().getTime() +
      ',"applyId":' + state.handled + ',"ok":' + state.last.ok +
      ',"message":' + quote(state.last.message) + "}";
    return write("ae.json", body);
  }

  function saveRecords() {
    var rows = [];
    for (var i = 0; i < state.records.length; i++) rows.push("[" + state.records[i].join(",") + "]");
    write("ae-baked.json", "[" + rows.join(",") + "]");
  }

  var win = host instanceof Panel ? host : new Window("palette", "SmoothCurve Studio", undefined, { resizeable: true });
  win.orientation = "column";
  win.alignChildren = ["fill", "top"];
  win.margins = 12;
  win.spacing = 8;
  var graph = win.add("group");
  graph.preferredSize = [200, 130];
  graph.alignment = ["fill", "top"];
  var title = win.add("statictext", undefined, "Waiting for SmoothCurve Studio");
  var button = win.add("button", undefined, "Apply to selected keyframes");
  var note = win.add("statictext", undefined, "Open the app and pick a curve.", { multiline: true });
  note.preferredSize = [200, 48];

  graph.onDraw = function () {
    var g = this.graphics, w = this.size[0], h = this.size[1], pad = 10, i, c;
    g.rectPath(0, 0, w, h);
    g.fillPath(g.newBrush(g.BrushType.SOLID_COLOR, [0.07, 0.08, 0.1, 1]));
    if (!state.payload) return;
    var low = 0, high = 1;
    for (c = 0; c < state.payload.curves.length; c++) {
      var all = state.payload.curves[c].lut;
      for (i = 0; i < all.length; i += 8) { low = Math.min(low, all[i]); high = Math.max(high, all[i]); }
    }
    for (c = 0; c < state.payload.curves.length; c++) {
      var lut = state.payload.curves[c].lut;
      g.newPath();
      for (i = 0; i <= 96; i++) {
        var x = pad + (w - pad * 2) * i / 96;
        var y = h - pad - (h - pad * 2) * (scValue(lut, i / 96) - low) / (high - low);
        if (i) g.lineTo(x, y); else g.moveTo(x, y);
      }
      g.strokePath(g.newPen(g.PenType.SOLID_COLOR, [0, 0.48, 1, c ? 0.5 : 1], 2));
    }
  };

  function apply() {
    var result;
    if (!state.payload) result = { ok: false, message: "Open SmoothCurve Studio and pick a curve first." };
    else {
      try { result = scAeApply(state.payload, state.records); }
      catch (e) { result = { ok: false, message: "After Effects couldn't apply this: " + e.message }; }
    }
    state.last = result;
    note.text = result.message;
    saveRecords();
    if (!heartbeat()) {
      note.text = result.message + " To show results in the app, turn on Preferences > Scripting & Expressions > Allow Scripts to Write Files and Access Network.";
    }
    return result;
  }
  button.onClick = apply;

  function tick() {
    var file = new File(folder.fsName + "/curve.json"), now = new Date().getTime();
    if (file.exists) {
      var stamp = file.modified.getTime() + file.length;
      // File times only have one-second precision, so recheck for a moment after a change.
      if (stamp !== state.stamp || now - file.modified.getTime() < 2500) {
        state.stamp = stamp;
        var next = parse(read("curve.json"));
        if (next && next.v === 1) {
          var first = !state.payload;
          var changed = first || next.sentAt !== state.payload.sentAt;
          state.payload = next;
          if (changed) {
            title.text = next.name;
            if (first) note.text = "Select two or more keyframes, then apply.";
            try { graph.notify("onDraw"); } catch (e) {}
          }
          if (next.applyHost === "ae" && next.applyId > state.handled && now - next.applyId < 10000) {
            state.handled = next.applyId;
            apply();
            return;
          }
        }
      }
    }
    if (now - state.beat > 2000) { state.beat = now; heartbeat(); }
  }

  state.records = parse(read("ae-baked.json")) || [];
  if ($.global.smoothCurveTask) app.cancelTask($.global.smoothCurveTask);
  // A failed tick must not raise a dialog twice a second.
  $.global.smoothCurveTick = function () { try { tick(); } catch (e) {} };
  $.global.smoothCurveTask = app.scheduleTask("$.global.smoothCurveTick()", 400, true);
  win.onClose = function () { app.cancelTask($.global.smoothCurveTask); };
  win.onResizing = win.onResize = function () { this.layout.resize(); };
  if (win instanceof Window) { win.center(); win.show(); } else { win.layout.layout(true); }
})(this);

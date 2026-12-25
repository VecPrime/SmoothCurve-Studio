# SmoothCurve Studio

Desktop keyframe curve editor with a live preview, plus panels that apply the curve inside Premiere Pro and After Effects. Built with Tauri v2, Rust and React.

![SmoothCurve Studio](docs/screenshot.png)

**Early version.** The app runs, but the panels have only been tested against stand-ins, not the real Premiere and After Effects. Reports are welcome in Issues.

## Run and build (Windows)

You need [Node 22+](https://nodejs.org), [Rust 1.94+](https://rustup.rs) and the Visual Studio C++ Build Tools.

```
npm install
npm run tauri dev      # run it
npm run tauri build    # installer in src-tauri/target/release/bundle/nsis
```

`.github/workflows/build.yml` builds the same installer on every push. Download it from the run in the Actions tab, or push a tag like `v0.1.0` to publish it under Releases.

Tests:

```
cd src-tauri && cargo test    # maths, exports, storage, panel link
npm test                      # panels, against stand-ins for Adobe's scripting objects
```

## Panels

Click **Connect Premiere or After Effects** in the app.

**After Effects:** Install panel copies one file. Restart After Effects, then open Window > SmoothCurve Studio.jsx. Turn on Preferences > Scripting & Expressions > Allow Scripts to Write Files and Access Network, or the app can't tell that the panel is open. To install by hand, choose Save file, then File > Scripts > Install ScriptUI Panel in After Effects.

**Premiere (25.6 or later):** Install panel hands a `.ccx` plugin to Creative Cloud. The plugin isn't signed by Adobe, so expect a warning. If Creative Cloud refuses it, turn on Preferences > Plugins > Enable developer mode in Premiere and load `panels/premiere-uxp` with Adobe's UXP Developer Tool.

### What each host can do

| | After Effects | Premiere |
|---|---|---|
| Works on | Selected keyframes | Selected clips: the move at the playhead, or every move |
| Bezier curves | Real ease handles | Baked keyframes |
| Springs, stepped motion | Baked keyframes | Baked keyframes |
| Overshoot on Position | Baked keyframes | Baked keyframes |

Premiere's plugin API can't report selected keyframes or set custom handles, which is why it differs. Applying again replaces the earlier bake. If you edit the baked keyframes by hand, undo or delete them before applying again.

## How it fits together

- `src-tauri/src/curve_math.rs`: bezier and spring solving, speed, baking
- `src-tauri/src/export.rs`: code export and the data sent to panels
- `src-tauri/src/presets.rs`: presets, history, preferences
- `src-tauri/src/bridge.rs`: link to the panels and their installers
- `src/`: interface. `src/lib/curves.ts` also solves beziers so dragging redraws without waiting for Rust; tests hold the two to the same values
- `panels/`: both panels. `npm run panels` assembles them into `panels/dist`, which the app embeds

The app and panels share a folder, `%APPDATA%\com.smoothcurve.studio\bridge`. There is no network port.

## Shortcuts

- `Shift` + drag: keep a handle flat, so that side can't overshoot
- `Alt` + drag: ignore snapping, and move one handle when Link handles is on
- Arrow keys on a handle: 1% steps, or 10% with `Shift`
- `Space`: play or pause

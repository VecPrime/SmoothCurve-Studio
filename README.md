<div align="center">

<img src="src-tauri/icons/128x128.png" width="88" alt="">

# SmoothCurve Studio

**See how a keyframe curve feels before you use it.**

A Windows curve editor for video editors, with a live preview and panels for After Effects and Premiere Pro.

[![Windows build](https://github.com/VecPrime/SmoothCurve-Studio/actions/workflows/build.yml/badge.svg)](https://github.com/VecPrime/SmoothCurve-Studio/actions/workflows/build.yml)

<img src="docs/demo.gif" width="800" alt="Dragging a curve handle while the preview updates, then choosing a preset and switching to a spring">

</div>

> [!NOTE]
> **Early version.** The panels have only been tested against simulated versions of After Effects and Premiere so far. If something breaks, please [open an issue](https://github.com/VecPrime/SmoothCurve-Studio/issues).

## Features

**Shape the curve**
- Drag bezier handles, with snapping and exact number fields
- Springs with stiffness, damping and mass
- Anticipation, overshoot, and stepped motion on 2s, 3s or 4s
- Mirror, flip, swap or reset in one click
- A separate curve for each axis of Position or Scale

**Feel it first**
- Preview it as a move, scale, spin, fade, all of them together, or a title card
- Ghost frames show the speed: close together is slow, far apart is fast
- Compare side by side with linear, ease in-out, or a curve you pinned
- A speed graph behind the curve shows sudden jumps

**Reuse it**
- 19 presets that play when you hover over them
- Save, tag, search, import and export your own
- Your last 8 curves, one click away
- Copy as CSS, Framer Motion, SwiftUI, JSON, or an After Effects or Premiere script

<img src="docs/screenshot.png" alt="The full window: curve editor on the left, a preview compared with linear in the middle, presets on the right">

## Get the app

There's no release yet. To try the latest build:

1. Open the [latest successful build](https://github.com/VecPrime/SmoothCurve-Studio/actions/workflows/build.yml?query=branch%3Amain+is%3Asuccess) and click the top run. You need to be signed in to GitHub.
2. Download **SmoothCurve-Studio-installer** at the bottom of the page, unzip it and run the installer.

The app isn't signed, so Windows may show a warning. Once a release is out, the app will tell you about newer versions and can update itself.

## Connect your editor

The app works by itself. To apply curves straight to your keyframes, click **Connect Premiere or After Effects** and install the panel for your editor.

<details>
<summary><b>After Effects</b></summary>

1. Click **Install panel**, then restart After Effects.
2. Turn on **Preferences > Scripting & Expressions > Allow Scripts to Write Files and Access Network**. Without it, the app can't tell that the panel is open.
3. Open **Window > SmoothCurve Studio.jsx**.
4. Select two or more keyframes and click **Apply to After Effects** in the app.

To install it by hand, choose **Save file** in the app, then use **File > Scripts > Install ScriptUI Panel** in After Effects.

</details>

<details>
<summary><b>Premiere Pro (25.6 or later)</b></summary>

1. Click **Install panel** and accept the prompt from Creative Cloud. The plugin isn't signed by Adobe, so expect a warning.
2. Open **Window > UXP Plugins > SmoothCurve Studio**.
3. Select a clip that has at least two keyframes and put the playhead between them.
4. Click **Apply to Premiere** in the app.

If Creative Cloud refuses the plugin, turn on **Preferences > Plugins > Enable developer mode** in Premiere and load the `panels/premiere-uxp` folder with Adobe's UXP Developer Tool.

</details>

| | After Effects | Premiere Pro |
|---|---|---|
| **Works on** | The keyframes you select | The clip you select: the move at the playhead, or every move |
| **Bezier curves** | Real ease handles you can edit | Baked keyframes |
| **Springs and stepped motion** | Baked keyframes | Baked keyframes |
| **Overshoot on Position** | Baked keyframes | Baked keyframes |

Premiere doesn't let plugins see which keyframes are selected or set custom handles, so the curve is written as extra keyframes. Applying again replaces them. If you've edited them by hand, undo or delete them first.

## Shortcuts

| Keys | What it does |
|---|---|
| <kbd>Shift</kbd> + drag | Keeps the handle flat, so that side can't overshoot |
| <kbd>Alt</kbd> + drag | Ignores snapping, and moves one handle when they're linked |
| Arrow keys on a handle | Moves it 1%, or 10% with <kbd>Shift</kbd> |
| <kbd>Space</kbd> | Plays or pauses the preview |

## Build it yourself

You need [Node 22+](https://nodejs.org), [Rust 1.94+](https://rustup.rs) and the Visual Studio C++ Build Tools.

```sh
npm install
npm run tauri dev      # run it
npm run tauri build    # build the installer
```

Run the tests with `npm test`, and `cargo test` inside `src-tauri`.

<details>
<summary><b>Publishing a release</b></summary>

1. Add the update signing key once, as a repository secret named `TAURI_SIGNING_PRIVATE_KEY`. It has to match the public key in `src-tauri/tauri.conf.json`.
2. Raise the version in `package.json`, and add a section for it to `CHANGELOG.md`. The app shows that text when it offers the update.
3. Publish a release with a matching new tag, such as `v0.3.0`, or push that tag. GitHub builds and signs the installer, then adds it to the release with the notes.

</details>

<details>
<summary><b>How the code is organized</b></summary>

Built with Tauri v2, Rust, React, Tailwind CSS and Framer Motion.

| Path | What's there |
|---|---|
| `src/` | The interface |
| `src-tauri/src/curve_math.rs` | Bezier and spring solving, speed, keyframe baking |
| `src-tauri/src/export.rs` | Code export and the data sent to the panels |
| `src-tauri/src/presets.rs` | Presets, history and preferences |
| `src-tauri/src/bridge.rs` | The link to the panels, and their installers |
| `src-tauri/src/updates.rs` | Finding and installing new versions |
| `panels/` | Both panels. `npm run panels` packs them into `panels/dist`, which the app includes |

The app and the panels talk through files in `%APPDATA%\com.smoothcurve.studio\bridge`, so no network port is opened.

`src/lib/curves.ts` also solves curves, so dragging redraws without waiting for Rust. The tests check that both give the same values.

</details>

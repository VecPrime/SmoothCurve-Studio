// Draws the preview object and its ghost trail on a canvas.
import type { PreviewKind } from "./store";
import { clamp } from "./curves";

/** Eased progress for X, Y and Z at a time. All three match unless axes are separate. */
export type Eased = (progress: number) => [number, number, number];

interface Scene {
  kind: PreviewKind; eased: Eased; progress: number; frames: number; ghosts: boolean; separated: boolean; color: string;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const MAX_GHOSTS: Record<PreviewKind, number> = { position: 48, scale: 14, rotation: 24, opacity: 24, combined: 16, card: 8 };

export function drawScene(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, scene: Scene) {
  g.save();
  g.beginPath();
  g.rect(x, y, w, h);
  g.clip();
  g.translate(x, y);
  if (scene.kind === "position" || scene.kind === "combined") drawTrack(g, w, h, scene);
  if (scene.ghosts) {
    const every = Math.max(1, Math.ceil(scene.frames / MAX_GHOSTS[scene.kind]));
    for (let f = 0; f <= scene.frames; f += every) {
      const at = f / scene.frames;
      if (scene.kind === "opacity") drawSwatch(g, w, h, at, scene);
      else drawObject(g, w, h, scene.eased(at), scene, at <= scene.progress ? 0.2 : 0.09, true);
    }
  }
  drawObject(g, w, h, scene.eased(scene.progress), scene, 1, false);
  g.restore();
}

const trackY = (h: number, scene: Scene, v: number) => (scene.separated && scene.kind === "position" ? lerp(h * 0.74, h * 0.26, v) : h / 2);
const trackX = (w: number, v: number) => lerp(w * 0.2, w * 0.8, v);

function drawTrack(g: CanvasRenderingContext2D, w: number, h: number, scene: Scene) {
  g.strokeStyle = "rgba(255,255,255,0.14)";
  g.lineWidth = 1;
  g.beginPath();
  if (scene.separated && scene.kind === "position") {
    // With separate axes the path itself bends, so draw the route it takes.
    for (let i = 0; i <= 80; i++) {
      const [vx, vy] = scene.eased(i / 80);
      g.lineTo(trackX(w, vx), trackY(h, scene, vy));
    }
  } else {
    g.moveTo(trackX(w, 0), h / 2);
    g.lineTo(trackX(w, 1), h / 2);
  }
  for (const v of [0, 1]) {
    g.moveTo(trackX(w, v), trackY(h, scene, v) - 7);
    g.lineTo(trackX(w, v), trackY(h, scene, v) + 7);
  }
  g.stroke();
}

/** Opacity has no path to trail along, so its ghosts are a strip of frames. */
function drawSwatch(g: CanvasRenderingContext2D, w: number, h: number, at: number, scene: Scene) {
  const x = lerp(w * 0.12, w * 0.88, at), y = h - 20;
  g.globalAlpha = clamp(scene.eased(at)[0], 0, 1) * (at <= scene.progress ? 0.95 : 0.4);
  g.fillStyle = scene.color;
  g.beginPath();
  g.arc(x, y, 5, 0, Math.PI * 2);
  g.fill();
  g.globalAlpha = at <= scene.progress ? 0.5 : 0.2;
  g.strokeStyle = "#fff";
  g.lineWidth = 1;
  g.stroke();
}

function drawObject(g: CanvasRenderingContext2D, w: number, h: number, [vx, vy, vz]: [number, number, number], scene: Scene, alpha: number, ghost: boolean) {
  const size = Math.min(w * 0.4, h * 0.58);
  g.save();
  g.globalAlpha = alpha;
  g.fillStyle = scene.color;
  g.strokeStyle = scene.color;
  g.lineWidth = 1.5;
  const paint = () => (ghost ? g.stroke() : g.fill());

  switch (scene.kind) {
    case "position": {
      const r = Math.min(15, h * 0.13) * (scene.separated ? lerp(0.75, 1.25, vz) : 1);
      g.beginPath();
      g.arc(trackX(w, vx), trackY(h, scene, vy), Math.max(1, r), 0, Math.PI * 2);
      if (ghost) g.globalAlpha = alpha * 1.8;
      paint();
      break;
    }
    case "scale": {
      const sw = Math.max(0, lerp(0.25, 1, vx)) * size, sh = Math.max(0, lerp(0.25, 1, vy)) * size;
      g.beginPath();
      g.roundRect(w / 2 - sw / 2, h / 2 - sh / 2, sw, sh, Math.min(sw, sh) * 0.2);
      paint();
      break;
    }
    case "rotation": {
      const r = size * 0.5;
      g.translate(w / 2, h / 2);
      if (!ghost) {
        g.strokeStyle = "rgba(255,255,255,0.14)";
        g.beginPath();
        g.arc(0, 0, r, 0, Math.PI * 2);
        g.stroke();
        g.strokeStyle = scene.color;
      }
      g.rotate(lerp(-Math.PI * 0.75, Math.PI * 0.25, vx));
      g.lineCap = "round";
      g.lineWidth = ghost ? 1.5 : 5;
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(r - 5, 0);
      g.stroke();
      if (!ghost) {
        g.beginPath();
        g.moveTo(r + 2, 0);
        g.lineTo(r - 15, -9);
        g.lineTo(r - 15, 9);
        g.fill();
        g.beginPath();
        g.arc(0, 0, 6, 0, Math.PI * 2);
        g.fill();
      }
      break;
    }
    case "opacity":
      g.globalAlpha = 0.25;
      g.beginPath();
      g.arc(w / 2, h / 2 - 8, size * 0.42, 0, Math.PI * 2);
      g.strokeStyle = "#fff";
      g.lineWidth = 1;
      g.stroke();
      g.globalAlpha = clamp(vx, 0, 1);
      g.fill();
      break;
    case "combined": {
      const s = Math.max(0.02, lerp(0.4, 1, vx)) * Math.min(54, h * 0.4);
      g.translate(trackX(w, vx), h / 2);
      g.rotate(lerp(0, Math.PI / 2, vx));
      g.globalAlpha = alpha * (ghost ? 1 : clamp(lerp(0.15, 1, vx), 0, 1));
      g.beginPath();
      g.roundRect(-s / 2, -s / 2, s, s, s * 0.22);
      paint();
      if (!ghost) {
        g.fillStyle = "#fff";
        g.beginPath();
        g.arc(-s * 0.26, -s * 0.26, s * 0.09, 0, Math.PI * 2);
        g.fill();
      }
      break;
    }
    case "card": {
      const cw = Math.min(260, w * 0.72), ch = Math.min(92, h * 0.6), s = lerp(0.9, 1, vx);
      g.translate(w / 2, h / 2 + lerp(h * 0.34, 0, vx));
      g.scale(s, s);
      g.globalAlpha = ghost ? alpha * 1.2 : clamp(vx, 0, 1);
      g.beginPath();
      g.roundRect(-cw / 2, -ch / 2, cw, ch, 14);
      if (ghost) { g.stroke(); break; }
      g.fillStyle = "#f4f6fa";
      g.fill();
      g.fillStyle = scene.color;
      g.beginPath();
      g.roundRect(-cw / 2 + 14, -ch / 2 + 14, 5, ch - 28, 2.5);
      g.fill();
      g.fillStyle = "#11141b";
      g.textBaseline = "middle";
      const big = Math.min(24, ch * 0.27);
      g.font = `650 ${big}px "Segoe UI Variable Display","Segoe UI",system-ui,sans-serif`;
      g.fillText("Chapter one", -cw / 2 + 32, -ch * 0.13, cw - 46);
      g.fillStyle = "#525a68";
      g.font = `400 ${big * 0.58}px "Segoe UI Variable Text","Segoe UI",system-ui,sans-serif`;
      g.fillText("Lower third title", -cw / 2 + 32, ch * 0.2, cw - 46);
      break;
    }
  }
  g.restore();
}

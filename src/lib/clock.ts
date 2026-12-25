// One clock drives the preview, the dot on the curve and the sound, so they
// can't drift apart.
import { useStore } from "./store";

const REST_START = 0.18;
const REST_END = 0.5;

type Listener = (progress: number, moving: boolean) => void;
const listeners = new Set<Listener>();
let elapsed = 0;
let last = 0;

function frame(now: number) {
  const delta = Math.min(0.1, (now - last) / 1000);
  last = now;
  const { playing, duration, loop, set } = useStore.getState();
  if (playing) {
    elapsed += delta;
    if (elapsed > REST_START + duration + REST_END) {
      if (loop) elapsed = 0;
      else { elapsed = REST_START + duration; set({ playing: false }); }
    }
  }
  const progress = Math.min(1, Math.max(0, (elapsed - REST_START) / duration));
  for (const listener of listeners) listener(progress, playing && progress > 0 && progress < 1);
  requestAnimationFrame(frame);
}
requestAnimationFrame((t) => { last = t; frame(t); });

export function onFrame(listener: Listener) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function togglePlay() {
  const { playing, duration, set } = useStore.getState();
  if (!playing && elapsed >= REST_START + duration) elapsed = 0;
  set({ playing: !playing });
}

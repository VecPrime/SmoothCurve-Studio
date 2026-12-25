// Optional sound for the preview: filtered noise that rises with speed, plus a
// tick when the move lands. Nothing is created until sound is switched on.
let context: AudioContext | null = null;
let filter: BiquadFilterNode;
let gain: GainNode;
let wasMoving = false;

function setup() {
  context = new AudioContext();
  const noise = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
  const data = noise.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const source = new AudioBufferSourceNode(context, { buffer: noise, loop: true });
  filter = new BiquadFilterNode(context, { type: "bandpass", Q: 1.4, frequency: 200 });
  gain = new GainNode(context, { gain: 0 });
  source.connect(filter).connect(gain).connect(context.destination);
  source.start();
}

function tick(at: AudioContext) {
  const osc = new OscillatorNode(at, { type: "sine", frequency: 880 });
  const level = new GainNode(at, { gain: 0.06 });
  osc.frequency.exponentialRampToValueAtTime(320, at.currentTime + 0.05);
  level.gain.exponentialRampToValueAtTime(0.0001, at.currentTime + 0.07);
  osc.connect(level).connect(at.destination);
  osc.start();
  osc.stop(at.currentTime + 0.08);
}

/** `speed` is relative to a linear move, where 1 is constant speed. */
export function updateSound(on: boolean, moving: boolean, speed: number) {
  if (on && !context) setup();
  if (!context) return;
  const level = on && moving ? Math.min(1, Math.abs(speed) / 4) : 0;
  gain.gain.setTargetAtTime(level * 0.09, context.currentTime, 0.02);
  filter.frequency.setTargetAtTime(180 + level * 2400, context.currentTime, 0.02);
  if (on && wasMoving && !moving) tick(context);
  wasMoving = moving;
}

// Checks the panels' baking and the drawing solver against values written by the Rust tests.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import { solver, sample, transforms, snapHandle, withDirection, LINEAR } from "../src/lib/curves.ts";

const { scBakeFrames, scValue, scLogicalPairs, scBlend } = createRequire(import.meta.url)("../panels/shared/bake.js");
const cases = JSON.parse(readFileSync(new URL("./fixture.json", import.meta.url)));

test("drawing solver matches Rust", () => {
  for (const { spec, solved } of cases) {
    const s = solver(spec);
    sample(s.value, 65).forEach((v, i) => assert.ok(Math.abs(v - solved.samples[i]) < 1e-5, `value ${i}`));
    sample(s.velocity, 65).forEach((v, i) => assert.ok(Math.abs(v - solved.velocity[i]) <= Math.max(0.01, Math.abs(v) * 0.01), `velocity ${i}: ${v} ${solved.velocity[i]}`));
    if (solved.naturalDuration) assert.ok(Math.abs(s.natural - solved.naturalDuration) < 1e-9);
  }
});

test("panel baking matches Rust", () => {
  for (const { lut, bakes } of cases) for (const { duration, fps, step, reduce, keys } of bakes) {
    const frames = Math.round(duration * fps);
    const picked = scBakeFrames([lut], frames, step, reduce);
    if (step || !reduce) assert.deepEqual(picked, keys.map((k) => k.frame));
    // The table is close but not identical to the solver, so a borderline frame may differ. Shape must not.
    for (let f = 0; f <= frames; f++) {
      const at = (list, value) => { const i = list.findIndex((k) => k >= f); return list[i] === f ? value(i) : value(i - 1) + (value(i) - value(i - 1)) * (f - list[i - 1]) / (list[i] - list[i - 1]); };
      if (!step) assert.ok(Math.abs(at(picked, (i) => scValue(lut, picked[i] / frames)) - at(keys.map((k) => k.frame), (i) => keys[i].value)) < 0.0025);
    }
  }
});

test("earlier bakes are recognised, even after an end keyframe moves", () => {
  const baked = [[1.1, 1.2, 1.3]];
  assert.deepEqual(scLogicalPairs([0, 1, 1.1, 1.2, 1.3, 1.5, 3], baked), [[0, 1], [1, 5], [5, 6]]);
  assert.deepEqual(scLogicalPairs([0, 1, 1.1, 1.2, 1.3, 9], baked), [[0, 1], [1, 5]]);
  assert.deepEqual(scLogicalPairs([0, 1, 1.1, 1.25, 1.3, 2], baked).length, 5);
  assert.deepEqual(scLogicalPairs([1.1, 1.2], baked), [[0, 1]]);
});

test("each dimension can use its own curve", () => {
  const half = [0, 0, 1], line = [0, 0.5, 1];
  assert.deepEqual(scBlend([0, 0], [100, 100], [half, line], 0.5), [0, 50]);
});

test("transforms, snapping and direction lock", () => {
  const easeIn = { ...LINEAR, x1: 0.42, y1: 0, x2: 1, y2: 1 };
  assert.deepEqual(transforms.mirror(easeIn), { x1: 0, y1: 0, x2: 1 - 0.42, y2: 1 });
  assert.equal(transforms.flip(easeIn).y1, 0.84);
  assert.deepEqual(snapHandle(1, 0.34, 0.01), { x: 0.33, y: 0 });
  assert.deepEqual(snapHandle(2, 0.26, 0.99), { x: 0.25, y: 1 });
  assert.equal(snapHandle(1, 0.42, 0.4).x, 0.42);
  assert.deepEqual([withDirection(easeIn, "out").x2, withDirection(easeIn, "in").x1], [1, 0]);
});

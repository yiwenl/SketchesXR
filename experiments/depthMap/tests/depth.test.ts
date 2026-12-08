import assert from "node:assert/strict";
import { test } from "node:test";
import { centerDepthMeters, decodeDepthValues } from "../web/xr/depth";

const identity = Float32Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1);

test("decodes both 16-bit formats as unsigned raw samples", () => {
  const data = Uint16Array.of(0, 256, 32768, 65535).buffer;
  for (const format of ["luminance-alpha", "unsigned-short"] as const)
    assert.deepEqual(decodeDepthValues(data, 2, 2, format), Float32Array.of(0, 256, 32768, 65535));
});

test("copies float32 raw depth into reusable storage and preserves invalid samples", () => {
  const source = Float32Array.of(0.25, 12.5, NaN, Infinity);
  const reuse = new Float32Array(4);
  const values = decodeDepthValues(source.buffer, 2, 2, "float32", reuse);
  assert.equal(values, reuse);
  source[0] = 100;
  assert.equal(values[0], 0.25);
  assert.equal(values[1], 12.5);
  assert.ok(Number.isNaN(values[2]));
  assert.equal(values[3], Infinity);
  assert.throws(() => decodeDepthValues(source.buffer, 3, 3, "float32"), /incomplete depth/);
});

test("center readout follows normalized depth transform and rawValueToMeters", () => {
  const transform = identity.slice();
  transform[12] = -0.5;
  transform[13] = -0.5;
  const values = Float32Array.of(250, 500, 750, 1000);
  assert.equal(centerDepthMeters(values, 2, 2, identity, 0.001), 1);
  assert.equal(centerDepthMeters(values, 2, 2, transform, 0.001), 0.25);
  transform[12] = 1;
  assert.equal(centerDepthMeters(values, 2, 2, transform, 0.001), null);
  assert.equal(centerDepthMeters(Float32Array.of(0, 0, 0, NaN), 2, 2, identity, 1), null);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { XRRenderer } from "../web/xr/renderer";

const colorTexture = {} as GPUTexture;
const depthTexture = {} as GPUTexture;
const layer = {} as XRProjectionLayer;

test("forwards the browser's layer index, viewport and WebGPU matrices for each view", async () => {
  const projection = Float32Array.of(3, 5, 7);
  const inverse = Float32Array.of(2, 4, 6);
  const left = {
    projectionMatrix: projection,
    transform: { inverse: { matrix: inverse } },
  } as XRView;
  const right = { ...left };
  const calls: unknown[][] = [];
  const binding: XRGPUBinding = {
    createProjectionLayer: () => layer,
    getPreferredColorFormat: () => "bgra8unorm",
    getViewSubImage: (requestedLayer, view) => {
      assert.equal(requestedLayer, layer);
      return {
        colorTexture,
        depthStencilTexture: depthTexture,
        viewport: { x: view === left ? 8 : 10, y: 12, width: 640, height: 480 },
        getViewDescriptor: () => ({
          dimension: "2d",
          mipLevelCount: 1,
          arrayLayerCount: 1,
          baseArrayLayer: view === left ? 0 : 1,
        }),
      };
    },
  };
  const session = {
    updateRenderState: (init: XRRenderStateInit) => assert.deepEqual(init.layers, [layer]),
  } as XRSession;
  const renderer = await XRRenderer.create(session, binding, {
    renderXRView: (color, depth, index, viewport, projection, view) => {
      calls.push([color, depth, index, viewport.slice(), projection, view]);
    },
  });
  assert.equal(renderer.colorFormat, "bgra8unorm");
  renderer.render([left, right]);
  for (const [index, call] of calls.entries()) {
    assert.equal(call[0], colorTexture);
    assert.equal(call[1], depthTexture);
    assert.equal(call[2], index);
    assert.deepEqual(call[3], Float32Array.of(index === 0 ? 8 : 10, 12, 640, 480));
    assert.equal(call[4], projection);
    assert.equal(call[5], inverse);
  }
  assert.equal(calls.length, 2);
});

test("rejects missing depth and view descriptions that do not name a single 2D array slice", async () => {
  let depth: GPUTexture | null = null;
  let descriptor: GPUTextureViewDescriptor = {};
  const binding: XRGPUBinding = {
    createProjectionLayer: () => layer,
    getPreferredColorFormat: () => "rgba8unorm",
    getViewSubImage: () => ({
      colorTexture,
      depthStencilTexture: depth,
      viewport: { x: 0, y: 0, width: 1, height: 1 },
      getViewDescriptor: () => descriptor,
    }),
  };
  const session = { updateRenderState: () => {} } as XRSession;
  const renderer = await XRRenderer.create(session, binding, {
    renderXRView: () => assert.fail("must reject incomplete projection view"),
  });
  assert.throws(() => renderer.render([{} as XRView]), /depth texture/);
  depth = depthTexture;
  assert.throws(() => renderer.render([{} as XRView]), /2D array slice/);
  descriptor = { dimension: "2d", arrayLayerCount: 2, baseArrayLayer: 0 };
  assert.throws(() => renderer.render([{} as XRView]), /2D array slice/);
});

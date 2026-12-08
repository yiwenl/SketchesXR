import assert from "node:assert/strict";
import { test } from "node:test";
import { XRRenderer } from "../web/xr/renderer";

const colorTexture = {} as GPUTexture;
const depthTexture = {} as GPUTexture;
const layer = {} as XRProjectionLayer;
const identity = Float32Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1);
function depth(data: number[]): XRCPUDepthInformation {
  return { width: 2, height: 1, data: Uint16Array.from(data).buffer, rawValueToMeters: 0.001,
    normDepthBufferFromNormView: { matrix: identity } } as XRCPUDepthInformation;
}

test("sets each view's depth immediately before rendering and clears null depth", async () => {
  const projection = Float32Array.of(3, 5, 7);
  const inverse = Float32Array.of(2, 4, 6);
  const left = { projectionMatrix: projection, transform: { inverse: { matrix: inverse } } } as XRView;
  const right = { ...left };
  const events: unknown[][] = [];
  const binding: XRGPUBinding = {
    createProjectionLayer: () => layer,
    getPreferredColorFormat: () => "bgra8unorm",
    getViewSubImage: (requestedLayer, view) => {
      assert.equal(requestedLayer, layer);
      return { colorTexture, depthStencilTexture: depthTexture,
        viewport: { x: view === left ? 8 : 10, y: 12, width: 640, height: 480 },
        getViewDescriptor: () => ({ dimension: "2d", arrayLayerCount: 1, baseArrayLayer: view === left ? 0 : 1 }) };
    },
  };
  const renderer = await XRRenderer.create({ updateRenderState: () => {} } as XRSession, binding, {
    setDepthData: (w, h, values, matrix, scale) => events.push(["depth", w, h, [...values], matrix, scale]),
    clearDepth: () => events.push(["clear"]),
    renderXRView: (color, depth, index, viewport, projection, view) => events.push(["render", color, depth, index, viewport.slice(), projection, view]),
  });
  const frame = { getDepthInformation: (view: XRView) => {
    events.push(["read", view === left ? "left" : "right"]);
    return depth(view === left ? [1000, 2000] : [3000, 4000]);
  } } as XRFrame;
  assert.deepEqual(renderer.render(frame, [left, right], "luminance-alpha"), {
    kind: "live", width: 2, height: 1, centerMeters: 2, availableViews: 2, totalViews: 2,
  });
  assert.deepEqual(events, [
    ["read", "left"], ["depth", 2, 1, [1000, 2000], identity, 0.001],
    ["render", colorTexture, depthTexture, 0, Float32Array.of(8, 12, 640, 480), projection, inverse],
    ["read", "right"], ["depth", 2, 1, [3000, 4000], identity, 0.001],
    ["render", colorTexture, depthTexture, 1, Float32Array.of(10, 12, 640, 480), projection, inverse],
  ]);
  events.length = 0;
  frame.getDepthInformation = (view) => view === left ? depth([5000, 6000]) : null;
  renderer.render(frame, [left, right], "luminance-alpha");
  assert.deepEqual(events.map((event) => event[0]), ["depth", "render", "clear", "render"]);
  events.length = 0;
  frame.getDepthInformation = () => null;
  assert.deepEqual(renderer.render(frame, [left], "luminance-alpha"), { kind: "no-depth" });
  assert.deepEqual(events.map((event) => event[0]), ["clear", "render"]);
});

test("rejects incomplete projection targets before rendering", async () => {
  let depth: GPUTexture | null = null;
  let descriptor: GPUTextureViewDescriptor = {};
  const binding: XRGPUBinding = {
    createProjectionLayer: () => layer,
    getPreferredColorFormat: () => "rgba8unorm",
    getViewSubImage: () => ({ colorTexture, depthStencilTexture: depth,
      viewport: { x: 0, y: 0, width: 1, height: 1 }, getViewDescriptor: () => descriptor }),
  };
  const renderer = await XRRenderer.create({ updateRenderState: () => {} } as XRSession, binding, {
    setDepthData: () => assert.fail("must reject incomplete projection view"),
    clearDepth: () => {},
    renderXRView: () => assert.fail("must reject incomplete projection view"),
  });
  const frame = { getDepthInformation: () => null } as XRFrame;
  assert.throws(() => renderer.render(frame, [{} as XRView], "float32"), /depth texture/);
  depth = depthTexture;
  assert.throws(() => renderer.render(frame, [{} as XRView], "float32"), /2D array slice/);
  descriptor = { dimension: "2d", arrayLayerCount: 2, baseArrayLayer: 0 };
  assert.throws(() => renderer.render(frame, [{} as XRView], "float32"), /2D array slice/);
});

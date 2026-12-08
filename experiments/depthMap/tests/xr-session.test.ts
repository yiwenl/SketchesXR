import assert from "node:assert/strict";
import { test } from "node:test";
import { XRSessionManager } from "../web/xr/session";

const local = {} as XRReferenceSpace;
const layer = {} as XRProjectionLayer;
const overlay = new EventTarget() as HTMLElement;
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((settle) => { resolve = settle; });
  return { promise, resolve };
}
class TestBinding {
  getPreferredColorFormat() { return "rgba8unorm" as const; }
  createProjectionLayer() { return layer; }
  getViewSubImage(): XRGPUSubImage { throw new Error("render failed"); }
}
class TestSession extends EventTarget {
  readonly callbacks = new Map<number, XRFrameRequestCallback>();
  readonly spaces: XRReferenceSpaceType[] = [];
  depthUsage = "cpu-optimized";
  depthDataFormat = "float32";
  endCalls = 0;
  handle = 0;
  requestReferenceSpace(type: XRReferenceSpaceType) { this.spaces.push(type); return Promise.resolve(local); }
  updateRenderState(state: XRRenderStateInit) { assert.deepEqual(state.layers, [layer]); }
  requestAnimationFrame(callback: XRFrameRequestCallback) {
    const handle = this.handle++;
    this.callbacks.set(handle, callback);
    return handle;
  }
  cancelAnimationFrame(handle: number) { this.callbacks.delete(handle); }
  async end() { this.endCalls += 1; this.dispatchEvent(new Event("end")); }
  frame(viewerPose: Partial<XRViewerPose> | null) {
    const [[handle, callback]] = this.callbacks;
    this.callbacks.delete(handle);
    callback(10, { getViewerPose: () => viewerPose, getDepthInformation: () => null } as unknown as XRFrame);
  }
}
function setup(request: () => Promise<TestSession>) {
  const calls: unknown[] = [], states: string[] = [], errors: unknown[] = [];
  const manager = new XRSessionManager({
    xr: { requestSession: async (mode, init) => {
      assert.equal(mode, "immersive-ar");
      assert.deepEqual(init, {
        requiredFeatures: ["webgpu", "local", "depth-sensing"], optionalFeatures: ["dom-overlay"],
        domOverlay: { root: overlay },
        depthSensing: { usagePreference: ["cpu-optimized"], dataFormatPreference: ["float32", "luminance-alpha"] },
      });
      return (await request()) as unknown as XRSession;
    } },
    binding: TestBinding, overlay,
    app: {
      gpuDevice: () => ({} as GPUDevice),
      setXR: (active, color) => calls.push(["xr", active, color]),
      clearDepth: () => calls.push(["clear"]),
      setDepthData: () => assert.fail("no depth supplied by session fixture"),
      renderXRView: () => assert.fail("test fixture should never reach WASM rendering"),
    },
    onStateChange: (state) => states.push(state), onError: (error) => errors.push(error),
  });
  return { manager, calls, states, errors };
}

test("deduplicates starts, clears tracking loss, drops stale callbacks and allows reentry", async () => {
  const sessions = [new TestSession(), new TestSession()];
  let requests = 0;
  const { manager, calls, states, errors } = setup(async () => sessions[requests++]);
  const start = manager.start();
  assert.equal(manager.start(), start);
  await start;
  assert.equal(requests, 1);
  assert.deepEqual(sessions[0].spaces, ["local"]);
  assert.deepEqual(states, ["starting", "running"]);
  sessions[0].frame({ views: [] });
  sessions[0].frame(null);
  assert.deepEqual(calls, [["clear"], ["xr", true, "rgba8unorm"], ["clear"], ["clear"]]);
  assert.equal(sessions[0].callbacks.size, 1);
  const staleCallback = [...sessions[0].callbacks.values()][0];
  sessions[0].dispatchEvent(new Event("end"));
  assert.equal(sessions[0].callbacks.size, 0);
  assert.equal(states.at(-1), "idle");
  assert.deepEqual(calls.slice(-2), [["clear"], ["xr", false, ""]]);
  const count = calls.length;
  staleCallback(20, {} as XRFrame);
  assert.equal(calls.length, count);
  await manager.start();
  await manager.stop();
  assert.equal(sessions[1].endCalls, 1);
  assert.equal(sessions[1].callbacks.size, 0);
  assert.deepEqual(errors, []);
});

test("disposal closes a late session without accessing the released app", async () => {
  const session = new TestSession(), request = deferred<TestSession>();
  const { manager, calls, states, errors } = setup(() => request.promise);
  const start = manager.start(), dispose = manager.dispose();
  request.resolve(session);
  await Promise.all([start, dispose]);
  await manager.start();
  assert.equal(session.endCalls, 1);
  assert.deepEqual(session.spaces, []);
  assert.deepEqual(calls, []);
  assert.equal(states.at(-1), "disposed");
  assert.deepEqual(errors, []);
});

test("cancels partial setup without touching the restarted session when old setup completes", async () => {
  const session = new TestSession(), nextSession = new TestSession();
  const space = deferred<XRReferenceSpace>(), requested = deferred<void>();
  session.requestReferenceSpace = () => { requested.resolve(); return space.promise; };
  let requests = 0;
  const { manager, calls, states, errors } = setup(async () => [session, nextSession][requests++]);
  const start = manager.start();
  await requested.promise;
  await manager.stop();
  assert.equal(session.endCalls, 1);
  assert.equal(states.at(-1), "idle");
  await manager.start();
  space.resolve(local);
  await start;
  assert.deepEqual(calls, [["clear"], ["xr", true, "rgba8unorm"]]);
  assert.equal(nextSession.callbacks.size, 1);
  await manager.stop();
  assert.deepEqual(errors, []);
});

test("clears depth and releases WASM before asynchronous browser shutdown", async () => {
  const session = new TestSession(), closed = deferred<void>();
  session.end = () => closed.promise;
  const { manager, calls, states } = setup(async () => session);
  await manager.start();
  const staleCallback = [...session.callbacks.values()][0];
  const dispose = manager.dispose();
  assert.deepEqual(calls, [["clear"], ["xr", true, "rgba8unorm"], ["clear"], ["xr", false, ""]]);
  assert.equal(session.callbacks.size, 0);
  assert.equal(states.at(-1), "disposed");
  staleCallback(20, {} as XRFrame);
  closed.resolve();
  await dispose;
  assert.equal(calls.length, 4);
});

test("rejects GPU-only depth, reports frame failure and permits retries", async () => {
  const failed = new TestSession(), rendered = new TestSession(), healthy = new TestSession();
  failed.depthUsage = "gpu-optimized";
  let requests = 0;
  const { manager, states, errors } = setup(async () => [failed, rendered, healthy][requests++]);
  await manager.start();
  assert.equal(failed.endCalls, 1);
  assert.equal(states.at(-1), "idle");
  assert.match(String(errors[0]), /CPU depth sensing is unavailable/);
  await manager.start();
  rendered.frame({ views: [{} as XRView] });
  assert.equal(rendered.endCalls, 1);
  assert.equal(rendered.callbacks.size, 0);
  assert.equal(states.at(-1), "idle");
  assert.match(String(errors[1]), /render failed/);
  await manager.start();
  assert.equal(healthy.callbacks.size, 1);
  await manager.stop();
});

test("a rejected depth session request leaves the manager ready to retry", async () => {
  let requests = 0;
  const { manager, calls, states, errors } = setup(async () => {
    if (requests++ === 0) throw new DOMException("Features unavailable", "NotSupportedError");
    return new TestSession();
  });
  await manager.start();
  assert.deepEqual(calls, []);
  assert.equal(states.at(-1), "idle");
  assert.match(String(errors[0]), /Features unavailable/);
  await manager.start();
  assert.equal(states.at(-1), "running");
  await manager.stop();
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { XRSessionManager } from "../web/xr/session";

const local = {} as XRReferenceSpace;
const viewer = {} as XRReferenceSpace;
const device = {} as GPUDevice;
const layer = {} as XRProjectionLayer;
const overlay = new EventTarget() as HTMLElement;

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

class TestBinding {
  getPreferredColorFormat() {
    return "rgba8unorm" as const;
  }

  createProjectionLayer(init: XRGPUProjectionLayerInit) {
    assert.deepEqual(init, {
      colorFormat: "rgba8unorm",
      depthStencilFormat: "depth24plus",
    });
    return layer;
  }

  getViewSubImage(): XRGPUSubImage {
    throw new Error("render failed");
  }
}

class TestSession extends EventTarget {
  readonly callbacks = new Map<number, XRFrameRequestCallback>();
  readonly spaces: XRReferenceSpaceType[] = [];
  cancelled = 0;
  endCalls = 0;
  handle = 0;
  requestHitTestSource: NonNullable<XRSession["requestHitTestSource"]> = async (options) => {
    assert.deepEqual(options, { space: viewer, entityTypes: ["plane"] });
    return {
      cancel: () => {
        this.cancelled += 1;
      },
    };
  };

  requestReferenceSpace(type: XRReferenceSpaceType) {
    this.spaces.push(type);
    return Promise.resolve(type === "local" ? local : viewer);
  }

  updateRenderState(state: XRRenderStateInit) {
    assert.deepEqual(state.layers, [layer]);
  }

  requestAnimationFrame(callback: XRFrameRequestCallback) {
    const handle = this.handle++;
    this.callbacks.set(handle, callback);
    return handle;
  }

  cancelAnimationFrame(handle: number) {
    this.callbacks.delete(handle);
  }

  async end() {
    this.endCalls += 1;
    this.dispatchEvent(new Event("end"));
  }

  frame(viewerPose: Partial<XRViewerPose> | null, hitResults: XRHitTestResult[] = []) {
    const [[handle, callback]] = this.callbacks;
    this.callbacks.delete(handle);
    const frame = {
      getViewerPose: (space: XRReferenceSpace) => {
        assert.equal(space, local);
        return viewerPose;
      },
      getHitTestResults: () => hitResults,
    } as unknown as XRFrame;
    callback(10, frame);
  }
}

function setup(request: () => Promise<TestSession>) {
  const calls: unknown[] = [];
  const states: string[] = [];
  const errors: unknown[] = [];
  const manager = new XRSessionManager({
    xr: {
      requestSession: async (mode, init) => {
        assert.equal(mode, "immersive-ar");
        assert.deepEqual(init, {
          requiredFeatures: ["webgpu", "local", "hit-test"],
          optionalFeatures: ["dom-overlay"],
          domOverlay: { root: overlay },
        });
        return (await request()) as unknown as XRSession;
      },
    },
    binding: TestBinding,
    overlay,
    app: {
      gpuDevice: () => device,
      setXR: (active, color) => calls.push(["xr", active, color]),
      setHitPose: (pose) => calls.push(["hit", [...pose]]),
      renderXRView: () => assert.fail("test fixture should never reach WASM rendering"),
      place: () => false,
      setScale: () => {},
      resetPlacement: () => {},
    },
    onStateChange: (state) => states.push(state),
    onError: (error) => errors.push(error),
  });
  return { manager, calls, states, errors };
}

test("deduplicates starts, keeps one XR RAF, clears tracking loss and restarts after a native end", async () => {
  const sessions = [new TestSession(), new TestSession()];
  let requests = 0;
  const { manager, calls, states, errors } = setup(async () => sessions[requests++]);
  const start = manager.start();
  assert.equal(manager.start(), start);
  await start;
  assert.equal(requests, 1);
  assert.deepEqual(sessions[0].spaces, ["local", "viewer"]);
  assert.deepEqual(states, ["starting", "running"]);
  assert.equal(sessions[0].callbacks.size, 1);
  const matrix = Float32Array.from({ length: 16 }, (_, index) => index);
  const hit = { getPose: () => ({ transform: { matrix } }) } as unknown as XRHitTestResult;
  sessions[0].frame({ views: [] }, [hit]);
  sessions[0].frame({ views: [] });
  sessions[0].frame(null, [hit]);
  assert.deepEqual(calls, [
    ["xr", true, "rgba8unorm"],
    ["hit", [...matrix]],
    ["hit", []],
    ["hit", []],
  ]);
  assert.equal(sessions[0].callbacks.size, 1);

  const staleCallback = [...sessions[0].callbacks.values()][0];
  sessions[0].dispatchEvent(new Event("end"));
  assert.equal(sessions[0].callbacks.size, 0);
  assert.equal(sessions[0].cancelled, 1);
  assert.equal(states.at(-1), "idle");
  assert.deepEqual(calls.at(-1), ["xr", false, ""]);
  staleCallback(20, {} as XRFrame);
  assert.deepEqual(calls.at(-1), ["xr", false, ""]);

  await manager.start();
  assert.equal(sessions[1].callbacks.size, 1);
  await manager.stop();
  assert.equal(sessions[1].endCalls, 1);
  assert.equal(sessions[1].callbacks.size, 0);
  assert.deepEqual(errors, []);
});

test("disposes while requestSession is pending and closes the late session without initializing it", async () => {
  const session = new TestSession();
  const request = deferred<TestSession>();
  const { manager, calls, states, errors } = setup(() => request.promise);
  const start = manager.start();
  const dispose = manager.dispose();
  request.resolve(session);
  await Promise.all([start, dispose]);
  await manager.start();
  assert.equal(session.endCalls, 1);
  assert.equal(session.callbacks.size, 0);
  assert.deepEqual(session.spaces, []);
  assert.deepEqual(calls, []);
  assert.equal(states.at(-1), "disposed");
  assert.deepEqual(errors, []);
});

test("stops a partially created session and cancels a late hit source without touching the restarted session", async () => {
  const session = new TestSession();
  const nextSession = new TestSession();
  const hit = deferred<XRHitTestSource>();
  const requested = deferred<void>();
  session.requestHitTestSource = () => {
    requested.resolve();
    return hit.promise;
  };
  let requests = 0;
  const { manager, calls, states, errors } = setup(async () => [session, nextSession][requests++]);
  const start = manager.start();
  await requested.promise;
  await manager.stop();
  assert.equal(session.endCalls, 1);
  assert.equal(states.at(-1), "idle");
  await manager.start();
  hit.resolve({
    cancel: () => {
      session.cancelled += 1;
    },
  });
  await start;
  assert.equal(session.cancelled, 1);
  assert.deepEqual(calls, [["xr", true, "rgba8unorm"]]);
  assert.equal(nextSession.callbacks.size, 1);
  await manager.stop();
  assert.deepEqual(errors, []);
});

test("releases the active WASM app before the asynchronous browser shutdown", async () => {
  const session = new TestSession();
  const closed = deferred<void>();
  session.end = () => closed.promise;
  const { manager, calls, states } = setup(async () => session);
  await manager.start();
  const staleCallback = [...session.callbacks.values()][0];
  const dispose = manager.dispose();
  assert.deepEqual(calls, [
    ["xr", true, "rgba8unorm"],
    ["xr", false, ""],
  ]);
  assert.equal(session.callbacks.size, 0);
  assert.equal(session.cancelled, 1);
  assert.equal(states.at(-1), "disposed");
  staleCallback(20, {} as XRFrame);
  closed.resolve();
  await dispose;
  assert.equal(calls.length, 2);
});

test("ends failed session setup, reports frame errors and permits restart for both", async () => {
  const failed = new TestSession();
  failed.requestHitTestSource = async () => {
    throw new Error("hit setup failed");
  };
  const rendered = new TestSession();
  const healthy = new TestSession();
  let requests = 0;
  const { manager, states, errors } = setup(async () => [failed, rendered, healthy][requests++]);
  await manager.start();
  assert.equal(failed.endCalls, 1);
  assert.equal(states.at(-1), "idle");
  assert.match(String(errors[0]), /hit setup failed/);

  await manager.start();
  rendered.frame({ views: [{} as XRView] });
  assert.equal(rendered.endCalls, 1);
  assert.equal(rendered.cancelled, 1);
  assert.equal(rendered.callbacks.size, 0);
  assert.equal(states.at(-1), "idle");
  assert.match(String(errors[1]), /render failed/);

  await manager.start();
  assert.equal(healthy.callbacks.size, 1);
  await manager.stop();
});

test("reports a rejected browser session request and lets the user retry", async () => {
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

test("reports missing hit-test support and ends the session", async () => {
  const session = new TestSession();
  session.requestHitTestSource = () => undefined;
  const { manager, errors, calls, states } = setup(async () => session);
  await manager.start();
  assert.match(String(errors[0]), /hit-test source/);
  assert.equal(session.endCalls, 1);
  assert.equal(states.at(-1), "idle");
  assert.deepEqual(calls, []);
});

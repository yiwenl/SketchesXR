import init, { ExperimentApp } from "../pkg/experiment";
import type { DepthStatus } from "./xr/depth";
import { XRSessionManager, type XRSessionState } from "./xr/session";
import "./style.css";

const canvas = document.querySelector<HTMLCanvasElement>("canvas")!;
const overlay = document.querySelector<HTMLElement>("#xr-overlay")!;
const status = document.querySelector<HTMLElement>("#status")!;
const mode = document.querySelector<HTMLElement>("#mode")!;
const metrics = document.querySelector<HTMLElement>("#metrics")!;
const errorOutput = document.querySelector<HTMLElement>("#error")!;
const toggle = document.querySelector<HTMLButtonElement>("#toggle-ar")!;
const farRange = document.querySelector<HTMLInputElement>("#far-range")!;
const farOutput = document.querySelector<HTMLOutputElement>("#far-value")!;
const farLegend = document.querySelector<HTMLElement>("#far-legend")!;

const listeners = new AbortController();
let app: ExperimentApp | undefined;
let xr: XRSessionManager | undefined;
let xrState: XRSessionState = "idle";
let previewRaf: number | undefined;
let previewMessage = "Open on a depth-capable Android phone to see your surroundings in AR.";
let lastDepthKind: DepthStatus["kind"] | undefined;
let lastMetricsTime = -Infinity;
let disposed = false;

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function showError(message: string) {
  errorOutput.textContent = message;
  errorOutput.hidden = false;
}

function showXRError(error: unknown) {
  const name = error instanceof Error ? error.name : "";
  let detail = message(error);
  if (name === "NotSupportedError") {
    detail = "Live depth is unsupported by this browser or device. Use Chrome on an ARCore depth-capable Android phone with WebXR/WebGPU enabled, then retry.";
  } else if (name === "NotAllowedError" || name === "SecurityError") {
    detail = "AR permission was not granted. Allow camera and spatial tracking access on this HTTPS page, then retry.";
  }
  showError(detail);
}

function stopPreview() {
  if (previewRaf !== undefined) cancelAnimationFrame(previewRaf);
  previewRaf = undefined;
}

function startPreview() {
  const target = app;
  if (!target || disposed || previewRaf !== undefined) return;
  function frame() {
    if (disposed || !target) return;
    try {
      const { clientWidth, clientHeight } = canvas;
      if (clientWidth > 0 && clientHeight > 0) {
        target.resize(clientWidth, clientHeight, window.devicePixelRatio);
        target.frame(performance.now());
      }
      previewRaf = requestAnimationFrame(frame);
    } catch (error) {
      fatal(error);
    }
  }
  previewRaf = requestAnimationFrame(frame);
}

function dispose() {
  if (disposed) return;
  disposed = true;
  listeners.abort();
  stopPreview();
  // The manager releases WASM synchronously before browser session shutdown.
  void xr?.dispose();
  app?.free();
  app = undefined;
  xr = undefined;
}

function fatal(error: unknown) {
  if (disposed) return;
  status.textContent = "Unable to start the depth preview.";
  mode.textContent = "Preview unavailable";
  toggle.disabled = true;
  farRange.disabled = true;
  showError(message(error));
  dispose();
}

function updateDepth(statusUpdate: DepthStatus) {
  if (disposed || xrState !== "running") return;
  const now = performance.now();
  // Missing depth is reflected immediately; changing measurements update at 4 Hz.
  if (statusUpdate.kind === lastDepthKind && now - lastMetricsTime < 250) return;
  lastDepthKind = statusUpdate.kind;
  lastMetricsTime = now;
  mode.dataset.live = String(statusUpdate.kind === "live");
  if (statusUpdate.kind === "live") {
    mode.textContent = "Live depth";
    status.textContent = statusUpdate.availableViews === statusUpdate.totalViews
      ? "Move slowly to explore the depth of your surroundings."
      : "Depth is missing in one view. Magenta marks unavailable samples.";
    const center = statusUpdate.centerMeters === null ? "unavailable" : `${statusUpdate.centerMeters.toFixed(2)} m`;
    metrics.textContent = `${statusUpdate.width} × ${statusUpdate.height} · Center ${center}`;
  } else {
    mode.textContent = "AR · waiting for depth";
    metrics.textContent = "Center —";
    status.textContent = statusUpdate.kind === "tracking-lost"
      ? "Tracking lost. Point at a textured, well-lit surface."
      : "No depth yet. Move the phone slowly and point at a nearby surface.";
  }
}

function updateXRState(state: XRSessionState) {
  if (disposed) return;
  xrState = state;
  overlay.toggleAttribute("data-active", state === "running");
  toggle.disabled = state === "stopping" || !xr;
  switch (state) {
    case "starting":
      errorOutput.hidden = true;
      status.textContent = "Starting AR and requesting real-world depth…";
      toggle.textContent = "Cancel";
      break;
    case "running":
      stopPreview();
      lastDepthKind = undefined;
      updateDepth({ kind: "waiting" });
      toggle.textContent = "Exit AR";
      break;
    case "stopping":
      status.textContent = "Closing AR…";
      break;
    case "idle":
      mode.textContent = "Demo · not live depth";
      mode.dataset.live = "false";
      metrics.textContent = "Synthetic depth preview";
      status.textContent = previewMessage;
      toggle.textContent = "Enter AR";
      startPreview();
      break;
  }
}

function updateRange() {
  const far = Number(farRange.value);
  app?.setDepthRange(0, far);
  farOutput.value = `${far.toFixed(1)} m`;
  farLegend.textContent = `Far · ${far.toFixed(1)} m`;
}

async function start() {
  try {
    if (!navigator.gpu) {
      throw new Error("WebGPU is unavailable. Use a WebGPU-capable browser on localhost or HTTPS.");
    }
    await init();
    if (disposed) return;
    const created = await ExperimentApp.create(canvas);
    if (disposed) {
      created.free();
      return;
    }
    app = created;
    updateRange();
    status.textContent = previewMessage;
    startPreview();
    void created.gpuDevice().lost.then(({ message }) => {
      fatal(new Error(message || "The WebGPU device was lost."));
    });

    const xrSystem = navigator.xr;
    const binding = globalThis.XRGPUBinding;
    if (!xrSystem || typeof binding !== "function") {
      previewMessage = "Live depth unsupported here. Use Android Chrome with WebXR/WebGPU enabled.";
      showError("On a supported Android phone, enable chrome://flags/#webxr-webgpu-binding if available, then reopen this HTTPS page.");
    } else {
      try {
        if (await xrSystem.isSessionSupported("immersive-ar")) {
          if (disposed) return;
          xr = new XRSessionManager({
            xr: xrSystem,
            binding,
            overlay,
            app: created,
            onStateChange: updateXRState,
            onError: showXRError,
            onDepthUpdate: updateDepth,
          });
        } else {
          previewMessage = "Live depth unsupported here. Immersive AR requires a supported Android phone.";
        }
      } catch (error) {
        if (disposed) return;
        previewMessage = "Could not check AR support. Reopen this page in Android Chrome.";
        showXRError(error);
      }
    }
    updateXRState("idle");
  } catch (error) {
    fatal(error);
  }
}

toggle.addEventListener("click", () => {
  if (xrState === "idle") void xr?.start();
  else void xr?.stop();
}, { signal: listeners.signal });

farRange.addEventListener("input", updateRange, { signal: listeners.signal });
overlay.addEventListener("beforexrselect", (event) => event.preventDefault(), { signal: listeners.signal });
window.addEventListener("pagehide", (event) => {
  if (!event.persisted) dispose();
}, { signal: listeners.signal });

import.meta.hot?.dispose(dispose);
void start();

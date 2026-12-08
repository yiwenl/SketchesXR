import init, { ExperimentApp } from "../pkg/experiment";
import { bindOrbitInput } from "./orbit-input";
import { XRSessionManager, type XRSessionState } from "./xr/session";
import "./style.css";

const canvas = document.querySelector<HTMLCanvasElement>("canvas")!;
const overlay = document.querySelector<HTMLElement>("#xr-overlay")!;
const status = document.querySelector<HTMLElement>("#status")!;
const errorOutput = document.querySelector<HTMLElement>("#error")!;
const toggle = document.querySelector<HTMLButtonElement>("#toggle-ar")!;
const reset = document.querySelector<HTMLButtonElement>("#reset-placement")!;

const listeners = new AbortController();
let app: ExperimentApp | undefined;
let xr: XRSessionManager | undefined;
let xrState: XRSessionState = "idle";
let previewRaf: number | undefined;
let detachOrbit: (() => void) | undefined;
let previewMessage = "Drag to orbit · Scroll to zoom";
let disposed = false;

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function showError(message: string) {
  errorOutput.textContent = message;
  errorOutput.hidden = false;
}

function stopPreview() {
  if (previewRaf !== undefined) cancelAnimationFrame(previewRaf);
  previewRaf = undefined;
  detachOrbit?.();
  detachOrbit = undefined;
}

function startPreview() {
  const target = app;
  if (!target || disposed || previewRaf !== undefined) return;
  detachOrbit = bindOrbitInput(canvas, target);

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
  // dispose() releases the app before it waits for the browser to close the session.
  void xr?.dispose();
  app?.free();
  app = undefined;
  xr = undefined;
}

function fatal(error: unknown) {
  if (disposed) return;
  status.textContent = "Unable to start the preview.";
  toggle.disabled = true;
  reset.hidden = true;
  showError(message(error));
  dispose();
}

function updateXRState(state: XRSessionState) {
  if (disposed) return;
  xrState = state;
  overlay.toggleAttribute("data-active", state === "running");
  reset.hidden = state !== "running";
  toggle.disabled = state === "stopping" || !xr;

  switch (state) {
    case "starting":
      errorOutput.hidden = true;
      status.textContent = "Starting AR…";
      toggle.textContent = "Cancel";
      break;
    case "running":
      stopPreview();
      status.textContent = "Point at a surface, then tap to place.";
      toggle.textContent = "Exit AR";
      break;
    case "stopping":
      status.textContent = "Closing AR…";
      break;
    case "idle":
      status.textContent = previewMessage;
      toggle.textContent = "Enter AR";
      startPreview();
      break;
  }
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
    status.textContent = previewMessage;
    startPreview();
    void created.gpuDevice().lost.then(({ message }) => {
      fatal(new Error(message || "The WebGPU device was lost."));
    });

    const xrSystem = navigator.xr;
    const binding = globalThis.XRGPUBinding;
    if (!xrSystem || typeof binding !== "function") {
      previewMessage = "AR requires WebXR/WebGPU support. Drag to orbit the preview.";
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
            onError: (error) => showError(message(error)),
            onPlaced: () => {
              status.textContent = "Pinch to resize · Tap to move";
            },
          });
        } else {
          previewMessage = "Immersive AR is unavailable. Drag to orbit the preview.";
        }
      } catch (error) {
        if (disposed) return;
        previewMessage = "Could not check AR support. Drag to orbit the preview.";
        showError(message(error));
      }
    }
    updateXRState("idle");
  } catch (error) {
    fatal(error);
  }
}

toggle.addEventListener(
  "click",
  () => {
    if (xrState === "idle") {
      void xr?.start();
    } else {
      void xr?.stop();
    }
  },
  { signal: listeners.signal },
);

reset.addEventListener(
  "click",
  () => {
    xr?.resetPlacement();
    status.textContent = "Point at a surface, then tap to place.";
  },
  { signal: listeners.signal },
);

window.addEventListener(
  "pagehide",
  (event) => {
    if (!event.persisted) dispose();
  },
  { signal: listeners.signal },
);

import.meta.hot?.dispose(dispose);
void start();

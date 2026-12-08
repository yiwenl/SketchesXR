import { XRCamera } from "./camera";
import { NO_HIT, XRHitTest } from "./hit-test";
import { XRInput, type XRPlacementTarget } from "./input";
import { XRRenderer, type XRViewTarget } from "./renderer";

export type XRSessionState = "idle" | "starting" | "running" | "stopping" | "disposed";

interface XRApp extends XRViewTarget, XRPlacementTarget {
  gpuDevice(): GPUDevice;
  setXR(active: boolean, colorFormat: string): void;
  setHitPose(pose: Float32Array): void;
}

interface Options {
  xr: Pick<XRSystem, "requestSession">;
  binding: typeof XRGPUBinding;
  overlay: HTMLElement;
  app: XRApp;
  onStateChange(state: XRSessionState): void;
  onError(error: unknown): void;
  onPlaced?(): void;
}

interface SessionAttempt {
  abort: AbortController;
  ending?: Promise<void>;
  session?: XRSession;
  removeEndListener?: () => void;
  hitTest?: XRHitTest;
  input?: XRInput;
  raf?: number;
  inXR: boolean;
}

export class XRSessionManager {
  private current?: { attempt: SessionAttempt; start: Promise<void> };
  private disposed = false;

  constructor(private readonly options: Options) {}

  start(): Promise<void> {
    if (this.disposed) return Promise.resolve();
    if (this.current) return this.current.start;

    const attempt: SessionAttempt = { abort: new AbortController(), inXR: false };
    // Make the session request in the same task as the user's click.
    const start = this.open(attempt, this.requestSession());
    this.current = { attempt, start };
    this.options.onStateChange("starting");
    return start;
  }

  stop(): Promise<void> {
    const active = this.current;
    if (!active) return Promise.resolve();
    const { attempt, start } = active;
    if (!attempt.abort.signal.aborted) {
      this.release(attempt);
      if (!this.disposed) this.options.onStateChange("stopping");
    }
    return attempt.session ? this.endSession(attempt, attempt.session) : start;
  }

  resetPlacement() {
    this.current?.attempt.input?.reset();
  }

  dispose(): Promise<void> {
    if (this.disposed) return this.stop();
    this.disposed = true;
    const ending = this.stop();
    this.options.onStateChange("disposed");
    return ending;
  }

  private async requestSession(): Promise<XRSession> {
    const { xr, overlay } = this.options;
    return xr.requestSession("immersive-ar", {
      requiredFeatures: ["webgpu", "local", "hit-test"],
      optionalFeatures: ["dom-overlay"],
      domOverlay: { root: overlay },
    });
  }

  private async open(attempt: SessionAttempt, request: Promise<XRSession>) {
    const { binding: Binding, overlay, app } = this.options;
    const { signal } = attempt.abort;
    try {
      const session = await request;
      attempt.session = session;
      const onEnd = () => this.finish(attempt);
      session.addEventListener("end", onEnd, { once: true });
      attempt.removeEndListener = () => session.removeEventListener("end", onEnd);
      if (signal.aborted) {
        await this.endSession(attempt, session);
        return;
      }

      const camera = await XRCamera.create(session);
      if (signal.aborted) return;
      const hitTest = await XRHitTest.create(session, signal);
      if (signal.aborted) {
        hitTest.dispose();
        return;
      }
      attempt.hitTest = hitTest;

      const renderer = await XRRenderer.create(session, new Binding(session, app.gpuDevice()), app);
      if (signal.aborted) return;
      attempt.inXR = true;
      app.setXR(true, renderer.colorFormat);
      attempt.input = new XRInput(session, overlay, app, this.options.onPlaced);

      const render: XRFrameRequestCallback = (_time, frame) => {
        if (signal.aborted) return;
        attempt.raf = undefined;
        try {
          const pose = camera.viewerPose(frame);
          app.setHitPose(pose ? hitTest.pose(frame, camera.space) : NO_HIT);
          if (pose) renderer.render(pose.views);
          if (!signal.aborted) attempt.raf = session.requestAnimationFrame(render);
        } catch (error) {
          this.report(error);
          void this.stop();
        }
      };
      attempt.raf = session.requestAnimationFrame(render);
      this.options.onStateChange("running");
    } catch (error) {
      if (this.current?.attempt !== attempt) return;
      if (!signal.aborted) this.report(error);
      if (attempt.session) {
        await this.stop();
      } else {
        this.finish(attempt);
      }
    }
  }

  private endSession(attempt: SessionAttempt, session: XRSession): Promise<void> {
    // Defer finalization until end() settles when a runtime omits the end event.
    attempt.ending ??= this.close(attempt, session);
    return attempt.ending;
  }

  private async close(attempt: SessionAttempt, session: XRSession) {
    try {
      await session.end();
    } catch (error) {
      if (this.current?.attempt === attempt) this.report(error);
    } finally {
      this.finish(attempt);
    }
  }

  private release(attempt: SessionAttempt) {
    if (attempt.abort.signal.aborted) return;
    attempt.abort.abort();
    if (attempt.raf !== undefined) {
      attempt.session?.cancelAnimationFrame(attempt.raf);
      attempt.raf = undefined;
    }
    attempt.input?.dispose();
    attempt.input = undefined;
    try {
      attempt.hitTest?.dispose();
    } catch (error) {
      this.report(error);
    }
    attempt.hitTest = undefined;
    if (attempt.inXR) {
      attempt.inXR = false;
      try {
        this.options.app.setXR(false, "");
      } catch (error) {
        this.report(error);
      }
    }
  }

  private finish(attempt: SessionAttempt) {
    this.release(attempt);
    attempt.removeEndListener?.();
    if (this.current?.attempt !== attempt) return;
    this.current = undefined;
    if (!this.disposed) this.options.onStateChange("idle");
  }

  private report(error: unknown) {
    if (!this.disposed) this.options.onError(error);
  }
}

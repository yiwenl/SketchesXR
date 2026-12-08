export const NO_HIT = new Float32Array();

export class XRHitTest {
  private constructor(private readonly source: XRHitTestSource) {}

  static async create(session: XRSession, signal: AbortSignal): Promise<XRHitTest> {
    const viewer = await session.requestReferenceSpace("viewer");
    signal.throwIfAborted();
    const source = await session.requestHitTestSource?.({ space: viewer, entityTypes: ["plane"] });
    if (!source) throw new Error("The immersive session did not provide a plane hit-test source.");
    return new XRHitTest(source);
  }

  pose(frame: XRFrame, local: XRReferenceSpace): Float32Array {
    const nearest = frame.getHitTestResults(this.source)[0];
    return nearest?.getPose(local)?.transform.matrix ?? NO_HIT;
  }

  dispose() {
    try {
      this.source.cancel();
    } catch (error) {
      // The runtime can already have discarded the source on native session end.
      if (!(error instanceof DOMException) || error.name !== "InvalidStateError") throw error;
    }
  }
}

export class XRCamera {
  private constructor(readonly space: XRReferenceSpace) {}

  static async create(session: XRSession): Promise<XRCamera> {
    return new XRCamera(await session.requestReferenceSpace("local"));
  }

  viewerPose(frame: XRFrame): XRViewerPose | null {
    return frame.getViewerPose(this.space) ?? null;
  }
}

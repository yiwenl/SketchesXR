import { centerDepthMeters, decodeDepthValues, type DepthStatus, type XRDepthTarget } from "./depth";

export interface XRViewTarget {
  renderXRView(
    colorTexture: GPUTexture,
    depthTexture: GPUTexture,
    arrayLayer: number,
    viewport: Float32Array,
    projection: Float32Array,
    view: Float32Array,
  ): void;
}

export class XRRenderer {
  private readonly viewport = new Float32Array(4);
  private rawValues?: Float32Array;

  private constructor(
    private readonly binding: XRGPUBinding,
    private readonly layer: XRProjectionLayer,
    readonly colorFormat: GPUTextureFormat,
    private readonly target: XRViewTarget & XRDepthTarget,
  ) {}

  static async create(
    session: XRSession,
    binding: XRGPUBinding,
    target: XRViewTarget & XRDepthTarget,
  ): Promise<XRRenderer> {
    const colorFormat = binding.getPreferredColorFormat();
    const layer = binding.createProjectionLayer({ colorFormat, depthStencilFormat: "depth24plus" });
    await session.updateRenderState({ layers: [layer] });
    return new XRRenderer(binding, layer, colorFormat, target);
  }

  render(frame: XRFrame, views: readonly XRView[], format: XRDepthDataFormat): DepthStatus {
    if (typeof frame.getDepthInformation !== "function") {
      throw new Error("CPU depth sensing is unavailable. Try Chrome on an ARCore depth-capable Android device.");
    }
    let status: DepthStatus = { kind: "no-depth" };
    if (views.length === 0) this.target.clearDepth();
    for (const view of views) {
      const subImage = this.binding.getViewSubImage(this.layer, view);
      const depthTexture = subImage.depthStencilTexture;
      if (!depthTexture)
        throw new Error("The WebXR projection layer did not provide a depth texture.");

      const descriptor = subImage.getViewDescriptor();
      const arrayLayer = descriptor.baseArrayLayer;
      if (
        descriptor.dimension !== "2d" ||
        descriptor.arrayLayerCount !== 1 ||
        arrayLayer === undefined ||
        !Number.isInteger(arrayLayer) ||
        arrayLayer < 0 ||
        (descriptor.baseMipLevel ?? 0) !== 0 ||
        (descriptor.mipLevelCount ?? 1) !== 1
      ) {
        throw new Error("The WebXR view descriptor must identify a single 2D array slice.");
      }

      const { x, y, width, height } = subImage.viewport;
      this.viewport[0] = x;
      this.viewport[1] = y;
      this.viewport[2] = width;
      this.viewport[3] = height;

      // Retrieve, copy and render each view inside this XR animation callback.
      // A null view must clear the previous view's data before rendering.
      const depth = frame.getDepthInformation(view);
      if (depth) {
        const transform = depth.normDepthBufferFromNormView.matrix;
        const scale = depth.rawValueToMeters;
        if (transform.length !== 16 || !transform.every(Number.isFinite) || !Number.isFinite(scale) || scale <= 0) {
          throw new Error("The XR device returned invalid depth calibration.");
        }
        this.rawValues = decodeDepthValues(depth.data, depth.width, depth.height, format, this.rawValues);
        this.target.setDepthData(depth.width, depth.height, this.rawValues, transform, scale);
        if (status.kind === "live") {
          status.availableViews += 1;
        } else {
          status = {
            kind: "live",
            width: depth.width,
            height: depth.height,
            centerMeters: centerDepthMeters(this.rawValues, depth.width, depth.height, transform, scale),
            availableViews: 1,
            totalViews: views.length,
          };
        }
      } else {
        this.target.clearDepth();
      }
      this.target.renderXRView(
        subImage.colorTexture,
        depthTexture,
        arrayLayer,
        this.viewport,
        view.projectionMatrix,
        view.transform.inverse.matrix,
      );
    }
    return status;
  }
}

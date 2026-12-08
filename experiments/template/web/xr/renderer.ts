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

  private constructor(
    private readonly binding: XRGPUBinding,
    private readonly layer: XRProjectionLayer,
    readonly colorFormat: GPUTextureFormat,
    private readonly target: XRViewTarget,
  ) {}

  static async create(
    session: XRSession,
    binding: XRGPUBinding,
    target: XRViewTarget,
  ): Promise<XRRenderer> {
    const colorFormat = binding.getPreferredColorFormat();
    const layer = binding.createProjectionLayer({ colorFormat, depthStencilFormat: "depth24plus" });
    await session.updateRenderState({ layers: [layer] });
    return new XRRenderer(binding, layer, colorFormat, target);
  }

  render(views: readonly XRView[]) {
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
      this.target.renderXRView(
        subImage.colorTexture,
        depthTexture,
        arrayLayer,
        this.viewport,
        view.projectionMatrix,
        view.transform.inverse.matrix,
      );
    }
  }
}

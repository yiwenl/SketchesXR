// The projection-layer subset of the WebXR/WebGPU Binding draft.
interface GPURequestAdapterOptions {
  xrCompatible?: boolean;
}

interface XRGPUProjectionLayerInit {
  colorFormat: GPUTextureFormat;
  depthStencilFormat?: GPUTextureFormat | null;
  textureUsage?: GPUTextureUsageFlags;
  scaleFactor?: number;
}

interface XRGPUSubImage extends XRSubImage {
  readonly colorTexture: GPUTexture;
  readonly depthStencilTexture: GPUTexture | null;
  getViewDescriptor(): GPUTextureViewDescriptor;
}

interface XRGPUBinding {
  getPreferredColorFormat(): GPUTextureFormat;
  createProjectionLayer(init: XRGPUProjectionLayerInit): XRProjectionLayer;
  getViewSubImage(layer: XRProjectionLayer, view: XRView): XRGPUSubImage;
}

declare var XRGPUBinding: {
  new (session: XRSession, device: GPUDevice): XRGPUBinding;
};

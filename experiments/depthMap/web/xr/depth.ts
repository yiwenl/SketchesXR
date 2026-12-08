export interface XRDepthTarget {
  setDepthData(
    width: number,
    height: number,
    rawValues: Float32Array,
    normDepthBufferFromNormView: Float32Array,
    rawValueToMeters: number,
  ): void;
  clearDepth(): void;
}

export type DepthStatus =
  | { kind: "waiting" | "tracking-lost" | "no-depth" }
  | {
      kind: "live";
      width: number;
      height: number;
      centerMeters: number | null;
      availableViews: number;
      totalViews: number;
    };

export function isDepthFormat(format: string | undefined): format is XRDepthDataFormat {
  return format === "float32" || format === "luminance-alpha" || format === "unsigned-short";
}

/** Copy only numeric values. Never retain XRCPUDepthInformation outside its XR frame. */
export function decodeDepthValues(
  data: ArrayBuffer,
  width: number,
  height: number,
  format: XRDepthDataFormat,
  reuse?: Float32Array,
): Float32Array {
  const count = width * height;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0 || !Number.isSafeInteger(count)) {
    throw new Error("The XR device returned invalid depth dimensions.");
  }
  if (!isDepthFormat(format)) throw new Error(`Unsupported XR depth format: ${format}.`);
  const bytesPerValue = format === "float32" ? 4 : 2;
  if (data.byteLength < count * bytesPerValue) {
    throw new Error("The XR device returned an incomplete depth buffer.");
  }
  const values = reuse?.length === count ? reuse : new Float32Array(count);
  // Both luminance-alpha and unsigned-short are raw unsigned 16-bit CPU samples.
  // Float samples are raw values too: rawValueToMeters is applied by the shader.
  values.set(format === "float32" ? new Float32Array(data, 0, count) : new Uint16Array(data, 0, count));
  return values;
}

export function centerDepthMeters(
  values: Float32Array,
  width: number,
  height: number,
  matrix: Float32Array,
  scale: number,
): number | null {
  // Column-major transform from normalized view coordinates (top-left origin).
  const w = matrix[3] * 0.5 + matrix[7] * 0.5 + matrix[15];
  const x = (matrix[0] * 0.5 + matrix[4] * 0.5 + matrix[12]) / w;
  const y = (matrix[1] * 0.5 + matrix[5] * 0.5 + matrix[13]) / w;
  if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || x >= 1 || y >= 1) return null;
  const meters = values[Math.floor(y * height) * width + Math.floor(x * width)] * scale;
  return Number.isFinite(meters) && meters > 0 ? meters : null;
}

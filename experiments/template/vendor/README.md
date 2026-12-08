# wgpu WebXR adapter patch

`wgpu/` contains the published **wgpu 30.0.0** crate from crates.io, with its original Apache-2.0/MIT licenses. It is selected by `[patch.crates-io]` so Belfast and this template share the same wgpu types/device.

The source patch is an opt-in `webxr = ["webgpu"]` Cargo feature. When enabled, `src/backend/webgpu.rs` calls `mapped_options.set_xr_compatible(true)` before requesting the browser adapter. This uses the crate's existing generated binding. If the browser returns null, it retries with `xrCompatible: false` to preserve the desktop preview on WebGPU devices without XR support. `XRGPUBinding` remains responsible for rejecting a non-XR device when entering AR; this fallback does not claim XR compatibility.

[WebXR/WebGPU requires an XR-compatible adapter from creation](https://immersive-web.github.io/webxr-webgpu-binding/#gpuadapter-integration). Stock wgpu 30 does not expose this adapter option or an API for importing an existing browser GPUDevice. The patch avoids changing `navigator.gpu` or the global Cargo cache. Native backends are unchanged.

When upgrading, compare against the original published crate, keep both licenses, and check whether upstream exposes `xrCompatible` directly. Remove this vendor patch when it does. XR color/depth textures use the existing `create_texture_from_webgpu_handle` API with no ownership/drop callback; the compositor owns their lifetime.

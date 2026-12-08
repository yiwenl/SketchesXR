# Belfast XR template

Implement directly, as approved by the user. Target Android Chrome with the WebXR-WebGPU experimental flag. Use the existing Belfast Rust engine and its experiment template as the reference.

## Global constraints

- Add `experiments/template/`; preserve the existing published experiments and hub.
- TypeScript owns browser events and XR session lifetime; Rust/Belfast owns scene, camera/model matrices, placement, scaling and GPU drawing.
- Native AR background, plane hit reticle, select-to-place, pinch scaling (0.1–5), desktop orbit preview. Camera texture access, depth sensing, anchors and headset inputs are deferred.
- Default development binds HTTPS to `0.0.0.0`, prints Wi-Fi URLs and rebuilds Rust/WGSL changes. Support supplied TLS certificates and explain device trust.
- Belfast dependency is the sibling `Development/Belfast/crates/belfast`; CI checks out Belfast revision `9c479df2049933b387e041d4ce71ddbd0b0873f8` at that layout.
- Vendor wgpu 30.0.0 with one opt-in `webxr = ["webgpu"]` feature that adds `xrCompatible: true` to adapter requests. No global JS monkeypatch or edits to Cargo cache/Belfast.
- Tests must cover state transitions, cleanup, input/placement boundaries and build queue behavior. Real AR on a phone remains a required manual check.

## Shared WASM interface

`ExperimentApp.create(canvas)` async; `gpuDevice(): GPUDevice`; `resize(width,height,dpr)`; `frame(timestampMs)`; `pointerDown(x,y,button,pan)`, `pointerMove(x,y,width,height)`, `pointerUp()`, `scroll(delta)`; `free()`.

XR additions: `setXR(active:boolean, colorFormat:string)` (start resets placement; end restores preview); `setHitPose(matrix:Float32Array)` (16 column-major entries, empty clears); `place(): boolean`; `setScale(value:number)`; `resetPlacement()`; `renderXRView(colorTexture:GPUTexture, depthTexture:GPUTexture, arrayLayer:number, viewport:Float32Array, projection:Float32Array, view:Float32Array)`.

`viewport` is `[x,y,width,height]`; matrices use WebGPU depth [0,1] unchanged. Each view is submitted before returning. External texture handles are imported and dropped during the call, never destroyed by wgpu. Use `depth24plus`; require binding subimage view descriptor's baseArrayLayer and single 2D layer. XR clear color is transparent. Rust scene uses actual projection layer color format, independent of desktop format.

### Task 1: Rust renderer and scene

Own only `experiments/template/src/`. Implement the shared WASM interface using Belfast Device, camera/control/buffer support. Native testable placement math; small visible cube above a plane and ring reticle; no-hit tracking hides reticle, placed content stays fixed, scaling is clamped. Per-view XR import with validated texture descriptors, depth attachment, viewport, correct matrices; no XR canvas acquisition. Desktop rendering resumes after XR. Unit tests for placement, scale, finite matrices and reset. Build against root-provided Cargo manifest; report to `/private/tmp/xr-rust-report.md`. Do not commit.

### Task 2: TypeScript XR classes and host

Own only `experiments/template/web/`, `experiments/template/tests/xr*.test.ts`, `experiments/template/index.html`. Implement typed `XRSessionManager`, `XRRenderer`, `XRCamera`, `XRHitTest`, `XRInput` and app host using shared WASM interface. Use real WebXR interfaces through @types/webxr plus local WebGPU binding augmentation. Request required webgpu/local/hit-test, optional dom-overlay; one XR RAF, start dedup, partially created session cleanup, end/error recovery and restart, no retained frame. Hide reticle when pose unavailable. Use session select for placement, two-touch pinch (no placement on pinch or UI), DOM overlay beforexrselect suppression, clear/reset and enter/exit controls; desktop orbit and resize/HMR cleanup. Read errors clearly, keep preview when unsupported. Test lifecycle races, cancellation, renderer metadata, pinch/select isolation. Report to `/private/tmp/xr-web-report.md`. Do not commit.

### Task 3: Infrastructure, Wi-Fi development, docs and CI

Own Cargo/package manifests, lockfiles, vendor, scripts, Vite/TS configs, docs and workflow. Copy and adapt Belfast watcher; default HTTPS LAN with strict fixed port, localhost alternative, custom TLS paths. Test queue and configuration behavior. CI checks TS tests/typecheck/production build and native Rust tests; cache Cargo and pnpm. Document Android flag, same Wi-Fi, certificate trust, ports and copy workflow.

### Task 4: Integration and review

Run Rust tests/format/check, TS tests/typecheck, wasm release and Vite build, root packaging regression, browser desktop WebGPU preview and network binding verification. Review all new code, resolve substantial findings. Record actual verification and phone-only limitations.

## Verification result

Implemented on `codex/belfast-xr-template`. 25 browser/tooling tests and 9 native Rust tests pass; release WASM, TypeScript, Vite production build and Rust formatting pass. The existing hub's 16 regression tests pass. Actual desktop WebGPU rendering, orbit input and 390px mobile layout were verified with no browser GPU errors. HTTPS LAN returns 200 with verified IP SAN; private key returns 403. Actual WGSL change triggered a successful rebuild/reload.

Review fixes include atomic paired TLS cache, protected custom-key paths, startup failure cleanup, mixed UI/scene touch suppression, and ordinary WebGPU adapter fallback after XR adapter null. The default TLS generator uses OpenSSL instead of basic-ssl because basic-ssl encoded LAN IPs as DNS SANs. Android hardware AR verification remains outstanding.

Phone testing server kept running at the user's request. Native camera composition, plane detection, placement/pinch and exit/re-entry require Android Chrome validation.

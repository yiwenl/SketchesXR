# XR Depth Map

Android Chrome 上的環境深度視覺化實驗，延伸自 [Belfast XR template](../template/README.md)。進入 AR 後，以全螢幕灰階顯示真實環境的深度：近白、遠黑，紫色表示無有效資料。距離上限可調整；桌面顯示明確標記的模擬深度預覽，並非相機或感測器資料。

## 啟動

沿用 template 的 Node.js 22、pnpm、Rust 1.94.1、wasm-pack 0.14.0 與 `wasm32-unknown-unknown` target。Belfast 原始碼須放在同層的 `Development/Belfast`。本實驗直接引用 `../template/vendor/wgpu` 的 WebXR 補丁。

```sh
cd experiments/depthMap
pnpm install --frozen-lockfile
pnpm dev
```

`pnpm dev` 編譯 WASM、監看 Rust／WGSL，並啟動 **HTTPS、0.0.0.0:5176**。在同一 Wi-Fi 的 Android 手機開啟終端列出的 Network 網址。此連接埠與 template 的 5174 分開。

手機需要支援 ARCore **Depth API**、Google Play Services for AR，以及提供 WebXR-WebGPU binding 的 Chrome。沿用 template 的 `chrome://flags/#webxr-webgpu-binding` 設定。ARCore 相容並不代表該手機一定支援深度；不支援時頁面保留模擬預覽並顯示原因。

HTTPS 憑證必須受手機信任。預設產生本機自簽憑證；可透過 `TLS_CERT` 與 `TLS_KEY` 使用既有開發憑證，詳見 [template 憑證設定](../template/README.md#手機-https-與-webxr)。

## 使用

1. 按 **Enter AR**，允許 AR 權限。
2. 緩慢移動手機，對準有紋理的牆面、桌面或物件，等待深度資料。
3. 調整距離上限觀察近白遠黑的變化；紫色區域沒有有效深度。
4. 按 **Exit AR** 返回模擬預覽，可再次進入。

畫面控制項依賴可選的 DOM overlay。若裝置不提供 overlay，仍會以預設 0–5 公尺範圍顯示深度，並使用瀏覽器的原生退出操作。這是深度資料觀察實驗，尚未收錄到作品集或部署。

## 資料路徑

- 以 `immersive-ar` 要求 `webgpu`、`local`、`depth-sensing`，不要求 hit-test 或相機貼圖。
- 使用 `cpu-optimized`，於當幀各個 view 呼叫 `XRFrame.getDepthInformation(view)`。依 session 格式解碼 `float32`、`luminance-alpha` 或 `unsigned-short`。
- TypeScript 將原始值上傳至 Rust／Belfast 的 `r32float` 貼圖。WGSL 套用 `normDepthBufferFromNormView`，再以 `rawValueToMeters` 換算公尺。
- 無效數值、座標與缺少深度的 frame 不會沿用上一幀的真實深度。XR render textures 只在當幀使用。
- CPU 複製／上傳是首版的取捨；未採用較新的 `XRGPUBinding.getDepthInformation` GPU 直取路徑。

參考：[WebXR Depth Sensing 規格](https://immersive-web.github.io/depth-sensing/)、[Chrome WebXR／ARCore 功能](https://developers.google.com/ar/develop/webxr/arcore-comparison)、[ARCore Depth 裝置支援](https://developers.google.com/ar/devices#google_play_devices)。

## 檢查

```sh
pnpm test
cargo test --locked
cargo fmt --check
pnpm build
```

`pnpm dev:localhost` 使用 HTTP localhost:5176；`pnpm preview` 使用 HTTPS:5177，`pnpm preview:localhost` 使用 HTTP localhost:5177。首次 typecheck 前須先編譯 WASM。

桌面與自動測試只能驗證資料處理、生命週期與繪製流程。真機仍須確認：實際深度支援、畫面方向／對齊、遠近變化、移動時更新、短暫無資料、拒絕權限，以及退出後重新進入。

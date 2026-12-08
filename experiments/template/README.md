# Belfast XR template

以 Belfast Rust／WebGPU 建立的 Android Chrome AR 起點，參考 `Development/Belfast/experiments/template`。桌面可用滑鼠旋轉、拖曳和平移；手機進入 AR 後顯示原生相機背景，尋找平面、點擊放置，再以雙指縮放。

## 啟動

需要 Node.js 22、pnpm 9.15.9、Rust 1.94.1、`wasm32-unknown-unknown` target 和 wasm-pack 0.14.0。預設 HTTPS 憑證使用 OpenSSL 產生（macOS／Linux 通常已安裝），也可直接提供 TLS_CERT／TLS_KEY。目錄配置如下；Belfast 來源依賴可即時修改，不需要複製引擎：

```text
Development/
├── Belfast/crates/belfast/
└── SketchesXR/experiments/template/
```

CI 固定 Belfast revision `9c479df2049933b387e041d4ce71ddbd0b0873f8`。本機若使用不同版本，請重新跑完整檢查。

```sh
rustup target add wasm32-unknown-unknown
cargo install wasm-pack --version 0.14.0 --locked
cd experiments/template
pnpm install --frozen-lockfile
pnpm dev
```

`pnpm dev` 先編譯 WASM，再以 **HTTPS、0.0.0.0:5174** 啟動 Vite。終端會列出 `Network: https://<你的區網 IP>:5174/`；電腦與手機連到同一 Wi-Fi 後，在手機開啟該網址。防火牆須允許此連接埠，Wi-Fi 不可啟用裝置隔離。Rust／WGSL 修改會排隊重建，成功才重新載入頁面；TypeScript／CSS 使用 Vite 的更新流程。Belfast 的 `crates/belfast/src/` 也會一起監看。

## 手機 HTTPS 與 WebXR

預設使用本機自簽憑證。正式測試建議使用手機已信任的開發憑證；HTTPS 網址本身不代表手機已信任此站。可用 mkcert 或你原有的開發 CA，產生包含目前區網 IP 的憑證，將 CA **公開憑證** 安裝到測試手機並依 Android 版本完成信任設定。保留 CA 私鑰在電腦上。

例如已安裝 mkcert 時，將以下 IP 替換成終端顯示的實際位址：

```sh
mkdir -p .cert
mkcert -cert-file .cert/lan.pem -key-file .cert/lan-key.pem localhost 127.0.0.1 192.168.1.20
TLS_CERT=.cert/lan.pem TLS_KEY=.cert/lan-key.pem pnpm dev
```

自訂私鑰必須位於 `.cert/` 或專案外，符號連結的來源與實際目標也要符合此限制。開發伺服器不提供 `.cert/`，也不使用 Vite 的 public 目錄。自動產生的憑證以單一 PEM 原子更新，確保同時啟動 dev／preview 時公私鑰仍配對。

手機 Chrome 開啟 `chrome://flags/#webxr-webgpu-binding`，啟用 WebXR-WebGPU binding 並重新啟動。手機需要支援 ARCore／immersive-ar；當瀏覽器版本未提供這個實驗功能時，頁面會保留桌面預覽並顯示原因。確認網址沒有憑證錯誤，允許 AR 權限後按 **Enter AR**。緩慢移動手機找平面，看到標記後輕點放置；雙指縮放範圍為 0.1–5。Clear 可重新放置，Exit AR 返回預覽。真機應測試退出後重新進入、拒絕權限和追蹤短暫中斷。

雙指縮放與畫面上的 Clear／Exit AR 需要瀏覽器提供 DOM overlay。若裝置只支援 AR 而沒有 DOM overlay，仍可點擊放置，請使用瀏覽器的原生退出操作；該環境不提供雙指縮放及畫面控制項。

詳細規範：[WebXR/WebGPU binding](https://immersive-web.github.io/webxr-webgpu-binding/)。本版不要求 raw camera access、depth sensing 或 anchors；相機畫面由瀏覽器 compositor 合成，未提供 shader 相機貼圖。

## 指令

| 指令 | 功能 |
| --- | --- |
| `pnpm dev` | HTTPS Wi-Fi 開發，5174，監看 Rust／WGSL |
| `pnpm dev:localhost` | HTTP localhost:5174，適合桌面 WebGPU 預覽 |
| `pnpm build` | release WASM、TypeScript 檢查、Vite 靜態建置 |
| `pnpm preview` | 已建置的 `dist/`，HTTPS Wi-Fi:5175 |
| `pnpm preview:localhost` | 已建置的 `dist/`，HTTP localhost:5175 |
| `pnpm test` | XR 生命週期、輸入、renderer 與開發工具測試 |
| `cargo test --locked` | Rust placement／matrix 測試 |
| `cargo fmt --check` | Rust 格式檢查 |

首次執行 `pnpm typecheck` 前先 `pnpm build:wasm` 產生 `pkg/` 型別。停止開發請按 Ctrl+C；watcher 會停止 Cargo 子程序並關閉 Vite。`Cargo.toml`／依賴修改後需重新啟動開發指令。

## 修改場景與 AR classes

- `src/`：Belfast Device、桌面 camera／OrbitalControl、物件及標記、placement 和 GPU render pass。XR 的 projection/view 直接使用 WebGPU 深度範圍 [0,1]。
- `web/xr/`：`XRSessionManager` 管理 session 與唯一的 XR RAF；`XRRenderer` 管理 projection layer；`XRCamera` 取得當幀各眼矩陣；`XRHitTest` 管理平面偵測；`XRInput` 管理 select／雙指輸入。
- `web/`：畫面、錯誤狀態、桌面輸入、resize 及 WASM 生命週期。
- `scripts/`：Rust／WGSL watch queue 和區網開發設定。
- `vendor/wgpu/`：固定的 wgpu 30.0.0，只有 XR adapter opt-in 補丁；詳見 [補丁說明](vendor/README.md)。Rust 與 XRGPUBinding 共用同一 GPUDevice；當幀的外部 XR textures 不會跨幀保留或由 Rust 銷毀。

建立作品時將此目錄複製成 `experiments/<作品名稱>/`，排除 `node_modules/`、`target/`、`pkg/`、`dist/` 和 `.cert/`，更新 Cargo/npm 名稱並安裝依賴。更名後先執行 `cargo generate-lockfile` 和 `pnpm install` 更新 lockfiles，再跑使用 `--locked` 的建置與測試。維持相同深度即可沿用 Belfast 相對路徑；搬到其他位置時需一起修改 Cargo 路徑與 watcher 的 Belfast 路徑。此 template 不會部署到作品集；作品完成後再建置、收錄到 hub。收錄時移除新作品 `.gitignore` 的 `/dist/` 規則並提交靜態 build。

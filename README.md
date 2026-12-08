# SketchesXR

Native WebXR experiments by [Yi-Wen Lin](https://wensday.co/).

**Live site:** [yiwenl.github.io/SketchesXR](https://yiwenl.github.io/SketchesXR/)

## Structure

- `hub/`: maintained Next.js gallery, About page, experiment wrappers and cover assets.
- `experiments/`: original experiment source and committed builds. Existing URLs remain unchanged.
- `experiments/template/`: [Belfast Rust/WebGPU XR starter](experiments/template/README.md), with HTTPS Wi-Fi development and Android Chrome AR.
- `experiments/depthMap/`: [Android XR depth map experiment](experiments/depthMap/README.md), with a live grayscale environment-depth view and a labeled desktop demo.
- `v1/`: archived first-generation hub.
- `scripts/` and `tests/`: static-site packaging and regression checks.

The hub follows the sibling Sketches repository: source lives separately from the static site assembled by GitHub Actions. Generated `.next/`, `hub/out/` and `_site/` files are not committed.

## Local development

Use Node.js 22 (`nvm use` if installed), then:

```sh
npm ci --prefix hub
npm run dev
```

Open `http://localhost:3000`. Development wrappers load the published experiments; the production export uses same-origin experiment URLs under `/SketchesXR/`.

## Verification

Run the same sequence as CI from the repository root:

```sh
npm run lint
npm run build
npm test
npm run stage:site
npm run check:site
```

`npm test` requires the production export from `npm run build`. It checks the gallery order, stable numeric routes, metadata, assets, XR iframe permissions and packaging. Staging copies `hub/out` and Git-tracked `experiments/` files into `_site/`, excluding untracked local dependencies and the development-only `experiments/template/`. Add new experiment builds to Git before staging them. The final check resolves local links and script/style/image resources, including experiment entrypoints.

Staging also adds directory entrypoints for hub routes, so `/exps/0`, `/exps/0/` and `/exps/0.html` continue to work on static hosts.

## CI and deployment

- **Hub CI:** pull requests and pushes affecting the hub, experiments, scripts, tests or workflow configuration run the verification sequence.
- **Deploy GitHub Pages:** pushes to `master` and manual runs on `master` validate the site and deploy `_site/`.
- **XR Experiments CI:** native Rust tests, XR lifecycle/data tests, WASM and production builds for the Belfast template and depth map experiment.
- **Dependabot:** monthly npm updates for `/hub` and `/experiments/template`.

In GitHub repository **Settings → Pages**, set **Source** to **GitHub Actions**. The production base path is `/SketchesXR`; there is no manual copy-to-root deployment step. Root-level npm commands delegate hub development, linting and building to its separate lockfile.

## Adding a work

Append to `hub/src/app/model/data.js` without reordering earlier entries: the array index is the stable `/exps/<id>` URL, and the gallery displays newest first. Put covers and optional animated previews in `hub/public/assets/img/`, and commit the experiment's static build. Extend the route/asset fixtures in `tests/hub-export.test.mjs` for the new work.

## WebXR support

Experiments require a compatible WebXR browser and device, and a secure context. Desktop hub checks do not replace testing an immersive session on XR hardware. Individual experiments retain their original code and dependencies; some use external fonts and may behave differently across platforms. Animated previews are the original GIFs and can be large.

New template: [Belfast](https://github.com/yiwenl/belfast). Legacy experiments: [Alfrid](https://github.com/yiwenl/Alfrid).

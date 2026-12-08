# SketchesXR hub

Next.js App Router gallery exported as a static site. See the [repository README](../README.md) for setup, validation and GitHub Pages deployment.

From this directory:

```sh
npm ci
npm run dev
npm run lint
npm run build
```

The production export is `out/`, with `/SketchesXR` as its base path. Use the root `stage:site` command to combine it with committed experiments. `next start` is not used for a static export.

- `src/app/model/data.js`: append-only experiment catalog; numeric indices are public URLs.
- `src/app/model/site.js`: metadata and public asset base path.
- `src/app/exps/[id]/page.js`: statically generated XR wrappers.
- `public/assets/img/`: covers and hover previews.

The hub uses system fonts so builds do not fetch Google Fonts. Next.js configuration explicitly selects this directory as its Turbopack root.

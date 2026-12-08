import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { access, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

test("Pages staging ships tracked experiments and discards untracked dependencies and stale output", async (t) => {
  const { stageSite } = await import("../scripts/stage-site.mjs");
  const root = await mkdtemp(path.join(os.tmpdir(), "sketchesxr-stage-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const put = async (file, contents) => {
    await mkdir(path.dirname(path.join(root, file)), { recursive: true });
    await writeFile(path.join(root, file), contents);
  };
  await put("hub/out/index.html", "gallery");
  await put("hub/out/assets/cover.jpg", "cover");
  await put("hub/out/about.html", "about");
  await put("hub/out/exps/0.html", "wrapper");
  await put("hub/out/exps/0/__next._tree.txt", "route data");
  await put("experiments/demo/dist/index.html", "experiment");
  await put("experiments/demo/dist/assets/shader.frag", "shader");
  await put("experiments/template/src/lib.rs", "development template");
  await put("_site/stale.html", "old export");
  execFileSync("git", ["init", "--quiet"], { cwd: root });
  execFileSync("git", ["add", "experiments"], { cwd: root });
  await put("experiments/demo/node_modules/package/index.js", "local dependency");
  await put("experiments/demo/scratch.txt", "untracked");
  await symlink("../dist", path.join(root, "experiments/demo/local-link"));
  await stageSite(root);
  for (const [file, contents] of [
    ["index.html", "gallery"],
    ["assets/cover.jpg", "cover"],
    ["about/index.html", "about"],
    ["exps/0.html", "wrapper"],
    ["exps/0/index.html", "wrapper"],
    ["exps/0/__next._tree.txt", "route data"],
    ["experiments/demo/dist/index.html", "experiment"],
    ["experiments/demo/dist/assets/shader.frag", "shader"],
  ]) {
    assert.equal(await readFile(path.join(root, "_site", file), "utf8"), contents);
  }
  await access(path.join(root, "_site/.nojekyll"));
  for (const file of ["stale.html", "experiments/template", "experiments/demo/node_modules", "experiments/demo/scratch.txt", "experiments/demo/local-link"]) {
    await assert.rejects(access(path.join(root, "_site", file)), { code: "ENOENT" });
  }
});

test("site validation rejects an omitted experiment entrypoint", async (t) => {
  const { checkSite } = await import("../scripts/check-site.mjs");
  const site = await mkdtemp(path.join(os.tmpdir(), "sketchesxr-check-"));
  t.after(() => rm(site, { recursive: true, force: true }));
  await mkdir(path.join(site, "exps"));
  await writeFile(path.join(site, "index.html"), '<a href="/SketchesXR/exps/0">Demo</a>');
  await writeFile(path.join(site, "exps/0.html"), '<iframe src="/SketchesXR/experiments/demo/dist/index.html"></iframe>');
  await assert.rejects(checkSite(site), /experiments\/demo\/dist\/index.html/);
  await mkdir(path.join(site, "experiments/demo/dist"), { recursive: true });
  await writeFile(path.join(site, "experiments/demo/dist/index.html"), '<script src="bundle.js"></script>');
  await assert.rejects(checkSite(site), /bundle.js/);
  await writeFile(path.join(site, "experiments/demo/dist/bundle.js"), "console.log('demo')");
  await checkSite(site);
  // Next.js emits the base-path homepage without a trailing slash.
  await writeFile(path.join(site, "index.html"), '<a href="/SketchesXR">Home</a>');
  await checkSite(site);
});

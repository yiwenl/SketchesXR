import { access, readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const baseUrl = "https://yiwenl.github.io/SketchesXR/";

async function localResource(site, resource, page) {
  const url = new URL(resource, new URL(page, baseUrl));
  if (url.origin !== new URL(baseUrl).origin) return;
  if (url.pathname === "/SketchesXR") url.pathname += "/";
  if (!url.pathname.startsWith("/SketchesXR/")) throw new Error(`${page}: URL is outside /SketchesXR/: ${resource}`);
  let file = decodeURIComponent(url.pathname.slice("/SketchesXR/".length));
  if (!file || file.endsWith("/")) file += "index.html";
  else if (!path.extname(file)) file += ".html";
  await access(path.join(site, file)).catch(() => {
    throw new Error(`${page}: missing ${file}`);
  });
  return file;
}

export async function checkSite(site = fileURLToPath(new URL("../_site/", import.meta.url))) {
  const pages = ["index.html", ...(await readdir(path.join(site, "exps")))
    .filter((name) => name.endsWith(".html")).map((name) => `exps/${name}`)];
  const visited = new Set();
  for (const page of pages) {
    if (visited.has(page)) continue;
    visited.add(page);
    const html = await readFile(path.join(site, page), "utf8");
    for (const [, tag, resource] of html.matchAll(/<(a|iframe|script|link|img)\b[^>]*?\b(?:src|href)="([^"#]+)"/g)) {
      const file = await localResource(site, resource.replaceAll("&amp;", "&"), page);
      if ((tag === "iframe" || tag === "a") && file?.endsWith(".html")) pages.push(file);
    }
  }
  return visited.size;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(`Verified local links and resources across ${await checkSite()} staged pages`);
}

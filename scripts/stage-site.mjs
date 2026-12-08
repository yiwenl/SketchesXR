import { execFileSync } from "node:child_process";
import { access, copyFile, cp, lstat, mkdir, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = fileURLToPath(new URL("../", import.meta.url));

export async function stageSite(root = repo) {
  const output = path.join(root, "_site");
  const exported = path.join(root, "hub/out");
  await access(path.join(exported, "index.html"));
  const tracked = execFileSync("git", ["ls-files", "-z", "--", "experiments"], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  }).split("\0").filter((file) => file && !file.startsWith("experiments/template/"));

  await rm(output, { recursive: true, force: true });
  await cp(exported, output, {
    recursive: true,
    filter: async (source) => {
      if ((await lstat(source)).isSymbolicLink()) throw new Error(`Pages cannot contain symlinks: ${source}`);
      return true;
    },
  });
  // Next exports route.html beside route/ RSC payloads. Supply directory
  // entrypoints too, preserving clean URLs, trailing slashes and old .html links.
  for (const file of await readdir(exported, { recursive: true })) {
    if (!file.endsWith(".html") || ["index.html", "404.html"].includes(path.basename(file))) continue;
    const directory = path.join(output, file.slice(0, -".html".length));
    await mkdir(directory, { recursive: true });
    await copyFile(path.join(exported, file), path.join(directory, "index.html"));
  }
  for (const file of tracked) {
    const source = path.join(root, file);
    if (!(await lstat(source)).isFile()) throw new Error(`Expected a regular tracked file: ${file}`);
    const destination = path.join(output, file);
    await mkdir(path.dirname(destination), { recursive: true });
    await copyFile(source, destination);
  }
  await writeFile(path.join(output, ".nojekyll"), "");
  return tracked.length;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(`Staged hub and ${await stageSite()} experiment files in _site/`);
}

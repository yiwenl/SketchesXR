import { readFileSync } from "node:fs";
import { realpath } from "node:fs/promises";
import { isAbsolute, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { networkConfig, wifiAddresses } from "./scripts/network.mjs";
import { createDevelopmentTLS } from "./scripts/tls.mjs";

export default defineConfig(async ({ mode }) => {
  const config = networkConfig(mode);
  const root = await realpath(fileURLToPath(new URL(".", import.meta.url)));
  const inside = (parent: string, file: string) => {
    const path = relative(parent, file);
    return !isAbsolute(path) && path !== ".." && !path.startsWith("../");
  };
  if (typeof config.https === "object") {
    const supplied = resolve(config.https.keyPath);
    const actual = await realpath(supplied);
    for (const key of [supplied, actual]) {
      if (inside(root, key) && !inside(resolve(root, ".cert"), key)) {
        throw new Error("TLS_KEY must be outside the served project or inside .cert/ (including symlink targets).");
      }
    }
  }
  const https = typeof config.https === "object" ? {
    cert: readFileSync(config.https.certPath),
    key: readFileSync(config.https.keyPath),
  } : config.https ? await createDevelopmentTLS(resolve(root, ".cert"), wifiAddresses()) : undefined;
  return {
    base: "./",
    publicDir: false,
    server: {
      host: config.host, port: config.port, strictPort: config.strictPort, https,
      fs: { allow: [root], deny: [".env", ".env.*", "*.{crt,pem}", "**/.git/**", "**/*.{key,p12,pfx}", "**/.cert/**"] },
    },
    preview: {
      host: config.host, port: config.previewPort, strictPort: config.strictPort, https,
    },
  };
});

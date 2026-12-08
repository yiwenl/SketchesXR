import { networkInterfaces } from "node:os";

export function wifiAddresses(interfaces = networkInterfaces()) {
  return [...new Set(Object.values(interfaces).flatMap((entries) =>
    (entries ?? []).filter((entry) => entry.family === "IPv4" && !entry.internal)
      .map((entry) => entry.address)))];
}

export function networkConfig(mode, env = process.env) {
  const lan = mode === "lan";
  if (lan && Boolean(env.TLS_CERT) !== Boolean(env.TLS_KEY)) {
    throw new Error("Set both TLS_CERT and TLS_KEY to use a trusted HTTPS certificate.");
  }
  return {
    host: lan ? "0.0.0.0" : "localhost",
    https: lan && (env.TLS_CERT ? { certPath: env.TLS_CERT, keyPath: env.TLS_KEY } : true),
    port: 5176,
    previewPort: 5177,
    strictPort: true,
  };
}

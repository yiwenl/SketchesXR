import { test } from "node:test";
import assert from "node:assert/strict";
import { createPrivateKey, X509Certificate } from "node:crypto";
import { mkdir, mkdtemp, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { networkConfig, wifiAddresses } from "../scripts/network.mjs";
import { createDevelopmentTLS } from "../scripts/tls.mjs";
import configureVite from "../vite.config";

test("generated TLS certificate identifies LAN IPs as IP addresses and protects its key", async () => {
  const dir = await mkdtemp(join(tmpdir(), "xr-cert-"));
  try {
    const first = await createDevelopmentTLS(dir, ["192.168.1.20"]);
    const cert = new X509Certificate(first.cert);
    assert.equal(cert.checkIP("192.168.1.20"), "192.168.1.20");
    assert.equal(cert.checkHost("localhost"), "localhost");
    assert.equal((await stat(join(dir, "development.pem"))).mode & 0o777, 0o600);
    const second = await createDevelopmentTLS(dir, ["192.168.1.20"]);
    assert.deepEqual(second.cert, first.cert, "reuse a valid development certificate");
    const changed = await createDevelopmentTLS(dir, ["192.168.1.21"]);
    assert.equal(new X509Certificate(changed.cert).checkIP("192.168.1.21"), "192.168.1.21");
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("regenerates a cached certificate with a mismatched private key", async () => {
  const dir = await mkdtemp(join(tmpdir(), "xr-cert-"));
  try {
    const addresses = ["192.168.1.20"];
    const old = await createDevelopmentTLS(dir, addresses);
    const other = await createDevelopmentTLS(join(dir, "other"), addresses);
    const cert = new X509Certificate(old.cert);
    const wrongKey = createPrivateKey(other.key).export({ type: "pkcs8", format: "pem" });
    await writeFile(join(dir, "development.pem"), cert.toString() + wrongKey, { mode: 0o600 });
    await writeFile(join(dir, "key.pem"), wrongKey, { mode: 0o600 });

    const repaired = await createDevelopmentTLS(dir, addresses);
    const repairedCert = new X509Certificate(repaired.cert);
    assert.equal(repairedCert.checkIP(addresses[0]), addresses[0]);
    assert.ok(repairedCert.checkPrivateKey(createPrivateKey(repaired.key)));
    assert.deepEqual(await createDevelopmentTLS(dir, addresses), repaired);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("concurrent TLS generation returns a matching pair for each requested address", async () => {
  const dir = await mkdtemp(join(tmpdir(), "xr-cert-"));
  try {
    const addresses = ["192.168.1.20", "192.168.1.21", "192.168.1.22"];
    const results = await Promise.allSettled(addresses.map((ip) => createDevelopmentTLS(dir, [ip])));

    for (const [index, result] of results.entries()) {
      if (result.status === "rejected") throw result.reason;
      const { cert, key } = result.value;
      const parsed = new X509Certificate(cert);
      assert.equal(parsed.checkIP(addresses[index]), addresses[index]);
      assert.ok(parsed.checkPrivateKey(createPrivateKey(key)));
    }
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("custom TLS keys must stay outside the served tree or inside .cert through symlinks", async (t) => {
  const root = fileURLToPath(new URL("../", import.meta.url));
  const inProject = await mkdtemp(join(root, ".tls-test-"));
  t.after(() => rm(inProject, { recursive: true, force: true }));
  const outsideProject = await mkdtemp(join(tmpdir(), "xr-tls-key-"));
  t.after(() => rm(outsideProject, { recursive: true, force: true }));
  await mkdir(join(root, ".cert"), { recursive: true, mode: 0o700 });
  const inCert = await mkdtemp(join(root, ".cert", "tls-test-"));
  t.after(() => rm(inCert, { recursive: true, force: true }));
  const originalCert = process.env.TLS_CERT;
  const originalKey = process.env.TLS_KEY;
  t.after(() => {
    if (originalCert === undefined) delete process.env.TLS_CERT;
    else process.env.TLS_CERT = originalCert;
    if (originalKey === undefined) delete process.env.TLS_KEY;
    else process.env.TLS_KEY = originalKey;
  });

  const filename = "private[dev].bin";
  const readableKey = join(inProject, filename);
  const externalKey = join(outsideProject, filename);
  const protectedKey = join(inCert, filename);
  const certPath = join(outsideProject, "cert.pem");
  await Promise.all([
    writeFile(readableKey, "test key"),
    writeFile(externalKey, "test key"),
    writeFile(protectedKey, "test key"),
    writeFile(certPath, "test cert"),
  ]);
  const protectedAlias = join(inCert, "readable-link");
  const exposedAlias = join(inProject, "protected-link");
  await symlink(readableKey, protectedAlias);
  await symlink(externalKey, exposedAlias);

  process.env.TLS_CERT = certPath;
  const loadWithKey = (keyPath: string) => {
    process.env.TLS_KEY = keyPath;
    return configureVite({ command: "serve", mode: "lan" });
  };
  await assert.rejects(() => loadWithKey(readableKey), /TLS_KEY/);
  await assert.rejects(() => loadWithKey(protectedAlias), /TLS_KEY/);
  await assert.rejects(() => loadWithKey(exposedAlias), /TLS_KEY/);
  for (const path of [protectedKey, externalKey]) {
    assert.deepEqual((await loadWithKey(path)).server?.https?.key, Buffer.from("test key"));
  }
});

test("LAN defaults bind every interface using HTTPS on fixed ports", () => {
  const config = networkConfig("lan", {});
  assert.equal(config.host, "0.0.0.0");
  assert.equal(config.https, true);
  assert.equal(config.port, 5174);
  assert.equal(config.previewPort, 5175);
  assert.equal(config.strictPort, true);
});

test("localhost alternative uses browser-trusted HTTP loopback", () => {
  assert.deepEqual(networkConfig("localhost", {}), {
    host: "localhost", https: false, port: 5174, previewPort: 5175, strictPort: true,
  });
});

test("requires a complete custom TLS key/cert pair", () => {
  assert.throws(() => networkConfig("lan", { TLS_CERT: "cert.pem" }), /TLS_KEY/);
  assert.throws(() => networkConfig("lan", { TLS_KEY: "key.pem" }), /TLS_CERT/);
  assert.deepEqual(networkConfig("lan", { TLS_KEY: "k", TLS_CERT: "c" }).https,
    { keyPath: "k", certPath: "c" });
});

test("certificate addresses include unique external IPv4 addresses", () => {
  assert.deepEqual(wifiAddresses({
    en0: [{ family: "IPv4", address: "192.168.1.20", internal: false }],
    lo0: [{ family: "IPv4", address: "127.0.0.1", internal: true }],
    en1: [{ family: "IPv6", address: "::1", internal: false },
      { family: "IPv4", address: "192.168.1.20", internal: false }],
  }), ["192.168.1.20"]);
});

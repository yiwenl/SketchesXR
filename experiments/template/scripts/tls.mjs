import { execFile } from "node:child_process";
import { createPrivateKey, X509Certificate } from "node:crypto";
import { chmod, lstat, mkdir, mkdtemp, readFile, writeFile, rename, rm } from "node:fs/promises";
import { isIP } from "node:net";
import { join } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

/** Use IP SANs (not DNS SANs) so the certificate also identifies Wi-Fi URLs. */
export async function createDevelopmentTLS(directory, addresses) {
  const ips = [...new Set(["127.0.0.1", ...addresses])];
  if (ips.some((ip) => !isIP(ip))) throw new Error("Invalid development certificate IP address");
  await mkdir(directory, { recursive: true, mode: 0o700 });
  if ((await lstat(directory)).isSymbolicLink()) throw new Error("Development TLS directory must not be a symlink");
  const cachePath = join(directory, "development.pem");
  const valid = (pem) => {
    const cert = new X509Certificate(pem);
    return Date.parse(cert.validTo) > Date.now() + 86400000 && cert.checkHost("localhost") &&
      ips.every((ip) => cert.checkIP(ip)) && cert.checkPrivateKey(createPrivateKey(pem));
  };
  try {
    if ((await lstat(cachePath)).isSymbolicLink()) throw new Error("Invalid TLS cache");
    const pem = await readFile(cachePath);
    if (valid(pem)) {
      await chmod(cachePath, 0o600);
      return { cert: pem, key: pem };
    }
  } catch { /* Missing, invalid or expired pairs are regenerated atomically. */ }
  const temporary = await mkdtemp(join(directory, "tls-"));
  const certPath = join(temporary, "cert.pem");
  const keyPath = join(temporary, "key.pem");
  const configPath = join(temporary, "openssl.cnf");
  const install = async (pem) => {
    const file = join(temporary, "development.pem");
    await writeFile(file, pem, { mode: 0o600 });
    await rename(file, cachePath);
    return { cert: pem, key: pem };
  };
  try {
    // Preserve a previously trusted development certificate when upgrading the cache.
    try {
      const legacy = Buffer.concat([await readFile(join(directory, "cert.pem")), await readFile(join(directory, "key.pem"))]);
      if (valid(legacy)) return await install(legacy);
    } catch { /* No valid legacy pair. */ }
    await writeFile(configPath, `[req]\nprompt = no\ndistinguished_name = dn\nx509_extensions = extensions\n[dn]\nCN = SketchesXR local development\n[extensions]\nsubjectAltName = DNS:localhost,${ips.map((ip) => `IP:${ip}`).join(",")}\nbasicConstraints = critical,CA:FALSE\nkeyUsage = critical,digitalSignature,keyEncipherment\nextendedKeyUsage = serverAuth\n`);
    // Pre-create the private key with restrictive permissions before OpenSSL writes it.
    await writeFile(keyPath, "", { mode: 0o600 });
    await chmod(keyPath, 0o600);
    await run("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-sha256", "-nodes",
      "-days", "30", "-config", configPath, "-keyout", keyPath, "-out", certPath]);
    const pem = Buffer.concat([await readFile(certPath), await readFile(keyPath)]);
    return await install(pem);
  } catch (error) {
    throw new Error("Cannot create development TLS certificate. Install OpenSSL or set TLS_CERT and TLS_KEY.", { cause: error });
  } finally { await rm(temporary, { recursive: true, force: true }); }
}

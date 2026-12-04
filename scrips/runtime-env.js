const { createCipheriv, createDecipheriv, hkdfSync, randomBytes } = require("node:crypto");

function key(secret) {
  if (!secret) throw new Error("PF_BUILD_CALLBACK_SECRET is missing.");
  return hkdfSync("sha256", secret, "", "pixelforge-runtime-env-v1", 32);
}

function seal(values, secret) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(secret), nonce);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(values), "utf8"), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), ciphertext]);
}

function open(artifact, secret) {
  if (artifact.length < 28) throw new Error("Invalid runtime environment artifact.");
  const decipher = createDecipheriv("aes-256-gcm", key(secret), artifact.subarray(0, 12));
  decipher.setAuthTag(artifact.subarray(12, 28));
  const plaintext = Buffer.concat([decipher.update(artifact.subarray(28)), decipher.final()]);
  return JSON.parse(plaintext.toString("utf8"));
}

module.exports = { seal, open };

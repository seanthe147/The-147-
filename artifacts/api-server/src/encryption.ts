import { createCipheriv, createDecipheriv, randomBytes, createHash, scrypt } from "node:crypto";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 16;
const AUTH_TAG_LENGTH = 16;
const SALT_LENGTH = 16;

function getEncryptionKey(): Buffer {
  const key = process.env.ENCRYPTION_KEY;
  if (!key) {
    throw new Error("ENCRYPTION_KEY environment variable is not set");
  }
  return createHash("sha256").update(key).digest();
}

export function encrypt(plaintext: string): string {
  if (!plaintext) return plaintext;
  const key = getEncryptionKey();
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  const combined = Buffer.concat([iv, authTag, encrypted]);
  return "enc:" + combined.toString("base64");
}

export function decrypt(ciphertext: string): string {
  if (!ciphertext) return ciphertext;
  if (!ciphertext.startsWith("enc:")) {
    return ciphertext;
  }
  const key = getEncryptionKey();
  const combined = Buffer.from(ciphertext.slice(4), "base64");
  const iv = combined.subarray(0, IV_LENGTH);
  const authTag = combined.subarray(IV_LENGTH, IV_LENGTH + AUTH_TAG_LENGTH);
  const encrypted = combined.subarray(IV_LENGTH + AUTH_TAG_LENGTH);
  const decipher = createDecipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_LENGTH });
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
  return decrypted.toString("utf8");
}

export function isEncrypted(value: string): boolean {
  return value?.startsWith("enc:");
}

export function hashEmail(email: string): string {
  return createHash("sha256").update(email.toLowerCase().trim()).digest("hex");
}

let activeDerivations = 0;
const derivationQueue: Array<() => void> = [];
async function derive(pin: string, salt: string): Promise<Buffer> {
  if (activeDerivations >= 2) {
    if (derivationQueue.length >= 64) throw new Error("Sign-in is busy. Please try again shortly.");
    await new Promise<void>(resolve => derivationQueue.push(resolve));
  } else activeDerivations++;
  try {
    return await new Promise<Buffer>((resolve, reject) =>
      scrypt(pin, salt, 64, (error, key) => error ? reject(error) : resolve(key)));
  } finally {
    const next = derivationQueue.shift();
    if (next) next(); else activeDerivations--;
  }
}
export async function hashPin(pin: string, salt?: string): Promise<{ hash: string; salt: string }> {
  const useSalt = salt || randomBytes(SALT_LENGTH).toString("hex");
  const derived = await derive(pin, useSalt);
  return { hash: derived.toString("hex"), salt: useSalt };
}

export async function verifyPin(pin: string, storedHash: string, salt: string): Promise<boolean> {
  const { hash } = await hashPin(pin, salt);
  if (hash.length !== storedHash.length) return false;
  const bufA = Buffer.from(hash);
  const bufB = Buffer.from(storedHash);
  let diff = 0;
  for (let i = 0; i < bufA.length; i++) {
    diff |= bufA[i] ^ bufB[i];
  }
  return diff === 0;
}

// Passwords use the same scrypt+salt scheme as PINs.
// Aliased separately so it's clear at the call site.
export function hashPassword(password: string, salt?: string): Promise<{ hash: string; salt: string }> {
  return hashPin(password, salt);
}

export function verifyPassword(password: string, storedHash: string, salt: string): Promise<boolean> {
  return verifyPin(password, storedHash, salt);
}

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;

export function readGalleryTokenEncryptionKey(env: NodeJS.ProcessEnv): Buffer | null {
  const value = env.GALLERY_TOKEN_ENCRYPTION_KEY?.trim();
  if (!value) return null;
  if (!/^[a-fA-F0-9]{64}$/.test(value)) {
    throw new Error("GALLERY_TOKEN_ENCRYPTION_KEY debe contener exactamente 64 caracteres hexadecimales.");
  }
  return Buffer.from(value, "hex");
}

export function encryptShareToken(token: string, key: Buffer): string {
  if (key.length !== 32) throw new Error("La clave de cifrado del QR debe tener 32 bytes.");
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return [iv, authTag, ciphertext].map((part) => part.toString("base64url")).join(".");
}

export function decryptShareToken(encrypted: string, key: Buffer): string {
  if (key.length !== 32) throw new Error("La clave de cifrado del QR debe tener 32 bytes.");
  const [ivText, authTagText, ciphertextText, ...extra] = encrypted.split(".");
  if (!ivText || !authTagText || !ciphertextText || extra.length > 0) throw new Error("El QR cifrado no es válido.");
  const iv = Buffer.from(ivText, "base64url");
  const authTag = Buffer.from(authTagText, "base64url");
  const ciphertext = Buffer.from(ciphertextText, "base64url");
  if (iv.length !== IV_LENGTH || authTag.length !== AUTH_TAG_LENGTH || ciphertext.length === 0) {
    throw new Error("El QR cifrado no es válido.");
  }
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
}

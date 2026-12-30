import { R2PhotoStorage, type PhotoStorage } from "./photo-storage.js";

export const DEFAULT_MAX_PHOTO_SIZE_BYTES = 20 * 1024 * 1024;
export const DEFAULT_UPLOAD_URL_TTL_SECONDS = 300;
export const PHOTO_RESERVATION_TTL_MS = 15 * 60 * 1000;
export const MAX_PHOTOS_PER_UPLOAD_REQUEST = 10;
export const MAX_PHOTOS_PER_GUEST = 30;
export const ALLOWED_PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

export type PhotoUploadConfig = {
  storage: PhotoStorage;
  maxPhotoSizeBytes: number;
  uploadUrlTtlSeconds: number;
  readUrlTtlSeconds: number;
};

function positiveInteger(value: string | undefined, fallback: number, name: string, maximum: number): number {
  if (value === undefined || value.trim() === "") return fallback;
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 1 || number > maximum) {
    throw new Error(`${name} debe ser un entero entre 1 y ${maximum}.`);
  }
  return number;
}

export function readPhotoUploadConfig(env: NodeJS.ProcessEnv): PhotoUploadConfig | null {
  const names = ["R2_ACCOUNT_ID", "R2_BUCKET_NAME", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY"] as const;
  const configured = names.filter((name) => Boolean(env[name]?.trim()));
  if (configured.length === 0) return null;
  if (configured.length !== names.length) {
    throw new Error("Configura todas las variables R2 antes de habilitar las cargas de fotos.");
  }

  const accountId = env.R2_ACCOUNT_ID!.trim();
  const endpoint = env.R2_ENDPOINT?.trim() || `https://${accountId}.r2.cloudflarestorage.com`;
  let endpointUrl: URL;
  try {
    endpointUrl = new URL(endpoint);
  } catch {
    throw new Error("R2_ENDPOINT debe ser una URL HTTPS válida.");
  }
  if (endpointUrl.protocol !== "https:" || endpointUrl.username || endpointUrl.password) {
    throw new Error("R2_ENDPOINT debe usar HTTPS y no incluir credenciales.");
  }

  return {
    storage: new R2PhotoStorage(
      env.R2_BUCKET_NAME!.trim(),
      endpointUrl.toString().replace(/\/$/, ""),
      env.R2_REGION?.trim() || "auto",
      env.R2_ACCESS_KEY_ID!.trim(),
      env.R2_SECRET_ACCESS_KEY!.trim(),
    ),
    maxPhotoSizeBytes: positiveInteger(
      env.MAX_PHOTO_SIZE_BYTES,
      DEFAULT_MAX_PHOTO_SIZE_BYTES,
      "MAX_PHOTO_SIZE_BYTES",
      100 * 1024 * 1024,
    ),
    uploadUrlTtlSeconds: positiveInteger(
      env.UPLOAD_URL_TTL_SECONDS,
      DEFAULT_UPLOAD_URL_TTL_SECONDS,
      "UPLOAD_URL_TTL_SECONDS",
      900,
    ),
    readUrlTtlSeconds: positiveInteger(
      env.READ_URL_TTL_SECONDS,
      DEFAULT_UPLOAD_URL_TTL_SECONDS,
      "READ_URL_TTL_SECONDS",
      900,
    ),
  };
}

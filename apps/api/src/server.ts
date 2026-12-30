import dotenv from "dotenv";
import { PrismaClient } from "@prisma/client";
import { createApp } from "./app.js";
import { readPhotoUploadConfig } from "./lib/photo-upload-config.js";
import { readPasswordRecoveryMailer } from "./lib/password-recovery.js";
import { readGalleryTokenEncryptionKey } from "./lib/share-token-crypto.js";
import { releaseExpiredPhotoReservations } from "./lib/photo-reservations.js";

dotenv.config({ path: "../../.env" });

const port = Number(process.env.PORT ?? 3001);
if (!Number.isInteger(port) || port < 1 || port > 65_535) {
  throw new Error("PORT debe ser un número entero entre 1 y 65535.");
}
const trustProxyHops = Number(process.env.API_TRUST_PROXY_HOPS ?? 0);
if (!Number.isInteger(trustProxyHops) || trustProxyHops < 0 || trustProxyHops > 10) {
  throw new Error("API_TRUST_PROXY_HOPS debe ser un entero entre 0 y 10.");
}

const prisma = new PrismaClient();
const uploadConfig = readPhotoUploadConfig(process.env);
const passwordRecoveryMailer = readPasswordRecoveryMailer(process.env);
const galleryTokenEncryptionKey = readGalleryTokenEncryptionKey(process.env);
const configuredOrigin = new URL(process.env.APP_ORIGIN ?? "http://localhost:5173");
if (configuredOrigin.pathname !== "/" || configuredOrigin.search || configuredOrigin.hash) {
  throw new Error("APP_ORIGIN debe ser un origen sin ruta, consulta ni fragmento.");
}
const additionalAllowedOrigins = (process.env.APP_ALLOWED_ORIGINS ?? "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean)
  .map((origin) => {
    const parsed = new URL(origin);
    if (parsed.pathname !== "/" || parsed.search || parsed.hash || parsed.username || parsed.password) {
      throw new Error("Cada valor de APP_ALLOWED_ORIGINS debe ser un origen sin ruta, consulta ni credenciales.");
    }
    return parsed.origin;
  });
const app = createApp(
  prisma,
  configuredOrigin.origin,
  process.env.NODE_ENV === "production",
  uploadConfig,
  trustProxyHops,
  passwordRecoveryMailer,
  "momentia",
  additionalAllowedOrigins,
  galleryTokenEncryptionKey,
);
const server = app.listen(port, "0.0.0.0", () => {
  console.info(`Momentia API escuchando en el puerto ${port}`);
});

const reservationReaper = setInterval(() => {
  void releaseExpiredPhotoReservations(prisma, uploadConfig?.storage ?? null).catch((error: unknown) => {
    console.error("No se pudieron liberar algunas reservas de fotos expiradas.", error instanceof Error ? error.name : "UnknownError");
  });
}, 60_000);
reservationReaper.unref();

async function cleanExpiredSessions() {
  try {
    const now = new Date();
    await Promise.all([
      prisma.session.deleteMany({ where: { expiresAt: { lte: now } } }),
      prisma.visitorSession.deleteMany({ where: { expiresAt: { lte: now } } }),
      prisma.passwordResetToken.deleteMany({ where: { expiresAt: { lte: now } } }),
      prisma.rateLimitCounter.deleteMany({ where: { expiresAt: { lte: now } } }),
    ]);
  } catch (error) {
    console.error("No se pudieron limpiar las sesiones y límites vencidos.", error instanceof Error ? error.name : "UnknownError");
  }
}

void cleanExpiredSessions();
const sessionReaper = setInterval(() => void cleanExpiredSessions(), 60 * 60 * 1000);
sessionReaper.unref();

async function shutdown() {
  clearInterval(reservationReaper);
  clearInterval(sessionReaper);
  server.close(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

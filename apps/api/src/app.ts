import express from "express";
import type { PrismaClient } from "@prisma/client";
import { createAuthRouter } from "./routes/auth.js";
import { createEventsRouter } from "./routes/events.js";
import { createGuestRouter } from "./routes/guest.js";
import { createInviteRouter } from "./routes/invites.js";
import { createPhotoRouter } from "./routes/photos.js";
import { createEventPhotoRouter } from "./routes/event-photos.js";
import { createGalleryLinkRouter, createPublicGalleryRouter } from "./routes/gallery.js";
import { createWeddingInvitationRouter } from "./routes/wedding-invitations.js";
import type { PhotoUploadConfig } from "./lib/photo-upload-config.js";
import type { PasswordRecoveryMailer } from "./lib/password-recovery.js";

export function createApp(
  prisma: PrismaClient,
  appOrigin: string,
  secureCookies: boolean,
  uploadConfig: PhotoUploadConfig | null = null,
  trustProxyHops = 0,
  passwordRecoveryMailer: PasswordRecoveryMailer | null = null,
  rateLimitNamespace = "momentia",
  additionalAllowedOrigins: readonly string[] = [],
) {
  const app = express();
  const allowedOrigins = new Set([appOrigin, ...additionalAllowedOrigins]);

  app.disable("x-powered-by");
  app.set("trust proxy", trustProxyHops);
  app.use((_request, response, next) => {
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("X-Frame-Options", "DENY");
    response.setHeader("Referrer-Policy", "no-referrer");
    response.setHeader("Permissions-Policy", "camera=(self), microphone=(), geolocation=()");
    if (secureCookies) response.setHeader("Strict-Transport-Security", "max-age=31536000");
    next();
  });
  app.use("/api", (_request, response, next) => {
    response.setHeader("Cache-Control", "no-store");
    next();
  });
  app.use(express.json({ limit: "1mb" }));
  app.use((request, response, next) => {
    const origin = request.get("origin");
    if (origin && !allowedOrigins.has(origin)) {
      response.status(403).json({ error: "ORIGIN_NOT_ALLOWED" });
      return;
    }
    next();
  });

  app.use("/api/auth", createAuthRouter(prisma, secureCookies, appOrigin, passwordRecoveryMailer, rateLimitNamespace));
  app.use("/api/events", createEventsRouter(prisma, rateLimitNamespace));
  app.use("/api/events", createInviteRouter(prisma, appOrigin, rateLimitNamespace));
  app.use("/api/events", createEventPhotoRouter(prisma, uploadConfig, rateLimitNamespace));
  app.use("/api/events", createGalleryLinkRouter(prisma, appOrigin, rateLimitNamespace));
  app.use("/api/guest", createGuestRouter(prisma, secureCookies, rateLimitNamespace));
  app.use("/api/guest/photos", createPhotoRouter(prisma, uploadConfig, rateLimitNamespace));
  app.use("/api/gallery", createPublicGalleryRouter(prisma, uploadConfig, rateLimitNamespace));
  app.use("/api", createWeddingInvitationRouter(prisma, appOrigin, rateLimitNamespace));

  app.get("/api/health", async (_request, response) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      response.status(200).json({ status: "ok", database: "ok" });
    } catch {
      response.status(503).json({ status: "degraded", database: "unavailable" });
    }
  });

  app.use((error: unknown, _request: express.Request, response: express.Response, _next: express.NextFunction) => {
    if (response.headersSent) return;
    if (error instanceof SyntaxError) {
      response.status(400).json({ error: "INVALID_JSON" });
      return;
    }
    response.status(500).json({ error: "INTERNAL_ERROR" });
  });

  return app;
}

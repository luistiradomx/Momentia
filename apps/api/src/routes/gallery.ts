import { PrismaClient } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import { hashSessionToken, newSessionToken } from "../lib/session.js";
import { decryptShareToken, encryptShareToken } from "../lib/share-token-crypto.js";
import { listGalleryPhotos, parseGalleryQuery } from "../lib/gallery.js";
import { createRateLimiter } from "../lib/rate-limit.js";
import type { PhotoUploadConfig } from "../lib/photo-upload-config.js";
import { requireOrganizer } from "../middleware/require-organizer.js";
import { eventOpeningDate, isEventAccessOpen } from "../lib/event-access.js";

const recoverGalleryLinkSchema = z.object({ url: z.string().trim().url().max(2048) });

export function createGalleryLinkRouter(
  prisma: PrismaClient,
  appOrigin: string,
  encryptionKey: Buffer | null,
  rateLimitNamespace = "momentia",
): Router {
  const router = Router();
  const galleryLinkMutationLimiter = createRateLimiter(prisma, `${rateLimitNamespace}:gallery-link-mutations`, 20, 15 * 60 * 1000);
  const galleryLinkReadLimiter = createRateLimiter(prisma, `${rateLimitNamespace}:gallery-link-reads`, 60, 15 * 60 * 1000);
  router.use(requireOrganizer(prisma));

  router.get("/:eventId/gallery-link", galleryLinkReadLimiter, async (request, response) => {
    const ownerId = response.locals.organizer.id as string;
    const event = await prisma.event.findFirst({
      where: { id: request.params.eventId, ownerId, deletedAt: null },
      select: { id: true, galleryTokenHash: true, galleryTokenEncrypted: true },
    });
    if (!event) return response.status(404).json({ error: "EVENT_NOT_FOUND" });
    if (!event.galleryTokenHash) return response.status(404).json({ error: "GALLERY_LINK_NOT_FOUND" });
    if (!event.galleryTokenEncrypted) return response.status(409).json({ error: "GALLERY_LINK_RECOVERY_REQUIRED" });
    if (!encryptionKey) return response.status(503).json({ error: "GALLERY_LINK_RECOVERY_NOT_CONFIGURED" });

    try {
      const token = decryptShareToken(event.galleryTokenEncrypted, encryptionKey);
      if (hashSessionToken(token) !== event.galleryTokenHash) return response.status(503).json({ error: "GALLERY_LINK_RECOVERY_NOT_CONFIGURED" });
      return response.status(200).json({ url: new URL(`/event/${token}`, appOrigin).toString() });
    } catch {
      return response.status(503).json({ error: "GALLERY_LINK_RECOVERY_NOT_CONFIGURED" });
    }
  });

  router.put("/:eventId/gallery-link", galleryLinkMutationLimiter, async (request, response) => {
    const parsed = recoverGalleryLinkSchema.safeParse(request.body);
    if (!parsed.success || !encryptionKey) {
      return response.status(parsed.success ? 503 : 400).json({ error: parsed.success ? "GALLERY_LINK_RECOVERY_NOT_CONFIGURED" : "INVALID_INPUT" });
    }
    let url: URL;
    try { url = new URL(parsed.data.url); } catch { return response.status(400).json({ error: "INVALID_INPUT" }); }
    const match = url.pathname.match(/^\/(?:event|gallery)\/([A-Za-z0-9_-]{43})\/?$/);
    if (url.origin !== appOrigin || url.search || url.hash || !match) {
      return response.status(400).json({ error: "GALLERY_LINK_RECOVERY_INVALID" });
    }
    const token = match[1]!;
    const tokenHash = hashSessionToken(token);
    const ownerId = response.locals.organizer.id as string;
    const event = await prisma.event.findFirst({
      where: { id: request.params.eventId, ownerId, deletedAt: null },
      select: { id: true, galleryTokenHash: true },
    });
    if (!event) return response.status(404).json({ error: "EVENT_NOT_FOUND" });
    if (event.galleryTokenHash !== tokenHash) return response.status(409).json({ error: "GALLERY_LINK_RECOVERY_INVALID" });

    const updated = await prisma.event.updateMany({
      where: { id: event.id, ownerId, deletedAt: null, galleryTokenHash: tokenHash },
      data: { galleryTokenEncrypted: encryptShareToken(token, encryptionKey) },
    });
    if (updated.count === 0) return response.status(409).json({ error: "GALLERY_LINK_RECOVERY_INVALID" });
    return response.status(200).json({ url: new URL(`/event/${token}`, appOrigin).toString() });
  });

  router.post("/:eventId/gallery-link", galleryLinkMutationLimiter, async (request, response) => {
    if (!encryptionKey) return response.status(503).json({ error: "GALLERY_LINK_RECOVERY_NOT_CONFIGURED" });
    const ownerId = response.locals.organizer.id as string;
    const event = await prisma.event.findFirst({
      where: { id: request.params.eventId, ownerId, deletedAt: null },
      select: { id: true },
    });
    if (!event) return response.status(404).json({ error: "EVENT_NOT_FOUND" });

    const token = newSessionToken();
    const updated = await prisma.$transaction(async (transaction) => {
      const changed = await transaction.event.updateMany({
        where: { id: event.id, ownerId, deletedAt: null },
        data: {
          galleryTokenHash: hashSessionToken(token),
          galleryTokenEncrypted: encryptShareToken(token, encryptionKey),
        },
      });
      if (changed.count === 0) return false;
      const now = new Date();
      await transaction.guest.updateMany({
        where: { eventId: event.id, anonymousAccess: true, revokedAt: null },
        data: { revokedAt: now },
      });
      await transaction.visitorSession.updateMany({
        where: { guest: { eventId: event.id, anonymousAccess: true } },
        data: { expiresAt: now },
      });
      return true;
    });
    if (!updated) return response.status(404).json({ error: "EVENT_NOT_FOUND" });
    return response.status(201).json({ url: new URL(`/event/${token}`, appOrigin).toString() });
  });

  router.delete("/:eventId/gallery-link", galleryLinkMutationLimiter, async (request, response) => {
    const eventId = request.params.eventId;
    const ownerId = response.locals.organizer.id as string;
    const updated = await prisma.$transaction(async (transaction) => {
      const changed = await transaction.event.updateMany({
        where: { id: eventId, ownerId, deletedAt: null },
        data: { galleryTokenHash: null, galleryTokenEncrypted: null },
      });
      if (changed.count === 0) return false;
      const now = new Date();
      await transaction.guest.updateMany({
        where: { eventId, anonymousAccess: true, revokedAt: null },
        data: { revokedAt: now },
      });
      await transaction.visitorSession.updateMany({
        where: { guest: { eventId, anonymousAccess: true } },
        data: { expiresAt: now },
      });
      return true;
    });
    if (!updated) return response.status(404).json({ error: "EVENT_NOT_FOUND" });
    return response.status(204).end();
  });

  return router;
}

export function createPublicGalleryRouter(prisma: PrismaClient, config: PhotoUploadConfig | null, rateLimitNamespace = "momentia"): Router {
  const router = Router();
  const publicGalleryLimiter = createRateLimiter(prisma, `${rateLimitNamespace}:public-gallery`, 120, 15 * 60 * 1000);

  router.get("/:token/photos", publicGalleryLimiter, async (request, response) => {
    if (!config) return response.status(503).json({ error: "PHOTO_STORAGE_NOT_CONFIGURED" });
    const token = request.params.token;
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return response.status(404).json({ error: "GALLERY_NOT_FOUND" });
    const event = await prisma.event.findFirst({
      where: {
        galleryTokenHash: hashSessionToken(token),
        deletedAt: null,
      },
      select: { id: true, eventDate: true },
    });
    if (!event) return response.status(404).json({ error: "GALLERY_NOT_FOUND" });
    if (!isEventAccessOpen(event.eventDate)) {
      return response.status(423).json({ error: "EVENT_NOT_OPEN", opensOn: eventOpeningDate(event.eventDate) });
    }

    const page = parseGalleryQuery(request.query);
    if (!page) return response.status(400).json({ error: "INVALID_GALLERY_QUERY" });
    try {
      return response.status(200).json({ eventId: event.id, ...await listGalleryPhotos(
        prisma, config.storage, event.id, page.cursor, page.limit, config.readUrlTtlSeconds,
      ) });
    } catch {
      return response.status(503).json({ error: "PHOTO_STORAGE_UNAVAILABLE" });
    }
  });

  return router;
}

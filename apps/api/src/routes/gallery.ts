import { PrismaClient } from "@prisma/client";
import { Router } from "express";
import { hashSessionToken, newSessionToken } from "../lib/session.js";
import { listGalleryPhotos, parseGalleryQuery } from "../lib/gallery.js";
import { createRateLimiter } from "../lib/rate-limit.js";
import type { PhotoUploadConfig } from "../lib/photo-upload-config.js";
import { requireOrganizer } from "../middleware/require-organizer.js";
import { eventOpeningDate, isEventAccessOpen } from "../lib/event-access.js";

export function createGalleryLinkRouter(prisma: PrismaClient, appOrigin: string, rateLimitNamespace = "momentia"): Router {
  const router = Router();
  const galleryLinkMutationLimiter = createRateLimiter(prisma, `${rateLimitNamespace}:gallery-link-mutations`, 20, 15 * 60 * 1000);
  router.use(requireOrganizer(prisma));

  router.post("/:eventId/gallery-link", galleryLinkMutationLimiter, async (request, response) => {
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
        data: { galleryTokenHash: hashSessionToken(token) },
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
        data: { galleryTokenHash: null },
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

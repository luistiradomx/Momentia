import { Prisma, type PrismaClient } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import { listGalleryPhotos, parseGalleryQuery } from "../lib/gallery.js";
import type { PhotoUploadConfig } from "../lib/photo-upload-config.js";
import { streamZip64, type ZipEntry } from "../lib/zip-stream.js";
import { createRateLimiter } from "../lib/rate-limit.js";
import { requireOrganizer } from "../middleware/require-organizer.js";

const moderationSchema = z.object({ hidden: z.boolean() });

function entryFilename(index: number, originalName: string): string {
  const leaf = originalName.split(/[\\/]/).pop() ?? "foto";
  const safeName = leaf
    .normalize("NFKC")
    .replace(/[\u0000-\u001f\u007f<>:\"|?*]/g, "_")
    .replace(/^\.+$/, "foto")
    .trim()
    .slice(0, 150) || "foto";
  return `${String(index).padStart(6, "0")}-${safeName}`;
}

async function* eventExportEntries(
  prisma: PrismaClient,
  storage: NonNullable<PhotoUploadConfig>["storage"],
  eventId: string,
  exportedAt: Date,
): AsyncGenerator<ZipEntry> {
  const pageSize = 100;
  let cursor: { uploadedAt: Date; id: string } | null = null;
  let index = 0;

  while (true) {
    const rows: Array<{ id: string; objectKey: string; originalName: string; uploadedAt: Date | null }> = await prisma.photo.findMany({
      where: {
        eventId,
        status: "READY",
        deletedAt: null,
        hiddenAt: null,
        uploadedAt: { lte: exportedAt },
        ...(cursor ? {
          OR: [
            { uploadedAt: { gt: cursor.uploadedAt } },
            { uploadedAt: cursor.uploadedAt, id: { gt: cursor.id } },
          ],
        } : {}),
      },
      orderBy: [{ uploadedAt: "asc" }, { id: "asc" }],
      take: pageSize,
      select: { id: true, objectKey: true, originalName: true, uploadedAt: true },
    });
    if (rows.length === 0) return;

    for (const photo of rows) {
      index += 1;
      yield {
        name: entryFilename(index, photo.originalName),
        source: await storage.getObjectStream(photo.objectKey),
      };
    }
    const last: (typeof rows)[number] = rows[rows.length - 1]!;
    cursor = { uploadedAt: last.uploadedAt!, id: last.id };
    if (rows.length < pageSize) return;
  }
}

export function createEventPhotoRouter(prisma: PrismaClient, config: PhotoUploadConfig | null, rateLimitNamespace = "momentia"): Router {
  const router = Router();
  const eventGalleryLimiter = createRateLimiter(prisma, `${rateLimitNamespace}:owner-event-gallery`, 120, 15 * 60 * 1000);
  const photoManagementLimiter = createRateLimiter(prisma, `${rateLimitNamespace}:owner-photo-management`, 60, 15 * 60 * 1000);
  const exportLimiter = createRateLimiter(prisma, `${rateLimitNamespace}:owner-event-export`, 5, 60 * 60 * 1000);
  router.use(requireOrganizer(prisma));

  router.get("/:eventId/photos", eventGalleryLimiter, async (request, response) => {
    if (!config) return response.status(503).json({ error: "PHOTO_STORAGE_NOT_CONFIGURED" });
    const ownerId = response.locals.organizer.id as string;
    const event = await prisma.event.findFirst({
      where: { id: request.params.eventId, ownerId, deletedAt: null },
      select: { id: true },
    });
    if (!event) return response.status(404).json({ error: "EVENT_NOT_FOUND" });

    const page = parseGalleryQuery(request.query);
    if (!page) return response.status(400).json({ error: "INVALID_GALLERY_QUERY" });
    try {
      return response.status(200).json({ eventId: event.id, ...await listGalleryPhotos(
        prisma, config.storage, event.id, page.cursor, page.limit, config.readUrlTtlSeconds,
        request.query.includeHidden === "true",
      ) });
    } catch {
      return response.status(503).json({ error: "PHOTO_STORAGE_UNAVAILABLE" });
    }
  });

  router.patch("/:eventId/photos/:photoId", photoManagementLimiter, async (request, response) => {
    const parsed = moderationSchema.safeParse(request.body);
    if (!parsed.success) return response.status(400).json({ error: "INVALID_INPUT", fields: ["hidden"] });
    const ownerId = response.locals.organizer.id as string;
    const event = await prisma.event.findFirst({
      where: { id: request.params.eventId, ownerId, deletedAt: null },
      select: { id: true },
    });
    if (!event) return response.status(404).json({ error: "EVENT_NOT_FOUND" });

    const updated = await prisma.$transaction(async (transaction) => {
      const eligible = await transaction.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        SELECT "id" FROM "Photo"
        WHERE "id" = ${request.params.photoId} AND "eventId" = ${event.id}
          AND "status" = 'READY' AND "deletedAt" IS NULL
        FOR UPDATE
      `);
      if (eligible.length === 0) return false;
      const changed = await transaction.photo.updateMany({
        where: { id: request.params.photoId, eventId: event.id, status: "READY", deletedAt: null },
        data: { hiddenAt: parsed.data.hidden ? new Date() : null },
      });
      if (changed.count === 0) return false;
      if (parsed.data.hidden) {
        await transaction.event.updateMany({
          where: { id: event.id, ownerId, coverPhotoId: request.params.photoId },
          data: { coverPhotoId: null },
        });
      }
      return true;
    });
    if (!updated) return response.status(404).json({ error: "PHOTO_NOT_FOUND" });
    return response.status(200).json({ id: request.params.photoId, hidden: parsed.data.hidden });
  });

  router.post("/:eventId/photos/:photoId/cover", photoManagementLimiter, async (request, response) => {
    const ownerId = response.locals.organizer.id as string;
    const event = await prisma.event.findFirst({
      where: { id: request.params.eventId, ownerId, deletedAt: null },
      select: { id: true },
    });
    if (!event) return response.status(404).json({ error: "EVENT_NOT_FOUND" });

    const coverPhoto = await prisma.$transaction(async (transaction) => {
      const eligible = await transaction.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        SELECT "id" FROM "Photo"
        WHERE "id" = ${request.params.photoId} AND "eventId" = ${event.id}
          AND "status" = 'READY' AND "deletedAt" IS NULL AND "hiddenAt" IS NULL
        FOR UPDATE
      `);
      if (eligible.length === 0) return false;
      const updated = await transaction.event.updateMany({
        where: { id: event.id, ownerId, deletedAt: null },
        data: { coverPhotoId: request.params.photoId },
      });
      return updated.count > 0;
    });
    if (!coverPhoto) return response.status(404).json({ error: "PHOTO_NOT_FOUND" });
    return response.status(200).json({ coverPhotoId: request.params.photoId });
  });

  router.delete("/:eventId/photos/:photoId", photoManagementLimiter, async (request, response) => {
    if (!config) return response.status(503).json({ error: "PHOTO_STORAGE_NOT_CONFIGURED" });
    const ownerId = response.locals.organizer.id as string;
    const photo = await prisma.photo.findFirst({
      where: {
        id: request.params.photoId,
        eventId: request.params.eventId,
        event: { ownerId, deletedAt: null },
        status: "READY",
        deletedAt: null,
      },
      select: { id: true, guestId: true, objectKey: true },
    });
    if (!photo) return response.status(404).json({ error: "PHOTO_NOT_FOUND" });

    try {
      await config.storage.deleteObject(photo.objectKey);
    } catch {
      return response.status(503).json({ error: "PHOTO_STORAGE_UNAVAILABLE" });
    }

    const deleted = await prisma.$transaction(async (transaction) => {
      const changed = await transaction.photo.updateMany({
        where: { id: photo.id, status: "READY", deletedAt: null },
        data: { status: "DELETED", deletedAt: new Date(), hiddenAt: null },
      });
      if (changed.count === 0) return false;
      await transaction.guest.updateMany({
        where: { id: photo.guestId, acceptedPhotoCount: { gt: 0 } },
        data: { acceptedPhotoCount: { decrement: 1 } },
      });
      await transaction.event.updateMany({
        where: { id: request.params.eventId, ownerId, coverPhotoId: photo.id },
        data: { coverPhotoId: null },
      });
      return true;
    });
    if (!deleted) return response.status(404).json({ error: "PHOTO_NOT_FOUND" });
    return response.status(204).end();
  });

  router.get("/:eventId/photos/export", exportLimiter, async (request, response) => {
    if (!config) return response.status(503).json({ error: "PHOTO_STORAGE_NOT_CONFIGURED" });
    const event = await prisma.event.findFirst({
      where: { id: request.params.eventId, ownerId: response.locals.organizer.id, deletedAt: null },
      select: { id: true },
    });
    if (!event) return response.status(404).json({ error: "EVENT_NOT_FOUND" });

    response.status(200);
    response.set({
      "Content-Type": "application/zip",
      "Content-Disposition": "attachment; filename=\"momentia-album.zip\"",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    });
    try {
      await streamZip64(response, eventExportEntries(prisma, config.storage, event.id, new Date()));
    } catch {
      if (!response.headersSent) return response.status(503).json({ error: "PHOTO_STORAGE_UNAVAILABLE" });
      response.destroy();
    }
  });

  return router;
}

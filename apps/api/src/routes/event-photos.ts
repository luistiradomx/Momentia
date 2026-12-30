import { Prisma, type PrismaClient } from "@prisma/client";
import express, { Router } from "express";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { listGalleryPhotos, parseGalleryQuery } from "../lib/gallery.js";
import type { PhotoUploadConfig } from "../lib/photo-upload-config.js";
import { ALLOWED_PHOTO_TYPES, MAX_PHOTOS_PER_UPLOAD_REQUEST, PHOTO_RESERVATION_TTL_MS } from "../lib/photo-upload-config.js";
import { streamZip64, type ZipEntry } from "../lib/zip-stream.js";
import { createRateLimiter } from "../lib/rate-limit.js";
import { requireOrganizer } from "../middleware/require-organizer.js";
import { eventOpeningDate, isEventAccessOpen } from "../lib/event-access.js";

const moderationSchema = z.object({ hidden: z.boolean() });
const ownerUploadRequestSchema = z.object({
  photos: z.array(z.object({
    originalName: z.string().trim().min(1).max(255),
    contentType: z.enum(ALLOWED_PHOTO_TYPES),
    sizeBytes: z.number().int().positive(),
  })).min(1).max(MAX_PHOTOS_PER_UPLOAD_REQUEST),
});

function safeOriginalName(name: string): string {
  const leaf = name.split(/[\\/]/).pop() ?? "photo";
  return leaf.replace(/[\u0000-\u001f\u007f]/g, "_").slice(0, 255) || "photo";
}

function isMissingObject(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as { name?: string; $metadata?: { httpStatusCode?: number } };
  return candidate.$metadata?.httpStatusCode === 404 || candidate.name === "NotFound" || candidate.name === "NoSuchKey";
}

async function releaseOwnerReservations(
  prisma: PrismaClient,
  storage: NonNullable<PhotoUploadConfig>["storage"] | null,
  ownerId: string,
  photoIds: string[],
): Promise<void> {
  if (photoIds.length === 0) return;
  const rows = await prisma.$transaction((transaction) => transaction.$queryRaw<Array<{ objectKey: string }>>(Prisma.sql`
    UPDATE "Photo"
    SET "status" = 'FAILED'
    WHERE "uploaderUserId" = ${ownerId} AND "guestId" IS NULL
      AND "status" = 'RESERVED' AND "id" IN (${Prisma.join(photoIds)})
    RETURNING "objectKey"
  `));
  if (!storage) return;
  await Promise.all(rows.map(async ({ objectKey }) => {
    try { await storage.deleteObject(objectKey); } catch { /* A storage lifecycle rule can remove abandoned upload objects. */ }
  }));
}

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
  const ownerUploadLimiter = createRateLimiter(prisma, `${rateLimitNamespace}:owner-photo-upload`, 60, 15 * 60 * 1000);
  const exportLimiter = createRateLimiter(prisma, `${rateLimitNamespace}:owner-event-export`, 5, 60 * 60 * 1000);
  router.use(requireOrganizer(prisma));

  router.post("/:eventId/photos/uploads", ownerUploadLimiter, async (request, response) => {
    if (!config) return response.status(503).json({ error: "PHOTO_STORAGE_NOT_CONFIGURED" });
    const parsed = ownerUploadRequestSchema.safeParse(request.body);
    if (!parsed.success) return response.status(400).json({ error: "INVALID_INPUT", fields: parsed.error.issues.map((issue) => issue.path.join(".")) });
    if (parsed.data.photos.some((photo) => photo.sizeBytes > config.maxPhotoSizeBytes)) {
      return response.status(413).json({ error: "PHOTO_TOO_LARGE", maxSizeBytes: config.maxPhotoSizeBytes });
    }

    const ownerId = response.locals.organizer.id as string;
    const event = await prisma.event.findFirst({
      where: { id: request.params.eventId, ownerId, deletedAt: null },
      select: { id: true },
    });
    if (!event) return response.status(404).json({ error: "EVENT_NOT_FOUND" });
    const reservationExpiresAt = new Date(Date.now() + PHOTO_RESERVATION_TTL_MS);
    const descriptors = parsed.data.photos.map((photo) => ({
      objectKey: `events/${event.id}/photos/${randomUUID()}`,
      originalName: safeOriginalName(photo.originalName),
      contentType: photo.contentType,
      sizeBytes: photo.sizeBytes,
    }));
    const reservations = await prisma.$transaction(async (transaction) => {
      const created = [];
      for (const descriptor of descriptors) {
        created.push(await transaction.photo.create({
          data: {
            eventId: event.id,
            uploaderUserId: ownerId,
            objectKey: descriptor.objectKey,
            originalName: descriptor.originalName,
            contentType: descriptor.contentType,
            sizeBytes: descriptor.sizeBytes,
            reservationExpiresAt,
          },
          select: { id: true, objectKey: true, contentType: true, sizeBytes: true },
        }));
      }
      return created;
    });
    try {
      const uploads = await Promise.all(reservations.map(async (photo) => ({
        id: photo.id,
        uploadUrl: await config.storage.createUploadUrl(photo.objectKey, photo.contentType, photo.sizeBytes, config.uploadUrlTtlSeconds),
        expiresAt: new Date(Date.now() + config.uploadUrlTtlSeconds * 1000).toISOString(),
        headers: { "Content-Type": photo.contentType },
      })));
      return response.status(201).json({ uploads, reservationExpiresAt: reservationExpiresAt.toISOString() });
    } catch {
      await releaseOwnerReservations(prisma, config.storage, ownerId, reservations.map(({ id }) => id));
      return response.status(503).json({ error: "PHOTO_STORAGE_UNAVAILABLE" });
    }
  });

  router.put(
    "/:eventId/photos/:photoId/content",
    ownerUploadLimiter,
    express.raw({ type: [...ALLOWED_PHOTO_TYPES], limit: config?.maxPhotoSizeBytes ?? 20 * 1024 * 1024 }),
    async (request, response) => {
      if (!config) return response.status(503).json({ error: "PHOTO_STORAGE_NOT_CONFIGURED" });
      const ownerId = response.locals.organizer.id as string;
      const photo = await prisma.photo.findFirst({
        where: {
          id: request.params.photoId,
          eventId: request.params.eventId,
          uploaderUserId: ownerId,
          status: "RESERVED",
          deletedAt: null,
        },
        select: { id: true, objectKey: true, contentType: true, sizeBytes: true, reservationExpiresAt: true },
      });
      if (!photo) return response.status(404).json({ error: "PHOTO_NOT_FOUND" });
      if (photo.reservationExpiresAt <= new Date()) return response.status(410).json({ error: "PHOTO_RESERVATION_EXPIRED" });

      const contentType = request.get("content-type")?.split(";")[0]?.trim();
      const body = request.body;
      if (!Buffer.isBuffer(body) || contentType !== photo.contentType || body.byteLength !== photo.sizeBytes) {
        return response.status(422).json({ error: "PHOTO_OBJECT_INVALID" });
      }
      try {
        await config.storage.putObject(photo.objectKey, photo.contentType, body);
      } catch {
        return response.status(503).json({ error: "PHOTO_STORAGE_UNAVAILABLE" });
      }
      return response.status(204).end();
    },
  );

  router.post("/:eventId/photos/:photoId/complete", ownerUploadLimiter, async (request, response) => {
    if (!config) return response.status(503).json({ error: "PHOTO_STORAGE_NOT_CONFIGURED" });
    const ownerId = response.locals.organizer.id as string;
    const photo = await prisma.photo.findFirst({
      where: { id: request.params.photoId, eventId: request.params.eventId, uploaderUserId: ownerId, status: { in: ["RESERVED", "READY"] }, deletedAt: null },
      select: { id: true, eventId: true, objectKey: true, contentType: true, sizeBytes: true, status: true, reservationExpiresAt: true },
    });
    if (!photo) return response.status(404).json({ error: "PHOTO_NOT_FOUND" });
    if (photo.status === "READY") return response.status(200).json({ id: photo.id, status: "READY" });
    if (photo.reservationExpiresAt <= new Date()) return response.status(410).json({ error: "PHOTO_RESERVATION_EXPIRED" });

    let inspection;
    try {
      inspection = await config.storage.inspectObject(photo.objectKey);
    } catch (error) {
      if (isMissingObject(error)) return response.status(409).json({ error: "PHOTO_UPLOAD_NOT_FOUND" });
      return response.status(503).json({ error: "PHOTO_STORAGE_UNAVAILABLE" });
    }
    if (
      inspection.sizeBytes !== photo.sizeBytes || inspection.sizeBytes > config.maxPhotoSizeBytes ||
      inspection.contentType !== photo.contentType || inspection.signatureContentType !== photo.contentType
    ) {
      await releaseOwnerReservations(prisma, config.storage, ownerId, [photo.id]);
      return response.status(422).json({ error: "PHOTO_OBJECT_INVALID" });
    }

    const changed = await prisma.$queryRaw<Array<{ id: string }>>(Prisma.sql`
      UPDATE "Photo"
      SET "status" = 'READY', "uploadedAt" = NOW()
      WHERE "id" = ${photo.id} AND "eventId" = ${photo.eventId} AND "uploaderUserId" = ${ownerId}
        AND "status" = 'RESERVED' AND "reservationExpiresAt" > NOW()
      RETURNING "id"
    `);
    if (changed.length > 0) return response.status(200).json({ id: photo.id, status: "READY" });
    const current = await prisma.photo.findFirst({ where: { id: photo.id, uploaderUserId: ownerId, status: "READY" }, select: { id: true } });
    if (current) return response.status(200).json({ id: current.id, status: "READY" });
    return response.status(410).json({ error: "PHOTO_RESERVATION_EXPIRED" });
  });

  router.post("/:eventId/photos/:photoId/cancel", ownerUploadLimiter, async (request, response) => {
    const ownerId = response.locals.organizer.id as string;
    const photo = await prisma.photo.findFirst({
      where: { id: request.params.photoId, eventId: request.params.eventId, uploaderUserId: ownerId, deletedAt: null },
      select: { id: true, status: true },
    });
    if (!photo) return response.status(404).json({ error: "PHOTO_NOT_FOUND" });
    if (photo.status === "READY") return response.status(409).json({ error: "PHOTO_ALREADY_ACCEPTED" });
    if (photo.status === "RESERVED") await releaseOwnerReservations(prisma, config?.storage ?? null, ownerId, [photo.id]);
    return response.status(204).end();
  });

  router.get("/:eventId/cover", eventGalleryLimiter, async (request, response) => {
    if (!config) return response.status(503).json({ error: "PHOTO_STORAGE_NOT_CONFIGURED" });
    const ownerId = response.locals.organizer.id as string;
    const event = await prisma.event.findFirst({
      where: { id: request.params.eventId, ownerId, deletedAt: null },
      select: { id: true, eventDate: true, coverPhotoId: true },
    });
    if (!event) return response.status(404).json({ error: "EVENT_NOT_FOUND" });
    if (!isEventAccessOpen(event.eventDate)) {
      return response.status(423).json({ error: "EVENT_NOT_OPEN", opensOn: eventOpeningDate(event.eventDate) });
    }
    if (!event.coverPhotoId) return response.status(404).json({ error: "PHOTO_NOT_FOUND" });
    const cover = await prisma.photo.findFirst({
      where: { id: event.coverPhotoId, eventId: event.id, status: "READY", deletedAt: null, hiddenAt: null },
      select: { objectKey: true },
    });
    if (!cover) return response.status(404).json({ error: "PHOTO_NOT_FOUND" });
    try {
      const url = await config.storage.createReadUrl(cover.objectKey, config.readUrlTtlSeconds);
      response.setHeader("Cache-Control", "private, no-store");
      return response.redirect(302, url);
    } catch {
      return response.status(503).json({ error: "PHOTO_STORAGE_UNAVAILABLE" });
    }
  });

  router.get("/:eventId/photos", eventGalleryLimiter, async (request, response) => {
    if (!config) return response.status(503).json({ error: "PHOTO_STORAGE_NOT_CONFIGURED" });
    const ownerId = response.locals.organizer.id as string;
    const event = await prisma.event.findFirst({
      where: { id: request.params.eventId, ownerId, deletedAt: null },
      select: { id: true, eventDate: true },
    });
    if (!event) return response.status(404).json({ error: "EVENT_NOT_FOUND" });
    if (!isEventAccessOpen(event.eventDate)) {
      return response.status(423).json({ error: "EVENT_NOT_OPEN", opensOn: eventOpeningDate(event.eventDate) });
    }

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
      if (photo.guestId) {
        await transaction.guest.updateMany({
          where: { id: photo.guestId, acceptedPhotoCount: { gt: 0 } },
          data: { acceptedPhotoCount: { decrement: 1 } },
        });
      }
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
      select: { id: true, eventDate: true },
    });
    if (!event) return response.status(404).json({ error: "EVENT_NOT_FOUND" });
    if (!isEventAccessOpen(event.eventDate)) {
      return response.status(423).json({ error: "EVENT_NOT_OPEN", opensOn: eventOpeningDate(event.eventDate) });
    }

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

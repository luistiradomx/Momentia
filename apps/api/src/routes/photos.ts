import { Prisma, type PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import express, { Router } from "express";
import { z } from "zod";
import { requireVisitorSession } from "../middleware/require-visitor-session.js";
import { createRateLimiter } from "../lib/rate-limit.js";
import { listGalleryPhotos, parseGalleryQuery } from "../lib/gallery.js";
import {
  ALLOWED_PHOTO_TYPES,
  MAX_PHOTOS_PER_GUEST,
  MAX_PHOTOS_PER_UPLOAD_REQUEST,
  PHOTO_RESERVATION_TTL_MS,
  type PhotoUploadConfig,
} from "../lib/photo-upload-config.js";
import { releaseExpiredPhotoReservations, releasePhotoReservations } from "../lib/photo-reservations.js";

const uploadRequestSchema = z.object({
  photos: z.array(z.object({
    originalName: z.string().trim().min(1).max(255),
    contentType: z.enum(ALLOWED_PHOTO_TYPES),
    sizeBytes: z.number().int().positive(),
  })).min(1).max(MAX_PHOTOS_PER_UPLOAD_REQUEST),
});

function inputError(response: import("express").Response, issues: z.ZodIssue[]) {
  return response.status(400).json({ error: "INVALID_INPUT", fields: issues.map((issue) => issue.path.join(".")) });
}

function safeOriginalName(name: string): string {
  const leaf = name.split(/[\\/]/).pop() ?? "photo";
  return leaf.replace(/[\u0000-\u001f\u007f]/g, "_").slice(0, 255) || "photo";
}

function isMissingObject(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as { name?: string; $metadata?: { httpStatusCode?: number } };
  return candidate.$metadata?.httpStatusCode === 404 || candidate.name === "NotFound" || candidate.name === "NoSuchKey";
}

export function createPhotoRouter(prisma: PrismaClient, config: PhotoUploadConfig | null, rateLimitNamespace = "momentia"): Router {
  const router = Router({ mergeParams: true });
  const galleryLimiter = createRateLimiter(prisma, `${rateLimitNamespace}:guest-gallery`, 120, 15 * 60 * 1000);
  const uploadLimiter = createRateLimiter(prisma, `${rateLimitNamespace}:guest-photo-upload`, 30, 15 * 60 * 1000);
  const reservationLimiter = createRateLimiter(prisma, `${rateLimitNamespace}:guest-photo-reservation`, 120, 15 * 60 * 1000);
  router.use(requireVisitorSession(prisma));

  router.get("/", galleryLimiter, async (request, response) => {
    if (!config) return response.status(503).json({ error: "PHOTO_STORAGE_NOT_CONFIGURED" });
    const { event } = response.locals.visitorAccess as { event: { id: string } };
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

  router.get("/quota", async (_request, response) => {
    const { guest } = response.locals.visitorAccess as { guest: { reservedPhotoCount: number; acceptedPhotoCount: number } };
    return response.status(200).json({
      limit: MAX_PHOTOS_PER_GUEST,
      remaining: Math.max(0, MAX_PHOTOS_PER_GUEST - guest.reservedPhotoCount - guest.acceptedPhotoCount),
    });
  });

  router.post("/uploads", uploadLimiter, async (request, response) => {
    if (!config) return response.status(503).json({ error: "PHOTO_STORAGE_NOT_CONFIGURED" });
    const parsed = uploadRequestSchema.safeParse(request.body);
    if (!parsed.success) return inputError(response, parsed.error.issues);
    if (parsed.data.photos.some((photo) => photo.sizeBytes > config.maxPhotoSizeBytes)) {
      return response.status(413).json({ error: "PHOTO_TOO_LARGE", maxSizeBytes: config.maxPhotoSizeBytes });
    }

    const { guest, event } = response.locals.visitorAccess as { guest: { id: string }; event: { id: string } };
    await releaseExpiredPhotoReservations(prisma, config.storage, guest.id);
    const now = new Date();
    const reservationExpiresAt = new Date(now.getTime() + PHOTO_RESERVATION_TTL_MS);
    const descriptors = parsed.data.photos.map((photo) => ({
      objectKey: `events/${event.id}/photos/${randomUUID()}`,
      originalName: safeOriginalName(photo.originalName),
      contentType: photo.contentType,
      sizeBytes: photo.sizeBytes,
    }));

    let reservations: Array<{ id: string; objectKey: string; contentType: string; sizeBytes: number }>;
    try {
      reservations = await prisma.$transaction(async (transaction) => {
        const reserved = await transaction.$queryRaw<Array<{ id: string }>>(Prisma.sql`
          UPDATE "Guest"
          SET "reservedPhotoCount" = "reservedPhotoCount" + ${descriptors.length}
          WHERE "id" = ${guest.id}
            AND "revokedAt" IS NULL
            AND "reservedPhotoCount" + "acceptedPhotoCount" + ${descriptors.length} <= ${MAX_PHOTOS_PER_GUEST}
            AND EXISTS (
              SELECT 1 FROM "Event"
              WHERE "Event"."id" = "Guest"."eventId" AND "Event"."deletedAt" IS NULL
            )
          RETURNING "id"
        `);
        if (reserved.length === 0) throw new Error("PHOTO_QUOTA_EXCEEDED");

        const created = [];
        for (const descriptor of descriptors) {
          created.push(await transaction.photo.create({
            data: {
              eventId: event.id,
              guestId: guest.id,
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
    } catch (error) {
      if (error instanceof Error && error.message === "PHOTO_QUOTA_EXCEEDED") {
        return response.status(409).json({ error: "PHOTO_QUOTA_EXCEEDED", limit: MAX_PHOTOS_PER_GUEST });
      }
      throw error;
    }

    try {
      const uploads = await Promise.all(reservations.map(async (photo) => ({
        id: photo.id,
        uploadUrl: await config.storage.createUploadUrl(
          photo.objectKey,
          photo.contentType,
          photo.sizeBytes,
          config.uploadUrlTtlSeconds,
        ),
        expiresAt: new Date(Date.now() + config.uploadUrlTtlSeconds * 1000).toISOString(),
        headers: { "Content-Type": photo.contentType },
      })));
      return response.status(201).json({ uploads, reservationExpiresAt: reservationExpiresAt.toISOString() });
    } catch {
      await releasePhotoReservations(prisma, guest.id, reservations.map(({ id }) => id), config.storage);
      return response.status(503).json({ error: "PHOTO_STORAGE_UNAVAILABLE" });
    }
  });

  // Same-origin upload fallback keeps mobile/tunnel uploads working when the
  // temporary web origin is not present in the R2 bucket's CORS allowlist.
  router.put(
    "/:photoId/content",
    reservationLimiter,
    express.raw({ type: [...ALLOWED_PHOTO_TYPES], limit: config?.maxPhotoSizeBytes ?? 20 * 1024 * 1024 }),
    async (request, response) => {
      if (!config) return response.status(503).json({ error: "PHOTO_STORAGE_NOT_CONFIGURED" });
      const { guest, event } = response.locals.visitorAccess as { guest: { id: string }; event: { id: string } };
      const photo = await prisma.photo.findFirst({
        where: { id: request.params.photoId, eventId: event.id, guestId: guest.id, status: "RESERVED", deletedAt: null },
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

  router.post("/:photoId/complete", reservationLimiter, async (request, response) => {
    if (!config) return response.status(503).json({ error: "PHOTO_STORAGE_NOT_CONFIGURED" });
    const { guest } = response.locals.visitorAccess as { guest: { id: string } };
    const photo = await prisma.photo.findFirst({
      where: { id: request.params.photoId, guestId: guest.id },
      select: { id: true, objectKey: true, contentType: true, sizeBytes: true, status: true, reservationExpiresAt: true },
    });
    if (!photo) return response.status(404).json({ error: "PHOTO_NOT_FOUND" });
    if (photo.status === "READY") return response.status(200).json({ id: photo.id, status: "READY" });
    if (photo.status !== "RESERVED" || photo.reservationExpiresAt <= new Date()) {
      return response.status(410).json({ error: "PHOTO_RESERVATION_EXPIRED" });
    }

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
      await releasePhotoReservations(prisma, guest.id, [photo.id], config.storage);
      return response.status(422).json({ error: "PHOTO_OBJECT_INVALID" });
    }

    const result = await prisma.$transaction(async (transaction) => {
      const changed = await transaction.$queryRaw<Array<{ id: string; eventId: string; guestId: string; uploadedAt: Date }>>(Prisma.sql`
        UPDATE "Photo"
        SET "status" = 'READY', "uploadedAt" = NOW()
        WHERE "id" = ${photo.id} AND "guestId" = ${guest.id}
          AND "status" = 'RESERVED' AND "reservationExpiresAt" > NOW()
        RETURNING "id", "eventId", "guestId", "uploadedAt"
      `);
      if (changed.length > 0) {
        await transaction.guest.update({
          where: { id: guest.id },
          data: { reservedPhotoCount: { decrement: 1 }, acceptedPhotoCount: { increment: 1 } },
        });
        return { id: changed[0]!.id, status: "READY" as const };
      }
      const current = await transaction.photo.findFirst({
        where: { id: photo.id, guestId: guest.id },
        select: { id: true, status: true },
      });
      return current?.status === "READY" ? { id: current.id, status: "READY" as const } : null;
    });
    if (!result) return response.status(410).json({ error: "PHOTO_RESERVATION_EXPIRED" });
    return response.status(200).json(result);
  });

  router.post("/:photoId/cancel", reservationLimiter, async (request, response) => {
    const { guest } = response.locals.visitorAccess as { guest: { id: string } };
    const photo = await prisma.photo.findFirst({
      where: { id: request.params.photoId, guestId: guest.id },
      select: { id: true, status: true },
    });
    if (!photo) return response.status(404).json({ error: "PHOTO_NOT_FOUND" });
    if (photo.status === "READY") return response.status(409).json({ error: "PHOTO_ALREADY_ACCEPTED" });
    if (photo.status === "RESERVED") {
      await releasePhotoReservations(prisma, guest.id, [photo.id], config?.storage ?? null);
    }
    return response.status(204).end();
  });

  return router;
}

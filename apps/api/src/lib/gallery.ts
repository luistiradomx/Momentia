import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import type { PhotoStorage } from "./photo-storage.js";

const galleryQuerySchema = z.object({
  cursor: z.string().max(300).optional(),
  limit: z.coerce.number().int().min(1).max(60).default(24),
});

type Cursor = { createdAt: Date; id: string };

export function parseGalleryQuery(query: unknown): { cursor: Cursor | null; limit: number } | null {
  const parsed = galleryQuerySchema.safeParse(query);
  if (!parsed.success) return null;
  if (!parsed.data.cursor) return { cursor: null, limit: parsed.data.limit };

  try {
    const decoded = JSON.parse(Buffer.from(parsed.data.cursor, "base64url").toString("utf8")) as {
      createdAt?: unknown;
      id?: unknown;
    };
    if (typeof decoded.createdAt !== "string" || typeof decoded.id !== "string" || !/^[A-Za-z0-9_-]{1,80}$/.test(decoded.id)) {
      return null;
    }
    const createdAt = new Date(decoded.createdAt);
    if (Number.isNaN(createdAt.valueOf())) return null;
    return { cursor: { createdAt, id: decoded.id }, limit: parsed.data.limit };
  } catch {
    return null;
  }
}

function encodeCursor(cursor: Cursor): string {
  return Buffer.from(JSON.stringify({ createdAt: cursor.createdAt.toISOString(), id: cursor.id })).toString("base64url");
}

export async function listGalleryPhotos(
  prisma: PrismaClient,
  storage: PhotoStorage,
  eventId: string,
  cursor: Cursor | null,
  limit: number,
  readUrlTtlSeconds: number,
  includeHidden = false,
) {
  const rows = await prisma.photo.findMany({
    where: {
      eventId,
      status: "READY",
      deletedAt: null,
      ...(includeHidden ? {} : { hiddenAt: null }),
      ...(cursor ? {
        OR: [
          { createdAt: { lt: cursor.createdAt } },
          { createdAt: cursor.createdAt, id: { lt: cursor.id } },
        ],
      } : {}),
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit + 1,
    select: {
      id: true,
      objectKey: true,
      originalName: true,
      contentType: true,
      sizeBytes: true,
      createdAt: true,
      uploadedAt: true,
      hiddenAt: true,
    },
  });

  const hasMore = rows.length > limit;
  const visible = rows.slice(0, limit);
  const photos = await Promise.all(visible.map(async (photo) => ({
    id: photo.id,
    originalName: photo.originalName,
    contentType: photo.contentType,
    sizeBytes: photo.sizeBytes,
    uploadedAt: (photo.uploadedAt ?? photo.createdAt).toISOString(),
    hidden: photo.hiddenAt !== null,
    url: await storage.createReadUrl(photo.objectKey, readUrlTtlSeconds),
    downloadUrl: await storage.createDownloadUrl(photo.objectKey, photo.originalName, readUrlTtlSeconds),
  })));

  const last = visible.at(-1);
  return {
    photos,
    nextCursor: hasMore && last ? encodeCursor({ createdAt: last.createdAt, id: last.id }) : null,
    readUrlExpiresAt: new Date(Date.now() + readUrlTtlSeconds * 1000).toISOString(),
  };
}

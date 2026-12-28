import { Prisma, type PrismaClient } from "@prisma/client";
import type { PhotoStorage } from "./photo-storage.js";

type ReservationRow = { id: string; guestId: string; objectKey: string };

async function releaseRows(
  prisma: PrismaClient,
  guestId: string,
  where: Prisma.Sql,
): Promise<ReservationRow[]> {
  return prisma.$transaction(async (transaction) => {
    const released = await transaction.$queryRaw<ReservationRow[]>(Prisma.sql`
      UPDATE "Photo"
      SET "status" = 'FAILED'
      WHERE "guestId" = ${guestId} AND "status" = 'RESERVED' AND ${where}
      RETURNING "id", "guestId", "objectKey"
    `);
    if (released.length > 0) {
      await transaction.guest.update({
        where: { id: guestId },
        data: { reservedPhotoCount: { decrement: released.length } },
      });
    }
    return released;
  });
}

async function deleteObjects(storage: PhotoStorage | null, rows: ReservationRow[]): Promise<void> {
  if (!storage) return;
  await Promise.all(rows.map(async ({ objectKey }) => {
    try {
      await storage.deleteObject(objectKey);
    } catch {
      // The database reservation is already released; a later storage sweep can remove leftovers.
    }
  }));
}

export async function releasePhotoReservations(
  prisma: PrismaClient,
  guestId: string,
  photoIds: string[],
  storage: PhotoStorage | null,
): Promise<void> {
  if (photoIds.length === 0) return;
  const released = await releaseRows(
    prisma,
    guestId,
    Prisma.sql`"id" IN (${Prisma.join(photoIds)})`,
  );
  await deleteObjects(storage, released);
}

export async function releaseExpiredPhotoReservations(
  prisma: PrismaClient,
  storage: PhotoStorage | null,
  guestId?: string,
): Promise<number> {
  const now = new Date();
  const expired = await prisma.photo.findMany({
    where: {
      status: "RESERVED",
      reservationExpiresAt: { lte: now },
      ...(guestId ? { guestId } : {}),
    },
    orderBy: { reservationExpiresAt: "asc" },
    take: 250,
    select: { id: true, guestId: true },
  });
  const grouped = new Map<string, string[]>();
  for (const row of expired) grouped.set(row.guestId, [...(grouped.get(row.guestId) ?? []), row.id]);

  let totalReleased = 0;
  for (const [ownerGuestId, photoIds] of grouped) {
    const released = await releaseRows(
      prisma,
      ownerGuestId,
      Prisma.sql`"id" IN (${Prisma.join(photoIds)}) AND "reservationExpiresAt" <= ${now}`,
    );
    totalReleased += released.length;
    await deleteObjects(storage, released);
  }
  return totalReleased;
}

import type { RequestHandler } from "express";
import type { PrismaClient } from "@prisma/client";
import { hashSessionToken, readVisitorSessionToken } from "../lib/session.js";
import { eventOpeningDate, isEventAccessOpen } from "../lib/event-access.js";

export function requireVisitorSession(prisma: PrismaClient): RequestHandler {
  return async (request, response, next) => {
    const eventId = typeof request.params.eventId === "string" ? request.params.eventId : "";
    const token = eventId ? readVisitorSessionToken(request, eventId) : null;
    if (!eventId || !token) {
      response.status(401).json({ error: "EVENT_ACCESS_REQUIRED" });
      return;
    }

    const session = await prisma.visitorSession.findUnique({
      where: { tokenHash: hashSessionToken(token) },
      select: {
        expiresAt: true,
        guest: {
          select: {
            id: true,
            displayName: true,
            anonymousAccess: true,
            revokedAt: true,
            reservedPhotoCount: true,
            acceptedPhotoCount: true,
            event: {
              select: { id: true, name: true, eventDate: true, galleryTokenHash: true, deletedAt: true },
            },
          },
        },
      },
    });
    const guest = session?.guest;
    if (
      !session || session.expiresAt <= new Date() || !guest || !guest.anonymousAccess || guest.revokedAt ||
      guest.event.id !== eventId || !guest.event.galleryTokenHash || guest.event.deletedAt
    ) {
      response.status(401).json({ error: "EVENT_ACCESS_REQUIRED" });
      return;
    }
    if (!isEventAccessOpen(guest.event.eventDate)) {
      response.status(423).json({ error: "EVENT_NOT_OPEN", opensOn: eventOpeningDate(guest.event.eventDate) });
      return;
    }

    response.locals.visitorAccess = { guest, event: guest.event };
    next();
  };
}

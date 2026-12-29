import type { PrismaClient } from "@prisma/client";
import { Router } from "express";
import { createRateLimiter } from "../lib/rate-limit.js";
import {
  hashSessionToken,
  newSessionToken,
  readVisitorSessionToken,
  setVisitorSessionCookie,
  VISITOR_SESSION_TTL_MS,
} from "../lib/session.js";
import { MAX_PHOTOS_PER_GUEST } from "../lib/photo-upload-config.js";
import { eventOpeningDate, isEventAccessOpen } from "../lib/event-access.js";

export function createEventAccessRouter(prisma: PrismaClient, secureCookies: boolean, rateLimitNamespace = "momentia"): Router {
  const router = Router();
  const accessLimiter = createRateLimiter(prisma, `${rateLimitNamespace}:event-qr-access`, 80, 15 * 60 * 1000);

  router.post("/:token", accessLimiter, async (request, response) => {
    const token = typeof request.params.token === "string" ? request.params.token : "";
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return response.status(404).json({ error: "EVENT_ACCESS_NOT_FOUND" });

    const event = await prisma.event.findFirst({
      where: { galleryTokenHash: hashSessionToken(token), deletedAt: null },
      select: { id: true, name: true, eventDate: true },
    });
    if (!event) return response.status(404).json({ error: "EVENT_ACCESS_NOT_FOUND" });
    if (!isEventAccessOpen(event.eventDate)) {
      return response.status(200).json({
        event: { id: event.id, name: event.name, eventDate: event.eventDate },
        access: { status: "locked", opensOn: eventOpeningDate(event.eventDate) },
      });
    }

    const browserToken = readVisitorSessionToken(request, event.id);
    const existingSession = browserToken ? await prisma.visitorSession.findUnique({
      where: { tokenHash: hashSessionToken(browserToken) },
      select: {
        expiresAt: true,
        guest: { select: { id: true, eventId: true, anonymousAccess: true, revokedAt: true, reservedPhotoCount: true, acceptedPhotoCount: true } },
      },
    }) : null;
    const now = new Date();
    if (
      existingSession && existingSession.expiresAt > now && existingSession.guest.eventId === event.id &&
      existingSession.guest.anonymousAccess && !existingSession.guest.revokedAt
    ) {
      const guest = existingSession.guest;
      return response.status(200).json({
        event,
        access: { status: "open" },
        photoLimit: MAX_PHOTOS_PER_GUEST,
        photosRemaining: Math.max(0, MAX_PHOTOS_PER_GUEST - guest.reservedPhotoCount - guest.acceptedPhotoCount),
      });
    }

    const sessionToken = newSessionToken();
    const expiresAt = new Date(now.getTime() + VISITOR_SESSION_TTL_MS);
    await prisma.$transaction(async (transaction) => {
      const guest = await transaction.guest.create({
        data: { eventId: event.id, displayName: "Invitado", anonymousAccess: true },
        select: { id: true },
      });
      await transaction.visitorSession.create({
        data: { guestId: guest.id, tokenHash: hashSessionToken(sessionToken), expiresAt },
      });
    });
    setVisitorSessionCookie(response, event.id, sessionToken, secureCookies);

    return response.status(200).json({ event, access: { status: "open" }, photoLimit: MAX_PHOTOS_PER_GUEST, photosRemaining: MAX_PHOTOS_PER_GUEST });
  });

  return router;
}

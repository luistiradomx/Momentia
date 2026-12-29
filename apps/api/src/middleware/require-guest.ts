import type { RequestHandler } from "express";
import type { PrismaClient } from "@prisma/client";
import { hashSessionToken, readGuestSessionToken } from "../lib/session.js";

export function requireGuest(prisma: PrismaClient): RequestHandler {
  return async (request, response, next) => {
    const token = readGuestSessionToken(request);
    if (!token) {
      response.status(401).json({ error: "GUEST_AUTH_REQUIRED" });
      return;
    }

    const tokenHash = hashSessionToken(token);
    const accountSession = await prisma.guestAccountSession.findUnique({
      where: { tokenHash },
      select: {
        expiresAt: true,
        accountId: true,
        activeGuest: {
          select: {
            id: true,
            displayName: true,
            revokedAt: true,
            guestAccountId: true,
            event: { select: { id: true, name: true, eventDate: true, privacy: true, deletedAt: true } },
          },
        },
      },
    });

    if (accountSession && accountSession.expiresAt > new Date()) {
      const guest = accountSession.activeGuest;
      if (!guest || guest.revokedAt || guest.event.deletedAt || guest.guestAccountId !== accountSession.accountId) {
        response.status(401).json({ error: "GUEST_AUTH_REQUIRED" });
        return;
      }
      response.locals.guestAccess = { guest, event: guest.event };
      next();
      return;
    }

    const session = await prisma.guestSession.findUnique({
      where: { tokenHash },
      select: {
        expiresAt: true,
        inviteLink: {
          select: {
            revokedAt: true,
            expiresAt: true,
            guest: {
              select: {
                id: true,
                displayName: true,
                revokedAt: true,
                event: {
                  select: { id: true, name: true, eventDate: true, privacy: true, deletedAt: true },
                },
              },
            },
          },
        },
      },
    });

    const now = new Date();
    const link = session?.inviteLink;
    if (
      !session || session.expiresAt <= now || !link || link.revokedAt ||
      (link.expiresAt && link.expiresAt <= now) || link.guest.revokedAt || link.guest.event.deletedAt
    ) {
      response.status(401).json({ error: "GUEST_AUTH_REQUIRED" });
      return;
    }

    response.locals.guestAccess = { guest: link.guest, event: link.guest.event };
    next();
  };
}

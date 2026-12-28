import { PrismaClient } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import { createRateLimiter } from "../lib/rate-limit.js";
import {
  clearGuestSessionCookie,
  GUEST_SESSION_TTL_MS,
  hashSessionToken,
  newSessionToken,
  persistGuestSession,
  readGuestSessionToken,
  setGuestSessionCookie,
} from "../lib/session.js";
import { requireGuest } from "../middleware/require-guest.js";

const exchangeSchema = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/) });

export function createGuestRouter(prisma: PrismaClient, secureCookies: boolean, rateLimitNamespace = "momentia"): Router {
  const router = Router();
  const inviteExchangeLimiter = createRateLimiter(prisma, `${rateLimitNamespace}:guest-session-exchange`, 20, 15 * 60 * 1000, "TOO_MANY_ATTEMPTS");

  router.post("/session", inviteExchangeLimiter, async (request, response) => {
    const parsed = exchangeSchema.safeParse(request.body);
    if (!parsed.success) return response.status(400).json({ error: "INVALID_INVITE" });

    const invite = await prisma.inviteLink.findUnique({
      where: { tokenHash: hashSessionToken(parsed.data.token) },
      select: {
        id: true,
        expiresAt: true,
        revokedAt: true,
        guest: {
          select: {
            id: true,
            displayName: true,
            revokedAt: true,
            event: { select: { id: true, name: true, eventDate: true, privacy: true, deletedAt: true } },
          },
        },
      },
    });

    const now = new Date();
    if (
      !invite || invite.revokedAt || (invite.expiresAt && invite.expiresAt <= now) ||
      invite.guest.revokedAt || invite.guest.event.deletedAt
    ) {
      return response.status(401).json({ error: "INVALID_INVITE" });
    }

    const token = newSessionToken();
    const sessionExpiresAt = new Date(now.getTime() + GUEST_SESSION_TTL_MS);
    const expiresAt = invite.expiresAt && invite.expiresAt < sessionExpiresAt
      ? invite.expiresAt
      : sessionExpiresAt;
    await persistGuestSession(prisma, invite.id, token, expiresAt);
    setGuestSessionCookie(response, token, secureCookies);
    return response.status(200).json({
      guest: { id: invite.guest.id, displayName: invite.guest.displayName },
      event: invite.guest.event,
    });
  });

  router.get("/me", requireGuest(prisma), (_request, response) => {
    return response.status(200).json(response.locals.guestAccess);
  });

  router.post("/logout", async (request, response) => {
    const token = readGuestSessionToken(request);
    if (token) await prisma.guestSession.deleteMany({ where: { tokenHash: hashSessionToken(token) } });
    clearGuestSessionCookie(response, secureCookies);
    return response.status(204).end();
  });

  return router;
}

import { PrismaClient } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import { createRateLimiter } from "../lib/rate-limit.js";
import {
  clearGuestSessionCookie,
  GUEST_SESSION_TTL_MS,
  hashSessionToken,
  hashPassword,
  newSessionToken,
  persistGuestAccountSession,
  persistGuestSession,
  readGuestSessionToken,
  setGuestSessionCookie,
  verifyPassword,
} from "../lib/session.js";
import { requireGuest } from "../middleware/require-guest.js";

const exchangeSchema = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/) });
const guestLoginSchema = z.object({
  email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()),
  password: z.string().min(1).max(128),
});
const acceptInviteSchema = guestLoginSchema.extend({
  token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  displayName: z.string().trim().max(80).optional(),
  password: z.string().min(12).max(128),
});
const selectEventSchema = z.object({ guestId: z.string().min(1).max(64) });

const membershipSelect = {
  id: true,
  displayName: true,
  event: { select: { id: true, name: true, eventDate: true, privacy: true } },
} as const;

async function listMemberships(prisma: PrismaClient, accountId: string) {
  const guests = await prisma.guest.findMany({
    where: { guestAccountId: accountId, revokedAt: null, event: { deletedAt: null } },
    orderBy: [{ event: { eventDate: "desc" } }, { createdAt: "desc" }],
    select: membershipSelect,
  });
  return guests.map(({ id, ...membership }) => ({ guestId: id, ...membership }));
}

export function createGuestRouter(prisma: PrismaClient, secureCookies: boolean, rateLimitNamespace = "momentia"): Router {
  const router = Router();
  const inviteExchangeLimiter = createRateLimiter(prisma, `${rateLimitNamespace}:guest-session-exchange`, 20, 15 * 60 * 1000, "TOO_MANY_ATTEMPTS");
  const accountLimiter = createRateLimiter(prisma, `${rateLimitNamespace}:guest-account-auth`, 20, 15 * 60 * 1000, "TOO_MANY_ATTEMPTS");

  router.post("/account/accept-invite", accountLimiter, async (request, response) => {
    const parsed = acceptInviteSchema.safeParse(request.body);
    if (!parsed.success) return response.status(400).json({ error: "INVALID_INPUT" });

    const input = parsed.data;
    const invite = await prisma.inviteLink.findUnique({
      where: { tokenHash: hashSessionToken(input.token) },
      select: {
        id: true,
        expiresAt: true,
        revokedAt: true,
        guest: {
          select: {
            id: true,
            displayName: true,
            email: true,
            guestAccountId: true,
            revokedAt: true,
            event: { select: { id: true, name: true, eventDate: true, privacy: true, deletedAt: true } },
          },
        },
      },
    });
    const now = new Date();
    if (!invite || invite.revokedAt || (invite.expiresAt && invite.expiresAt <= now) || invite.guest.revokedAt || invite.guest.event.deletedAt) {
      return response.status(401).json({ error: "INVALID_INVITE" });
    }
    if (invite.guest.email && invite.guest.email.toLowerCase() !== input.email) {
      return response.status(403).json({ error: "INVITE_EMAIL_MISMATCH" });
    }

    const account = await prisma.guestAccount.findUnique({ where: { email: input.email } });
    if (account && !(await verifyPassword(input.password, account.passwordHash))) {
      return response.status(401).json({ error: "INVALID_CREDENTIALS" });
    }
    if (invite.guest.guestAccountId && (!account || invite.guest.guestAccountId !== account.id)) {
      return response.status(409).json({ error: "INVITE_ALREADY_CLAIMED" });
    }

    const newPasswordHash = account ? null : await hashPassword(input.password);
    let linked: { accountId: string; displayName: string };
    try {
      linked = await prisma.$transaction(async (transaction) => {
        const latestInvite = await transaction.inviteLink.findUnique({
          where: { id: invite.id },
          select: { revokedAt: true, expiresAt: true, guest: { select: { id: true, email: true, guestAccountId: true, revokedAt: true, event: { select: { deletedAt: true } } } } },
        });
        if (!latestInvite || latestInvite.revokedAt || (latestInvite.expiresAt && latestInvite.expiresAt <= new Date()) || latestInvite.guest.revokedAt || latestInvite.guest.event.deletedAt) {
          throw new Error("INVALID_INVITE");
        }
        if (latestInvite.guest.email && latestInvite.guest.email.toLowerCase() !== input.email) throw new Error("INVITE_EMAIL_MISMATCH");

        let resolvedAccount = account;
        if (!resolvedAccount) {
          if (!input.displayName) throw new Error("GUEST_NAME_REQUIRED");
          const existing = await transaction.guestAccount.findUnique({ where: { email: input.email } });
          if (existing) throw new Error("GUEST_ACCOUNT_EXISTS");
          resolvedAccount = await transaction.guestAccount.create({
            data: { email: input.email, passwordHash: newPasswordHash!, displayName: input.displayName },
          });
        }
        if (latestInvite.guest.guestAccountId && latestInvite.guest.guestAccountId !== resolvedAccount.id) throw new Error("INVITE_ALREADY_CLAIMED");

        await transaction.guest.update({
          where: { id: latestInvite.guest.id },
          data: {
            guestAccountId: resolvedAccount.id,
            email: latestInvite.guest.email ?? resolvedAccount.email,
            displayName: resolvedAccount.displayName,
          },
        });
        return { accountId: resolvedAccount.id, displayName: resolvedAccount.displayName };
      });
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      if (["INVALID_INVITE", "INVITE_EMAIL_MISMATCH", "INVITE_ALREADY_CLAIMED", "GUEST_ACCOUNT_EXISTS", "GUEST_NAME_REQUIRED"].includes(code)) {
        const status = code === "INVALID_INVITE" ? 401 : code === "INVITE_EMAIL_MISMATCH" ? 403 : code === "GUEST_NAME_REQUIRED" ? 400 : 409;
        return response.status(status).json({ error: code });
      }
      throw error;
    }

    const sessionToken = newSessionToken();
    await persistGuestAccountSession(prisma, linked.accountId, invite.guest.id, sessionToken);
    setGuestSessionCookie(response, sessionToken, secureCookies);
    return response.status(200).json({
      account: { id: linked.accountId, email: input.email, displayName: linked.displayName },
      activeGuestId: invite.guest.id,
      memberships: await listMemberships(prisma, linked.accountId),
    });
  });

  router.post("/account/login", accountLimiter, async (request, response) => {
    const parsed = guestLoginSchema.safeParse(request.body);
    if (!parsed.success) return response.status(400).json({ error: "INVALID_INPUT" });
    const account = await prisma.guestAccount.findUnique({ where: { email: parsed.data.email } });
    if (!account || !(await verifyPassword(parsed.data.password, account.passwordHash))) {
      return response.status(401).json({ error: "INVALID_CREDENTIALS" });
    }
    const memberships = await listMemberships(prisma, account.id);
    const activeGuestId = memberships.length === 1 ? memberships[0]!.guestId : null;
    const sessionToken = newSessionToken();
    await persistGuestAccountSession(prisma, account.id, activeGuestId, sessionToken);
    setGuestSessionCookie(response, sessionToken, secureCookies);
    return response.status(200).json({
      account: { id: account.id, email: account.email, displayName: account.displayName },
      activeGuestId,
      memberships,
    });
  });

  router.get("/account/me", async (request, response) => {
    const token = readGuestSessionToken(request);
    const session = token ? await prisma.guestAccountSession.findUnique({
      where: { tokenHash: hashSessionToken(token) },
      select: { expiresAt: true, activeGuestId: true, account: { select: { id: true, email: true, displayName: true } } },
    }) : null;
    if (!session || session.expiresAt <= new Date()) return response.status(401).json({ error: "GUEST_AUTH_REQUIRED" });
    const memberships = await listMemberships(prisma, session.account.id);
    const activeGuestId = memberships.some((membership) => membership.guestId === session.activeGuestId) ? session.activeGuestId : null;
    return response.status(200).json({ account: session.account, memberships, activeGuestId });
  });

  router.post("/account/select-event", async (request, response) => {
    const parsed = selectEventSchema.safeParse(request.body);
    if (!parsed.success) return response.status(400).json({ error: "INVALID_INPUT" });
    const token = readGuestSessionToken(request);
    const session = token ? await prisma.guestAccountSession.findUnique({
      where: { tokenHash: hashSessionToken(token) },
      select: { id: true, accountId: true, expiresAt: true },
    }) : null;
    if (!session || session.expiresAt <= new Date()) return response.status(401).json({ error: "GUEST_AUTH_REQUIRED" });
    const membership = await prisma.guest.findFirst({
      where: { id: parsed.data.guestId, guestAccountId: session.accountId, revokedAt: null, event: { deletedAt: null } },
      select: membershipSelect,
    });
    if (!membership) return response.status(404).json({ error: "GUEST_EVENT_NOT_FOUND" });
    await prisma.guestAccountSession.update({ where: { id: session.id }, data: { activeGuestId: membership.id } });
    const { id } = membership;
    return response.status(200).json({ guest: { id, displayName: membership.displayName }, event: membership.event });
  });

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
    if (token) {
      const tokenHash = hashSessionToken(token);
      await Promise.all([
        prisma.guestSession.deleteMany({ where: { tokenHash } }),
        prisma.guestAccountSession.deleteMany({ where: { tokenHash } }),
      ]);
    }
    clearGuestSessionCookie(response, secureCookies);
    return response.status(204).end();
  });

  return router;
}

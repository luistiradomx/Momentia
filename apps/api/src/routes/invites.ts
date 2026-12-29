import { Prisma, PrismaClient } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import { createRateLimiter } from "../lib/rate-limit.js";
import { hashSessionToken, newSessionToken } from "../lib/session.js";
import { requireOrganizer } from "../middleware/require-organizer.js";

const createGuestSchema = z.object({
  displayName: z.string().trim().min(1).max(80),
  email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()).optional(),
});

const guestSelect = {
  id: true,
  displayName: true,
  email: true,
  revokedAt: true,
  guestAccount: { select: { id: true, email: true, displayName: true } },
  createdAt: true,
  inviteLinks: {
    where: { revokedAt: null },
    orderBy: { createdAt: "desc" as const },
    take: 1,
    select: { id: true, expiresAt: true },
  },
} as const;

function inputError(response: import("express").Response, issues: z.ZodIssue[]) {
  return response.status(400).json({
    error: "INVALID_INPUT",
    fields: issues.map((issue) => issue.path.join(".")),
  });
}

function inviteUrl(appOrigin: string, token: string): string {
  return new URL(`/invite/${token}`, appOrigin).toString();
}

async function ownsEvent(prisma: PrismaClient, eventId: string, ownerId: string): Promise<boolean> {
  const event = await prisma.event.findFirst({
    where: { id: eventId, ownerId, deletedAt: null },
    select: { id: true },
  });
  return event !== null;
}

async function createInvite(
  prisma: Pick<PrismaClient, "inviteLink">,
  guestId: string,
): Promise<{ token: string; inviteId: string }> {
  const token = newSessionToken();
  const link = await prisma.inviteLink.create({
    data: { guestId, tokenHash: hashSessionToken(token) },
    select: { id: true },
  });
  return { token, inviteId: link.id };
}

export function createInviteRouter(prisma: PrismaClient, appOrigin: string, rateLimitNamespace = "momentia"): Router {
  const router = Router();
  const inviteMutationLimiter = createRateLimiter(prisma, `${rateLimitNamespace}:invite-mutations`, 40, 15 * 60 * 1000);
  router.use(requireOrganizer(prisma));

  router.get("/:eventId/invites", async (request, response) => {
    const ownerId = response.locals.organizer.id as string;
    const eventId = request.params.eventId;
    if (!(await ownsEvent(prisma, eventId, ownerId))) {
      return response.status(404).json({ error: "EVENT_NOT_FOUND" });
    }

    const guests = await prisma.guest.findMany({
      where: { eventId },
      orderBy: { createdAt: "desc" },
      select: guestSelect,
    });
    return response.status(200).json({ guests });
  });

  router.post("/:eventId/invites", inviteMutationLimiter, async (request, response) => {
    const parsed = createGuestSchema.safeParse(request.body);
    if (!parsed.success) return inputError(response, parsed.error.issues);

    const ownerId = response.locals.organizer.id as string;
    const eventId = request.params.eventId;
    if (!(await ownsEvent(prisma, eventId, ownerId))) {
      return response.status(404).json({ error: "EVENT_NOT_FOUND" });
    }

    try {
      const created = await prisma.$transaction(async (transaction) => {
        const guest = await transaction.guest.create({
          data: { eventId, displayName: parsed.data.displayName, email: parsed.data.email },
          select: { id: true, displayName: true, email: true, createdAt: true },
        });
        const invite = await createInvite(transaction, guest.id);
        return { guest, ...invite };
      });
      return response.status(201).json({
        guest: created.guest,
        invite: { id: created.inviteId, url: inviteUrl(appOrigin, created.token), expiresAt: null },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        return response.status(409).json({ error: "GUEST_EMAIL_ALREADY_INVITED" });
      }
      throw error;
    }
  });

  router.post("/:eventId/invites/:guestId/rotate", inviteMutationLimiter, async (request, response) => {
    const ownerId = response.locals.organizer.id as string;
    const { eventId, guestId } = request.params;
    if (!(await ownsEvent(prisma, eventId, ownerId))) {
      return response.status(404).json({ error: "EVENT_NOT_FOUND" });
    }
    const guest = await prisma.guest.findFirst({ where: { id: guestId, eventId }, select: { id: true } });
    if (!guest) return response.status(404).json({ error: "GUEST_NOT_FOUND" });

    const token = newSessionToken();
    const invite = await prisma.$transaction(async (transaction) => {
      const now = new Date();
      await transaction.inviteLink.updateMany({ where: { guestId, revokedAt: null }, data: { revokedAt: now } });
      await transaction.guest.update({ where: { id: guestId }, data: { revokedAt: null } });
      return transaction.inviteLink.create({
        data: { guestId, tokenHash: hashSessionToken(token) },
        select: { id: true },
      });
    });

    return response.status(201).json({
      invite: { id: invite.id, url: inviteUrl(appOrigin, token), expiresAt: null },
    });
  });

  router.post("/:eventId/invites/:guestId/revoke", inviteMutationLimiter, async (request, response) => {
    const ownerId = response.locals.organizer.id as string;
    const { eventId, guestId } = request.params;
    if (!(await ownsEvent(prisma, eventId, ownerId))) {
      return response.status(404).json({ error: "EVENT_NOT_FOUND" });
    }
    const guest = await prisma.guest.findFirst({ where: { id: guestId, eventId }, select: { id: true } });
    if (!guest) return response.status(404).json({ error: "GUEST_NOT_FOUND" });

    await prisma.$transaction(async (transaction) => {
      const now = new Date();
      await transaction.inviteLink.updateMany({ where: { guestId, revokedAt: null }, data: { revokedAt: now } });
      await transaction.guest.update({ where: { id: guestId }, data: { revokedAt: now } });
    });
    return response.status(204).end();
  });

  return router;
}

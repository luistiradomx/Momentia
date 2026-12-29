import { Prisma, PrismaClient, WeddingRsvpStatus } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import { createRateLimiter } from "../lib/rate-limit.js";
import { hashSessionToken, newSessionToken } from "../lib/session.js";
import { requireOrganizer } from "../middleware/require-organizer.js";

const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "INVALID_TIME");
const httpsUrlSchema = z.string().trim().url().refine((value) => new URL(value).protocol === "https:", "HTTPS_REQUIRED");
const optionalUrlSchema = httpsUrlSchema.nullish().transform((value) => value || null);

const settingsSchema = z.object({
  coupleNames: z.string().trim().min(1).max(160),
  welcomeMessage: z.string().trim().min(1).max(280),
  ceremonyVenue: z.string().trim().min(1).max(140),
  ceremonyAddress: z.string().trim().min(1).max(240),
  ceremonyTime: timeSchema,
  ceremonyMapsUrl: optionalUrlSchema,
  receptionVenue: z.string().trim().min(1).max(140),
  receptionAddress: z.string().trim().min(1).max(240),
  receptionTime: timeSchema,
  receptionMapsUrl: optionalUrlSchema,
  attire: z.string().trim().max(160).nullish().transform((value) => value || null),
  rsvpDeadline: z.string().date().nullish().transform((value) => value || null),
  footerNote: z.string().trim().max(500).nullish().transform((value) => value || null),
  heroImageUrl: optionalUrlSchema,
});

const guestSchema = z.object({
  displayName: z.string().trim().min(1).max(80),
  email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()).optional(),
});
const groupSchema = z.object({
  familyName: z.string().trim().min(1).max(120),
  contactName: z.string().trim().max(80).nullish().transform((value) => value || null),
  contactEmail: z.string().trim().email().max(254).transform((value) => value.toLowerCase()).nullish().transform((value) => value || null),
  contactPhone: z.string().trim().max(30).nullish().transform((value) => value || null),
  guests: z.array(guestSchema).min(1).max(40),
}).superRefine((value, context) => {
  const emails = value.guests.flatMap((guest) => guest.email ? [guest.email] : []);
  if (new Set(emails).size !== emails.length) {
    context.addIssue({ code: "custom", path: ["guests"], message: "DUPLICATE_GUEST_EMAIL" });
  }
});
const editableGroupSchema = z.object({
  familyName: z.string().trim().min(1).max(120),
  contactName: z.string().trim().max(80).nullish().transform((value) => value || null),
  contactEmail: z.string().trim().email().max(254).transform((value) => value.toLowerCase()).nullish().transform((value) => value || null),
  contactPhone: z.string().trim().max(30).nullish().transform((value) => value || null),
  guests: z.array(z.object({
    id: z.string().min(1).optional(),
    displayName: z.string().trim().min(1).max(80),
    email: z.string().trim().email().max(254).transform((value) => value.toLowerCase()).optional(),
    active: z.boolean(),
  })).min(1).max(200),
}).superRefine((value, context) => {
  const activeGuests = value.guests.filter((guest) => guest.active);
  if (activeGuests.length < 1) {
    context.addIssue({ code: "custom", path: ["guests"], message: "AT_LEAST_ONE_GUEST_REQUIRED" });
  }
  if (activeGuests.length > 40) {
    context.addIssue({ code: "custom", path: ["guests"], message: "TOO_MANY_GUESTS" });
  }
  const ids = value.guests.flatMap((guest) => guest.id ? [guest.id] : []);
  if (new Set(ids).size !== ids.length) {
    context.addIssue({ code: "custom", path: ["guests"], message: "DUPLICATE_GUEST_ID" });
  }
  const emails = activeGuests.flatMap((guest) => guest.email ? [guest.email] : []);
  if (new Set(emails).size !== emails.length) {
    context.addIssue({ code: "custom", path: ["guests"], message: "DUPLICATE_GUEST_EMAIL" });
  }
});

const rsvpSchema = z.object({
  status: z.enum([WeddingRsvpStatus.ATTENDING, WeddingRsvpStatus.DECLINED]),
  note: z.string().trim().max(500).nullish().transform((value) => value || null),
});

const groupSelect = {
  id: true,
  familyName: true,
  contactName: true,
  contactEmail: true,
  contactPhone: true,
  rsvpStatus: true,
  attendingCount: true,
  rsvpNote: true,
  respondedAt: true,
  revokedAt: true,
  guests: {
    orderBy: { createdAt: "asc" as const },
    select: {
      id: true,
      displayName: true,
      email: true,
      revokedAt: true,
      guestAccount: { select: { id: true } },
      inviteLinks: {
        where: { revokedAt: null },
        orderBy: { createdAt: "desc" as const },
        take: 1,
        select: { id: true },
      },
    },
  },
} as const;

function isOwner(prisma: PrismaClient, eventId: string, ownerId: string) {
  return prisma.event.findFirst({ where: { id: eventId, ownerId, deletedAt: null }, select: { id: true } });
}

function groupInvitationUrl(origin: string, token: string) {
  return new URL(`/wedding/${token}`, origin).toString();
}

function photoInvitationUrl(origin: string, token: string) {
  return new URL(`/invite/${token}`, origin).toString();
}

function routeParam(value: string | string[] | undefined): string {
  return typeof value === "string" ? value : value?.[0] ?? "";
}

export function createWeddingInvitationRouter(prisma: PrismaClient, appOrigin: string, rateLimitNamespace = "momentia"): Router {
  const router = Router();
  const ownerWriteLimiter = createRateLimiter(prisma, `${rateLimitNamespace}:wedding-invitation-write`, 50, 15 * 60 * 1000);
  const publicRsvpLimiter = createRateLimiter(prisma, `${rateLimitNamespace}:wedding-rsvp`, 12, 15 * 60 * 1000, "TOO_MANY_ATTEMPTS");

  router.get("/events/:eventId/wedding-invitation/settings", requireOrganizer(prisma), async (request, response) => {
    const ownerId = response.locals.organizer.id as string;
    const eventId = routeParam(request.params.eventId);
    if (!(await isOwner(prisma, eventId, ownerId))) return response.status(404).json({ error: "EVENT_NOT_FOUND" });
    const settings = await prisma.weddingInvitationSettings.findUnique({ where: { eventId } });
    return response.status(200).json({ settings });
  });

  router.put("/events/:eventId/wedding-invitation/settings", requireOrganizer(prisma), ownerWriteLimiter, async (request, response) => {
    const ownerId = response.locals.organizer.id as string;
    const eventId = routeParam(request.params.eventId);
    if (!(await isOwner(prisma, eventId, ownerId))) return response.status(404).json({ error: "EVENT_NOT_FOUND" });
    const parsed = settingsSchema.safeParse(request.body);
    if (!parsed.success) return response.status(400).json({ error: "INVALID_INPUT", fields: parsed.error.issues.map((issue) => issue.path.join(".")) });
    const settings = await prisma.weddingInvitationSettings.upsert({
      where: { eventId },
      create: {
        eventId,
        ...parsed.data,
        rsvpDeadline: parsed.data.rsvpDeadline ? new Date(`${parsed.data.rsvpDeadline}T00:00:00.000Z`) : null,
      },
      update: {
        ...parsed.data,
        rsvpDeadline: parsed.data.rsvpDeadline ? new Date(`${parsed.data.rsvpDeadline}T00:00:00.000Z`) : null,
      },
    });
    return response.status(200).json({ settings });
  });

  router.get("/events/:eventId/wedding-invitation/groups", requireOrganizer(prisma), async (request, response) => {
    const ownerId = response.locals.organizer.id as string;
    const eventId = routeParam(request.params.eventId);
    if (!(await isOwner(prisma, eventId, ownerId))) return response.status(404).json({ error: "EVENT_NOT_FOUND" });
    const groups = await prisma.invitationGroup.findMany({
      where: { eventId },
      orderBy: [{ familyName: "asc" }, { createdAt: "asc" }],
      select: groupSelect,
    });
    return response.status(200).json({ groups });
  });

  router.post("/events/:eventId/wedding-invitation/groups", requireOrganizer(prisma), ownerWriteLimiter, async (request, response) => {
    const ownerId = response.locals.organizer.id as string;
    const eventId = routeParam(request.params.eventId);
    if (!(await isOwner(prisma, eventId, ownerId))) return response.status(404).json({ error: "EVENT_NOT_FOUND" });
    if (!(await prisma.weddingInvitationSettings.findUnique({ where: { eventId }, select: { id: true } }))) {
      return response.status(409).json({ error: "WEDDING_SETTINGS_REQUIRED" });
    }
    const parsed = groupSchema.safeParse(request.body);
    if (!parsed.success) return response.status(400).json({ error: "INVALID_INPUT", fields: parsed.error.issues.map((issue) => issue.path.join(".")) });
    const groupToken = newSessionToken();
    const memberTokens = parsed.data.guests.map(() => newSessionToken());
    try {
      const group = await prisma.$transaction(async (transaction) => {
        const createdGroup = await transaction.invitationGroup.create({
          data: {
            eventId,
            familyName: parsed.data.familyName,
            contactName: parsed.data.contactName,
            contactEmail: parsed.data.contactEmail,
            contactPhone: parsed.data.contactPhone,
            tokenHash: hashSessionToken(groupToken),
          },
          select: { id: true, familyName: true, contactName: true, contactEmail: true, contactPhone: true },
        });
        const members = [];
        for (const [index, person] of parsed.data.guests.entries()) {
          const guest = await transaction.guest.create({
            data: {
              eventId,
              invitationGroupId: createdGroup.id,
              displayName: person.displayName,
              email: person.email,
            },
            select: { id: true, displayName: true, email: true },
          });
          await transaction.inviteLink.create({ data: { guestId: guest.id, tokenHash: hashSessionToken(memberTokens[index]!) } });
          members.push({ ...guest, token: memberTokens[index]! });
        }
        return { ...createdGroup, guests: members };
      });
      return response.status(201).json({
        group: { id: group.id, familyName: group.familyName, contactName: group.contactName, contactEmail: group.contactEmail, contactPhone: group.contactPhone, guests: group.guests.map(({ token: _token, ...guest }) => guest) },
        invitationUrl: groupInvitationUrl(appOrigin, groupToken),
        photoInvitations: group.guests.map((guest) => ({ guestId: guest.id, displayName: guest.displayName, url: photoInvitationUrl(appOrigin, guest.token) })),
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return response.status(409).json({ error: "GUEST_EMAIL_ALREADY_INVITED" });
      throw error;
    }
  });

  router.put("/events/:eventId/wedding-invitation/groups/:groupId", requireOrganizer(prisma), ownerWriteLimiter, async (request, response) => {
    const ownerId = response.locals.organizer.id as string;
    const eventId = routeParam(request.params.eventId);
    const groupId = routeParam(request.params.groupId);
    if (!(await isOwner(prisma, eventId, ownerId))) return response.status(404).json({ error: "EVENT_NOT_FOUND" });
    const parsed = editableGroupSchema.safeParse(request.body);
    if (!parsed.success) return response.status(400).json({ error: "INVALID_INPUT", fields: parsed.error.issues.map((issue) => issue.path.join(".")) });
    const group = await prisma.invitationGroup.findFirst({
      where: { id: groupId, eventId },
      select: {
        id: true,
        rsvpStatus: true,
        guests: { select: { id: true, revokedAt: true } },
      },
    });
    if (!group) return response.status(404).json({ error: "INVITATION_GROUP_NOT_FOUND" });
    const existingGuests = new Map(group.guests.map((guest) => [guest.id, guest]));
    if (parsed.data.guests.some((guest) => guest.id && !existingGuests.has(guest.id))) {
      return response.status(400).json({ error: "INVALID_GUEST_LIST" });
    }

    try {
      const photoInvitations = await prisma.$transaction(async (transaction) => {
        const now = new Date();
        const freshInvitations: Array<{ guestId: string; displayName: string; token: string }> = [];
        await transaction.invitationGroup.update({
          where: { id: groupId },
          data: {
            familyName: parsed.data.familyName,
            contactName: parsed.data.contactName,
            contactEmail: parsed.data.contactEmail,
            contactPhone: parsed.data.contactPhone,
          },
        });

        const submittedIds = new Set(parsed.data.guests.flatMap((guest) => guest.id ? [guest.id] : []));
        for (const previousGuest of group.guests) {
          if (!submittedIds.has(previousGuest.id) && !previousGuest.revokedAt) {
            await transaction.guest.update({ where: { id: previousGuest.id }, data: { revokedAt: now } });
            await transaction.inviteLink.updateMany({ where: { guestId: previousGuest.id, revokedAt: null }, data: { revokedAt: now } });
            await transaction.guestAccountSession.updateMany({ where: { activeGuestId: previousGuest.id }, data: { activeGuestId: null } });
          }
        }

        for (const person of parsed.data.guests) {
          if (!person.id && !person.active) continue;
          if (person.id) {
            const previousGuest = existingGuests.get(person.id)!;
            const wasRevoked = Boolean(previousGuest.revokedAt);
            await transaction.guest.update({
              where: { id: person.id },
              data: {
                displayName: person.displayName,
                email: person.email ?? null,
                revokedAt: person.active ? null : (previousGuest.revokedAt ?? now),
              },
            });
            if (!person.active && !wasRevoked) {
              await transaction.inviteLink.updateMany({ where: { guestId: person.id, revokedAt: null }, data: { revokedAt: now } });
              await transaction.guestAccountSession.updateMany({ where: { activeGuestId: person.id }, data: { activeGuestId: null } });
            } else if (person.active && wasRevoked) {
              const token = newSessionToken();
              await transaction.inviteLink.updateMany({ where: { guestId: person.id, revokedAt: null }, data: { revokedAt: now } });
              await transaction.inviteLink.create({ data: { guestId: person.id, tokenHash: hashSessionToken(token) } });
              freshInvitations.push({ guestId: person.id, displayName: person.displayName, token });
            }
            continue;
          }

          const token = newSessionToken();
          const guest = await transaction.guest.create({
            data: {
              eventId,
              invitationGroupId: groupId,
              displayName: person.displayName,
              email: person.email,
            },
            select: { id: true },
          });
          await transaction.inviteLink.create({ data: { guestId: guest.id, tokenHash: hashSessionToken(token) } });
          freshInvitations.push({ guestId: guest.id, displayName: person.displayName, token });
        }

        const activeGuestCount = parsed.data.guests.filter((guest) => guest.active).length;
        await transaction.invitationGroup.update({
          where: { id: groupId },
          data: {
            attendingCount: group.rsvpStatus === WeddingRsvpStatus.ATTENDING
              ? activeGuestCount
              : group.rsvpStatus === WeddingRsvpStatus.DECLINED ? 0 : null,
          },
        });
        return freshInvitations;
      });

      return response.status(200).json({
        photoInvitations: photoInvitations.map(({ guestId, displayName, token }) => ({
          guestId,
          displayName,
          url: photoInvitationUrl(appOrigin, token),
        })),
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return response.status(409).json({ error: "GUEST_EMAIL_ALREADY_INVITED" });
      throw error;
    }
  });

  router.post("/events/:eventId/wedding-invitation/groups/:groupId/rotate", requireOrganizer(prisma), ownerWriteLimiter, async (request, response) => {
    const ownerId = response.locals.organizer.id as string;
    const eventId = routeParam(request.params.eventId);
    const groupId = routeParam(request.params.groupId);
    if (!(await isOwner(prisma, eventId, ownerId))) return response.status(404).json({ error: "EVENT_NOT_FOUND" });
    const group = await prisma.invitationGroup.findFirst({ where: { id: groupId, eventId }, select: { id: true } });
    if (!group) return response.status(404).json({ error: "INVITATION_GROUP_NOT_FOUND" });
    const token = newSessionToken();
    await prisma.invitationGroup.update({ where: { id: groupId }, data: { tokenHash: hashSessionToken(token), revokedAt: null } });
    return response.status(201).json({ invitationUrl: groupInvitationUrl(appOrigin, token) });
  });

  router.delete("/events/:eventId/wedding-invitation/groups/:groupId", requireOrganizer(prisma), ownerWriteLimiter, async (request, response) => {
    const ownerId = response.locals.organizer.id as string;
    const eventId = routeParam(request.params.eventId);
    const groupId = routeParam(request.params.groupId);
    if (!(await isOwner(prisma, eventId, ownerId))) return response.status(404).json({ error: "EVENT_NOT_FOUND" });
    const group = await prisma.invitationGroup.findFirst({ where: { id: groupId, eventId }, select: { id: true } });
    if (!group) return response.status(404).json({ error: "INVITATION_GROUP_NOT_FOUND" });
    await prisma.invitationGroup.update({ where: { id: groupId }, data: { revokedAt: new Date() } });
    return response.status(204).end();
  });

  router.post("/events/:eventId/wedding-invitation/groups/:groupId/guests/:guestId/photo-link", requireOrganizer(prisma), ownerWriteLimiter, async (request, response) => {
    const ownerId = response.locals.organizer.id as string;
    const eventId = routeParam(request.params.eventId);
    const groupId = routeParam(request.params.groupId);
    const guestId = routeParam(request.params.guestId);
    if (!(await isOwner(prisma, eventId, ownerId))) return response.status(404).json({ error: "EVENT_NOT_FOUND" });
    const guest = await prisma.guest.findFirst({ where: { id: guestId, eventId, invitationGroupId: groupId }, select: { id: true } });
    if (!guest) return response.status(404).json({ error: "GUEST_NOT_FOUND" });
    const token = newSessionToken();
    await prisma.$transaction(async (transaction) => {
      const now = new Date();
      await transaction.inviteLink.updateMany({ where: { guestId, revokedAt: null }, data: { revokedAt: now } });
      await transaction.guest.update({ where: { id: guestId }, data: { revokedAt: null } });
      await transaction.inviteLink.create({ data: { guestId, tokenHash: hashSessionToken(token) } });
    });
    return response.status(201).json({ url: photoInvitationUrl(appOrigin, token) });
  });

  router.get("/wedding-invitations/:token", async (request, response) => {
    const token = routeParam(request.params.token);
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return response.status(404).json({ error: "WEDDING_INVITATION_NOT_FOUND" });
    const group = await prisma.invitationGroup.findUnique({
      where: { tokenHash: hashSessionToken(token) },
      select: {
        id: true,
        familyName: true,
        rsvpStatus: true,
        attendingCount: true,
        respondedAt: true,
        revokedAt: true,
        guests: { where: { revokedAt: null }, orderBy: { createdAt: "asc" }, select: { displayName: true } },
        event: {
          select: {
            name: true,
            eventDate: true,
            deletedAt: true,
            weddingSettings: true,
          },
        },
      },
    });
    if (!group || group.revokedAt || group.event.deletedAt || !group.event.weddingSettings) return response.status(404).json({ error: "WEDDING_INVITATION_NOT_FOUND" });
    return response.status(200).json({
      invitation: {
        familyName: group.familyName,
        guests: group.guests.map((guest) => guest.displayName),
        rsvpStatus: group.rsvpStatus,
        attendingCount: group.attendingCount,
        respondedAt: group.respondedAt,
        event: { name: group.event.name, eventDate: group.event.eventDate },
        settings: group.event.weddingSettings,
      },
    });
  });

  router.post("/wedding-invitations/:token/rsvp", publicRsvpLimiter, async (request, response) => {
    const token = routeParam(request.params.token);
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return response.status(404).json({ error: "WEDDING_INVITATION_NOT_FOUND" });
    const parsed = rsvpSchema.safeParse(request.body);
    if (!parsed.success) return response.status(400).json({ error: "INVALID_INPUT" });
    const group = await prisma.invitationGroup.findUnique({
      where: { tokenHash: hashSessionToken(token) },
      select: {
        id: true,
        revokedAt: true,
        guests: { where: { revokedAt: null }, select: { id: true } },
        event: { select: { deletedAt: true, weddingSettings: { select: { rsvpDeadline: true } } } },
      },
    });
    if (!group || group.revokedAt || group.event.deletedAt || !group.event.weddingSettings) return response.status(404).json({ error: "WEDDING_INVITATION_NOT_FOUND" });
    const todayUtc = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`);
    if (group.event.weddingSettings.rsvpDeadline && group.event.weddingSettings.rsvpDeadline < todayUtc) return response.status(410).json({ error: "RSVP_CLOSED" });
    const attendingCount = parsed.data.status === WeddingRsvpStatus.ATTENDING ? group.guests.length : 0;
    await prisma.invitationGroup.update({
      where: { id: group.id },
      data: {
        rsvpStatus: parsed.data.status,
        attendingCount,
        rsvpNote: parsed.data.note,
        respondedAt: new Date(),
      },
    });
    return response.status(200).json({ status: parsed.data.status, attendingCount });
  });

  return router;
}

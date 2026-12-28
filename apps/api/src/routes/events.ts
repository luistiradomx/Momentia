import { PrismaClient } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import { createRateLimiter } from "../lib/rate-limit.js";
import { requireOrganizer } from "../middleware/require-organizer.js";

const eventDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}, "Fecha no válida");

const eventFields = z.object({
  name: z.string().trim().min(1).max(120),
  eventDate: eventDateSchema,
  privacy: z.enum(["INVITE_ONLY", "GALLERY_LINK"]),
});

const updateEventSchema = eventFields.partial().refine((value) => Object.keys(value).length > 0);

const eventSelect = {
  id: true,
  name: true,
  eventDate: true,
  privacy: true,
  coverPhotoId: true,
  galleryTokenHash: true,
  createdAt: true,
  updatedAt: true,
} as const;

function eventResponse<T extends { galleryTokenHash: string | null }>(event: T) {
  const { galleryTokenHash, ...safeFields } = event;
  return { ...safeFields, galleryLinkActive: galleryTokenHash !== null };
}

function inputError(response: import("express").Response, issues: z.ZodIssue[]) {
  return response.status(400).json({
    error: "INVALID_INPUT",
    fields: issues.map((issue) => issue.path.join(".")),
  });
}

export function createEventsRouter(prisma: PrismaClient, rateLimitNamespace = "momentia"): Router {
  const router = Router();
  const eventMutationLimiter = createRateLimiter(prisma, `${rateLimitNamespace}:event-mutations`, 30, 15 * 60 * 1000);
  router.use(requireOrganizer(prisma));

  router.get("/", async (_request, response) => {
    const events = await prisma.event.findMany({
      where: { ownerId: response.locals.organizer.id, deletedAt: null },
      orderBy: [{ eventDate: "asc" }, { createdAt: "desc" }],
      select: eventSelect,
    });
    return response.status(200).json({ events: events.map(eventResponse) });
  });

  router.post("/", eventMutationLimiter, async (request, response) => {
    const parsed = eventFields.safeParse(request.body);
    if (!parsed.success) return inputError(response, parsed.error.issues);

    const event = await prisma.event.create({
      data: {
        ownerId: response.locals.organizer.id,
        name: parsed.data.name,
        eventDate: new Date(`${parsed.data.eventDate}T00:00:00.000Z`),
        privacy: parsed.data.privacy,
      },
      select: eventSelect,
    });
    return response.status(201).json({ event: eventResponse(event) });
  });

  router.get("/:eventId", async (request, response) => {
    const event = await prisma.event.findFirst({
      where: {
        id: request.params.eventId,
        ownerId: response.locals.organizer.id,
        deletedAt: null,
      },
      select: eventSelect,
    });
    if (!event) return response.status(404).json({ error: "EVENT_NOT_FOUND" });
    return response.status(200).json({ event: eventResponse(event) });
  });

  router.patch("/:eventId", eventMutationLimiter, async (request, response) => {
    const parsed = updateEventSchema.safeParse(request.body);
    if (!parsed.success) return inputError(response, parsed.error.issues);

    const data = {
      ...parsed.data,
      ...(parsed.data.eventDate
        ? { eventDate: new Date(`${parsed.data.eventDate}T00:00:00.000Z`) }
        : {}),
      ...(parsed.data.privacy === "INVITE_ONLY" ? { galleryTokenHash: null } : {}),
    };
    const updated = await prisma.event.updateMany({
      where: {
        id: request.params.eventId,
        ownerId: response.locals.organizer.id,
        deletedAt: null,
      },
      data,
    });
    if (updated.count === 0) return response.status(404).json({ error: "EVENT_NOT_FOUND" });

    const event = await prisma.event.findUnique({ where: { id: request.params.eventId }, select: eventSelect });
    return response.status(200).json({ event: event ? eventResponse(event) : null });
  });

  router.delete("/:eventId", eventMutationLimiter, async (request, response) => {
    const deleted = await prisma.event.updateMany({
      where: {
        id: request.params.eventId,
        ownerId: response.locals.organizer.id,
        deletedAt: null,
      },
      data: { deletedAt: new Date() },
    });
    if (deleted.count === 0) return response.status(404).json({ error: "EVENT_NOT_FOUND" });
    return response.status(204).end();
  });

  return router;
}

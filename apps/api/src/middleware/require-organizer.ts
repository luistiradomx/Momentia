import type { RequestHandler } from "express";
import type { PrismaClient } from "@prisma/client";
import { hashSessionToken, readSessionToken } from "../lib/session.js";

export function requireOrganizer(prisma: PrismaClient): RequestHandler {
  return async (request, response, next) => {
    const token = readSessionToken(request);
    if (!token) {
      response.status(401).json({ error: "AUTH_REQUIRED" });
      return;
    }

    const session = await prisma.session.findUnique({
      where: { tokenHash: hashSessionToken(token) },
      select: {
        userId: true,
        expiresAt: true,
        user: { select: { id: true, email: true, displayName: true } },
      },
    });

    if (!session || session.expiresAt <= new Date()) {
      response.status(401).json({ error: "AUTH_REQUIRED" });
      return;
    }

    response.locals.organizer = session.user;
    next();
  };
}

import { Prisma, PrismaClient } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import { createRateLimiter } from "../lib/rate-limit.js";
import {
  clearSessionCookie,
  hashPassword,
  hashSessionToken,
  newSessionToken,
  persistSession,
  readSessionToken,
  SESSION_TTL_MS,
  setSessionCookie,
  verifyPassword,
} from "../lib/session.js";
import { requireOrganizer } from "../middleware/require-organizer.js";

const registerSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(12).max(128),
  displayName: z.string().trim().min(1).max(80),
});

const loginSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(128),
});

const dummyHash = `scrypt$32768$8$1$${Buffer.alloc(16).toString("base64url")}$${Buffer.alloc(64).toString("base64url")}`;

function inputError(response: import("express").Response, issues: z.ZodIssue[]) {
  return response.status(400).json({
    error: "INVALID_INPUT",
    fields: issues.map((issue) => issue.path.join(".")),
  });
}

export function createAuthRouter(prisma: PrismaClient, secureCookies: boolean): Router {
  const router = Router();
  const loginLimiter = createRateLimiter(10, 15 * 60 * 1000, "TOO_MANY_ATTEMPTS");

  router.post("/register", loginLimiter, async (request, response) => {
    const parsed = registerSchema.safeParse(request.body);
    if (!parsed.success) return inputError(response, parsed.error.issues);

    const email = parsed.data.email.toLowerCase();
    const passwordHash = await hashPassword(parsed.data.password);
    const token = newSessionToken();
    try {
      const user = await prisma.$transaction(async (transaction) => {
        const created = await transaction.user.create({
          data: { email, passwordHash, displayName: parsed.data.displayName },
          select: { id: true, email: true, displayName: true },
        });
        await persistSession(transaction, created.id, token);
        return created;
      });

      setSessionCookie(response, token, secureCookies);
      return response.status(201).json({ user });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        return response.status(409).json({ error: "EMAIL_ALREADY_REGISTERED" });
      }
      throw error;
    }
  });

  router.post("/login", loginLimiter, async (request, response) => {
    const parsed = loginSchema.safeParse(request.body);
    if (!parsed.success) return inputError(response, parsed.error.issues);

    const user = await prisma.user.findUnique({ where: { email: parsed.data.email.toLowerCase() } });
    const valid = await verifyPassword(parsed.data.password, user?.passwordHash ?? dummyHash);
    if (!user || !valid) return response.status(401).json({ error: "INVALID_CREDENTIALS" });

    const token = newSessionToken();
    await persistSession(prisma, user.id, token);
    setSessionCookie(response, token, secureCookies);
    return response.status(200).json({
      user: { id: user.id, email: user.email, displayName: user.displayName },
    });
  });

  router.get("/me", requireOrganizer(prisma), (_request, response) => {
    return response.status(200).json({ user: response.locals.organizer });
  });

  router.post("/logout", async (request, response) => {
    const token = readSessionToken(request);
    if (token) {
      await prisma.session.deleteMany({ where: { tokenHash: hashSessionToken(token) } });
    }
    clearSessionCookie(response, secureCookies);
    return response.status(204).end();
  });

  return router;
}

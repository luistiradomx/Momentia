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
  setSessionCookie,
  verifyPassword,
} from "../lib/session.js";
import { PASSWORD_RESET_TOKEN_TTL_MS, type PasswordRecoveryMailer } from "../lib/password-recovery.js";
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

const forgotPasswordSchema = z.object({ email: z.string().trim().email().max(254) });
const resetPasswordSchema = z.object({
  token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  password: z.string().min(12).max(128),
});

const dummyHash = `scrypt$32768$8$1$${Buffer.alloc(16).toString("base64url")}$${Buffer.alloc(64).toString("base64url")}`;

function inputError(response: import("express").Response, issues: z.ZodIssue[]) {
  return response.status(400).json({
    error: "INVALID_INPUT",
    fields: issues.map((issue) => issue.path.join(".")),
  });
}

export function createAuthRouter(
  prisma: PrismaClient,
  secureCookies: boolean,
  appOrigin: string,
  passwordRecoveryMailer: PasswordRecoveryMailer | null,
  rateLimitNamespace = "momentia",
): Router {
  const router = Router();
  const loginLimiter = createRateLimiter(prisma, `${rateLimitNamespace}:auth-login-register`, 10, 15 * 60 * 1000, "TOO_MANY_ATTEMPTS");
  const forgotPasswordLimiter = createRateLimiter(prisma, `${rateLimitNamespace}:auth-forgot-password`, 5, 15 * 60 * 1000, "TOO_MANY_ATTEMPTS");
  const resetPasswordLimiter = createRateLimiter(prisma, `${rateLimitNamespace}:auth-reset-password`, 10, 15 * 60 * 1000, "TOO_MANY_ATTEMPTS");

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

  router.post("/forgot-password", forgotPasswordLimiter, async (request, response) => {
    const parsed = forgotPasswordSchema.safeParse(request.body);
    if (!parsed.success) return inputError(response, parsed.error.issues);
    if (!passwordRecoveryMailer) {
      return response.status(503).json({ error: "PASSWORD_RECOVERY_NOT_CONFIGURED" });
    }

    const email = parsed.data.email.toLowerCase();
    const user = await prisma.user.findUnique({ where: { email }, select: { id: true, email: true } });
    if (user) {
      const token = newSessionToken();
      const tokenHash = hashSessionToken(token);
      await prisma.passwordResetToken.upsert({
        where: { userId: user.id },
        create: {
          userId: user.id,
          tokenHash,
          expiresAt: new Date(Date.now() + PASSWORD_RESET_TOKEN_TTL_MS),
        },
        update: {
          tokenHash,
          expiresAt: new Date(Date.now() + PASSWORD_RESET_TOKEN_TTL_MS),
          consumedAt: null,
          createdAt: new Date(),
        },
      });

      try {
        const resetUrl = new URL(`/reset-password?token=${encodeURIComponent(token)}`, appOrigin).toString();
        await passwordRecoveryMailer.sendPasswordReset({ email: user.email, resetUrl });
      } catch {
        await prisma.passwordResetToken.deleteMany({ where: { tokenHash } });
        console.error("No se pudo enviar el correo de recuperación mediante Resend.");
      }
    }

    return response.status(202).json({ message: "PASSWORD_RESET_IF_ACCOUNT_EXISTS" });
  });

  router.post("/reset-password", resetPasswordLimiter, async (request, response) => {
    const parsed = resetPasswordSchema.safeParse(request.body);
    if (!parsed.success) return inputError(response, parsed.error.issues);
    const tokenHash = hashSessionToken(parsed.data.token);
    const resetToken = await prisma.passwordResetToken.findUnique({
      where: { tokenHash },
      select: { id: true, userId: true, expiresAt: true, consumedAt: true },
    });
    const now = new Date();
    if (!resetToken || resetToken.consumedAt || resetToken.expiresAt <= now) {
      return response.status(400).json({ error: "PASSWORD_RESET_TOKEN_INVALID" });
    }

    const passwordHash = await hashPassword(parsed.data.password);
    const changed = await prisma.$transaction(async (transaction) => {
      const claimed = await transaction.passwordResetToken.updateMany({
        where: { id: resetToken.id, consumedAt: null, expiresAt: { gt: now } },
        data: { consumedAt: now },
      });
      if (claimed.count === 0) return false;

      await transaction.user.update({ where: { id: resetToken.userId }, data: { passwordHash } });
      await transaction.session.deleteMany({ where: { userId: resetToken.userId } });
      await transaction.passwordResetToken.deleteMany({ where: { userId: resetToken.userId } });
      return true;
    });
    if (!changed) return response.status(400).json({ error: "PASSWORD_RESET_TOKEN_INVALID" });

    clearSessionCookie(response, secureCookies);
    return response.status(204).end();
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

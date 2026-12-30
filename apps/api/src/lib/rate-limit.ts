import { createHash } from "node:crypto";
import { Prisma, type PrismaClient } from "@prisma/client";
import { ipKeyGenerator } from "express-rate-limit";
import type { RequestHandler } from "express";

export function createRateLimiter(
  prisma: PrismaClient,
  bucket: string,
  limit: number,
  windowMs: number,
  error = "TOO_MANY_REQUESTS",
): RequestHandler<any, any, any, any, any> {
  return async (request, response, next) => {
    const ip = ipKeyGenerator(request.ip || request.socket.remoteAddress || "unknown");
    const key = createHash("sha256").update(`${bucket}\0${ip}`).digest("hex");
    const nextExpiry = new Date(Date.now() + windowMs);

    try {
      const [counter] = await prisma.$queryRaw<Array<{ hits: number }>>(Prisma.sql`
        INSERT INTO "RateLimitCounter" ("key", "hits", "expiresAt")
        VALUES (${key}, 1, ${nextExpiry})
        ON CONFLICT ("key") DO UPDATE SET
          "hits" = CASE
            WHEN "RateLimitCounter"."expiresAt" <= NOW() THEN 1
            ELSE "RateLimitCounter"."hits" + 1
          END,
          "expiresAt" = CASE
            WHEN "RateLimitCounter"."expiresAt" <= NOW() THEN ${nextExpiry}
            ELSE "RateLimitCounter"."expiresAt"
          END
        RETURNING "hits"
      `);
      if (!counter) throw new Error("RATE_LIMIT_COUNTER_UNAVAILABLE");
      response.setHeader("RateLimit-Policy", `${limit};w=${Math.ceil(windowMs / 1000)}`);
      response.setHeader("RateLimit", `"default";r=${Math.max(limit - counter.hits, 0)};t=${Math.ceil(windowMs / 1000)}`);
      if (counter.hits > limit) {
        response.setHeader("Retry-After", String(Math.ceil(windowMs / 1000)));
        response.status(429).json({ error });
        return;
      }
      next();
    } catch (caught) {
      next(caught);
    }
  };
}

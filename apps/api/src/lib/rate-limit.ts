import { rateLimit } from "express-rate-limit";
import type { RequestHandler } from "express";

export function createRateLimiter(limit: number, windowMs: number, error: string = "TOO_MANY_REQUESTS"): RequestHandler<any, any, any, any, any> {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error },
  }) as RequestHandler<any, any, any, any, any>;
}

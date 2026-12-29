import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import type { Request, Response } from "express";
import type { PrismaClient } from "@prisma/client";

export const SESSION_COOKIE = "momentia_session";
export const SESSION_TTL_MS = 14 * 24 * 60 * 60 * 1000;
export const GUEST_SESSION_COOKIE = "momentia_guest_session";
export const GUEST_SESSION_TTL_MS = 14 * 24 * 60 * 60 * 1000;
const SCRYPT_COST = 32_768;
const SCRYPT_KEY_LENGTH = 64;

function deriveKey(password: string, salt: Buffer, cost = SCRYPT_COST): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, SCRYPT_KEY_LENGTH, { N: cost, r: 8, p: 1, maxmem: 128 * 1024 * 1024 }, (error, key) => {
      if (error) reject(error);
      else resolve(key as Buffer);
    });
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await deriveKey(password, salt);
  return `scrypt$${SCRYPT_COST}$8$1$${salt.toString("base64url")}$${key.toString("base64url")}`;
}

export async function verifyPassword(password: string, encoded: string): Promise<boolean> {
  const [algorithm, costText, blockSizeText, parallelismText, saltText, keyText, ...extra] = encoded.split("$");
  const cost = Number(costText);
  const blockSize = Number(blockSizeText);
  const parallelism = Number(parallelismText);
  if (
    extra.length > 0 || algorithm !== "scrypt" || cost !== SCRYPT_COST ||
    blockSize !== 8 || parallelism !== 1 || !saltText || !keyText
  ) return false;

  const salt = Buffer.from(saltText, "base64url");
  const expected = Buffer.from(keyText, "base64url");
  if (salt.length !== 16 || expected.length !== SCRYPT_KEY_LENGTH) return false;
  const actual = await deriveKey(password, salt, cost);
  return timingSafeEqual(actual, expected);
}

export function newSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export async function persistSession(
  prisma: Pick<PrismaClient, "session">,
  userId: string,
  token: string,
): Promise<void> {
  await prisma.session.create({
    data: {
      userId,
      tokenHash: hashSessionToken(token),
      expiresAt: new Date(Date.now() + SESSION_TTL_MS),
    },
  });
}

export async function persistGuestSession(
  prisma: Pick<PrismaClient, "guestSession">,
  inviteLinkId: string,
  token: string,
  expiresAt: Date,
): Promise<void> {
  await prisma.guestSession.create({
    data: { inviteLinkId, tokenHash: hashSessionToken(token), expiresAt },
  });
}

export async function persistGuestAccountSession(
  prisma: Pick<PrismaClient, "guestAccountSession">,
  accountId: string,
  activeGuestId: string | null,
  token: string,
): Promise<void> {
  await prisma.guestAccountSession.create({
    data: {
      accountId,
      activeGuestId,
      tokenHash: hashSessionToken(token),
      expiresAt: new Date(Date.now() + GUEST_SESSION_TTL_MS),
    },
  });
}

function readCookieToken(request: Request, cookieName: string): string | null {
  const cookieHeader = request.headers.cookie;
  if (!cookieHeader) return null;
  const prefix = `${cookieName}=`;
  const cookie = cookieHeader.split(";").map((part) => part.trim()).find((part) => part.startsWith(prefix));
  const token = cookie?.slice(prefix.length);
  return token && /^[A-Za-z0-9_-]{43}$/.test(token) ? token : null;
}

export function readSessionToken(request: Request): string | null {
  return readCookieToken(request, SESSION_COOKIE);
}

export function readGuestSessionToken(request: Request): string | null {
  return readCookieToken(request, GUEST_SESSION_COOKIE);
}

function setCookie(response: Response, name: string, token: string, maxAge: number, secure: boolean): void {
  const attributes = [
    `${name}=${token}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${Math.floor(maxAge / 1000)}`,
  ];
  if (secure) attributes.push("Secure");
  response.setHeader("Set-Cookie", attributes.join("; "));
}

export function setSessionCookie(response: Response, token: string, secure: boolean): void {
  setCookie(response, SESSION_COOKIE, token, SESSION_TTL_MS, secure);
}

export function setGuestSessionCookie(response: Response, token: string, secure: boolean): void {
  setCookie(response, GUEST_SESSION_COOKIE, token, GUEST_SESSION_TTL_MS, secure);
}

function clearCookie(response: Response, name: string, secure: boolean): void {
  const attributes = [
    `${name}=`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    "Max-Age=0",
    "Expires=Thu, 01 Jan 1970 00:00:00 GMT",
  ];
  if (secure) attributes.push("Secure");
  response.setHeader("Set-Cookie", attributes.join("; "));
}

export function clearSessionCookie(response: Response, secure: boolean): void {
  clearCookie(response, SESSION_COOKIE, secure);
}

export function clearGuestSessionCookie(response: Response, secure: boolean): void {
  clearCookie(response, GUEST_SESSION_COOKIE, secure);
}

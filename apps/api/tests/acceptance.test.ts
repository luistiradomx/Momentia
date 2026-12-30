import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import { fileURLToPath } from "node:url";
import path from "node:path";
import test from "node:test";
import dotenv from "dotenv";
import { PrismaClient } from "@prisma/client";
import { createApp } from "../src/app.js";
import type { PhotoStorage } from "../src/lib/photo-storage.js";
import { createRateLimiter } from "../src/lib/rate-limit.js";
import { releaseExpiredPhotoReservations } from "../src/lib/photo-reservations.js";
import { hashSessionToken } from "../src/lib/session.js";

dotenv.config({ path: path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../.env") });

type StoredObject = { body: Uint8Array; contentType: string };

class MemoryPhotoStorage implements PhotoStorage {
  readonly objects = new Map<string, StoredObject>();

  async createUploadUrl(objectKey: string): Promise<string> {
    return `https://storage.test/${encodeURIComponent(objectKey)}`;
  }

  async putObject(objectKey: string, contentType: string, body: Uint8Array): Promise<void> {
    this.objects.set(objectKey, { body: new Uint8Array(body), contentType });
  }

  async createReadUrl(objectKey: string): Promise<string> {
    return `https://storage.test/read/${encodeURIComponent(objectKey)}?signed=1`;
  }

  async createDownloadUrl(objectKey: string, filename: string): Promise<string> {
    return `https://storage.test/download/${encodeURIComponent(objectKey)}?filename=${encodeURIComponent(filename)}`;
  }

  async getObjectStream(objectKey: string): Promise<AsyncIterable<Uint8Array>> {
    const object = this.objects.get(objectKey);
    if (!object) throw new Error("NoSuchKey");
    return (async function* () { yield object.body; })();
  }

  async inspectObject(objectKey: string) {
    const object = this.objects.get(objectKey);
    if (!object) throw Object.assign(new Error("NoSuchKey"), { name: "NotFound" });
    const bytes = object.body;
    const signatureContentType = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
      ? "image/jpeg"
      : bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
        ? "image/png"
        : null;
    return { sizeBytes: bytes.length, contentType: object.contentType, signatureContentType };
  }

  async deleteObject(objectKey: string): Promise<void> {
    this.objects.delete(objectKey);
  }
}

function cookieFrom(response: Response, name: string): string {
  const header = response.headers.get("set-cookie");
  assert.ok(header, `expected ${name} cookie`);
  const cookie = header.split(";")[0]!;
  assert.ok(cookie.startsWith(`${name}=`));
  return cookie;
}

async function json<T>(response: Response): Promise<T> {
  return await response.json() as T;
}

test("API acceptance: organizer auth, event QR, concurrent photo quota and recovery", async (t) => {
  assert.ok(process.env.DATABASE_URL, "DATABASE_URL must point to a local test database");
  const prisma = new PrismaClient();
  const storage = new MemoryPhotoStorage();
  const sentResetMessages: Array<{ email: string; resetUrl: string }> = [];
  const suffix = randomUUID();
  const ownerEmail = `owner-${suffix}@example.test`;
  const otherEmail = `other-${suffix}@example.test`;
  const appOrigin = "http://momentia.test";
  let ownerCookie = "";
  let otherCookie = "";
  let eventId = "";
  let guestCookie = "";
  let guestId = "";
  let galleryToken = "";
  const app = createApp(
    prisma,
    appOrigin,
    false,
    { storage, maxPhotoSizeBytes: 1024, uploadUrlTtlSeconds: 300, readUrlTtlSeconds: 300 },
    0,
    { sendPasswordReset: async (message) => { sentResetMessages.push(message); } },
    `acceptance-${suffix}`,
    ["http://localhost:5173"],
    Buffer.alloc(32, 7),
  );
  const sharedLimitBucket = `acceptance-${suffix}`;
  app.get("/__test/rate-limit-a", createRateLimiter(prisma, sharedLimitBucket, 1, 60_000), (_request, response) => response.sendStatus(204));
  app.get("/__test/rate-limit-b", createRateLimiter(prisma, sharedLimitBucket, 1, 60_000), (_request, response) => response.sendStatus(204));
  const server: Server = createServer(app);
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const baseUrl = `http://127.0.0.1:${address.port}`;
  const request = (route: string, init: RequestInit = {}) => fetch(`${baseUrl}${route}`, init);
  const post = (route: string, body: unknown, cookie?: string) => request(route, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    body: JSON.stringify(body),
  });

  try {
    await t.test("rate limit state is shared through PostgreSQL", async () => {
      assert.equal((await request("/__test/rate-limit-a")).status, 204);
      const blocked = await request("/__test/rate-limit-b");
      assert.equal(blocked.status, 429);
      assert.equal(blocked.headers.get("retry-after"), "60");
      assert.equal((await request("/api/health", { headers: { Origin: appOrigin } })).status, 200);
      assert.equal((await request("/api/health", { headers: { Origin: "http://localhost:5173" } })).status, 200);
      assert.equal((await request("/api/health", { headers: { Origin: "http://untrusted.example" } })).status, 403);
    });

    await t.test("organizer account, event ownership and anonymous QR access", async () => {
      const registration = await post("/api/auth/register", {
        email: ownerEmail,
        password: "Correct horse battery staple 2026!",
        displayName: "Owner",
      });
      assert.equal(registration.status, 201);
      ownerCookie = cookieFrom(registration, "momentia_session");
      const owner = await json<{ user: { id: string } }>(registration);

      const secondRegistration = await post("/api/auth/register", {
        email: otherEmail,
        password: "Another correct password 2026!",
        displayName: "Other owner",
      });
      assert.equal(secondRegistration.status, 201);
      otherCookie = cookieFrom(secondRegistration, "momentia_session");

      const createdEvent = await post("/api/events", {
        name: "Celebración de prueba",
        eventDate: "2026-12-20",
        privacy: "GALLERY_LINK",
      }, ownerCookie);
      assert.equal(createdEvent.status, 201);
      const { event } = await json<{ event: { id: string; galleryLinkActive: boolean } }>(createdEvent);
      eventId = event.id;
      assert.equal(event.galleryLinkActive, false);
      assert.equal((await request(`/api/events/${event.id}`, { headers: { Cookie: otherCookie } })).status, 404);
      assert.equal((await json<{ events: unknown[] }>(await request("/api/events", { headers: { Cookie: otherCookie } }))).events.length, 0);
      const secondEvent = await post("/api/events", {
        name: "Otro evento",
        eventDate: "2026-12-21",
        privacy: "INVITE_ONLY",
      }, ownerCookie);
      assert.equal(secondEvent.status, 201);
      const updatedEvent = await request(`/api/events/${event.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({ name: "Celebración actualizada" }),
      });
      assert.equal((await json<{ event: { name: string } }>(updatedEvent)).event.name, "Celebración actualizada");
      assert.equal((await json<{ events: unknown[] }>(await request("/api/events", { headers: { Cookie: ownerCookie } }))).events.length, 2);

      const invalidQr = await post(`/api/event-access/${"A".repeat(43)}`, {});
      assert.equal(invalidQr.status, 404);
      const galleryLinkResponse = await post(`/api/events/${event.id}/gallery-link`, {}, ownerCookie);
      assert.equal(galleryLinkResponse.status, 201);
      galleryToken = new URL((await json<{ url: string }>(galleryLinkResponse)).url).pathname.split("/").pop()!;
      assert.equal((await request(`/api/gallery/${galleryToken}/photos`)).status, 200);
      assert.equal((await request(`/api/gallery/${"A".repeat(43)}/photos`)).status, 404);
      const qrAccess = await post(`/api/event-access/${galleryToken}`, {});
      assert.equal(qrAccess.status, 200);
      assert.deepEqual((await json<{ access: { status: string }; photosRemaining: number }>(qrAccess)).access, { status: "open" });
      guestCookie = cookieFrom(qrAccess, `momentia_event_${event.id}`);
      const anonymousGuests = await prisma.guest.findMany({ where: { eventId: event.id, anonymousAccess: true } });
      assert.equal(anonymousGuests.length, 1);
      guestId = anonymousGuests[0]!.id;
      const visitorToken = guestCookie.slice(guestCookie.indexOf("=") + 1);
      assert.equal(visitorToken.length, 43);
      assert.ok(await prisma.visitorSession.findUnique({ where: { tokenHash: hashSessionToken(visitorToken) } }));
      const repeatedQrAccess = await post(`/api/event-access/${galleryToken}`, {}, guestCookie);
      assert.equal(repeatedQrAccess.status, 200);
      assert.equal((await prisma.guest.count({ where: { eventId: event.id, anonymousAccess: true } })), 1);
      const quotaResponse = await request(`/api/events/${event.id}/visitor/photos/quota`, { headers: { Cookie: guestCookie } });
      assert.equal(quotaResponse.status, 200, (await json<{ error?: string }>(quotaResponse)).error);

      const userRecord = await prisma.user.findUniqueOrThrow({ where: { id: owner.user.id } });
      assert.equal(userRecord.email, ownerEmail);
      assert.equal((await request("/api/health")).status, 200);
    });

    await t.test("atomic 30-photo quota, signature validation, moderation and ZIP64 export", async () => {
      const descriptors = Array.from({ length: 10 }, (_, index) => ({
        originalName: `photo-${index}.jpg`,
        contentType: "image/jpeg",
        sizeBytes: 4,
      }));
      const reservationResponses = await Promise.all(Array.from({ length: 4 }, () => post(
        `/api/events/${eventId}/visitor/photos/uploads`,
        { photos: descriptors },
        guestCookie,
      )));
      assert.deepEqual(reservationResponses.map(({ status }) => status).sort(), [201, 201, 201, 409]);
      const uploads = (await Promise.all(reservationResponses.filter((response) => response.status === 201).map((response) => json<{
        uploads: Array<{ id: string }>;
      }>(response)))).flatMap((result) => result.uploads);
      assert.equal(uploads.length, 30);
      const pendingCounters = await prisma.guest.findUniqueOrThrow({ where: { id: guestId }, select: { reservedPhotoCount: true, acceptedPhotoCount: true } });
      assert.equal(pendingCounters.reservedPhotoCount, 30);
      assert.equal(pendingCounters.acceptedPhotoCount, 0);
      assert.ok(pendingCounters.reservedPhotoCount + pendingCounters.acceptedPhotoCount <= 30);

      const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
      const photos = await prisma.photo.findMany({ where: { guestId }, select: { id: true, objectKey: true } });
      assert.equal(photos.length, 30);
      for (const photo of photos) storage.objects.set(photo.objectKey, { body: jpeg, contentType: "image/jpeg" });
      const completions = await Promise.all(uploads.map(({ id }) => post(`/api/events/${eventId}/visitor/photos/${id}/complete`, {}, guestCookie)));
      assert.ok(completions.every(({ status }) => status === 200));
      assert.equal((await post(`/api/events/${eventId}/visitor/photos/${uploads[0]!.id}/complete`, {}, guestCookie)).status, 200);

      const guestGallery = await request(`/api/events/${eventId}/visitor/photos`, { headers: { Cookie: guestCookie } });
      assert.equal(guestGallery.status, 200);
      assert.equal((await json<{ photos: unknown[] }>(guestGallery)).photos.length, 24);
      const ownerGallery = await request(`/api/events/${eventId}/photos?limit=60`, { headers: { Cookie: ownerCookie } });
      assert.equal((await json<{ photos: unknown[] }>(ownerGallery)).photos.length, 30);
      assert.equal((await request(`/api/events/${eventId}/photos`, { headers: { Cookie: otherCookie } })).status, 404);
      assert.equal((await request(`/api/gallery/${galleryToken}/photos?limit=60`)).status, 200);

      const invalidReservation = await post(`/api/events/${eventId}/visitor/photos/uploads`, {
        photos: [{ originalName: "spoofed.jpg", contentType: "image/jpeg", sizeBytes: 4 }],
      }, guestCookie);
      assert.equal(invalidReservation.status, 409);
      const firstPhoto = photos[0]!;
      const hidden = await request(`/api/events/${eventId}/photos/${firstPhoto.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({ hidden: true }),
      });
      assert.equal(hidden.status, 200);
      const cover = await post(`/api/events/${eventId}/photos/${photos[1]!.id}/cover`, {}, ownerCookie);
      assert.equal(cover.status, 200);
      const coverImage = await request(`/api/events/${eventId}/cover`, { headers: { Cookie: ownerCookie }, redirect: "manual" });
      assert.equal(coverImage.status, 302);
      assert.match(coverImage.headers.get("location") ?? "", /^https:\/\/storage\.test\/read\//);
      const visibleForGuest = await request(`/api/events/${eventId}/visitor/photos?limit=60`, { headers: { Cookie: guestCookie } });
      assert.equal((await json<{ photos: unknown[] }>(visibleForGuest)).photos.length, 29);
      const ownerIncludingHidden = await request(`/api/events/${eventId}/photos?limit=60&includeHidden=true`, { headers: { Cookie: ownerCookie } });
      assert.equal((await json<{ photos: unknown[] }>(ownerIncludingHidden)).photos.length, 30);

      const exportResponse = await request(`/api/events/${eventId}/photos/export`, { headers: { Cookie: ownerCookie } });
      assert.equal(exportResponse.status, 200);
      assert.equal(exportResponse.headers.get("content-type"), "application/zip");
      assert.match(exportResponse.headers.get("cache-control") ?? "", /private, no-store/);
      const archive = new Uint8Array(await exportResponse.arrayBuffer());
      assert.deepEqual(Array.from(archive.slice(0, 4)), [0x50, 0x4b, 0x03, 0x04]);
      const zip64End = Buffer.from(archive).indexOf(Buffer.from([0x50, 0x4b, 0x06, 0x06]));
      assert.ok(zip64End >= 0, "expected ZIP64 end record");
      assert.equal(Buffer.from(archive).readBigUInt64LE(zip64End + 32), 29n, "hidden photo must not be exported");
      assert.equal((await request(`/api/events/${eventId}/photos/export`, { headers: { Cookie: otherCookie } })).status, 404);

      const restored = await request(`/api/events/${eventId}/photos/${firstPhoto.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Cookie: ownerCookie },
        body: JSON.stringify({ hidden: false }),
      });
      assert.equal(restored.status, 200);
      const deleted = await request(`/api/events/${eventId}/photos/${photos[1]!.id}`, {
        method: "DELETE",
        headers: { Cookie: ownerCookie },
      });
      assert.equal(deleted.status, 204);
      assert.equal((await request(`/api/events/${eventId}`, { headers: { Cookie: ownerCookie } }).then((response) => response.json() as Promise<{ event: { coverPhotoId: string | null } }>)).event.coverPhotoId, null);
      const counters = await prisma.guest.findUniqueOrThrow({ where: { id: guestId }, select: { reservedPhotoCount: true, acceptedPhotoCount: true } });
      assert.equal(counters.reservedPhotoCount + counters.acceptedPhotoCount, 29);
      assert.equal(storage.objects.has(photos[1]!.objectKey), false);
      assert.equal((await request(`/api/events/${eventId}/visitor/photos?limit=60`, { headers: { Cookie: guestCookie } }).then((response) => response.json() as Promise<{ photos: unknown[] }>)).photos.length, 29);

      const badSignatureReservation = await post(`/api/events/${eventId}/visitor/photos/uploads`, {
        photos: [{ originalName: "invalid.jpg", contentType: "image/jpeg", sizeBytes: 4 }],
      }, guestCookie);
      assert.equal(badSignatureReservation.status, 201);
      const badUpload = (await json<{ uploads: Array<{ id: string }> }>(badSignatureReservation)).uploads[0]!;
      const badPhoto = await prisma.photo.findUniqueOrThrow({ where: { id: badUpload.id }, select: { objectKey: true } });
      storage.objects.set(badPhoto.objectKey, { body: new Uint8Array([1, 2, 3, 4]), contentType: "image/jpeg" });
      assert.equal((await post(`/api/events/${eventId}/visitor/photos/${badUpload.id}/complete`, {}, guestCookie)).status, 422);
      assert.equal(storage.objects.has(badPhoto.objectKey), false);
      const afterInvalidUpload = await prisma.guest.findUniqueOrThrow({ where: { id: guestId }, select: { reservedPhotoCount: true, acceptedPhotoCount: true } });
      assert.equal(afterInvalidUpload.reservedPhotoCount + afterInvalidUpload.acceptedPhotoCount, 29);

      const expiringReservation = await post(`/api/events/${eventId}/visitor/photos/uploads`, {
        photos: [{ originalName: "pending.jpg", contentType: "image/jpeg", sizeBytes: 4 }],
      }, guestCookie);
      const pending = (await json<{ uploads: Array<{ id: string }> }>(expiringReservation)).uploads[0]!;
      const pendingPhoto = await prisma.photo.findUniqueOrThrow({ where: { id: pending.id }, select: { objectKey: true } });
      storage.objects.set(pendingPhoto.objectKey, { body: jpeg, contentType: "image/jpeg" });
      await prisma.photo.update({ where: { id: pending.id }, data: { reservationExpiresAt: new Date(Date.now() - 1_000) } });
      assert.equal(await releaseExpiredPhotoReservations(prisma, storage, guestId), 1);
      assert.equal(storage.objects.has(pendingPhoto.objectKey), false);
      const afterExpiry = await prisma.guest.findUniqueOrThrow({ where: { id: guestId }, select: { reservedPhotoCount: true, acceptedPhotoCount: true } });
      assert.equal(afterExpiry.reservedPhotoCount + afterExpiry.acceptedPhotoCount, 29);

      assert.equal((await request(`/api/events/${eventId}/gallery-link`, { method: "DELETE", headers: { Cookie: ownerCookie } })).status, 204);
      assert.equal((await request(`/api/gallery/${galleryToken}/photos`)).status, 404);
      assert.equal((await request(`/api/events/${eventId}/visitor/photos`, { headers: { Cookie: guestCookie } })).status, 401);
    });

    await t.test("password reset uses one-time hashed tokens and invalidates sessions", async () => {
      const missingAccount = await post("/api/auth/forgot-password", { email: `missing-${suffix}@example.test` });
      assert.equal(missingAccount.status, 202);
      assert.equal(sentResetMessages.length, 0);
      const requested = await post("/api/auth/forgot-password", { email: ownerEmail });
      assert.equal(requested.status, 202);
      assert.equal(sentResetMessages.length, 1);
      const resetUrl = new URL(sentResetMessages[0]!.resetUrl);
      const token = resetUrl.searchParams.get("token");
      assert.ok(token);
      assert.equal(await prisma.passwordResetToken.findUnique({ where: { tokenHash: token } }), null);
      assert.notEqual(await prisma.passwordResetToken.findUnique({ where: { tokenHash: hashSessionToken(token) } }), null);
      assert.equal((await request("/api/auth/me", { headers: { Cookie: ownerCookie } })).status, 200);
      const reset = await post("/api/auth/reset-password", { token, password: "A completely new password 2026!" });
      assert.equal(reset.status, 204);
      assert.equal((await request("/api/auth/me", { headers: { Cookie: ownerCookie } })).status, 401);
      assert.equal((await post("/api/auth/reset-password", { token, password: "A second new password 2026!" })).status, 400);
      const login = await post("/api/auth/login", { email: ownerEmail, password: "A completely new password 2026!" });
      assert.equal(login.status, 200);
    });
  } finally {
    await prisma.user.deleteMany({ where: { email: { in: [ownerEmail, otherEmail] } } }).catch(() => undefined);
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await prisma.$disconnect();
  }
});

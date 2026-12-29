ALTER TABLE "Event" DROP COLUMN "privacy";
DROP TYPE "EventPrivacy";
UPDATE "Event" SET "galleryTokenHash" = NULL;

ALTER TABLE "Guest" ADD COLUMN "anonymousAccess" BOOLEAN NOT NULL DEFAULT false;
UPDATE "Guest"
SET "displayName" = 'Invitado', "email" = NULL, "anonymousAccess" = true
WHERE "invitationGroupId" IS NULL;
DROP INDEX "Guest_eventId_idx";

DROP TABLE "GuestAccountSession";
ALTER TABLE "Guest" DROP CONSTRAINT "Guest_guestAccountId_fkey";
ALTER TABLE "Guest" DROP COLUMN "guestAccountId";
DROP TABLE "GuestAccount";
DROP TABLE "GuestSession";
DROP TABLE "InviteLink";

CREATE TABLE "VisitorSession" (
  "id" TEXT NOT NULL,
  "guestId" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "VisitorSession_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "VisitorSession_tokenHash_key" ON "VisitorSession"("tokenHash");
CREATE INDEX "VisitorSession_guestId_expiresAt_idx" ON "VisitorSession"("guestId", "expiresAt");
CREATE INDEX "VisitorSession_expiresAt_idx" ON "VisitorSession"("expiresAt");
ALTER TABLE "VisitorSession"
  ADD CONSTRAINT "VisitorSession_guestId_fkey"
  FOREIGN KEY ("guestId") REFERENCES "Guest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Photo" ALTER COLUMN "guestId" DROP NOT NULL;
ALTER TABLE "Photo" ADD COLUMN "uploaderUserId" TEXT;
CREATE INDEX "Photo_uploaderUserId_status_idx" ON "Photo"("uploaderUserId", "status");
ALTER TABLE "Photo"
  ADD CONSTRAINT "Photo_uploaderUserId_fkey"
  FOREIGN KEY ("uploaderUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Photo"
  ADD CONSTRAINT "Photo_exactly_one_uploader_check"
  CHECK (("guestId" IS NOT NULL) <> ("uploaderUserId" IS NOT NULL));

CREATE INDEX "Guest_eventId_anonymousAccess_idx" ON "Guest"("eventId", "anonymousAccess");

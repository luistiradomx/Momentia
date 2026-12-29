CREATE TYPE "WeddingRsvpStatus" AS ENUM ('PENDING', 'ATTENDING', 'DECLINED');

CREATE TABLE "WeddingInvitationSettings" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "coupleNames" TEXT NOT NULL,
    "welcomeMessage" TEXT NOT NULL DEFAULT 'Nos encantará compartir este día contigo.',
    "ceremonyVenue" TEXT NOT NULL,
    "ceremonyAddress" TEXT NOT NULL,
    "ceremonyTime" TEXT NOT NULL,
    "ceremonyMapsUrl" TEXT,
    "receptionVenue" TEXT NOT NULL,
    "receptionAddress" TEXT NOT NULL,
    "receptionTime" TEXT NOT NULL,
    "receptionMapsUrl" TEXT,
    "attire" TEXT,
    "rsvpDeadline" DATE,
    "footerNote" TEXT,
    "heroImageUrl" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "WeddingInvitationSettings_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "InvitationGroup" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "familyName" TEXT NOT NULL,
    "contactName" TEXT,
    "contactEmail" TEXT,
    "contactPhone" TEXT,
    "tokenHash" TEXT NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "rsvpStatus" "WeddingRsvpStatus" NOT NULL DEFAULT 'PENDING',
    "attendingCount" INTEGER,
    "rsvpNote" TEXT,
    "respondedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "InvitationGroup_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "Guest" ADD COLUMN "invitationGroupId" TEXT;

CREATE UNIQUE INDEX "WeddingInvitationSettings_eventId_key" ON "WeddingInvitationSettings"("eventId");
CREATE UNIQUE INDEX "InvitationGroup_tokenHash_key" ON "InvitationGroup"("tokenHash");
CREATE INDEX "InvitationGroup_eventId_createdAt_idx" ON "InvitationGroup"("eventId", "createdAt");
CREATE INDEX "InvitationGroup_eventId_rsvpStatus_idx" ON "InvitationGroup"("eventId", "rsvpStatus");
CREATE INDEX "Guest_invitationGroupId_idx" ON "Guest"("invitationGroupId");

ALTER TABLE "InvitationGroup" ADD CONSTRAINT "InvitationGroup_attendingCount_range_check"
CHECK ("attendingCount" IS NULL OR ("attendingCount" >= 0 AND "attendingCount" <= 40));

ALTER TABLE "WeddingInvitationSettings" ADD CONSTRAINT "WeddingInvitationSettings_eventId_fkey"
FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "InvitationGroup" ADD CONSTRAINT "InvitationGroup_eventId_fkey"
FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Guest" ADD CONSTRAINT "Guest_invitationGroupId_fkey"
FOREIGN KEY ("invitationGroupId") REFERENCES "InvitationGroup"("id") ON DELETE SET NULL ON UPDATE CASCADE;

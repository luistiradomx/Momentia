CREATE TABLE "GuestAccount" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "GuestAccount_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "GuestAccountSession" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "activeGuestId" TEXT,
    "tokenHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "GuestAccountSession_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "Guest" ADD COLUMN "guestAccountId" TEXT;

CREATE UNIQUE INDEX "GuestAccount_email_key" ON "GuestAccount"("email");
CREATE UNIQUE INDEX "GuestAccountSession_tokenHash_key" ON "GuestAccountSession"("tokenHash");
CREATE INDEX "GuestAccountSession_accountId_expiresAt_idx" ON "GuestAccountSession"("accountId", "expiresAt");
CREATE INDEX "GuestAccountSession_activeGuestId_idx" ON "GuestAccountSession"("activeGuestId");
CREATE INDEX "GuestAccountSession_expiresAt_idx" ON "GuestAccountSession"("expiresAt");
CREATE INDEX "Guest_guestAccountId_idx" ON "Guest"("guestAccountId");

ALTER TABLE "GuestAccountSession" ADD CONSTRAINT "GuestAccountSession_accountId_fkey"
FOREIGN KEY ("accountId") REFERENCES "GuestAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "GuestAccountSession" ADD CONSTRAINT "GuestAccountSession_activeGuestId_fkey"
FOREIGN KEY ("activeGuestId") REFERENCES "Guest"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Guest" ADD CONSTRAINT "Guest_guestAccountId_fkey"
FOREIGN KEY ("guestAccountId") REFERENCES "GuestAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;

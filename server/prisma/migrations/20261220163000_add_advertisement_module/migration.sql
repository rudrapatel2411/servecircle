-- CreateEnum
DO $$ BEGIN
  CREATE TYPE "AdPlacement" AS ENUM ('MEDIA_ONLY', 'PLATFORM_AND_MEDIA');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE "AdStatus" AS ENUM ('PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'PAUSED', 'EXPIRED');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- CreateTable
CREATE TABLE IF NOT EXISTS "advertisements" (
  "id" TEXT NOT NULL,
  "adCode" TEXT NOT NULL,
  "creatorId" TEXT NOT NULL,
  "creatorRole" "UserRole" NOT NULL,
  "title" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "category" TEXT NOT NULL DEFAULT 'General',
  "city" TEXT NOT NULL DEFAULT 'Bhavnagar',
  "targetAllCities" BOOLEAN NOT NULL DEFAULT false,
  "images" JSONB NOT NULL,
  "ctaLabel" TEXT,
  "ctaUrl" TEXT,
  "placement" "AdPlacement" NOT NULL DEFAULT 'MEDIA_ONLY',
  "durationDays" INTEGER NOT NULL,
  "pricePerDayInr" INTEGER NOT NULL,
  "discountPct" INTEGER NOT NULL DEFAULT 0,
  "totalAmountInr" INTEGER NOT NULL,
  "paymentStatus" TEXT NOT NULL DEFAULT 'PAID_DEMO',
  "status" "AdStatus" NOT NULL DEFAULT 'PENDING_APPROVAL',
  "rejectionReason" TEXT,
  "reviewedById" TEXT,
  "reviewedAt" TIMESTAMP(3),
  "startsAt" TIMESTAMP(3),
  "expiresAt" TIMESTAMP(3),
  "viewsCount" INTEGER NOT NULL DEFAULT 0,
  "clicksCount" INTEGER NOT NULL DEFAULT 0,
  "savesCount" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "advertisements_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "ad_saves" (
  "id" TEXT NOT NULL,
  "adId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ad_saves_pkey" PRIMARY KEY ("id")
);

-- Indexes & Foreign Keys
CREATE UNIQUE INDEX IF NOT EXISTS "advertisements_adCode_key" ON "advertisements"("adCode");
CREATE INDEX IF NOT EXISTS "advertisements_status_placement_expiresAt_city_idx" ON "advertisements"("status", "placement", "expiresAt", "city");
CREATE INDEX IF NOT EXISTS "advertisements_status_expiresAt_createdAt_idx" ON "advertisements"("status", "expiresAt", "createdAt");
CREATE INDEX IF NOT EXISTS "advertisements_creatorId_createdAt_idx" ON "advertisements"("creatorId", "createdAt");

CREATE UNIQUE INDEX IF NOT EXISTS "ad_saves_adId_userId_key" ON "ad_saves"("adId", "userId");
CREATE INDEX IF NOT EXISTS "ad_saves_userId_createdAt_idx" ON "ad_saves"("userId", "createdAt");

DO $$ BEGIN
  ALTER TABLE "advertisements"
    ADD CONSTRAINT "advertisements_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "advertisements"
    ADD CONSTRAINT "advertisements_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "ad_saves"
    ADD CONSTRAINT "ad_saves_adId_fkey" FOREIGN KEY ("adId") REFERENCES "advertisements"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "ad_saves"
    ADD CONSTRAINT "ad_saves_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

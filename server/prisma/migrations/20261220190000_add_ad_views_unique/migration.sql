-- CreateTable
CREATE TABLE IF NOT EXISTS "ad_views" (
  "id" TEXT NOT NULL,
  "adId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ad_views_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "ad_views_adId_userId_key" ON "ad_views"("adId", "userId");
CREATE INDEX IF NOT EXISTS "ad_views_adId_idx" ON "ad_views"("adId");

DO $$ BEGIN
  ALTER TABLE "ad_views"
    ADD CONSTRAINT "ad_views_adId_fkey" FOREIGN KEY ("adId") REFERENCES "advertisements"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "ad_views"
    ADD CONSTRAINT "ad_views_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

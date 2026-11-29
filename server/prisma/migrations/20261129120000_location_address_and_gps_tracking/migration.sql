-- AlterTable
ALTER TABLE "bookings" ADD COLUMN     "addressComponents" JSONB,
ADD COLUMN     "locationConfirmed" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "worker_profiles" ADD COLUMN     "locationPermissionState" TEXT NOT NULL DEFAULT 'unknown';

-- CreateTable
CREATE TABLE "customer_saved_addresses" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "label" TEXT NOT NULL DEFAULT 'Home',
    "houseNumber" TEXT,
    "streetArea" TEXT,
    "city" TEXT NOT NULL,
    "state" TEXT,
    "pinCode" TEXT,
    "landmark" TEXT,
    "formattedAddress" TEXT NOT NULL,
    "latitude" DOUBLE PRECISION NOT NULL,
    "longitude" DOUBLE PRECISION NOT NULL,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "customer_saved_addresses_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "customer_saved_addresses_userId_createdAt_idx" ON "customer_saved_addresses"("userId", "createdAt");

-- AddForeignKey
ALTER TABLE "customer_saved_addresses" ADD CONSTRAINT "customer_saved_addresses_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;


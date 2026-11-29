-- CreateEnum
CREATE TYPE "WalletTransactionType" AS ENUM ('TOPUP', 'BOOKING_PAYMENT', 'VISITING_FEE', 'TIP', 'REFUND', 'BONUS', 'POINTS_REDEEM');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "DemoPaymentMethod" ADD VALUE 'WALLET_DEMO';
ALTER TYPE "DemoPaymentMethod" ADD VALUE 'UPI_DEMO';
ALTER TYPE "DemoPaymentMethod" ADD VALUE 'CARD_DEMO';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "DemoPaymentPurpose" ADD VALUE 'VISITING_FEE';
ALTER TYPE "DemoPaymentPurpose" ADD VALUE 'TIP';

-- AlterTable
ALTER TABLE "booking_reviews" ADD COLUMN     "tipAmount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "workerRatedAt" TIMESTAMP(3),
ADD COLUMN     "workerToCustomerNote" TEXT,
ADD COLUMN     "workerToCustomerRating" INTEGER;

-- AlterTable
ALTER TABLE "bookings" ADD COLUMN     "preferredPaymentMode" TEXT NOT NULL DEFAULT 'ONLINE_DEMO',
ADD COLUMN     "subStatus" TEXT,
ADD COLUMN     "tipAmount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "visitingFeeAmount" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "customer_wallets" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "balance" INTEGER NOT NULL DEFAULT 0,
    "pendingDue" INTEGER NOT NULL DEFAULT 0,
    "servePoints" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "customer_wallets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wallet_transactions" (
    "id" TEXT NOT NULL,
    "walletId" TEXT NOT NULL,
    "bookingId" TEXT,
    "type" "WalletTransactionType" NOT NULL,
    "amount" INTEGER NOT NULL,
    "balanceAfter" INTEGER NOT NULL,
    "description" TEXT NOT NULL,
    "method" TEXT NOT NULL DEFAULT 'WALLET',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wallet_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "customer_wallets_userId_key" ON "customer_wallets"("userId");

-- CreateIndex
CREATE INDEX "wallet_transactions_walletId_createdAt_idx" ON "wallet_transactions"("walletId", "createdAt");

-- CreateIndex
CREATE INDEX "wallet_transactions_bookingId_idx" ON "wallet_transactions"("bookingId");

-- AddForeignKey
ALTER TABLE "customer_wallets" ADD CONSTRAINT "customer_wallets_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wallet_transactions" ADD CONSTRAINT "wallet_transactions_walletId_fkey" FOREIGN KEY ("walletId") REFERENCES "customer_wallets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wallet_transactions" ADD CONSTRAINT "wallet_transactions_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "bookings"("id") ON DELETE SET NULL ON UPDATE CASCADE;

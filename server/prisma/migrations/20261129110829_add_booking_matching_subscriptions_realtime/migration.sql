-- CreateEnum
CREATE TYPE "NotificationPriority" AS ENUM ('URGENT', 'HIGH', 'NORMAL', 'LOW');

-- CreateEnum
CREATE TYPE "SubscriptionTier" AS ENUM ('FREE', 'PLUS', 'PRO', 'ULTRA');

-- CreateEnum
CREATE TYPE "SubscriptionStatus" AS ENUM ('ACTIVE', 'EXPIRED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "BookingMode" AS ENUM ('FAST', 'ADVANCE');

-- CreateEnum
CREATE TYPE "BookingStatus" AS ENUM ('SEARCHING', 'NO_WORKER_FOUND', 'PENDING_WORKER_ACCEPTANCE', 'WORKER_REJECTED', 'AWAITING_PAYMENT', 'CONFIRMED', 'ASSIGNED', 'ACCEPTED', 'EN_ROUTE', 'ARRIVED', 'OTP_VERIFIED', 'IN_PROGRESS', 'COMPLETED', 'CLOSED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "BookingPaymentStatus" AS ENUM ('UNPAID', 'DEPOSIT_PAID', 'PAID', 'FAILED', 'REFUNDED', 'CASH_PENDING', 'CASH_COLLECTED');

-- CreateEnum
CREATE TYPE "MatchingSessionStatus" AS ENUM ('ACTIVE', 'MATCHED', 'EXPIRED_NO_WORKER', 'CANCELLED');

-- CreateEnum
CREATE TYPE "WorkerRequestStatus" AS ENUM ('PENDING', 'ACCEPTED', 'IGNORED', 'EXPIRED', 'SUPERSEDED', 'CANCELLED', 'REJECTED');

-- CreateEnum
CREATE TYPE "OutboxStatus" AS ENUM ('PENDING', 'DELIVERED', 'FAILED', 'DEAD');

-- CreateEnum
CREATE TYPE "QuotationStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'SUPERSEDED');

-- CreateEnum
CREATE TYPE "DemoPaymentPurpose" AS ENUM ('ADVANCE_DEPOSIT', 'FINAL_SETTLEMENT', 'FULL_PREPAY');

-- CreateEnum
CREATE TYPE "DemoPaymentMethod" AS ENUM ('ONLINE_DEMO', 'CASH_DEMO');

-- CreateEnum
CREATE TYPE "DemoPaymentStatus" AS ENUM ('PENDING', 'SUCCEEDED', 'FAILED', 'REFUNDED');

-- AlterTable
ALTER TABLE "notifications" ADD COLUMN     "actionUrl" TEXT,
ADD COLUMN     "bookingId" TEXT,
ADD COLUMN     "category" TEXT,
ADD COLUMN     "dismissedAt" TIMESTAMP(3),
ADD COLUMN     "expiresAt" TIMESTAMP(3),
ADD COLUMN     "priority" "NotificationPriority" NOT NULL DEFAULT 'NORMAL';

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "notificationPrefs" JSONB;

-- AlterTable
ALTER TABLE "worker_profiles" ADD COLUMN     "activeFastBookingId" TEXT,
ADD COLUMN     "completedBookingsCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "isOccupied" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "isReadyToGo" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "lastHeartbeatAt" TIMESTAMP(3),
ADD COLUMN     "latitude" DOUBLE PRECISION,
ADD COLUMN     "locationAccuracyM" DOUBLE PRECISION,
ADD COLUMN     "locationUpdatedAt" TIMESTAMP(3),
ADD COLUMN     "longitude" DOUBLE PRECISION,
ADD COLUMN     "notificationPrefs" JSONB,
ADD COLUMN     "presenceExpiresAt" TIMESTAMP(3),
ADD COLUMN     "ratingAvg" DOUBLE PRECISION NOT NULL DEFAULT 5.0,
ADD COLUMN     "ratingCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "socketConnected" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "platform_configs" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "description" TEXT,
    "isDemoSetting" BOOLEAN NOT NULL DEFAULT true,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "platform_configs_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "service_catalog_items" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "categoryId" TEXT NOT NULL,
    "requiredSkillId" TEXT NOT NULL,
    "basePrice" INTEGER NOT NULL,
    "standardPrice" INTEGER NOT NULL,
    "premiumPrice" INTEGER NOT NULL,
    "defaultBookingMode" "BookingMode" NOT NULL DEFAULT 'FAST',
    "allowFast" BOOLEAN NOT NULL DEFAULT true,
    "allowAdvance" BOOLEAN NOT NULL DEFAULT true,
    "isAdvanceOriented" BOOLEAN NOT NULL DEFAULT false,
    "isEmergencyEligible" BOOLEAN NOT NULL DEFAULT false,
    "estimatedDurationMin" INTEGER NOT NULL DEFAULT 60,
    "workflowKey" TEXT NOT NULL DEFAULT 'common',
    "workflowConfig" JSONB,
    "tags" JSONB,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "service_catalog_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscription_plans" (
    "id" TEXT NOT NULL,
    "code" "SubscriptionTier" NOT NULL,
    "name" TEXT NOT NULL,
    "tagline" TEXT,
    "monthlyPriceInr" INTEGER NOT NULL,
    "durationDays" INTEGER NOT NULL DEFAULT 30,
    "discountPct" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "platformFeePct" DOUBLE PRECISION NOT NULL DEFAULT 5,
    "defaultAllowFast" BOOLEAN NOT NULL DEFAULT true,
    "defaultAllowAdvance" BOOLEAN NOT NULL DEFAULT true,
    "matchingPriority" INTEGER NOT NULL DEFAULT 0,
    "allowSeniorPreference" BOOLEAN NOT NULL DEFAULT false,
    "warrantyDays" INTEGER NOT NULL DEFAULT 7,
    "supportTier" TEXT NOT NULL DEFAULT 'STANDARD',
    "perks" JSONB,
    "isDemoPlan" BOOLEAN NOT NULL DEFAULT true,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "subscription_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "plan_service_entitlements" (
    "id" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "serviceId" TEXT NOT NULL,
    "canAccessService" BOOLEAN NOT NULL DEFAULT true,
    "allowFast" BOOLEAN NOT NULL DEFAULT true,
    "allowAdvance" BOOLEAN NOT NULL DEFAULT true,
    "ultraFastUnlocked" BOOLEAN NOT NULL DEFAULT false,
    "matchingPriorityOverride" INTEGER,
    "allowSeniorPreferenceOverride" BOOLEAN,
    "discountPctOverride" DOUBLE PRECISION,
    "platformFeePctOverride" DOUBLE PRECISION,
    "warrantyDaysOverride" INTEGER,
    "notes" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "plan_service_entitlements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_subscriptions" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "status" "SubscriptionStatus" NOT NULL DEFAULT 'ACTIVE',
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "cancelledAt" TIMESTAMP(3),
    "isDemo" BOOLEAN NOT NULL DEFAULT true,
    "switchReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "customer_subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bookings" (
    "id" TEXT NOT NULL,
    "bookingCode" TEXT NOT NULL,
    "idempotencyKey" TEXT,
    "customerId" TEXT NOT NULL,
    "serviceId" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "requiredSkillId" TEXT NOT NULL,
    "bookingMode" "BookingMode" NOT NULL,
    "serviceTier" TEXT NOT NULL DEFAULT 'standard',
    "status" "BookingStatus" NOT NULL,
    "paymentStatus" "BookingPaymentStatus" NOT NULL DEFAULT 'UNPAID',
    "city" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "landmark" TEXT,
    "latitude" DOUBLE PRECISION NOT NULL,
    "longitude" DOUBLE PRECISION NOT NULL,
    "problemDescription" TEXT NOT NULL,
    "serviceRequirements" JSONB,
    "workflowState" JSONB,
    "scheduledDate" TIMESTAMP(3),
    "scheduledStartAt" TIMESTAMP(3),
    "scheduledEndAt" TIMESTAMP(3),
    "assignedWorkerId" TEXT,
    "supervisedJuniorId" TEXT,
    "preferredWorkerLevel" "WorkerLevel",
    "preferredWorkerId" TEXT,
    "subscriptionSnapshot" JSONB NOT NULL,
    "baseAmount" INTEGER NOT NULL,
    "requirementsDelta" INTEGER NOT NULL DEFAULT 0,
    "discountAmount" INTEGER NOT NULL DEFAULT 0,
    "platformFee" INTEGER NOT NULL DEFAULT 0,
    "extraWorkAmount" INTEGER NOT NULL DEFAULT 0,
    "totalAmount" INTEGER NOT NULL,
    "depositRequired" INTEGER NOT NULL DEFAULT 0,
    "depositPaid" INTEGER NOT NULL DEFAULT 0,
    "workerContactUnlocked" BOOLEAN NOT NULL DEFAULT false,
    "customerContactUnlocked" BOOLEAN NOT NULL DEFAULT false,
    "estimatedDistanceKm" DOUBLE PRECISION,
    "estimatedArrivalNote" TEXT,
    "assignedAt" TIMESTAMP(3),
    "acceptedAt" TIMESTAMP(3),
    "enRouteAt" TIMESTAMP(3),
    "arrivedAt" TIMESTAMP(3),
    "otpVerifiedAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "cancellationReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "bookings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "booking_status_history" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "fromStatus" "BookingStatus",
    "toStatus" "BookingStatus" NOT NULL,
    "actorId" TEXT,
    "actorRole" TEXT,
    "note" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "booking_status_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "matching_sessions" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "status" "MatchingSessionStatus" NOT NULL DEFAULT 'ACTIVE',
    "currentStage" INTEGER NOT NULL DEFAULT 1,
    "currentRadiusKm" DOUBLE PRECISION NOT NULL DEFAULT 4,
    "stageConfig" JSONB NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "nextExpansionAt" TIMESTAMP(3) NOT NULL,
    "deadlineAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3),
    "endReason" TEXT,
    "diagnostics" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "matching_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "worker_booking_requests" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "matchingSessionId" TEXT,
    "workerProfileId" TEXT NOT NULL,
    "bookingMode" "BookingMode" NOT NULL,
    "stageNumber" INTEGER NOT NULL DEFAULT 1,
    "radiusKm" DOUBLE PRECISION NOT NULL DEFAULT 4,
    "distanceKm" DOUBLE PRECISION,
    "estimatedEarning" INTEGER NOT NULL,
    "status" "WorkerRequestStatus" NOT NULL DEFAULT 'PENDING',
    "notifiedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deliveredAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "respondedAt" TIMESTAMP(3),
    "responseNote" TEXT,
    "eligibilitySnapshot" JSONB,

    CONSTRAINT "worker_booking_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_outbox" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "bookingId" TEXT,
    "eventType" TEXT NOT NULL,
    "room" TEXT NOT NULL,
    "priority" "NotificationPriority" NOT NULL DEFAULT 'NORMAL',
    "payload" JSONB NOT NULL,
    "dedupeKey" TEXT NOT NULL,
    "status" "OutboxStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 5,
    "nextRetryAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deliveredAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "notification_outbox_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "worker_availability_slots" (
    "id" TEXT NOT NULL,
    "workerProfileId" TEXT NOT NULL,
    "dayOfWeek" INTEGER NOT NULL,
    "startTime" TEXT NOT NULL,
    "endTime" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "worker_availability_slots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "worker_leaves" (
    "id" TEXT NOT NULL,
    "workerProfileId" TEXT NOT NULL,
    "startDate" TIMESTAMP(3) NOT NULL,
    "endDate" TIMESTAMP(3) NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "worker_leaves_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "booking_otp_records" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "otpHash" TEXT NOT NULL,
    "otpEncrypted" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 5,
    "lockedUntil" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "verifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "booking_otp_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "booking_proofs" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "uploadedById" TEXT NOT NULL,
    "stage" TEXT NOT NULL,
    "imageUrl" TEXT NOT NULL,
    "caption" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "booking_proofs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "booking_quotations" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "reason" TEXT NOT NULL,
    "items" JSONB NOT NULL,
    "originalAmount" INTEGER NOT NULL,
    "extraAmount" INTEGER NOT NULL,
    "revisedTotal" INTEGER NOT NULL,
    "evidenceUrls" JSONB,
    "status" "QuotationStatus" NOT NULL DEFAULT 'PENDING',
    "createdById" TEXT NOT NULL,
    "decidedById" TEXT,
    "decisionNote" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "booking_quotations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "demo_payments" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "purpose" "DemoPaymentPurpose" NOT NULL,
    "method" "DemoPaymentMethod" NOT NULL,
    "amount" INTEGER NOT NULL,
    "status" "DemoPaymentStatus" NOT NULL,
    "isDemo" BOOLEAN NOT NULL DEFAULT true,
    "referenceCode" TEXT NOT NULL,
    "failureReason" TEXT,
    "refundedAt" TIMESTAMP(3),
    "refundAmount" INTEGER,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "demo_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "worker_earning_ledger" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "workerProfileId" TEXT NOT NULL,
    "grossAmount" INTEGER NOT NULL,
    "platformCommissionPct" DOUBLE PRECISION NOT NULL,
    "platformCommissionAmount" INTEGER NOT NULL,
    "passThroughAmount" INTEGER NOT NULL DEFAULT 0,
    "workerNetAmount" INTEGER NOT NULL,
    "paymentMethod" "DemoPaymentMethod" NOT NULL,
    "cashCollectedByWorker" INTEGER NOT NULL DEFAULT 0,
    "cashDueToPlatform" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'CREDITED',
    "isDemo" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "worker_earning_ledger_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "worker_payout_accounts" (
    "id" TEXT NOT NULL,
    "workerProfileId" TEXT NOT NULL,
    "payoutType" TEXT NOT NULL,
    "upiId" TEXT,
    "accountNumber" TEXT,
    "ifscCode" TEXT,
    "accountHolderName" TEXT,
    "isVerified" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "worker_payout_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "booking_reviews" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "workerProfileId" TEXT NOT NULL,
    "rating" INTEGER NOT NULL,
    "comment" TEXT,
    "isVisible" BOOLEAN NOT NULL DEFAULT true,
    "moderatedById" TEXT,
    "moderationNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "booking_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "booking_cancellations" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "cancelledById" TEXT NOT NULL,
    "cancelledByRole" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "cancellationFee" INTEGER NOT NULL DEFAULT 0,
    "refundAmount" INTEGER NOT NULL DEFAULT 0,
    "refundStatus" TEXT NOT NULL DEFAULT 'NONE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "booking_cancellations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "support_complaints" (
    "id" TEXT NOT NULL,
    "complaintCode" TEXT NOT NULL,
    "bookingId" TEXT,
    "reporterId" TEXT NOT NULL,
    "againstWorkerId" TEXT,
    "category" TEXT NOT NULL,
    "priority" TEXT NOT NULL DEFAULT 'MEDIUM',
    "subject" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "resolutionNote" TEXT,
    "resolvedById" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "support_complaints_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "service_catalog_items_slug_key" ON "service_catalog_items"("slug");

-- CreateIndex
CREATE INDEX "service_catalog_items_categoryId_isActive_idx" ON "service_catalog_items"("categoryId", "isActive");

-- CreateIndex
CREATE INDEX "service_catalog_items_requiredSkillId_idx" ON "service_catalog_items"("requiredSkillId");

-- CreateIndex
CREATE UNIQUE INDEX "subscription_plans_code_key" ON "subscription_plans"("code");

-- CreateIndex
CREATE INDEX "plan_service_entitlements_serviceId_idx" ON "plan_service_entitlements"("serviceId");

-- CreateIndex
CREATE UNIQUE INDEX "plan_service_entitlements_planId_serviceId_key" ON "plan_service_entitlements"("planId", "serviceId");

-- CreateIndex
CREATE INDEX "customer_subscriptions_userId_status_expiresAt_idx" ON "customer_subscriptions"("userId", "status", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "bookings_bookingCode_key" ON "bookings"("bookingCode");

-- CreateIndex
CREATE UNIQUE INDEX "bookings_idempotencyKey_key" ON "bookings"("idempotencyKey");

-- CreateIndex
CREATE INDEX "bookings_customerId_status_createdAt_idx" ON "bookings"("customerId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "bookings_assignedWorkerId_status_idx" ON "bookings"("assignedWorkerId", "status");

-- CreateIndex
CREATE INDEX "bookings_bookingMode_status_idx" ON "bookings"("bookingMode", "status");

-- CreateIndex
CREATE INDEX "bookings_scheduledStartAt_scheduledEndAt_idx" ON "bookings"("scheduledStartAt", "scheduledEndAt");

-- CreateIndex
CREATE INDEX "booking_status_history_bookingId_createdAt_idx" ON "booking_status_history"("bookingId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "matching_sessions_bookingId_key" ON "matching_sessions"("bookingId");

-- CreateIndex
CREATE INDEX "matching_sessions_status_nextExpansionAt_deadlineAt_idx" ON "matching_sessions"("status", "nextExpansionAt", "deadlineAt");

-- CreateIndex
CREATE INDEX "worker_booking_requests_workerProfileId_status_expiresAt_idx" ON "worker_booking_requests"("workerProfileId", "status", "expiresAt");

-- CreateIndex
CREATE INDEX "worker_booking_requests_bookingId_status_idx" ON "worker_booking_requests"("bookingId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "worker_booking_requests_bookingId_workerProfileId_key" ON "worker_booking_requests"("bookingId", "workerProfileId");

-- CreateIndex
CREATE UNIQUE INDEX "notification_outbox_dedupeKey_key" ON "notification_outbox"("dedupeKey");

-- CreateIndex
CREATE INDEX "notification_outbox_status_nextRetryAt_idx" ON "notification_outbox"("status", "nextRetryAt");

-- CreateIndex
CREATE INDEX "notification_outbox_userId_status_idx" ON "notification_outbox"("userId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "worker_availability_slots_workerProfileId_dayOfWeek_key" ON "worker_availability_slots"("workerProfileId", "dayOfWeek");

-- CreateIndex
CREATE INDEX "worker_leaves_workerProfileId_startDate_endDate_idx" ON "worker_leaves"("workerProfileId", "startDate", "endDate");

-- CreateIndex
CREATE UNIQUE INDEX "booking_otp_records_bookingId_key" ON "booking_otp_records"("bookingId");

-- CreateIndex
CREATE INDEX "booking_proofs_bookingId_stage_idx" ON "booking_proofs"("bookingId", "stage");

-- CreateIndex
CREATE INDEX "booking_quotations_bookingId_status_idx" ON "booking_quotations"("bookingId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "booking_quotations_bookingId_version_key" ON "booking_quotations"("bookingId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "demo_payments_referenceCode_key" ON "demo_payments"("referenceCode");

-- CreateIndex
CREATE INDEX "demo_payments_bookingId_status_idx" ON "demo_payments"("bookingId", "status");

-- CreateIndex
CREATE INDEX "demo_payments_customerId_createdAt_idx" ON "demo_payments"("customerId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "worker_earning_ledger_bookingId_key" ON "worker_earning_ledger"("bookingId");

-- CreateIndex
CREATE INDEX "worker_earning_ledger_workerProfileId_createdAt_idx" ON "worker_earning_ledger"("workerProfileId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "worker_payout_accounts_workerProfileId_key" ON "worker_payout_accounts"("workerProfileId");

-- CreateIndex
CREATE UNIQUE INDEX "booking_reviews_bookingId_key" ON "booking_reviews"("bookingId");

-- CreateIndex
CREATE INDEX "booking_reviews_workerProfileId_createdAt_idx" ON "booking_reviews"("workerProfileId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "booking_cancellations_bookingId_key" ON "booking_cancellations"("bookingId");

-- CreateIndex
CREATE UNIQUE INDEX "support_complaints_complaintCode_key" ON "support_complaints"("complaintCode");

-- CreateIndex
CREATE INDEX "support_complaints_status_createdAt_idx" ON "support_complaints"("status", "createdAt");

-- CreateIndex
CREATE INDEX "support_complaints_reporterId_idx" ON "support_complaints"("reporterId");

-- CreateIndex
CREATE INDEX "notifications_bookingId_idx" ON "notifications"("bookingId");

-- CreateIndex
CREATE UNIQUE INDEX "worker_profiles_activeFastBookingId_key" ON "worker_profiles"("activeFastBookingId");

-- CreateIndex
CREATE INDEX "worker_profiles_dutyStatus_isReadyToGo_isApprovedWorker_isO_idx" ON "worker_profiles"("dutyStatus", "isReadyToGo", "isApprovedWorker", "isOccupied", "presenceExpiresAt");

-- CreateIndex
CREATE INDEX "worker_profiles_latitude_longitude_idx" ON "worker_profiles"("latitude", "longitude");

-- AddForeignKey
ALTER TABLE "service_catalog_items" ADD CONSTRAINT "service_catalog_items_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "service_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_catalog_items" ADD CONSTRAINT "service_catalog_items_requiredSkillId_fkey" FOREIGN KEY ("requiredSkillId") REFERENCES "service_skills"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "plan_service_entitlements" ADD CONSTRAINT "plan_service_entitlements_planId_fkey" FOREIGN KEY ("planId") REFERENCES "subscription_plans"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "plan_service_entitlements" ADD CONSTRAINT "plan_service_entitlements_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "service_catalog_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_subscriptions" ADD CONSTRAINT "customer_subscriptions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_subscriptions" ADD CONSTRAINT "customer_subscriptions_planId_fkey" FOREIGN KEY ("planId") REFERENCES "subscription_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_serviceId_fkey" FOREIGN KEY ("serviceId") REFERENCES "service_catalog_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "service_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_requiredSkillId_fkey" FOREIGN KEY ("requiredSkillId") REFERENCES "service_skills"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_assignedWorkerId_fkey" FOREIGN KEY ("assignedWorkerId") REFERENCES "worker_profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_supervisedJuniorId_fkey" FOREIGN KEY ("supervisedJuniorId") REFERENCES "worker_profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_status_history" ADD CONSTRAINT "booking_status_history_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_status_history" ADD CONSTRAINT "booking_status_history_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "matching_sessions" ADD CONSTRAINT "matching_sessions_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "worker_booking_requests" ADD CONSTRAINT "worker_booking_requests_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "worker_booking_requests" ADD CONSTRAINT "worker_booking_requests_matchingSessionId_fkey" FOREIGN KEY ("matchingSessionId") REFERENCES "matching_sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "worker_booking_requests" ADD CONSTRAINT "worker_booking_requests_workerProfileId_fkey" FOREIGN KEY ("workerProfileId") REFERENCES "worker_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_outbox" ADD CONSTRAINT "notification_outbox_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "worker_availability_slots" ADD CONSTRAINT "worker_availability_slots_workerProfileId_fkey" FOREIGN KEY ("workerProfileId") REFERENCES "worker_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "worker_leaves" ADD CONSTRAINT "worker_leaves_workerProfileId_fkey" FOREIGN KEY ("workerProfileId") REFERENCES "worker_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_otp_records" ADD CONSTRAINT "booking_otp_records_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_proofs" ADD CONSTRAINT "booking_proofs_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_proofs" ADD CONSTRAINT "booking_proofs_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_quotations" ADD CONSTRAINT "booking_quotations_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_quotations" ADD CONSTRAINT "booking_quotations_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_quotations" ADD CONSTRAINT "booking_quotations_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "demo_payments" ADD CONSTRAINT "demo_payments_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "demo_payments" ADD CONSTRAINT "demo_payments_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "worker_earning_ledger" ADD CONSTRAINT "worker_earning_ledger_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "worker_earning_ledger" ADD CONSTRAINT "worker_earning_ledger_workerProfileId_fkey" FOREIGN KEY ("workerProfileId") REFERENCES "worker_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "worker_payout_accounts" ADD CONSTRAINT "worker_payout_accounts_workerProfileId_fkey" FOREIGN KEY ("workerProfileId") REFERENCES "worker_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_reviews" ADD CONSTRAINT "booking_reviews_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_reviews" ADD CONSTRAINT "booking_reviews_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_reviews" ADD CONSTRAINT "booking_reviews_workerProfileId_fkey" FOREIGN KEY ("workerProfileId") REFERENCES "worker_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_cancellations" ADD CONSTRAINT "booking_cancellations_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "booking_cancellations" ADD CONSTRAINT "booking_cancellations_cancelledById_fkey" FOREIGN KEY ("cancelledById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_complaints" ADD CONSTRAINT "support_complaints_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "bookings"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_complaints" ADD CONSTRAINT "support_complaints_reporterId_fkey" FOREIGN KEY ("reporterId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_complaints" ADD CONSTRAINT "support_complaints_againstWorkerId_fkey" FOREIGN KEY ("againstWorkerId") REFERENCES "worker_profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "support_complaints" ADD CONSTRAINT "support_complaints_resolvedById_fkey" FOREIGN KEY ("resolvedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Partial Unique Index: guarantee one active FAST booking per worker at DB level
CREATE UNIQUE INDEX "uniq_worker_active_fast_booking"
  ON "bookings" ("assignedWorkerId")
  WHERE "bookingMode" = 'FAST'
    AND "assignedWorkerId" IS NOT NULL
    AND "status" IN ('ASSIGNED', 'ACCEPTED', 'EN_ROUTE', 'ARRIVED', 'OTP_VERIFIED', 'IN_PROGRESS');

-- Partial Unique Index: guarantee at most one ACTIVE subscription row per user
CREATE UNIQUE INDEX "uniq_customer_active_subscription"
  ON "customer_subscriptions" ("userId")
  WHERE "status" = 'ACTIVE';

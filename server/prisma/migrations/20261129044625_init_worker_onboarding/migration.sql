-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('CUSTOMER', 'WORKER', 'ADMIN', 'B2B');

-- CreateEnum
CREATE TYPE "AccountStatus" AS ENUM ('ACTIVE', 'PENDING_VERIFICATION', 'SUSPENDED', 'DEACTIVATED');

-- CreateEnum
CREATE TYPE "WorkerLevel" AS ENUM ('ROOKIE', 'JUNIOR', 'SENIOR');

-- CreateEnum
CREATE TYPE "ApplicationStatus" AS ENUM ('SUBMITTED', 'UNDER_REVIEW', 'INFO_REQUESTED', 'APPROVED_FOR_ASSESSMENT', 'ASSESSMENT_SCHEDULED', 'ASSESSMENT_COMPLETED', 'APPROVED', 'REJECTED', 'RETEST_REQUIRED');

-- CreateEnum
CREATE TYPE "AppointmentStatus" AS ENUM ('PENDING_SCHEDULING', 'SCHEDULED', 'RESCHEDULED', 'CONFIRMED', 'COMPLETED', 'CANCELLED', 'NO_SHOW');

-- CreateEnum
CREATE TYPE "AttendanceStatus" AS ENUM ('PENDING', 'PRESENT', 'ABSENT', 'NO_SHOW');

-- CreateEnum
CREATE TYPE "AssessmentOutcome" AS ENUM ('PASS', 'FAIL', 'NEEDS_IMPROVEMENT', 'RETEST_REQUIRED');

-- CreateEnum
CREATE TYPE "ApprovalDecision" AS ENUM ('APPROVED', 'REJECTED', 'RETEST_REQUIRED', 'TRAINING_REQUIRED');

-- CreateEnum
CREATE TYPE "SkillApprovalStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'REVOKED');

-- CreateEnum
CREATE TYPE "TrainingStatus" AS ENUM ('ASSIGNED', 'IN_PROGRESS', 'COMPLETED');

-- CreateEnum
CREATE TYPE "NotificationChannel" AS ENUM ('IN_APP', 'PUSH', 'EMAIL');

-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "role" "UserRole" NOT NULL DEFAULT 'CUSTOMER',
    "accountStatus" "AccountStatus" NOT NULL DEFAULT 'ACTIVE',
    "city" TEXT,
    "address" TEXT,
    "avatarUrl" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_sessions" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "jti" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "userAgent" TEXT,
    "ipAddress" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "worker_profiles" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "workerCode" TEXT NOT NULL,
    "bio" TEXT,
    "city" TEXT NOT NULL,
    "address" TEXT,
    "experienceBand" TEXT NOT NULL DEFAULT 'fresher',
    "yearsOfExperience" INTEGER NOT NULL DEFAULT 0,
    "profileCompleted" BOOLEAN NOT NULL DEFAULT false,
    "isApprovedWorker" BOOLEAN NOT NULL DEFAULT false,
    "dutyStatus" TEXT NOT NULL DEFAULT 'offline',
    "qrToken" TEXT NOT NULL,
    "qrActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "worker_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "service_categories" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "service_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "service_skills" (
    "id" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "requiresPracticalTest" BOOLEAN NOT NULL DEFAULT true,
    "assessmentRubricSchema" JSONB,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "service_skills_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assessment_centres" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "assessment_centres_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "worker_skill_applications" (
    "id" TEXT NOT NULL,
    "applicationCode" TEXT NOT NULL,
    "workerProfileId" TEXT NOT NULL,
    "skillId" TEXT NOT NULL,
    "experienceYears" INTEGER NOT NULL DEFAULT 0,
    "experienceNotes" TEXT,
    "status" "ApplicationStatus" NOT NULL DEFAULT 'SUBMITTED',
    "adminInstructions" TEXT,
    "infoRequestMessage" TEXT,
    "workerInfoResponse" TEXT,
    "rejectionReason" TEXT,
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "worker_skill_applications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assessment_appointments" (
    "id" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "workerProfileId" TEXT NOT NULL,
    "skillId" TEXT NOT NULL,
    "centreId" TEXT NOT NULL,
    "assessorId" TEXT NOT NULL,
    "scheduledDate" TIMESTAMP(3) NOT NULL,
    "startTime" TIMESTAMP(3) NOT NULL,
    "endTime" TIMESTAMP(3) NOT NULL,
    "status" "AppointmentStatus" NOT NULL DEFAULT 'SCHEDULED',
    "instructions" TEXT,
    "rescheduleCount" INTEGER NOT NULL DEFAULT 0,
    "rescheduleHistory" JSONB,
    "cancellationReason" TEXT,
    "attendanceStatus" "AttendanceStatus" NOT NULL DEFAULT 'PENDING',
    "attendanceMarkedAt" TIMESTAMP(3),
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "assessment_appointments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assessment_results" (
    "id" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "appointmentId" TEXT,
    "workerProfileId" TEXT NOT NULL,
    "skillId" TEXT NOT NULL,
    "assessorId" TEXT NOT NULL,
    "assessedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "attendance" "AttendanceStatus" NOT NULL DEFAULT 'PRESENT',
    "practicalObservations" TEXT NOT NULL,
    "safetyScore" INTEGER NOT NULL,
    "qualityScore" INTEGER NOT NULL,
    "technicalScore" INTEGER NOT NULL,
    "skillCriteriaScores" JSONB,
    "outcome" "AssessmentOutcome" NOT NULL,
    "assignedLevel" "WorkerLevel",
    "approvalDecision" "ApprovalDecision" NOT NULL,
    "trainingRequired" BOOLEAN NOT NULL DEFAULT false,
    "trainingNotes" TEXT,
    "retestRequired" BOOLEAN NOT NULL DEFAULT false,
    "adminNotes" TEXT,
    "attemptNumber" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "assessment_results_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "worker_approved_skills" (
    "id" TEXT NOT NULL,
    "workerProfileId" TEXT NOT NULL,
    "skillId" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "currentLevel" "WorkerLevel" NOT NULL,
    "approvalStatus" "SkillApprovalStatus" NOT NULL DEFAULT 'ACTIVE',
    "supervisedJobsRequired" INTEGER NOT NULL DEFAULT 0,
    "supervisedJobsCompleted" INTEGER NOT NULL DEFAULT 0,
    "trainingCompleted" BOOLEAN NOT NULL DEFAULT false,
    "mentorNotes" TEXT,
    "approvedById" TEXT NOT NULL,
    "approvedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "worker_approved_skills_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "worker_training_progress" (
    "id" TEXT NOT NULL,
    "workerProfileId" TEXT NOT NULL,
    "skillId" TEXT,
    "moduleCode" TEXT NOT NULL,
    "moduleTitle" TEXT NOT NULL,
    "categorySlug" TEXT,
    "status" "TrainingStatus" NOT NULL DEFAULT 'ASSIGNED',
    "assignedById" TEXT,
    "completedAt" TIMESTAMP(3),
    "certificateCode" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "worker_training_progress_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "worker_level_history" (
    "id" TEXT NOT NULL,
    "workerProfileId" TEXT NOT NULL,
    "skillId" TEXT NOT NULL,
    "previousLevel" "WorkerLevel",
    "newLevel" "WorkerLevel" NOT NULL,
    "reason" TEXT NOT NULL,
    "changedById" TEXT NOT NULL,
    "assessmentResultId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "worker_level_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "metadata" JSONB,
    "channel" "NotificationChannel" NOT NULL DEFAULT 'IN_APP',
    "isRead" BOOLEAN NOT NULL DEFAULT false,
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "admin_audit_logs" (
    "id" TEXT NOT NULL,
    "adminId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "targetType" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "previousState" JSONB,
    "newState" JSONB,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "users_phone_key" ON "users"("phone");

-- CreateIndex
CREATE INDEX "users_role_accountStatus_idx" ON "users"("role", "accountStatus");

-- CreateIndex
CREATE UNIQUE INDEX "user_sessions_jti_key" ON "user_sessions"("jti");

-- CreateIndex
CREATE INDEX "user_sessions_userId_revokedAt_idx" ON "user_sessions"("userId", "revokedAt");

-- CreateIndex
CREATE UNIQUE INDEX "worker_profiles_userId_key" ON "worker_profiles"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "worker_profiles_workerCode_key" ON "worker_profiles"("workerCode");

-- CreateIndex
CREATE UNIQUE INDEX "worker_profiles_qrToken_key" ON "worker_profiles"("qrToken");

-- CreateIndex
CREATE INDEX "worker_profiles_city_isApprovedWorker_idx" ON "worker_profiles"("city", "isApprovedWorker");

-- CreateIndex
CREATE UNIQUE INDEX "service_categories_slug_key" ON "service_categories"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "service_categories_name_key" ON "service_categories"("name");

-- CreateIndex
CREATE UNIQUE INDEX "service_skills_slug_key" ON "service_skills"("slug");

-- CreateIndex
CREATE INDEX "service_skills_categoryId_isActive_idx" ON "service_skills"("categoryId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "service_skills_categoryId_name_key" ON "service_skills"("categoryId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "assessment_centres_name_city_key" ON "assessment_centres"("name", "city");

-- CreateIndex
CREATE UNIQUE INDEX "worker_skill_applications_applicationCode_key" ON "worker_skill_applications"("applicationCode");

-- CreateIndex
CREATE INDEX "worker_skill_applications_status_submittedAt_idx" ON "worker_skill_applications"("status", "submittedAt");

-- CreateIndex
CREATE INDEX "worker_skill_applications_workerProfileId_status_idx" ON "worker_skill_applications"("workerProfileId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "worker_skill_applications_workerProfileId_skillId_key" ON "worker_skill_applications"("workerProfileId", "skillId");

-- CreateIndex
CREATE INDEX "assessment_appointments_assessorId_startTime_endTime_idx" ON "assessment_appointments"("assessorId", "startTime", "endTime");

-- CreateIndex
CREATE INDEX "assessment_appointments_centreId_startTime_endTime_idx" ON "assessment_appointments"("centreId", "startTime", "endTime");

-- CreateIndex
CREATE INDEX "assessment_appointments_workerProfileId_status_idx" ON "assessment_appointments"("workerProfileId", "status");

-- CreateIndex
CREATE INDEX "assessment_appointments_applicationId_idx" ON "assessment_appointments"("applicationId");

-- CreateIndex
CREATE UNIQUE INDEX "assessment_results_appointmentId_key" ON "assessment_results"("appointmentId");

-- CreateIndex
CREATE INDEX "assessment_results_applicationId_attemptNumber_idx" ON "assessment_results"("applicationId", "attemptNumber");

-- CreateIndex
CREATE INDEX "assessment_results_workerProfileId_skillId_idx" ON "assessment_results"("workerProfileId", "skillId");

-- CreateIndex
CREATE UNIQUE INDEX "worker_approved_skills_applicationId_key" ON "worker_approved_skills"("applicationId");

-- CreateIndex
CREATE INDEX "worker_approved_skills_workerProfileId_approvalStatus_idx" ON "worker_approved_skills"("workerProfileId", "approvalStatus");

-- CreateIndex
CREATE UNIQUE INDEX "worker_approved_skills_workerProfileId_skillId_key" ON "worker_approved_skills"("workerProfileId", "skillId");

-- CreateIndex
CREATE UNIQUE INDEX "worker_training_progress_certificateCode_key" ON "worker_training_progress"("certificateCode");

-- CreateIndex
CREATE INDEX "worker_training_progress_workerProfileId_status_idx" ON "worker_training_progress"("workerProfileId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "worker_training_progress_workerProfileId_moduleCode_key" ON "worker_training_progress"("workerProfileId", "moduleCode");

-- CreateIndex
CREATE INDEX "worker_level_history_workerProfileId_skillId_createdAt_idx" ON "worker_level_history"("workerProfileId", "skillId", "createdAt");

-- CreateIndex
CREATE INDEX "notifications_userId_isRead_createdAt_idx" ON "notifications"("userId", "isRead", "createdAt");

-- CreateIndex
CREATE INDEX "admin_audit_logs_targetType_targetId_createdAt_idx" ON "admin_audit_logs"("targetType", "targetId", "createdAt");

-- CreateIndex
CREATE INDEX "admin_audit_logs_adminId_createdAt_idx" ON "admin_audit_logs"("adminId", "createdAt");

-- AddForeignKey
ALTER TABLE "user_sessions" ADD CONSTRAINT "user_sessions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "worker_profiles" ADD CONSTRAINT "worker_profiles_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_skills" ADD CONSTRAINT "service_skills_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "service_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "worker_skill_applications" ADD CONSTRAINT "worker_skill_applications_workerProfileId_fkey" FOREIGN KEY ("workerProfileId") REFERENCES "worker_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "worker_skill_applications" ADD CONSTRAINT "worker_skill_applications_skillId_fkey" FOREIGN KEY ("skillId") REFERENCES "service_skills"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "worker_skill_applications" ADD CONSTRAINT "worker_skill_applications_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessment_appointments" ADD CONSTRAINT "assessment_appointments_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "worker_skill_applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessment_appointments" ADD CONSTRAINT "assessment_appointments_workerProfileId_fkey" FOREIGN KEY ("workerProfileId") REFERENCES "worker_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessment_appointments" ADD CONSTRAINT "assessment_appointments_skillId_fkey" FOREIGN KEY ("skillId") REFERENCES "service_skills"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessment_appointments" ADD CONSTRAINT "assessment_appointments_centreId_fkey" FOREIGN KEY ("centreId") REFERENCES "assessment_centres"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessment_appointments" ADD CONSTRAINT "assessment_appointments_assessorId_fkey" FOREIGN KEY ("assessorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessment_appointments" ADD CONSTRAINT "assessment_appointments_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessment_results" ADD CONSTRAINT "assessment_results_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "worker_skill_applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessment_results" ADD CONSTRAINT "assessment_results_appointmentId_fkey" FOREIGN KEY ("appointmentId") REFERENCES "assessment_appointments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessment_results" ADD CONSTRAINT "assessment_results_workerProfileId_fkey" FOREIGN KEY ("workerProfileId") REFERENCES "worker_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessment_results" ADD CONSTRAINT "assessment_results_skillId_fkey" FOREIGN KEY ("skillId") REFERENCES "service_skills"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessment_results" ADD CONSTRAINT "assessment_results_assessorId_fkey" FOREIGN KEY ("assessorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "worker_approved_skills" ADD CONSTRAINT "worker_approved_skills_workerProfileId_fkey" FOREIGN KEY ("workerProfileId") REFERENCES "worker_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "worker_approved_skills" ADD CONSTRAINT "worker_approved_skills_skillId_fkey" FOREIGN KEY ("skillId") REFERENCES "service_skills"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "worker_approved_skills" ADD CONSTRAINT "worker_approved_skills_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "worker_skill_applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "worker_approved_skills" ADD CONSTRAINT "worker_approved_skills_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "worker_training_progress" ADD CONSTRAINT "worker_training_progress_workerProfileId_fkey" FOREIGN KEY ("workerProfileId") REFERENCES "worker_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "worker_training_progress" ADD CONSTRAINT "worker_training_progress_skillId_fkey" FOREIGN KEY ("skillId") REFERENCES "service_skills"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "worker_training_progress" ADD CONSTRAINT "worker_training_progress_assignedById_fkey" FOREIGN KEY ("assignedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "worker_level_history" ADD CONSTRAINT "worker_level_history_workerProfileId_fkey" FOREIGN KEY ("workerProfileId") REFERENCES "worker_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "worker_level_history" ADD CONSTRAINT "worker_level_history_skillId_fkey" FOREIGN KEY ("skillId") REFERENCES "service_skills"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "worker_level_history" ADD CONSTRAINT "worker_level_history_changedById_fkey" FOREIGN KEY ("changedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "worker_level_history" ADD CONSTRAINT "worker_level_history_assessmentResultId_fkey" FOREIGN KEY ("assessmentResultId") REFERENCES "assessment_results"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admin_audit_logs" ADD CONSTRAINT "admin_audit_logs_adminId_fkey" FOREIGN KEY ("adminId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

import { GoogleGenAI } from '@google/genai';
import {
  AccountStatus,
  ApplicationStatus,
  AppointmentStatus,
  Prisma,
  UserRole,
} from '@prisma/client';
import { env } from '../config/env.js';
import { prisma } from '../lib/prisma.js';
import { createNotification } from './notificationService.js';
import { recordAdminAudit } from './auditService.js';
import { emitToRoom } from './realtime.js';

export interface WorkerAiScreeningResult {
  aiFitScore: number;
  verdict: 'APPROVED_FOR_ASSESSMENT' | 'INFO_REQUESTED';
  summary: string;
  recommendedDurationMin: 45 | 60;
}

const EXPERIENCE_MIN_YEARS: Record<string, number> = {
  fresher: 0,
  '1_2_years': 1,
  '3_5_years': 3,
  '5_plus': 5,
};

const SPAM_PATTERN = /(asdf|qwerty|test123|aaaa|zzzz|http:\/\/|https:\/\/|casino|crypto|telegram|whatsapp me)/i;

function computeDeterministicScreening(app: {
  experienceYears: number;
  experienceNotes: string | null;
  skill: { name: string; category: { name: string } };
  workerProfile: {
    city: string;
    bio: string | null;
    experienceBand: string;
    user: { fullName: string; phone: string | null };
  };
}): WorkerAiScreeningResult {
  const notes = (app.experienceNotes || '').trim();
  const bio = (app.workerProfile.bio || '').trim();
  const combinedText = `${notes} ${bio}`.trim();

  if (combinedText && SPAM_PATTERN.test(combinedText)) {
    return {
      aiFitScore: 38,
      verdict: 'INFO_REQUESTED',
      summary: 'Profile notes contain suspicious/test phrases; clarify hands-on experience.',
      recommendedDurationMin: 60,
    };
  }

  let score = 58;
  if (app.experienceYears >= 5) score += 24;
  else if (app.experienceYears >= 3) score += 18;
  else if (app.experienceYears >= 1) score += 12;
  else score += 4;

  if (notes.length >= 15) score += 8;
  if (bio.length >= 15) score += 5;
  if (app.workerProfile.city.trim().length >= 2 && app.workerProfile.user.phone) score += 5;

  score = Math.min(98, Math.max(25, score));

  if (app.experienceYears === 0 && combinedText.length < 8) {
    return {
      aiFitScore: Math.min(score, 62),
      verdict: 'APPROVED_FOR_ASSESSMENT',
      summary: `Fresher applicant for ${app.skill.name}; scheduled for standard baseline practical check.`,
      recommendedDurationMin: 60,
    };
  }

  return {
    aiFitScore: score,
    verdict: 'APPROVED_FOR_ASSESSMENT',
    summary: `Verified ${app.experienceYears}y ${app.skill.category.name} applicant (${app.skill.name}); ready for practical interview.`,
    recommendedDurationMin: app.experienceYears >= 3 ? 45 : 60,
  };
}

let aiClient: GoogleGenAI | null = null;
function getAiClient(): GoogleGenAI | null {
  if (!env.geminiApiKey) return null;
  if (!aiClient) aiClient = new GoogleGenAI({ apiKey: env.geminiApiKey });
  return aiClient;
}

export async function screenWorkerApplicationWithAi(app: {
  experienceYears: number;
  experienceNotes: string | null;
  skill: { name: string; category: { name: string } };
  workerProfile: {
    city: string;
    bio: string | null;
    experienceBand: string;
    user: { fullName: string; phone: string | null };
  };
}): Promise<WorkerAiScreeningResult> {
  const baseline = computeDeterministicScreening(app);
  const client = getAiClient();
  const hasRichNotes =
    (app.experienceNotes || '').trim().length >= 12 || (app.workerProfile.bio || '').trim().length >= 12;
  if (!client || !hasRichNotes) {
    return baseline;
  }

  try {
    const prompt = [
      `You are an AI Operations Screener for ServeCircle (Indian home & local services marketplace).`,
      `Evaluate this worker skill application and respond with ONLY valid JSON:`,
      `{"aiFitScore": number (0-100), "verdict": "APPROVED_FOR_ASSESSMENT" | "INFO_REQUESTED", "summary": "1 concise sentence <= 140 chars", "recommendedDurationMin": 45 | 60}`,
      `Applicant: ${app.workerProfile.user.fullName}, City: ${app.workerProfile.city}`,
      `Category: ${app.skill.category.name}, Skill: ${app.skill.name}`,
      `Experience: ${app.experienceYears} years (band: ${app.workerProfile.experienceBand})`,
      `Bio: ${(app.workerProfile.bio || 'N/A').slice(0, 300)}`,
      `Experience Notes: ${(app.experienceNotes || 'N/A').slice(0, 300)}`,
      `Rules: Only return INFO_REQUESTED if notes are gibberish/spam or blatantly unrelated to the skill. Otherwise return APPROVED_FOR_ASSESSMENT.`,
    ].join('\n');

    const response = await Promise.race([
      client.models.generateContent({
        model: env.geminiModel,
        contents: prompt,
        config: { responseMimeType: 'application/json', temperature: 0.1 },
      }),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('AI_SCREEN_TIMEOUT')), 3000)),
    ]);

    const rawText = (response as { text?: string })?.text || '';
    const parsed = JSON.parse(rawText) as Partial<WorkerAiScreeningResult>;
    const score = Number(parsed.aiFitScore);
    if (!Number.isFinite(score) || score < 0 || score > 100) return baseline;

    return {
      aiFitScore: Math.round(score),
      verdict: parsed.verdict === 'INFO_REQUESTED' ? 'INFO_REQUESTED' : 'APPROVED_FOR_ASSESSMENT',
      summary: String(parsed.summary || baseline.summary).slice(0, 180),
      recommendedDurationMin: parsed.recommendedDurationMin === 60 ? 60 : 45,
    };
  } catch {
    return baseline;
  }
}

export async function screenPendingWorkerApplications(params: {
  cityFilter?: string | null;
  categorySlug?: string;
  experienceBand?: string;
  applicationIds?: string[];
  actorId?: string;
}) {
  const minBandYears = params.experienceBand ? EXPERIENCE_MIN_YEARS[params.experienceBand] : undefined;
  const where: Prisma.WorkerSkillApplicationWhereInput = {
    status: { in: [ApplicationStatus.SUBMITTED, ApplicationStatus.UNDER_REVIEW] },
    ...(params.applicationIds && params.applicationIds.length > 0
      ? { id: { in: params.applicationIds } }
      : {}),
    ...(params.cityFilter
      ? {
          workerProfile: {
            OR: [
              { city: { equals: params.cityFilter, mode: 'insensitive' } },
              { user: { city: { equals: params.cityFilter, mode: 'insensitive' } } },
            ],
          },
        }
      : {}),
    ...(params.categorySlug ? { skill: { category: { slug: params.categorySlug } } } : {}),
    ...(params.experienceBand
      ? {
          workerProfile: {
            experienceBand: params.experienceBand,
            ...(minBandYears !== undefined ? {} : {}),
          },
        }
      : {}),
  };

  const pending = await prisma.workerSkillApplication.findMany({
    where,
    include: {
      skill: { include: { category: true } },
      workerProfile: {
        include: { user: { select: { id: true, fullName: true, phone: true, city: true } } },
      },
    },
    orderBy: [{ experienceYears: 'desc' }, { submittedAt: 'asc' }],
    take: 50,
  });

  if (pending.length === 0) {
    return { screenedCount: 0, approvedForAssessment: 0, infoRequested: 0, results: [] };
  }

  const screened = await Promise.all(
    pending.map(async (app) => ({
      app,
      result: await screenWorkerApplicationWithAi(app),
    }))
  );

  let approvedForAssessment = 0;
  let infoRequested = 0;
  const results: Array<{
    applicationId: string;
    applicationCode: string;
    workerName: string;
    skillName: string;
    aiFitScore: number;
    verdict: string;
    summary: string;
  }> = [];

  await prisma.$transaction(async (tx) => {
    for (const { app, result } of screened) {
      const nextStatus =
        result.verdict === 'INFO_REQUESTED'
          ? ApplicationStatus.INFO_REQUESTED
          : ApplicationStatus.APPROVED_FOR_ASSESSMENT;
      if (nextStatus === ApplicationStatus.APPROVED_FOR_ASSESSMENT) approvedForAssessment++;
      else infoRequested++;

      const tag = `[AI Fit ${result.aiFitScore}/100 · ${nextStatus}] ${result.summary}`;
      await tx.workerSkillApplication.update({
        where: { id: app.id },
        data: {
          status: nextStatus,
          adminInstructions: tag,
          ...(nextStatus === ApplicationStatus.INFO_REQUESTED ? { infoRequestMessage: result.summary } : {}),
          reviewedById: params.actorId ?? null,
          reviewedAt: new Date(),
        },
      });

      await createNotification(
        {
          userId: app.workerProfile.userId,
          type: `APPLICATION_${nextStatus}`,
          title:
            nextStatus === ApplicationStatus.APPROVED_FOR_ASSESSMENT
              ? 'AI Pre-Screening Passed — Ready for Interview'
              : 'Additional Skill Details Needed',
          message:
            nextStatus === ApplicationStatus.APPROVED_FOR_ASSESSMENT
              ? `Your ${app.skill.name} application (${app.applicationCode}) cleared AI screening (${result.aiFitScore}/100) and is queued for daily interview scheduling.`
              : `Please update details for ${app.skill.name}: ${result.summary}`,
          metadata: { applicationId: app.id, aiFitScore: result.aiFitScore },
        },
        tx
      );

      results.push({
        applicationId: app.id,
        applicationCode: app.applicationCode,
        workerName: app.workerProfile.user.fullName,
        skillName: app.skill.name,
        aiFitScore: result.aiFitScore,
        verdict: nextStatus,
        summary: result.summary,
      });
    }
  });

  return {
    screenedCount: screened.length,
    approvedForAssessment,
    infoRequested,
    results,
  };
}

const DAILY_SLOT_HOURS = ['10:00', '11:00', '12:00', '14:00', '15:00', '16:00', '17:00'];

export async function autoScheduleDailyInterviews(params: {
  managerUserId: string;
  cityFilter?: string | null;
  categorySlug?: string;
  experienceBand?: string;
  startDate?: string;
  autoScreenFirst?: boolean;
}) {
  let screeningSummary = { screenedCount: 0, approvedForAssessment: 0, infoRequested: 0 };
  if (params.autoScreenFirst !== false) {
    const res = await screenPendingWorkerApplications({
      cityFilter: params.cityFilter,
      categorySlug: params.categorySlug,
      experienceBand: params.experienceBand,
      actorId: params.managerUserId,
    });
    screeningSummary = {
      screenedCount: res.screenedCount,
      approvedForAssessment: res.approvedForAssessment,
      infoRequested: res.infoRequested,
    };
  }

  const whereApps: Prisma.WorkerSkillApplicationWhereInput = {
    status: { in: [ApplicationStatus.APPROVED_FOR_ASSESSMENT, ApplicationStatus.RETEST_REQUIRED] },
    ...(params.cityFilter
      ? {
          workerProfile: {
            OR: [
              { city: { equals: params.cityFilter, mode: 'insensitive' } },
              { user: { city: { equals: params.cityFilter, mode: 'insensitive' } } },
            ],
          },
        }
      : {}),
    ...(params.categorySlug ? { skill: { category: { slug: params.categorySlug } } } : {}),
    ...(params.experienceBand ? { workerProfile: { experienceBand: params.experienceBand } } : {}),
  };

  const baseDate = params.startDate
    ? new Date(`${params.startDate.slice(0, 10)}T00:00:00`)
    : new Date(Date.now() + 24 * 60 * 60 * 1000);
  const startWindow = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate(), 0, 0, 0);
  const endWindow = new Date(startWindow.getTime() + 7 * 24 * 60 * 60 * 1000);

  const [candidates, centres, assessors, existingAppts] = await Promise.all([
    prisma.workerSkillApplication.findMany({
      where: whereApps,
      include: {
        skill: { include: { category: true } },
        workerProfile: {
          include: { user: { select: { id: true, fullName: true, city: true } } },
        },
      },
      orderBy: [{ experienceYears: 'desc' }, { submittedAt: 'asc' }],
      take: 40,
    }),
    prisma.assessmentCentre.findMany({
      where: { isActive: true },
      orderBy: { name: 'asc' },
    }),
    prisma.user.findMany({
      where: {
        role: { in: [UserRole.MANAGER, UserRole.ADMIN] },
        accountStatus: AccountStatus.ACTIVE,
      },
      select: { id: true, fullName: true, city: true, role: true },
      orderBy: { role: 'desc' }, // Prefer MANAGER assessors first
    }),
    prisma.assessmentAppointment.findMany({
      where: {
        status: { in: [AppointmentStatus.SCHEDULED, AppointmentStatus.RESCHEDULED, AppointmentStatus.CONFIRMED] },
        startTime: { gte: startWindow, lte: endWindow },
      },
      select: { centreId: true, assessorId: true, workerProfileId: true, startTime: true },
    }),
  ]);

  if (candidates.length === 0) {
    return {
      ...screeningSummary,
      scheduledCount: 0,
      skippedCount: 0,
      scheduled: [],
      message: screeningSummary.screenedCount > 0
        ? `Screened ${screeningSummary.screenedCount} applications; no applications currently await scheduling.`
        : 'No applications awaiting scheduling match these filters.',
    };
  }
  if (centres.length === 0 || assessors.length === 0) {
    return {
      ...screeningSummary,
      scheduledCount: 0,
      skippedCount: candidates.length,
      scheduled: [],
      message: 'No active Assessment Centres or Assessors configured.',
    };
  }

  const busyCentres = new Set(existingAppts.map((a) => `${a.centreId}|${a.startTime.toISOString()}`));
  const busyAssessors = new Set(existingAppts.map((a) => `${a.assessorId}|${a.startTime.toISOString()}`));
  const busyWorkers = new Set(existingAppts.map((a) => `${a.workerProfileId}|${a.startTime.toISOString()}`));

  const plan: Array<{
    app: (typeof candidates)[number];
    centre: (typeof centres)[number];
    assessor: (typeof assessors)[number];
    startTime: Date;
    endTime: Date;
  }> = [];
  const skippedIds: string[] = [];

  for (const app of candidates) {
    const workerCity = (app.workerProfile.city || app.workerProfile.user.city || '').trim().toLowerCase();
    const preferredCentres = [
      ...centres.filter((c) => c.city.trim().toLowerCase() === workerCity),
      ...centres.filter((c) => c.city.trim().toLowerCase() !== workerCity),
    ];
    const preferredAssessors = [
      ...assessors.filter((a) => (a.city || '').trim().toLowerCase() === workerCity),
      ...assessors.filter((a) => (a.city || '').trim().toLowerCase() !== workerCity),
    ];

    let assigned = false;
    for (let dayOffset = 0; dayOffset < 7 && !assigned; dayOffset++) {
      const dayBase = new Date(startWindow.getTime() + dayOffset * 24 * 60 * 60 * 1000);
      for (const hhmm of DAILY_SLOT_HOURS) {
        if (assigned) break;
        const [hh, mm] = hhmm.split(':').map(Number);
        const slotStart = new Date(dayBase.getFullYear(), dayBase.getMonth(), dayBase.getDate(), hh, mm, 0);
        if (slotStart.getTime() <= Date.now() + 15 * 60 * 1000) continue;
        const slotEnd = new Date(slotStart.getTime() + 45 * 60 * 1000);
        const slotKey = slotStart.toISOString();

        if (busyWorkers.has(`${app.workerProfileId}|${slotKey}`)) continue;

        const freeCentre = preferredCentres.find((c) => !busyCentres.has(`${c.id}|${slotKey}`));
        const freeAssessor = preferredAssessors.find((a) => !busyAssessors.has(`${a.id}|${slotKey}`));
        if (!freeCentre || !freeAssessor) continue;

        busyCentres.add(`${freeCentre.id}|${slotKey}`);
        busyAssessors.add(`${freeAssessor.id}|${slotKey}`);
        busyWorkers.add(`${app.workerProfileId}|${slotKey}`);

        plan.push({
          app,
          centre: freeCentre,
          assessor: freeAssessor,
          startTime: slotStart,
          endTime: slotEnd,
        });
        assigned = true;
      }
    }
    if (!assigned) skippedIds.push(app.id);
  }

  if (plan.length === 0) {
    return {
      ...screeningSummary,
      scheduledCount: 0,
      skippedCount: skippedIds.length,
      scheduled: [],
      message: 'All daily interview slots across the next 7 days are currently occupied.',
    };
  }

  const createdRecords = await prisma.$transaction(async (tx) => {
    const out: Array<{
      appointmentId: string;
      applicationCode: string;
      workerName: string;
      skillName: string;
      experienceYears: number;
      centreName: string;
      assessorName: string;
      startTime: string;
    }> = [];

    for (const item of plan) {
      const appt = await tx.assessmentAppointment.create({
        data: {
          applicationId: item.app.id,
          workerProfileId: item.app.workerProfileId,
          skillId: item.app.skillId,
          centreId: item.centre.id,
          assessorId: item.assessor.id,
          scheduledDate: new Date(item.startTime.toISOString().slice(0, 10)),
          startTime: item.startTime,
          endTime: item.endTime,
          status: AppointmentStatus.SCHEDULED,
          instructions: 'Auto-scheduled by ServeCircle Daily AI Scheduler. Bring valid ID proof and tools.',
          createdById: params.managerUserId,
        },
      });

      await tx.workerSkillApplication.update({
        where: { id: item.app.id },
        data: { status: ApplicationStatus.ASSESSMENT_SCHEDULED },
      });

      await createNotification(
        {
          userId: item.app.workerProfile.userId,
          type: 'ASSESSMENT_SCHEDULED',
          title: 'Interview Slot Auto-Scheduled',
          message: `Your practical interview for ${item.app.skill.name} is scheduled at ${item.centre.name} on ${item.startTime.toLocaleString('en-IN')} with ${item.assessor.fullName}.`,
          metadata: { appointmentId: appt.id, applicationId: item.app.id },
        },
        tx
      );

      out.push({
        appointmentId: appt.id,
        applicationCode: item.app.applicationCode,
        workerName: item.app.workerProfile.user.fullName,
        skillName: item.app.skill.name,
        experienceYears: item.app.experienceYears,
        centreName: item.centre.name,
        assessorName: item.assessor.fullName,
        startTime: item.startTime.toISOString(),
      });
    }

    await recordAdminAudit(
      {
        adminId: params.managerUserId,
        action: 'AUTO_SCHEDULE_DAILY_INTERVIEWS',
        targetType: 'AssessmentAppointment',
        targetId: out[0].appointmentId,
        newState: { scheduledCount: out.length, cityFilter: params.cityFilter || 'ALL' },
      },
      tx
    );

    return out;
  });

  for (const item of plan) {
    emitToRoom(`user:${item.app.workerProfile.userId}`, 'notification:new', {
      title: 'Interview Auto-Scheduled',
      message: `${item.app.skill.name} practical test on ${item.startTime.toLocaleString('en-IN')} at ${item.centre.name}`,
      priority: 'HIGH',
    });
  }

  return {
    ...screeningSummary,
    scheduledCount: createdRecords.length,
    skippedCount: skippedIds.length,
    scheduled: createdRecords,
    message: `Auto-scheduled ${createdRecords.length} practical interview(s) cleanly across daily conflict-free slots.`,
  };
}

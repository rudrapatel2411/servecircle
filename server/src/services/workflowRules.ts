import { ApplicationStatus, AppointmentStatus } from '@prisma/client';
import { AppError } from '../lib/errors.js';

const ALLOWED_APPLICATION_TRANSITIONS: Record<ApplicationStatus, ApplicationStatus[]> = {
  SUBMITTED: [
    ApplicationStatus.UNDER_REVIEW,
    ApplicationStatus.INFO_REQUESTED,
    ApplicationStatus.APPROVED_FOR_ASSESSMENT,
    ApplicationStatus.REJECTED,
  ],
  UNDER_REVIEW: [
    ApplicationStatus.INFO_REQUESTED,
    ApplicationStatus.APPROVED_FOR_ASSESSMENT,
    ApplicationStatus.REJECTED,
  ],
  INFO_REQUESTED: [
    ApplicationStatus.UNDER_REVIEW,
    ApplicationStatus.APPROVED_FOR_ASSESSMENT,
    ApplicationStatus.REJECTED,
  ],
  APPROVED_FOR_ASSESSMENT: [
    ApplicationStatus.ASSESSMENT_SCHEDULED,
    ApplicationStatus.REJECTED,
  ],
  ASSESSMENT_SCHEDULED: [
    ApplicationStatus.ASSESSMENT_COMPLETED,
    ApplicationStatus.APPROVED_FOR_ASSESSMENT, // if appointment cancelled
    ApplicationStatus.RETEST_REQUIRED, // if no-show or retest
    ApplicationStatus.REJECTED,
  ],
  ASSESSMENT_COMPLETED: [
    ApplicationStatus.APPROVED,
    ApplicationStatus.REJECTED,
    ApplicationStatus.RETEST_REQUIRED,
  ],
  RETEST_REQUIRED: [
    ApplicationStatus.ASSESSMENT_SCHEDULED,
    ApplicationStatus.APPROVED_FOR_ASSESSMENT,
    ApplicationStatus.REJECTED,
  ],
  APPROVED: [],
  REJECTED: [],
};

const ALLOWED_APPOINTMENT_TRANSITIONS: Record<AppointmentStatus, AppointmentStatus[]> = {
  PENDING_SCHEDULING: [AppointmentStatus.SCHEDULED, AppointmentStatus.CANCELLED],
  SCHEDULED: [
    AppointmentStatus.RESCHEDULED,
    AppointmentStatus.CONFIRMED,
    AppointmentStatus.COMPLETED,
    AppointmentStatus.CANCELLED,
    AppointmentStatus.NO_SHOW,
  ],
  RESCHEDULED: [
    AppointmentStatus.RESCHEDULED,
    AppointmentStatus.CONFIRMED,
    AppointmentStatus.COMPLETED,
    AppointmentStatus.CANCELLED,
    AppointmentStatus.NO_SHOW,
  ],
  CONFIRMED: [
    AppointmentStatus.RESCHEDULED,
    AppointmentStatus.COMPLETED,
    AppointmentStatus.CANCELLED,
    AppointmentStatus.NO_SHOW,
  ],
  COMPLETED: [],
  CANCELLED: [],
  NO_SHOW: [],
};

export function assertValidApplicationTransition(from: ApplicationStatus, to: ApplicationStatus) {
  if (from === to) return;
  const allowed = ALLOWED_APPLICATION_TRANSITIONS[from] || [];
  if (!allowed.includes(to)) {
    throw new AppError(
      400,
      `Invalid application status transition from ${from} to ${to}`,
      'INVALID_STATUS_TRANSITION'
    );
  }
}

export function assertValidAppointmentTransition(from: AppointmentStatus, to: AppointmentStatus) {
  if (from === to) return;
  const allowed = ALLOWED_APPOINTMENT_TRANSITIONS[from] || [];
  if (!allowed.includes(to)) {
    throw new AppError(
      400,
      `Invalid appointment status transition from ${from} to ${to}`,
      'INVALID_APPOINTMENT_TRANSITION'
    );
  }
}

import { describe, expect, it } from 'vitest';
import { computeTrackedWorkerPosition, haversineKm } from '../../client/src/utils/trackingProgress.js';

describe('worker service GPS tracking', () => {
  const customer = { customerLat: 26.9124, customerLng: 75.7873 };
  const worker = { workerLat: 26.914, workerLng: 75.789 };

  it('keeps the reported GPS fix while the worker is en route', () => {
    const tracked = computeTrackedWorkerPosition({
      ...customer,
      ...worker,
      status: 'EN_ROUTE',
    });

    expect(tracked.workerPosition).toEqual({ latitude: worker.workerLat, longitude: worker.workerLng });
    expect(tracked.distanceKm).toBeCloseTo(
      haversineKm(worker.workerLat, worker.workerLng, customer.customerLat, customer.customerLng),
      8
    );
    expect(tracked.atDoorstep).toBe(false);
  });

  it('does not snap a worker marked arrived to the service address when GPS is still away', () => {
    const tracked = computeTrackedWorkerPosition({ ...customer, ...worker, status: 'ARRIVED' });

    expect(tracked.workerPosition).toEqual({ latitude: worker.workerLat, longitude: worker.workerLng });
    expect(tracked.distanceKm).toBeGreaterThan(0.12);
    expect(tracked.atDoorstep).toBe(false);
    expect(tracked.stageNote).toBe('GPS does not confirm doorstep yet');
  });

  it('does not claim doorstep confirmation when GPS uncertainty exceeds the remaining distance', () => {
    const tracked = computeTrackedWorkerPosition({
      status: 'ARRIVED',
      customerLat: 26.9124,
      customerLng: 75.7873,
      workerLat: 26.9128,
      workerLng: 75.7873,
      workerAccuracyM: 100,
    });

    expect(tracked.distanceKm).toBeLessThan(0.12);
    expect(tracked.atDoorstep).toBe(false);
  });

  it('does not invent a position or distance when worker GPS is missing', () => {
    const tracked = computeTrackedWorkerPosition({
      ...customer,
      status: 'ARRIVED',
      workerLat: null,
      workerLng: null,
    });

    expect(tracked).toMatchObject({
      workerPosition: null,
      distanceKm: null,
      etaMin: null,
      atDoorstep: false,
    });
  });
});

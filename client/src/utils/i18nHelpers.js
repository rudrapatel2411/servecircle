/**
 * Shared i18n helpers for statuses, booking modes, timeline stages, and live catalog services.
 * Works cleanly across EN / HI / GU without modifying backend database enums.
 */

export function normalizeStatusKey(rawStatus) {
  if (!rawStatus) return '';
  return String(rawStatus).trim().toUpperCase().replace(/[\s-]+/g, '_');
}

export function formatStatusFallback(rawStatus) {
  if (!rawStatus) return '';
  return String(rawStatus)
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function translateStatus(t, rawStatus, customFallback = null) {
  if (!rawStatus) return customFallback || '';
  const key = normalizeStatusKey(rawStatus);
  const fallback = customFallback || formatStatusFallback(rawStatus);
  if (typeof t !== 'function') return fallback;
  return t(`status.${key}`, fallback);
}

export function translateMode(t, rawMode) {
  if (!rawMode) return '';
  const key = String(rawMode).trim().toUpperCase();
  if (typeof t !== 'function') return key;
  if (key === 'FAST') return t('modes.FAST', 'FAST');
  if (key === 'ADVANCE') return t('modes.ADVANCE', 'ADVANCE');
  if (key === 'EMERGENCY') return t('modes.EMERGENCY', 'Emergency');
  return rawMode;
}

export function getLocalizedCatalogName(t, slug, fallbackName = '') {
  if (!slug || typeof t !== 'function') return fallbackName;
  return t(`services.${slug}.name`, fallbackName || slug);
}

export function getLocalizedCatalogDesc(t, slug, fallbackDesc = '') {
  if (!slug || typeof t !== 'function') return fallbackDesc;
  return t(`services.${slug}.description`, fallbackDesc);
}

export function translateTimelineStep(t, step) {
  if (!step) return '';
  const rawLabel = typeof step === 'string' ? step : step.label;
  const rawKey = typeof step === 'string' ? '' : step.key;
  if (typeof t !== 'function') return rawLabel;
  if (rawKey) {
    return t(`timeline.${String(rawKey).toUpperCase()}`, rawLabel || rawKey);
  }
  return rawLabel;
}

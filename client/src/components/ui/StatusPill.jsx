import React from 'react';
import { useTranslation } from 'react-i18next';
import { statusToClass } from './statusMap.js';
import { normalizeStatusKey, translateStatus } from '../../utils/i18nHelpers.js';

export function StatusPill({ status, label, tone, className = '', children, ...rest }) {
  const { t, i18n } = useTranslation();
  const raw = status || label || children;
  const toneClass = tone ? tone : statusToClass(raw);
  const cls = ['pl', 'pill', toneClass, className].filter(Boolean).join(' ');

  let display = label || children || status;
  if (typeof display === 'string' || !display) {
    const candidate = status || (typeof label === 'string' ? label : typeof children === 'string' ? children : '');
    const norm = normalizeStatusKey(candidate);
    if (norm && i18n.exists(`status.${norm}`)) {
      display = translateStatus(t, candidate, display);
    } else if (status && !label && !children) {
      display = translateStatus(t, status, status);
    }
  }

  return (
    <span className={cls} {...rest}>
      {display}
    </span>
  );
}

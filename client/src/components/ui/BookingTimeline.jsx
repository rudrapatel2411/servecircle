import React from 'react';
import { useTranslation } from 'react-i18next';
import { HiOutlineCheck } from 'react-icons/hi2';
import { translateTimelineStep } from '../../utils/i18nHelpers.js';

export function BookingTimeline({ steps = [], currentIndex = 0, className = '' }) {
  const { t } = useTranslation();
  return (
    <div className={`tm ${className}`.trim()}>
      {steps.map((step, idx) => {
        const label = translateTimelineStep(t, step);
        const isDone = idx < currentIndex;
        const isCur = idx === currentIndex;
        const cls = ['s1', isDone ? 'dn' : '', isCur ? 'cur' : ''].filter(Boolean).join(' ');
        return (
          <div key={step.key || (typeof step === 'string' ? step : step.label) || idx} className={cls}>
            <div className="dt">
              {isDone ? <HiOutlineCheck className="ti" /> : idx + 1}
            </div>
            <span>{label}</span>
          </div>
        );
      })}
    </div>
  );
}

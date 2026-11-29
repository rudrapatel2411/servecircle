import { useState, useEffect, useCallback } from 'react';
import { useWorkerAuth } from './useWorkerAuth';

export function useSpecializedJobs({
  category,
  categoryAliases = [],
  defaultJobs = [],
  normalizeIncomingBooking = (b) => b,
}) {
  const { token } = useWorkerAuth();
  const [jobs, setJobs] = useState(defaultJobs);
  const [selectedJobId, setSelectedJobId] = useState(() => defaultJobs[0]?.id || null);
  const [toastMsg, setToastMsg] = useState('');

  const showToast = useCallback((msg) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(''), 3500);
  }, []);

  const syncJobs = useCallback(async () => {
    setJobs(defaultJobs);
  }, [defaultJobs]);

  useEffect(() => {
    syncJobs();
  }, [syncJobs]);

  const updateRecentStorage = () => {};

  const handleJobAction = async (jobId, newStatus) => {
    const cleanId = String(jobId || '').trim();
    setJobs((prev) =>
      prev.map((j) => (j.id === cleanId || j._id === cleanId ? { ...j, status: newStatus } : j))
    );
    showToast(newStatus === 'accepted' ? 'Job selected (UI preview).' : 'Job dismissed (UI preview).');
  };

  const advanceStage = async (jobId) => {
    setJobs((prev) =>
      prev.map((j) => {
        if (j.id !== jobId) return j;
        const curStage = j.currentStage || 1;
        const nextStage = Math.min(3, curStage + 1);
        const nextStatus = nextStage === 3 ? 'completed' : 'in-progress';
        return { ...j, currentStage: nextStage, status: nextStatus };
      })
    );
  };

  const toggleChecklist = (jobId, section, keyOrIdx) => {
    setJobs((prev) =>
      prev.map((j) => {
        if (j.id !== jobId) return j;
        if (Array.isArray(j[section])) {
          const list = [...j[section]];
          if (typeof list[keyOrIdx] === 'object') {
            const currentItem = list[keyOrIdx];
            const updatedItem = { ...currentItem };

            if (updatedItem.done !== undefined) {
              updatedItem.done = !updatedItem.done;
            }
            if (updatedItem.packed !== undefined) {
              updatedItem.packed = !updatedItem.packed;
            }
            if (updatedItem.washed !== undefined) {
              updatedItem.washed = !updatedItem.washed;
            }
            if (typeof updatedItem.status === 'string') {
              if (updatedItem.status === 'Pending') {
                updatedItem.status = 'Boarded';
              } else if (updatedItem.status === 'Boarded') {
                updatedItem.status = 'Dropped / Safe';
              } else if (updatedItem.status === 'In Progress') {
                updatedItem.status = 'Completed';
              } else if (updatedItem.status === 'Completed') {
                updatedItem.status = 'Pending';
              } else if (updatedItem.status.includes('Dropped')) {
                updatedItem.status = 'Pending';
              } else {
                updatedItem.status = 'Completed';
              }
            }
            list[keyOrIdx] = updatedItem;
          }
          return { ...j, [section]: list };
        } else if (j[section] && typeof j[section] === 'object') {
          return {
            ...j,
            [section]: {
              ...j[section],
              [keyOrIdx]: !j[section][keyOrIdx],
            },
          };
        }
        return j;
      })
    );
    showToast('Checklist protocol verified.');
  };

  const currentJob = jobs.find((j) => j.id === selectedJobId) || jobs[0] || null;

  return {
    jobs,
    setJobs,
    selectedJobId,
    setSelectedJobId,
    currentJob,
    handleJobAction,
    advanceStage,
    toggleChecklist,
    toastMsg,
    showToast,
  };
}

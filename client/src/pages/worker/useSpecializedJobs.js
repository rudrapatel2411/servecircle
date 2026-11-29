import { useState, useEffect, useCallback } from 'react';
import { useWorkerAuth } from './useWorkerAuth';
import { fetchWorkerJobsBundle, respondToJobRequest, updateWorkerJobStatus } from './workerApi';
import { subscribeRealtimeEvent } from '../../utils/realtimeClient';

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

  const matchesCategory = useCallback(
    (catName) => {
      const normalized = String(catName || '').trim().toLowerCase();
      if (!normalized) return false;
      const targets = [category, ...(categoryAliases || [])]
        .filter(Boolean)
        .map((c) => String(c).trim().toLowerCase());
      return targets.some((t) => normalized === t || normalized.includes(t) || t.includes(normalized));
    },
    [category, categoryAliases]
  );

  const syncJobs = useCallback(async () => {
    if (!token) {
      setJobs(defaultJobs);
      return;
    }
    try {
      const bundle = await fetchWorkerJobsBundle(token);
      const liveAssigned = (bundle.jobs || [])
        .filter((b) => matchesCategory(b.category?.name))
        .map((b) => ({
          ...normalizeIncomingBooking(b),
          id: b.id,
          bookingCode: b.bookingCode,
          isLiveBackend: true,
          rawBooking: b,
        }));

      const livePending = (bundle.pendingRequests || [])
        .filter((r) => matchesCategory(r.categoryName))
        .map((r) => ({
          ...normalizeIncomingBooking({
            id: r.bookingId,
            bookingCode: r.bookingCode,
            serviceName: r.serviceName,
            category: r.categoryName,
            address: r.approxLocation,
            problemDescription: r.workDescription,
            totalAmount: r.estimatedEarning,
            status: 'pending',
          }),
          id: r.bookingId,
          bookingCode: r.bookingCode,
          bookingMode: r.bookingMode,
          isLiveBackend: true,
          isPendingRequest: true,
          rawRequest: r,
        }));

      const combined = [...livePending, ...liveAssigned];
      if (combined.length > 0) {
        setJobs([...combined, ...defaultJobs]);
        setSelectedJobId((prev) => prev || combined[0].id);
      } else {
        setJobs(defaultJobs);
      }
    } catch {
      setJobs(defaultJobs);
    }
  }, [token, defaultJobs, matchesCategory, normalizeIncomingBooking]);

  useEffect(() => {
    syncJobs();
    if (!token) return undefined;
    const refresh = () => syncJobs();
    window.addEventListener('servecircle:worker-job-updated', refresh);
    const unsubs = [
      'booking:fast_request',
      'booking:advance_request',
      'booking:request_removed',
      'booking:status_updated',
    ].map((evt) => subscribeRealtimeEvent(evt, refresh));
    return () => {
      window.removeEventListener('servecircle:worker-job-updated', refresh);
      unsubs.forEach((u) => u());
    };
  }, [token, syncJobs]);

  const handleJobAction = async (jobId, newStatus) => {
    const cleanId = String(jobId || '').trim();
    const target = jobs.find((j) => j.id === cleanId || j._id === cleanId);

    if (target?.isLiveBackend && token) {
      try {
        if (target.isPendingRequest) {
          if (newStatus === 'accepted') {
            await respondToJobRequest(
              token,
              cleanId,
              target.bookingMode === 'ADVANCE' ? 'advance' : 'accept',
              target.bookingMode === 'ADVANCE' ? { decision: 'ACCEPT' } : {}
            );
            showToast('Live job accepted!');
          } else {
            await respondToJobRequest(
              token,
              cleanId,
              target.bookingMode === 'ADVANCE' ? 'advance' : 'ignore',
              target.bookingMode === 'ADVANCE' ? { decision: 'REJECT' } : {}
            );
            showToast('Request declined.');
          }
        } else if (newStatus === 'completed') {
          await updateWorkerJobStatus(token, cleanId, 'COMPLETED', {});
          showToast('Service completed!');
        }
        await syncJobs();
        return;
      } catch (err) {
        showToast(err.message || 'Could not update live job');
        return;
      }
    }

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

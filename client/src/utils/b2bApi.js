import { requestApi } from './authSession.js';

// ── B2B Client Portal API ───────────────────────────────────────────────────
export const fetchB2BCatalogApi = () => requestApi('/api/b2b/catalog');

export const quoteB2BWorkOrderApi = (payload) =>
  requestApi('/api/b2b/price-quote', { method: 'POST', body: payload });

export const fetchB2BClientOverview = () => requestApi('/api/b2b/overview');

export const updateB2BOrgProfile = (payload) =>
  requestApi('/api/b2b/organization', { method: 'PATCH', body: payload });

export const saveB2BLocation = (payload) =>
  requestApi('/api/b2b/locations', { method: 'POST', body: payload });

export const removeB2BLocation = (id) =>
  requestApi(`/api/b2b/locations/${id}`, { method: 'DELETE' });

export const saveB2BTeamMember = (payload) =>
  requestApi('/api/b2b/team', { method: 'POST', body: payload });

export const removeB2BTeamMember = (id) =>
  requestApi(`/api/b2b/team/${id}`, { method: 'DELETE' });

export const createB2BContractApi = (payload) =>
  requestApi('/api/b2b/contracts', { method: 'POST', body: payload });

export const createB2BWorkOrderApi = (payload) =>
  requestApi('/api/b2b/work-orders', { method: 'POST', body: payload });

export const payB2BInvoiceApi = (invoiceId, paymentMethod = 'NEFT / Corporate UPI') =>
  requestApi(`/api/b2b/invoices/${invoiceId}/pay`, { method: 'POST', body: { paymentMethod } });

export const createB2BSupportTicketApi = (payload) =>
  requestApi('/api/b2b/support', { method: 'POST', body: payload });

// ── Admin B2B Portal API ────────────────────────────────────────────────────
export const fetchAdminB2BOverview = () => requestApi('/api/manager/b2b/overview');

export const reviewAdminB2BContract = (contractId, payload) =>
  requestApi(`/api/manager/b2b/contracts/${contractId}`, { method: 'PATCH', body: payload });

export const assignAdminB2BWorkers = (workOrderId, payload) =>
  requestApi(`/api/manager/b2b/work-orders/${workOrderId}/assign`, { method: 'POST', body: payload });

export const updateAdminB2BWorkOrderStatus = (workOrderId, payload) =>
  requestApi(`/api/manager/b2b/work-orders/${workOrderId}/status`, { method: 'PATCH', body: payload });

export const replyAdminB2BSupportTicket = (ticketId, payload) =>
  requestApi(`/api/manager/b2b/support/${ticketId}`, { method: 'PATCH', body: payload });

export const updateAdminB2BInvoice = (invoiceId, payload) =>
  requestApi(`/api/manager/b2b/invoices/${invoiceId}`, { method: 'PATCH', body: payload });

// ── Worker B2B Site Assignments API ─────────────────────────────────────────
export const fetchWorkerB2BJobs = () => requestApi('/api/worker/b2b-jobs');

export const updateWorkerB2BJobStatus = (assignmentId, payload) =>
  requestApi(`/api/worker/b2b-jobs/${assignmentId}/status`, { method: 'PATCH', body: payload });

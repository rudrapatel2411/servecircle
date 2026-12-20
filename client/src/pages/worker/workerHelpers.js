export const formatInr = (amount = 0) => {
  return `₹${new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(amount)}`;
};

export const formatDate = (value) => {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
};

export const isSameDay = (dateA, dateB = new Date()) => {
  const a = new Date(dateA);
  const b = new Date(dateB);
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
};

export const getStatusBadgeClass = (status) => {
  if (status === 'completed') return 'badge-success';
  if (status === 'active' || status === 'confirmed') return 'badge-primary';
  if (status === 'cancelled') return 'badge-danger';
  return 'badge-warning';
};

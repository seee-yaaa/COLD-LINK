export function StatusBadge({ status }) {
  const key = String(status || '').toLowerCase().replace(/[^a-z0-9_-]/g, '');
  return <span className={`badge badge-${key}`}>{status}</span>;
}

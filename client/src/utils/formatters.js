export const DISTRICTS = ['Hubli', 'Dharwad', 'Belgaum', 'Gadag', 'Bagalkot', 'Bengaluru'];

export const CROPS = ['Onion', 'Mango', 'Tomato', 'Potato', 'Grapes'];

export const PAYMENT_METHODS = [
  { value: 'UPI', label: 'UPI Transfer (External PhonePe / GPay / BHIM)', refLabel: 'UPI Transaction Reference / UTR (Optional)', placeholder: 'e.g. UTR412345678901' },
  { value: 'Cash', label: 'Cash Paid Directly at Facility', refLabel: 'Cash Receipt / Handover Note (Optional)', placeholder: 'e.g. Paid cash at facility gate' }
];

export function getDashboardPathForRole(role) {
  if (role === 'Owner') return '/owner/dashboard';
  if (role === 'Transporter') return '/transporter/dashboard';
  return '/farmer/dashboard';
}

export function daysBetween(startDateStr, endDateStr) {
  if (!startDateStr || !endDateStr) return 1;
  const start = new Date(`${startDateStr}T00:00:00Z`);
  const end = new Date(`${endDateStr}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return 1;
  const diff = Math.round((end - start) / (1000 * 60 * 60 * 24));
  return diff > 0 ? diff : 1;
}

export function formatINR(amount) {
  const num = Number(amount) || 0;
  return `₹${num.toLocaleString('en-IN')}`;
}

export function buildMapsUrl(latitude, longitude) {
  return `https://www.google.com/maps?q=${encodeURIComponent(latitude || '15.3647')},${encodeURIComponent(longitude || '75.1240')}`;
}

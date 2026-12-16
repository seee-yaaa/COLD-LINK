import crypto from 'node:crypto';
import mongoose from 'mongoose';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidObjectId(value) {
  return typeof value === 'string' && mongoose.Types.ObjectId.isValid(value) && String(new mongoose.Types.ObjectId(value)) === value;
}

export function isValidIsoDate(value) {
  if (typeof value !== 'string' || !ISO_DATE_RE.test(value)) {
    return false;
  }
  const [y, m, d] = value.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function validateCoordinates(latRaw, lngRaw) {
  const latStr = String(latRaw ?? '').trim();
  const lngStr = String(lngRaw ?? '').trim();
  if (!latStr || !lngStr) {
    return { ok: false, error: 'Latitude and longitude coordinates are required.' };
  }
  const lat = Number(latStr);
  const lng = Number(lngStr);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
    return { ok: false, error: 'Latitude must be a valid number between -90 and 90.' };
  }
  if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
    return { ok: false, error: 'Longitude must be a valid number between -180 and 180.' };
  }
  return { ok: true, latitude: latStr, longitude: lngStr };
}

export function generateId(prefix) {
  const ts = String(Date.now()).slice(-4);
  const rand = crypto.randomInt(100, 1000);
  return `${prefix}-${ts}${rand}`;
}

export function daysBetween(startStr, endStr) {
  if (!isValidIsoDate(startStr) || !isValidIsoDate(endStr)) {
    return 1;
  }
  const start = new Date(`${startStr}T00:00:00Z`);
  const end = new Date(`${endStr}T00:00:00Z`);
  const diff = Math.round((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
  return diff > 0 ? diff : 1;
}

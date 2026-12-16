const STORAGE_KEYS = {
  TOKEN: 'coldlink_auth_token',
  USER: 'coldlink_current_user'
};

export class ApiError extends Error {
  constructor(status, message, data = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
  }
}

export function getApiBaseUrl() {
  const configured = import.meta.env?.VITE_API_URL || '';
  return String(configured).replace(/\/+$/, '');
}

export function getStoredToken() {
  return localStorage.getItem(STORAGE_KEYS.TOKEN) || '';
}

export function getStoredUser() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.USER);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function setStoredSession(user, token) {
  if (user && token) {
    localStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(user));
    localStorage.setItem(STORAGE_KEYS.TOKEN, token);
  } else {
    localStorage.removeItem(STORAGE_KEYS.USER);
    localStorage.removeItem(STORAGE_KEYS.TOKEN);
  }
}

let unauthorizedHandler = null;

export function setUnauthorizedHandler(fn) {
  unauthorizedHandler = typeof fn === 'function' ? fn : null;
}

export async function apiRequest(path, options = {}) {
  const { method = 'GET', body, token: explicitToken, skipAuthRedirect = false } = options;
  const baseUrl = getApiBaseUrl();
  const url = `${baseUrl}${path}`;

  const headers = {};
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const authToken = explicitToken !== undefined ? explicitToken : getStoredToken();
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }

  let response;
  try {
    response = await fetch(url, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined
    });
  } catch {
    throw new ApiError(0, 'Unable to reach ColdLink API server. Ensure the backend is running.');
  }

  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok) {
    if (response.status === 401 && !skipAuthRedirect && !path.startsWith('/api/auth/login') && !path.startsWith('/api/auth/register')) {
      setStoredSession(null, null);
      if (unauthorizedHandler) {
        unauthorizedHandler();
      }
    }
    const message = data?.error || data?.message || `Request failed (${response.status})`;
    throw new ApiError(response.status, message, data);
  }

  return data;
}

export const coldlinkApi = {
  health() {
    return apiRequest('/api/health', { skipAuthRedirect: true });
  },

  getPublicOverview() {
    return apiRequest('/api/public/overview', { skipAuthRedirect: true });
  },

  login({ identifier, password, otp }) {
    const payload = { identifier, password };
    if (otp) payload.otp = otp;
    return apiRequest('/api/auth/login', {
      method: 'POST',
      body: payload,
      skipAuthRedirect: true
    });
  },

  register({ user_id, name, phone, email, district, role, password, otp }) {
    const payload = { user_id, name, phone, district, role, password };
    if (email) payload.email = email;
    if (otp) payload.otp = otp;
    return apiRequest('/api/auth/register', {
      method: 'POST',
      body: payload,
      skipAuthRedirect: true
    });
  },

  updateEmail({ email, current_password }) {
    return apiRequest('/api/auth/email', {
      method: 'PATCH',
      body: { email, current_password }
    });
  },

  forgotPassword({ email }) {
    return apiRequest('/api/auth/forgot-password', {
      method: 'POST',
      body: { email },
      skipAuthRedirect: true
    });
  },

  resetPassword({ token, new_password }) {
    return apiRequest('/api/auth/reset-password', {
      method: 'POST',
      body: { token, new_password },
      skipAuthRedirect: true
    });
  },

  me() {
    return apiRequest('/api/auth/me', { skipAuthRedirect: true });
  },

  logout() {
    return apiRequest('/api/auth/logout', { method: 'POST', skipAuthRedirect: true });
  },

  listFacilities(params = {}) {
    const qs = new URLSearchParams();
    if (params.location) qs.set('location', params.location);
    if (params.crop) qs.set('crop', params.crop);
    if (params.maxPrice) qs.set('maxPrice', String(params.maxPrice));
    const query = qs.toString();
    return apiRequest(`/api/facilities${query ? `?${query}` : ''}`);
  },

  createFacility(payload) {
    return apiRequest('/api/facilities', { method: 'POST', body: payload });
  },

  updateFacility(facilityId, payload) {
    return apiRequest(`/api/facilities/${encodeURIComponent(facilityId)}`, {
      method: 'PUT',
      body: payload
    });
  },

  deleteFacility(facilityId) {
    return apiRequest(`/api/facilities/${encodeURIComponent(facilityId)}`, {
      method: 'DELETE'
    });
  },

  createAvailability(payload) {
    return apiRequest('/api/availability', { method: 'POST', body: payload });
  },

  updateAvailability(availabilityId, payload) {
    return apiRequest(`/api/availability/${encodeURIComponent(availabilityId)}`, {
      method: 'PUT',
      body: payload
    });
  },

  deleteAvailability(availabilityId) {
    return apiRequest(`/api/availability/${encodeURIComponent(availabilityId)}`, {
      method: 'DELETE'
    });
  },

  listTrucks(params = {}) {
    const qs = new URLSearchParams();
    if (params.from) qs.set('from', params.from);
    if (params.to) qs.set('to', params.to);
    if (params.minCap) qs.set('minCap', String(params.minCap));
    if (params.availableOnly) qs.set('availableOnly', 'true');
    const query = qs.toString();
    return apiRequest(`/api/trucks${query ? `?${query}` : ''}`);
  },

  getTruck(truckId) {
    return apiRequest(`/api/trucks/${encodeURIComponent(truckId)}`);
  },

  getTransporterTrucks() {
    return apiRequest('/api/transporter/trucks');
  },

  createTruck(payload) {
    return apiRequest('/api/trucks', { method: 'POST', body: payload });
  },

  updateTruck(truckId, payload) {
    return apiRequest(`/api/trucks/${encodeURIComponent(truckId)}`, {
      method: 'PUT',
      body: payload
    });
  },

  toggleTruckAvailability(truckId) {
    return apiRequest(`/api/trucks/${encodeURIComponent(truckId)}/availability`, {
      method: 'PATCH'
    });
  },

  deleteTruck(truckId) {
    return apiRequest(`/api/trucks/${encodeURIComponent(truckId)}`, {
      method: 'DELETE'
    });
  },

  createBooking(payload) {
    return apiRequest('/api/bookings', { method: 'POST', body: payload });
  },

  getMyBookings() {
    return apiRequest('/api/bookings/my');
  },

  getOwnerDashboard() {
    return apiRequest('/api/owner/dashboard');
  },

  cancelBooking(bookingId) {
    return apiRequest(`/api/bookings/${encodeURIComponent(bookingId)}/cancel`, { method: 'POST' });
  },

  confirmBooking(bookingId) {
    return apiRequest(`/api/bookings/${encodeURIComponent(bookingId)}/confirm`, { method: 'POST' });
  },

  declineBooking(bookingId) {
    return apiRequest(`/api/bookings/${encodeURIComponent(bookingId)}/decline`, { method: 'POST' });
  },

  completeBooking(bookingId) {
    return apiRequest(`/api/bookings/${encodeURIComponent(bookingId)}/complete`, { method: 'POST' });
  },

  getMyPayments() {
    return apiRequest('/api/payments/my');
  },

  getOwnerPayments(status = '') {
    const query = status ? `?status=${encodeURIComponent(status)}` : '';
    return apiRequest(`/api/payments/owner${query}`);
  },

  reportPayment(paymentId, { payment_method, amount, payment_reference }) {
    return apiRequest(`/api/payments/${encodeURIComponent(paymentId)}/report`, {
      method: 'POST',
      body: {
        payment_method,
        amount: Number(amount),
        payment_reference: payment_reference || ''
      }
    });
  },

  verifyPayment(paymentId) {
    return apiRequest(`/api/payments/${encodeURIComponent(paymentId)}/verify`, {
      method: 'POST'
    });
  },

  rejectPayment(paymentId, { reason }) {
    return apiRequest(`/api/payments/${encodeURIComponent(paymentId)}/reject`, {
      method: 'POST',
      body: { reason }
    });
  },

  payBill(paymentId, payload) {
    return this.reportPayment(paymentId, payload);
  }
};

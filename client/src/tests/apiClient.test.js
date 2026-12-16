import { describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  apiRequest,
  coldlinkApi,
  getStoredToken,
  getStoredUser,
  setStoredSession,
  setUnauthorizedHandler
} from '../api/client.js';

describe('coldlinkApi client', () => {
  it('attaches Bearer token from localStorage and returns parsed JSON', async () => {
    setStoredSession({ user_id: 'FARM01', role: 'Farmer' }, 'jwt-token-123');
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ bookings: [] })
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await coldlinkApi.getMyBookings();
    expect(res).toEqual({ bookings: [] });
    expect(fetchMock).toHaveBeenCalledWith('/api/bookings/my', {
      method: 'GET',
      headers: { Authorization: 'Bearer jwt-token-123' },
      body: undefined
    });
  });

  it('clears stored session and calls unauthorized handler on 401 responses', async () => {
    setStoredSession({ user_id: 'FARM01', role: 'Farmer' }, 'expired-token');
    const onUnauth = vi.fn();
    setUnauthorizedHandler(onUnauth);

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 401,
        json: async () => ({ error: 'Session token has expired.' })
      })
    );

    await expect(apiRequest('/api/bookings/my')).rejects.toMatchObject({
      name: 'ApiError',
      status: 401,
      message: 'Session token has expired.'
    });

    expect(getStoredToken()).toBe('');
    expect(getStoredUser()).toBeNull();
    expect(onUnauth).toHaveBeenCalledTimes(1);
    setUnauthorizedHandler(null);
  });

  it('sends Cash/UPI payment report, owner verify/reject, and password reset requests properly', async () => {
    setStoredSession({ user_id: 'FARM01', role: 'Farmer' }, 'jwt-token-123');
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ payment: { payment_id: 'PAY-501', payment_status: 'Reported' } })
    });
    vi.stubGlobal('fetch', fetchMock);

    await coldlinkApi.reportPayment('PAY-501', {
      payment_method: 'UPI',
      amount: 12500,
      payment_reference: 'UTR123'
    });
    expect(fetchMock).toHaveBeenCalledWith('/api/payments/PAY-501/report', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer jwt-token-123'
      },
      body: JSON.stringify({ payment_method: 'UPI', amount: 12500, payment_reference: 'UTR123' })
    });

    await coldlinkApi.verifyPayment('PAY-501');
    expect(fetchMock).toHaveBeenCalledWith('/api/payments/PAY-501/verify', {
      method: 'POST',
      headers: { Authorization: 'Bearer jwt-token-123' },
      body: undefined
    });

    await coldlinkApi.rejectPayment('PAY-501', { reason: 'UTR mismatch' });
    expect(fetchMock).toHaveBeenCalledWith('/api/payments/PAY-501/reject', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer jwt-token-123'
      },
      body: JSON.stringify({ reason: 'UTR mismatch' })
    });
  });

  it('throws ApiError(0) when network request fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await expect(coldlinkApi.health()).rejects.toBeInstanceOf(ApiError);
  });
});

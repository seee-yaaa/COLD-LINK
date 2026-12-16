import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import App from '../App.jsx';
import { setStoredSession } from '../api/client.js';

function jsonResponse(data, status = 200) {
  return Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: async () => data
  });
}

describe('Phase 15.3 Owner-Verified Settlements & Password Recovery', () => {
  it('shows owner rejection reason on PaymentsPage and allows Farmer to re-report via Cash', async () => {
    const user = userEvent.setup();
    const farmer = { user_id: 'FARM01', name: 'Ramesh Kulkarni', role: 'Farmer', district: 'Hubli' };
    setStoredSession(farmer, 'farmer-jwt');

    const bills = [
      {
        payment_id: 'PAY-601',
        booking_id: 'BKG-601',
        facility_name: 'Sahyadri Hub',
        bill_date: '2026-12-10',
        qty: 5,
        days: 4,
        rate: 100,
        amount: 2000,
        payment_method: 'UPI',
        payment_status: 'Rejected',
        rejection_reason: 'UPI reference did not match bank statement',
        payment_date: null
      }
    ];

    const fetchMock = vi.fn((url, init) => {
      if (url === '/api/auth/me') return jsonResponse({ user: farmer });
      if (url === '/api/payments/my') return jsonResponse({ bills });
      if (url === '/api/payments/PAY-601/report' && init?.method === 'POST') {
        bills[0] = {
          ...bills[0],
          payment_status: 'Reported',
          payment_method: 'Cash',
          reported_amount: 2000,
          payment_reference: 'Paid cash at desk',
          rejection_reason: ''
        };
        return jsonResponse({ payment: bills[0] });
      }
      return jsonResponse({});
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <MemoryRouter initialEntries={['/farmer/payments']}>
        <App />
      </MemoryRouter>
    );

    expect(await screen.findByText(/UPI reference did not match bank statement/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /re-report payment/i }));

    await user.selectOptions(screen.getByLabelText(/settlement method/i), 'Cash');
    await user.type(screen.getByLabelText(/cash receipt/i), 'Paid cash at desk');
    await user.click(screen.getByRole('button', { name: /submit payment report/i }));

    await waitFor(() => {
      const call = fetchMock.mock.calls.find(([u]) => u === '/api/payments/PAY-601/report');
      expect(call).toBeTruthy();
      expect(JSON.parse(call[1].body)).toEqual({
        payment_method: 'Cash',
        amount: 2000,
        payment_reference: 'Paid cash at desk'
      });
    });

    expect(await screen.findByText(/^Awaiting owner verification$/i)).toBeInTheDocument();
  });

  it('lets Owner verify one reported payment via ConfirmModal and reject another with a reason', async () => {
    const user = userEvent.setup();
    const owner = { user_id: 'OWN01', name: 'Anand Shetty', role: 'Owner', district: 'Hubli' };
    setStoredSession(owner, 'owner-jwt');

    let bills = [
      {
        payment_id: 'PAY-701',
        booking_id: 'BKG-701',
        user_id: 'FARM01',
        farmer_name: 'Ramesh Kulkarni',
        facility_name: 'Sahyadri Hub',
        bill_date: '2026-12-12',
        amount: 5000,
        reported_amount: 5000,
        payment_method: 'UPI',
        payment_reference: 'UTR111222333444',
        payment_status: 'Reported'
      },
      {
        payment_id: 'PAY-702',
        booking_id: 'BKG-702',
        user_id: 'FARM02',
        farmer_name: 'Basavaraj',
        facility_name: 'Sahyadri Hub',
        bill_date: '2026-12-12',
        amount: 3000,
        reported_amount: 3000,
        payment_method: 'Cash',
        payment_reference: 'Gate cash',
        payment_status: 'Reported'
      }
    ];

    const fetchMock = vi.fn((url, init) => {
      if (url === '/api/auth/me') return jsonResponse({ user: owner });
      if (url === '/api/owner/dashboard') {
        return jsonResponse({ facilities: [], availability: [], bookings: [] });
      }
      if (url === '/api/payments/owner') return jsonResponse({ bills });
      if (url === '/api/payments/PAY-701/verify' && init?.method === 'POST') {
        bills = bills.map((b) =>
          b.payment_id === 'PAY-701'
            ? { ...b, payment_status: 'Paid', payment_date: '2026-12-16', verified_by: 'OWN01' }
            : b
        );
        return jsonResponse({ payment: bills[0] });
      }
      if (url === '/api/payments/PAY-702/reject' && init?.method === 'POST') {
        const body = JSON.parse(init.body);
        bills = bills.map((b) =>
          b.payment_id === 'PAY-702'
            ? { ...b, payment_status: 'Rejected', rejection_reason: body.reason }
            : b
        );
        return jsonResponse({ payment: bills[1] });
      }
      return jsonResponse({});
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <MemoryRouter initialEntries={['/owner/dashboard']}>
        <App />
      </MemoryRouter>
    );

    const verifyButtons = await screen.findAllByRole('button', { name: /^verify payment$/i });
    expect(verifyButtons).toHaveLength(2);
    await user.click(verifyButtons[0]);

    const confirmDialog = await screen.findByRole('dialog');
    await user.click(within(confirmDialog).getByRole('button', { name: /verify & mark paid/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/payments/PAY-701/verify',
        expect.objectContaining({ method: 'POST' })
      );
    });

    const rejectBtn = await screen.findByRole('button', { name: /^reject$/i });
    await user.click(rejectBtn);

    const rejectDialog = await screen.findByRole('dialog');
    await user.type(within(rejectDialog).getByLabelText(/reason for rejection/i), 'Cash not handed over to manager');
    await user.click(within(rejectDialog).getByRole('button', { name: /reject report/i }));

    await waitFor(() => {
      const rejectCall = fetchMock.mock.calls.find(([u]) => u === '/api/payments/PAY-702/reject');
      expect(rejectCall).toBeTruthy();
      expect(JSON.parse(rejectCall[1].body)).toEqual({ reason: 'Cash not handed over to manager' });
    });
  });

  it('supports Forgot Password request and Reset Password completion flow', async () => {
    const user = userEvent.setup();
    setStoredSession(null, null);

    const fetchMock = vi.fn((url, init) => {
      if (url === '/api/auth/forgot-password' && init?.method === 'POST') {
        return jsonResponse({
          ok: true,
          message: 'If an account with that email address exists, a password reset link has been sent.',
          email_delivery: 'disabled',
          demo_notice: 'Outbound email delivery is disabled locally (EMAIL_PROVIDER=disabled), so no actual email was sent.',
          dev_reset_url: 'http://localhost:5175/reset-password?token=valid-reset-token-123'
        });
      }
      if (url === '/api/auth/reset-password' && init?.method === 'POST') {
        return jsonResponse({
          ok: true,
          message: 'Your password has been reset. You can now sign in with your new password.'
        });
      }
      return jsonResponse({});
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <MemoryRouter initialEntries={['/login']}>
        <App />
      </MemoryRouter>
    );

    await user.click(screen.getByRole('link', { name: /forgot password\?/i }));
    expect(await screen.findByRole('heading', { name: /forgot password/i })).toBeInTheDocument();

    await user.type(screen.getByLabelText(/registered email address/i), 'farmer@example.com');
    await user.click(screen.getByRole('button', { name: /send password reset link/i }));

    expect(
      await screen.findByText(/if an account with that email address exists/i)
    ).toBeInTheDocument();
    expect(screen.queryByText(/local email delivery disabled/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/recovery email requirement/i)).not.toBeInTheDocument();

    await user.click(await screen.findByRole('link', { name: /open password reset page/i }));

    await user.type(await screen.findByLabelText(/^new password$/i), 'NewStrongPass!2026');
    await user.type(screen.getByLabelText(/confirm new password/i), 'NewStrongPass!2026');
    await user.click(screen.getByRole('button', { name: /^reset password$/i }));

    await waitFor(() => {
      const resetCall = fetchMock.mock.calls.find(([u]) => u === '/api/auth/reset-password');
      expect(resetCall).toBeTruthy();
      expect(JSON.parse(resetCall[1].body)).toEqual({
        token: 'valid-reset-token-123',
        new_password: 'NewStrongPass!2026'
      });
    });

    expect(await screen.findByRole('link', { name: /go to sign in/i })).toBeInTheDocument();
  });
});

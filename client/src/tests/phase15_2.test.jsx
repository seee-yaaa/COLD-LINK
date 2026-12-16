import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import App from '../App.jsx';
import { setStoredSession } from '../api/client.js';
import { ErrorBoundary } from '../components/ErrorBoundary.jsx';

function jsonResponse(data, status = 200) {
  return Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: async () => data
  });
}

describe('Phase 15.2 UI Polish & Safety', () => {
  it('ErrorBoundary catches crashes, hides internal stack traces, and recovers on Try Again', async () => {
    const user = userEvent.setup();
    vi.spyOn(console, 'error').mockImplementation(() => {});

    let shouldThrow = true;
    function BuggyChild() {
      if (shouldThrow) {
        throw new Error('SECRET_INTERNAL_STACK_MARKER');
      }
      return <div>Recovered Content</div>;
    }

    render(
      <ErrorBoundary>
        <BuggyChild />
      </ErrorBoundary>
    );

    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.getByText(/something went wrong/i)).toBeInTheDocument();
    expect(screen.queryByText(/SECRET_INTERNAL_STACK_MARKER/)).not.toBeInTheDocument();

    shouldThrow = false;
    await user.click(screen.getByRole('button', { name: /try again/i }));
    expect(screen.getByText('Recovered Content')).toBeInTheDocument();
  });

  it('OwnerDashboardPage uses accessible ConfirmModal for facility and slot deletion', async () => {
    const user = userEvent.setup();
    const owner = { user_id: 'OWN01', name: 'Anand Shetty', role: 'Owner', district: 'Hubli' };
    setStoredSession(owner, 'owner-jwt');

    const fetchMock = vi.fn((url, init) => {
      if (url === '/api/auth/me') return jsonResponse({ user: owner });
      if (url === '/api/owner/dashboard') {
        return jsonResponse({
          facilities: [
            {
              facility_id: 'FAC-201',
              name: 'Sahyadri Agro Cold Hub',
              location: 'Hubli',
              capacity_tonnes: 1200,
              temperature_range: '0°C to 4°C',
              price_per_tonne: 140
            }
          ],
          availability: [
            {
              availability_id: 'AVL-301',
              facility_id: 'FAC-201',
              from_date: '2026-12-01',
              to_date: '2027-03-31',
              free_capacity_tonnes: 340
            }
          ],
          bookings: []
        });
      }
      if (url === '/api/payments/owner') return jsonResponse({ bills: [] });
      if (url === '/api/facilities/FAC-201' && init?.method === 'DELETE') return jsonResponse({ ok: true });
      if (url === '/api/availability/AVL-301' && init?.method === 'DELETE') return jsonResponse({ ok: true });
      return jsonResponse({});
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <MemoryRouter initialEntries={['/owner/dashboard']}>
        <App />
      </MemoryRouter>
    );

    // Cancel via Escape on Delete Facility
    const delFacBtn = await screen.findByRole('button', { name: /^delete$/i });
    await user.click(delFacBtn);
    const facDialog = await screen.findByRole('dialog', { name: /delete cold storage facility/i });
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(fetchMock).not.toHaveBeenCalledWith('/api/facilities/FAC-201', expect.objectContaining({ method: 'DELETE' }));

    // Confirm Delete Facility
    await user.click(delFacBtn);
    const facDialog2 = await screen.findByRole('dialog', { name: /delete cold storage facility/i });
    await user.click(within(facDialog2).getByRole('button', { name: /delete facility/i }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith('/api/facilities/FAC-201', expect.objectContaining({ method: 'DELETE' }));
    });

    // Confirm Remove Availability Slot
    const remSlotBtn = await screen.findByRole('button', { name: /^remove$/i });
    await user.click(remSlotBtn);
    const slotDialog = await screen.findByRole('dialog', { name: /remove availability slot/i });
    await user.click(within(slotDialog).getByRole('button', { name: /remove slot/i }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith('/api/availability/AVL-301', expect.objectContaining({ method: 'DELETE' }));
    });
  });

  it('TransporterDashboardPage uses ConfirmModal for truck deletion and prevents duplicate clicks while busy', async () => {
    const user = userEvent.setup();
    const transporter = { user_id: 'TRN01', name: 'VRL Reefer Logistics', role: 'Transporter', district: 'Hubli' };
    setStoredSession(transporter, 'trn-jwt');

    let resolveDelete;
    const fetchMock = vi.fn((url, init) => {
      if (url === '/api/auth/me') return jsonResponse({ user: transporter });
      if (url === '/api/transporter/trucks') {
        return jsonResponse({
          trucks: [
            {
              truck_id: 'KA-25-TR-4410',
              capacity_tonnes: 12,
              route_from: 'Hubli',
              route_to: 'Bengaluru',
              contact_number: '9740011001',
              is_available: true,
              reserved_booking_id: null
            }
          ]
        });
      }
      if (url === '/api/trucks/KA-25-TR-4410' && init?.method === 'DELETE') {
        return new Promise((resolve) => {
          resolveDelete = () => resolve({ ok: true, status: 200, json: async () => ({ ok: true }) });
        });
      }
      return jsonResponse({});
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <MemoryRouter initialEntries={['/transporter/dashboard']}>
        <App />
      </MemoryRouter>
    );

    const delTruckBtn = await screen.findByRole('button', { name: /^delete$/i });
    await user.click(delTruckBtn);

    const dialog = await screen.findByRole('dialog', { name: /delete refrigerated truck/i });
    const confirmBtn = within(dialog).getByRole('button', { name: /delete truck/i });
    await user.click(confirmBtn);

    expect(confirmBtn).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: /processing/i })).toBeDisabled();

    resolveDelete();
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    const deleteCalls = fetchMock.mock.calls.filter(([u, opt]) => u === '/api/trucks/KA-25-TR-4410' && opt?.method === 'DELETE');
    expect(deleteCalls).toHaveLength(1);
  });

  it('PublicNavbar How It Works link navigates within SPA and scrolls smoothly to #how-it-works', async () => {
    const user = userEvent.setup();
    const scrollSpy = vi.fn();
    Element.prototype.scrollIntoView = scrollSpy;

    vi.stubGlobal(
      'fetch',
      vi.fn((url) => {
        if (url === '/api/public/overview') return jsonResponse({ stats: {}, facilities: [], availability: [], trucks: [] });
        return jsonResponse({});
      })
    );

    render(
      <MemoryRouter initialEntries={['/login']}>
        <App />
      </MemoryRouter>
    );

    const link = await screen.findByRole('link', { name: /how it works/i });
    expect(link).toHaveAttribute('href', '/#how-it-works');
    await user.click(link);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /how coldlink works/i })).toBeInTheDocument();
      expect(scrollSpy).toHaveBeenCalled();
    });
  });
});

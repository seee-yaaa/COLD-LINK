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

describe('Core ColdLink user workflows', () => {
  it('validates registration password length and submits valid registration', async () => {
    const user = userEvent.setup();
    const regUser = { user_id: 'FARM10', name: 'Kiran Patil', role: 'Farmer', district: 'Hubli', phone: '9845123010' };

    const fetchMock = vi.fn((url) => {
      if (url === '/api/auth/register') {
        return jsonResponse({ user: regUser, token: 'new-jwt' }, 201);
      }
      if (url === '/api/public/overview') return jsonResponse({ facilities: [], availability: [], trucks: [] });
      if (url === '/api/bookings/my') return jsonResponse({ bookings: [] });
      if (url === '/api/payments/my') return jsonResponse({ bills: [] });
      return jsonResponse({});
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <MemoryRouter initialEntries={['/register']}>
        <App />
      </MemoryRouter>
    );

    await user.type(screen.getByLabelText(/user id/i), 'FARM10');
    await user.type(screen.getByLabelText(/full name/i), 'Kiran Patil');
    await user.type(screen.getByLabelText(/phone number/i), '9845123010');
    await user.type(screen.getByLabelText(/password/i), 'short');
    await user.click(screen.getByRole('button', { name: /register & continue/i }));

    expect(await screen.findByText(/at least 8 characters/i)).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();

    const pwInput = screen.getByLabelText(/password/i);
    await user.clear(pwInput);
    await user.type(pwInput, 'Password123!');
    await user.click(screen.getByRole('button', { name: /register & continue/i }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /farmer dashboard/i })).toBeInTheDocument();
    });
  });

  it('filters storage, enforces truck capacity in BookingModal, and creates booking', async () => {
    const user = userEvent.setup();
    const farmer = { user_id: 'FARM01', name: 'Ramesh Kulkarni', role: 'Farmer', district: 'Hubli' };
    setStoredSession(farmer, 'farmer-jwt');

    const overviewPayload = {
      facilities: [
        {
          facility_id: 'FAC-201',
          name: 'Sahyadri Agro Cold Hub',
          location: 'Hubli',
          latitude: '15.3647',
          longitude: '75.1240',
          capacity_tonnes: 1200,
          temperature_range: '0°C to 4°C',
          price_per_tonne: 140,
          supported_crops: ['Onion', 'Potato']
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
      trucks: [
        { truck_id: 'KA-25-SMALL', capacity_tonnes: 8, route_from: 'Dharwad', route_to: 'Hubli', is_available: true },
        { truck_id: 'KA-25-BIG', capacity_tonnes: 16, route_from: 'Hubli', route_to: 'Bengaluru', is_available: true }
      ]
    };

    const fetchMock = vi.fn((url, init) => {
      if (url === '/api/auth/me') return jsonResponse({ user: farmer });
      if (url === '/api/public/overview') return jsonResponse(overviewPayload);
      if (url === '/api/bookings' && init?.method === 'POST') {
        return jsonResponse({ booking: { booking_id: 'BKG-901', status: 'Requested' } }, 201);
      }
      return jsonResponse({});
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <MemoryRouter initialEntries={['/search-storage']}>
        <App />
      </MemoryRouter>
    );

    const bookBtn = await screen.findByRole('button', { name: /request booking/i });
    await user.click(bookBtn);

    const dialog = await screen.findByRole('dialog');
    const qtyInput = within(dialog).getByLabelText(/^quantity \(tonnes\)$/i);
    await user.clear(qtyInput);
    await user.type(qtyInput, '12');

    // Undersized 8 MT truck should be disabled for 12 MT booking
    const smallOpt = within(dialog).getByRole('option', { name: /KA-25-SMALL/i });
    const bigOpt = within(dialog).getByRole('option', { name: /KA-25-BIG/i });
    expect(smallOpt).toBeDisabled();
    expect(bigOpt).not.toBeDisabled();

    await user.selectOptions(within(dialog).getByLabelText(/optional refrigerated truck/i), 'KA-25-BIG');
    await user.click(within(dialog).getByRole('button', { name: /submit booking request/i }));

    await waitFor(() => {
      const postCall = fetchMock.mock.calls.find(([u, opt]) => u === '/api/bookings' && opt?.method === 'POST');
      expect(postCall).toBeTruthy();
      expect(JSON.parse(postCall[1].body)).toMatchObject({
        availability_id: 'AVL-301',
        truck_id: 'KA-25-BIG',
        quantity_tonnes: 12
      });
    });
  });

  it('reports an external Cash/UPI payment from PaymentsPage without marking it Paid directly', async () => {
    const user = userEvent.setup();
    const farmer = { user_id: 'FARM01', name: 'Ramesh Kulkarni', role: 'Farmer', district: 'Hubli' };
    setStoredSession(farmer, 'farmer-jwt');

    const bills = [
      {
        payment_id: 'PAY-501',
        booking_id: 'BKG-402',
        facility_name: 'Dharwad FreshVault Storage',
        bill_date: '2026-11-25',
        qty: 10,
        days: 10,
        rate: 125,
        amount: 12500,
        payment_method: '',
        payment_status: 'Pending',
        payment_date: null
      }
    ];

    const fetchMock = vi.fn((url, init) => {
      if (url === '/api/auth/me') return jsonResponse({ user: farmer });
      if (url === '/api/payments/my') return jsonResponse({ bills });
      if (url === '/api/payments/PAY-501/report' && init?.method === 'POST') {
        bills[0] = {
          ...bills[0],
          payment_status: 'Reported',
          payment_method: 'UPI',
          reported_amount: 12500,
          payment_reference: 'UTR123456789012'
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

    const reportBtn = await screen.findByRole('button', { name: /report payment/i });
    await user.click(reportBtn);

    await user.selectOptions(screen.getByLabelText(/settlement method/i), 'UPI');
    await user.type(screen.getByLabelText(/upi transaction reference/i), 'UTR123456789012');
    await user.click(screen.getByRole('button', { name: /submit payment report/i }));

    await waitFor(() => {
      const reportCall = fetchMock.mock.calls.find(([u]) => u === '/api/payments/PAY-501/report');
      expect(reportCall).toBeTruthy();
      expect(JSON.parse(reportCall[1].body)).toEqual({
        payment_method: 'UPI',
        amount: 12500,
        payment_reference: 'UTR123456789012'
      });
    });

    expect(await screen.findByText(/^Awaiting owner verification$/i)).toBeInTheDocument();
  });

  it('lets Owner confirm a booking and Transporter toggle truck availability', async () => {
    const user = userEvent.setup();
    const owner = { user_id: 'OWN01', name: 'Anand Shetty', role: 'Owner', district: 'Hubli' };
    setStoredSession(owner, 'owner-jwt');

    const fetchMock = vi.fn((url, init) => {
      if (url === '/api/auth/me') return jsonResponse({ user: owner });
      if (url === '/api/owner/dashboard') {
        return jsonResponse({
          facilities: [{ facility_id: 'FAC-201', name: 'Sahyadri Hub', location: 'Hubli', capacity_tonnes: 1200, temperature_range: '0°C to 4°C', price_per_tonne: 140 }],
          availability: [{ availability_id: 'AVL-301', facility_id: 'FAC-201', from_date: '2026-12-01', to_date: '2027-03-31', free_capacity_tonnes: 340 }],
          bookings: [{ booking_id: 'BKG-403', user_id: 'FARM02', farmer_name: 'Basavaraj', availability_id: 'AVL-301', crop: 'Potato', quantity_tonnes: 20, start_date: '2026-12-10', end_date: '2026-12-22', status: 'Requested' }]
        });
      }
      if (url === '/api/payments/owner') return jsonResponse({ bills: [] });
      if (url === '/api/bookings/BKG-403/confirm' && init?.method === 'POST') {
        return jsonResponse({ ok: true, status: 'Confirmed' });
      }
      return jsonResponse({});
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <MemoryRouter initialEntries={['/owner/dashboard']}>
        <App />
      </MemoryRouter>
    );

    const confirmBtn = await screen.findByRole('button', { name: /^confirm$/i });
    await user.click(confirmBtn);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/bookings/BKG-403/confirm',
        expect.objectContaining({ method: 'POST' })
      );
    });
  });

  it('lets Transporter toggle unreserved truck availability', async () => {
    const user = userEvent.setup();
    const transporter = { user_id: 'TRN01', name: 'VRL Reefer Logistics', role: 'Transporter', district: 'Hubli', phone: '9740011001' };
    setStoredSession(transporter, 'trn-jwt');

    const fleet = [
      {
        truck_id: 'KA-25-TR-4410',
        capacity_tonnes: 12,
        route_from: 'Hubli',
        route_to: 'Bengaluru',
        contact_number: '9740011001',
        is_available: true,
        reserved_booking_id: null
      }
    ];

    const fetchMock = vi.fn((url, init) => {
      if (url === '/api/auth/me') return jsonResponse({ user: transporter });
      if (url === '/api/transporter/trucks') return jsonResponse({ trucks: fleet });
      if (url === '/api/trucks/KA-25-TR-4410/availability' && init?.method === 'PATCH') {
        fleet[0] = { ...fleet[0], is_available: false };
        return jsonResponse({ truck: fleet[0] });
      }
      return jsonResponse({});
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <MemoryRouter initialEntries={['/transporter/dashboard']}>
        <App />
      </MemoryRouter>
    );

    const badgeBtn = await screen.findByRole('button', { name: /^available$/i });
    await user.click(badgeBtn);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/trucks/KA-25-TR-4410/availability',
        expect.objectContaining({ method: 'PATCH' })
      );
    });
  });

  it('lets Farmer cancel a Requested booking from MyBookingsPage', async () => {
    const user = userEvent.setup();
    const farmer = { user_id: 'FARM01', name: 'Ramesh Kulkarni', role: 'Farmer', district: 'Hubli' };
    setStoredSession(farmer, 'farmer-jwt');

    const bookings = [
      {
        booking_id: 'BKG-777',
        facility_name: 'Sahyadri Agro Cold Hub',
        facility_location: 'Hubli',
        crop: 'Onion',
        quantity_tonnes: 10,
        start_date: '2026-12-20',
        end_date: '2026-12-22',
        status: 'Requested',
        payment_status: '—',
        truck_info: 'Self / None'
      }
    ];

    const fetchMock = vi.fn((url, init) => {
      if (url === '/api/auth/me') return jsonResponse({ user: farmer });
      if (url === '/api/bookings/my') return jsonResponse({ bookings });
      if (url === '/api/bookings/BKG-777/cancel' && init?.method === 'POST') {
        bookings[0] = { ...bookings[0], status: 'Cancelled' };
        return jsonResponse({ ok: true, status: 'Cancelled', booking: bookings[0] });
      }
      return jsonResponse({});
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      <MemoryRouter initialEntries={['/farmer/bookings']}>
        <App />
      </MemoryRouter>
    );

    const cancelBtn = await screen.findByRole('button', { name: /^cancel$/i });
    await user.click(cancelBtn);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/bookings/BKG-777/cancel',
        expect.objectContaining({ method: 'POST' })
      );
      expect(screen.getByText('Cancelled')).toBeInTheDocument();
    });
  });
});

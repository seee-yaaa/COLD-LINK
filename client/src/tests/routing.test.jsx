import { render, screen, waitFor } from '@testing-library/react';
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

describe('App routing and role guards', () => {
  it('renders HomePage with live overview stats and facilities', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((url) => {
        if (url === '/api/public/overview') {
          return jsonResponse({
            stats: {
              facilities_count: 6,
              available_facilities_count: 6,
              total_free_capacity_tonnes: 2100,
              active_trucks_count: 5
            },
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
            trucks: []
          });
        }
        return jsonResponse({}, 404);
      })
    );

    render(
      <MemoryRouter initialEntries={['/']}>
        <App />
      </MemoryRouter>
    );

    expect(await screen.findAllByText('Sahyadri Agro Cold Hub')).not.toHaveLength(0);
    expect(screen.getByText('2,100 MT')).toBeInTheDocument();
  });

  it('redirects unauthenticated users from protected dashboard routes to /login', async () => {
    render(
      <MemoryRouter initialEntries={['/farmer/dashboard']}>
        <App />
      </MemoryRouter>
    );

    expect(await screen.findByRole('heading', { name: /sign in to coldlink/i })).toBeInTheDocument();
  });

  it('redirects an authenticated Owner away from Farmer routes to /owner/dashboard', async () => {
    const ownerUser = { user_id: 'OWN01', name: 'Anand Shetty', role: 'Owner', district: 'Hubli' };
    setStoredSession(ownerUser, 'owner-jwt');

    vi.stubGlobal(
      'fetch',
      vi.fn((url) => {
        if (url === '/api/auth/me') return jsonResponse({ user: ownerUser });
        if (url === '/api/owner/dashboard') return jsonResponse({ facilities: [], availability: [], bookings: [] });
        if (url === '/api/payments/owner') return jsonResponse({ bills: [] });
        return jsonResponse({});
      })
    );

    render(
      <MemoryRouter initialEntries={['/farmer/dashboard']}>
        <App />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /cold storage owner dashboard/i })).toBeInTheDocument();
    });
  });
});

/**
 * ColdLink - Farmer Dashboard & Cold Storage Search
 */

(function () {
  'use strict';

  let currentUser = null;
  let activeSearchResults = [];
  let cachedOverview = { facilities: [], availability: [], trucks: [] };

  function searchStorageSlots(filters) {
    const facilities = cachedOverview.facilities || [];
    const availability = cachedOverview.availability || [];

    return availability
      .filter(slot => Number(slot.free_capacity_tonnes) > 0)
      .map(slot => {
        const facility = facilities.find(f => f.facility_id === slot.facility_id);
        return facility ? { slot, facility } : null;
      })
      .filter(Boolean)
      .filter(({ slot, facility }) => {
        if (filters.location && !facility.location.toLowerCase().includes(filters.location.toLowerCase())) {
          return false;
        }
        if (filters.crop && Array.isArray(facility.supported_crops) && !facility.supported_crops.includes(filters.crop)) {
          return false;
        }
        if (filters.qty && Number(slot.free_capacity_tonnes) < Number(filters.qty)) {
          return false;
        }
        if (filters.maxPrice && Number(facility.price_per_tonne) > Number(filters.maxPrice)) {
          return false;
        }
        if (filters.startDate && slot.from_date > filters.startDate) {
          return false;
        }
        if (filters.endDate && slot.to_date < filters.endDate) {
          return false;
        }
        return true;
      });
  }

  function renderStorageResults(containerEl, results, filters) {
    if (!containerEl) return;
    activeSearchResults = results;

    if (!results.length) {
      containerEl.innerHTML = `
        <div class="empty-state" style="grid-column:1/-1;">
          <p class="fw-600 mb-1">No matching cold storage slots found</p>
          <p class="text-sm">Try adjusting your district, dates, quantity, or maximum price filter.</p>
        </div>
      `;
      return;
    }

    containerEl.innerHTML = results.map(({ slot, facility }) => {
      const mapUrl = `https://www.google.com/maps?q=${encodeURIComponent(facility.latitude)},${encodeURIComponent(facility.longitude)}`;
      return `
        <div class="card card-hover">
          <div class="card-header">
            <div>
              <h3 class="card-title">${ColdLinkUI.escapeHtml(facility.name)}</h3>
              <div class="text-sm text-muted">${ColdLinkUI.escapeHtml(facility.location)} • Slot ${ColdLinkUI.escapeHtml(slot.availability_id)}</div>
            </div>
            <span class="badge badge-available">${slot.free_capacity_tonnes} MT Free</span>
          </div>

          <div class="facility-meta">
            <div><span class="text-muted">Temperature:</span><br/><strong>${ColdLinkUI.escapeHtml(facility.temperature_range)}</strong></div>
            <div><span class="text-muted">Total Capacity:</span><br/><strong>${facility.capacity_tonnes} MT</strong></div>
            <div><span class="text-muted">Available From:</span><br/><strong>${slot.from_date}</strong></div>
            <div><span class="text-muted">Available To:</span><br/><strong>${slot.to_date}</strong></div>
            ${Array.isArray(facility.supported_crops) && facility.supported_crops.length ? `<div style="grid-column:1/-1;"><span class="text-muted">Crops:</span> <strong>${ColdLinkUI.escapeHtml(facility.supported_crops.join(', '))}</strong></div>` : ''}
          </div>

          <div class="flex items-center justify-between mt-2">
            <div>
              <span class="facility-price">${ColdLinkUI.formatINR(facility.price_per_tonne)}</span>
              <span class="text-xs text-muted">/ tonne / day</span>
            </div>
            <div class="flex gap-1">
              <a href="${mapUrl}" target="_blank" rel="noopener" class="btn btn-ghost btn-sm">Map</a>
              <button type="button" class="btn btn-primary btn-sm" data-book-slot="${slot.availability_id}">Request Booking</button>
            </div>
          </div>
        </div>
      `;
    }).join('');

    containerEl.querySelectorAll('[data-book-slot]').forEach(btn => {
      btn.addEventListener('click', () => {
        const availId = btn.getAttribute('data-book-slot');
        openBookingModal(availId, filters);
      });
    });
  }

  function openBookingModal(availabilityId, filters = {}) {
    if (!currentUser) {
      ColdLinkUI.toast('Please login as a Farmer to request a booking.', true);
      setTimeout(() => { window.location.href = 'login.html'; }, 700);
      return;
    }
    if (currentUser.role !== 'Farmer') {
      ColdLinkUI.toast('Only Farmer / FPO accounts can request storage bookings.', true);
      return;
    }

    const match = activeSearchResults.find(r => r.slot.availability_id === availabilityId);
    if (!match) return;

    const { slot, facility } = match;
    document.getElementById('bk-availability-id').value = slot.availability_id;
    document.getElementById('bk-facility-label').textContent = `${facility.name} (${facility.location}) — ${slot.free_capacity_tonnes} MT free @ ${ColdLinkUI.formatINR(facility.price_per_tonne)}/t/day`;
    document.getElementById('bk-crop').value = filters.crop || (Array.isArray(facility.supported_crops) && facility.supported_crops[0]) || 'Onion';
    document.getElementById('bk-qty').value = filters.qty || Math.min(10, slot.free_capacity_tonnes);
    document.getElementById('bk-qty').max = slot.free_capacity_tonnes;

    const startInput = document.getElementById('bk-start');
    const endInput = document.getElementById('bk-end');
    startInput.min = slot.from_date || '';
    startInput.max = slot.to_date || '';
    endInput.min = slot.from_date || '';
    endInput.max = slot.to_date || '';

    const defaultStart = filters.startDate && filters.startDate >= slot.from_date && filters.startDate <= slot.to_date
      ? filters.startDate
      : slot.from_date;
    const defaultEnd = filters.endDate && filters.endDate >= defaultStart && filters.endDate <= slot.to_date
      ? filters.endDate
      : defaultStart;
    startInput.value = defaultStart;
    endInput.value = defaultEnd;

    // Populate available trucks and disable trucks smaller than requested qty
    const truckSelect = document.getElementById('bk-truck');
    const trucks = (cachedOverview.trucks || []).filter(t => t.is_available !== false);

    const refreshTruckOptions = () => {
      const qty = Number(document.getElementById('bk-qty').value) || 0;
      const prevVal = truckSelect.value;
      truckSelect.innerHTML = `<option value="">No truck needed (Self-arranged)</option>` +
        trucks.map(t => {
          const tooSmall = qty > 0 && Number(t.capacity_tonnes) < qty;
          return `<option value="${ColdLinkUI.escapeHtml(t.truck_id)}" ${tooSmall ? 'disabled' : ''}>${ColdLinkUI.escapeHtml(t.truck_id)} — ${ColdLinkUI.escapeHtml(t.route_from)} → ${ColdLinkUI.escapeHtml(t.route_to)} (${t.capacity_tonnes} MT${tooSmall ? ' - too small' : ''})</option>`;
        }).join('');
      const prevTruck = trucks.find(t => t.truck_id === prevVal);
      if (prevTruck && !(qty > 0 && Number(prevTruck.capacity_tonnes) < qty)) {
        truckSelect.value = prevVal;
      } else {
        truckSelect.value = '';
      }
    };
    refreshTruckOptions();

    const updateEstimate = () => {
      const q = Number(document.getElementById('bk-qty').value) || 0;
      const s = document.getElementById('bk-start').value;
      const e = document.getElementById('bk-end').value;
      const days = ColdLinkUI.daysBetween(s, e);
      const est = q * days * Number(facility.price_per_tonne);
      document.getElementById('bk-estimate').textContent = `${days} day(s) × ${q} MT × ${ColdLinkUI.formatINR(facility.price_per_tonne)} = ${ColdLinkUI.formatINR(est)}`;
    };

    ['bk-qty', 'bk-start', 'bk-end'].forEach(id => {
      document.getElementById(id).oninput = () => {
        if (id === 'bk-qty') refreshTruckOptions();
        updateEstimate();
      };
    });
    updateEstimate();

    ColdLinkUI.openModal('booking-modal');
  }

  function bindBookingForm(onSuccess) {
    const form = document.getElementById('booking-request-form');
    if (!form) return;

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const booking = await ColdLinkAPI.createBooking({
          user_id: currentUser.user_id,
          availability_id: document.getElementById('bk-availability-id').value,
          truck_id: document.getElementById('bk-truck').value || null,
          crop: document.getElementById('bk-crop').value,
          quantity_tonnes: document.getElementById('bk-qty').value,
          start_date: document.getElementById('bk-start').value,
          end_date: document.getElementById('bk-end').value
        });
        ColdLinkUI.closeModal('booking-modal');
        ColdLinkUI.toast(`Booking ${booking.booking_id} requested! Waiting for owner confirmation.`);
        if (onSuccess) await onSuccess();
      } catch (err) {
        ColdLinkUI.toast(err.message || 'Booking failed.', true);
      }
    });
  }

  async function refreshFarmerDashboard() {
    const [bookings, payments] = await Promise.all([
      ColdLinkAPI.getMyBookings(currentUser.user_id),
      ColdLinkAPI.getMyPayments(currentUser.user_id)
    ]);

    const activeCount = bookings.filter(b => b.status === 'Requested' || b.status === 'Confirmed').length;
    const totalTonnes = bookings
      .filter(b => b.status !== 'Declined')
      .reduce((s, b) => s + Number(b.quantity_tonnes || 0), 0);
    const pendingBills = payments.filter(p => p.payment_status === 'Pending').length;
    const availHubs = (cachedOverview.facilities || []).length;

    document.getElementById('kpi-active-bookings').textContent = activeCount;
    document.getElementById('kpi-total-tonnes').textContent = totalTonnes + ' MT';
    document.getElementById('kpi-pending-bills').textContent = pendingBills;
    document.getElementById('kpi-available-hubs').textContent = availHubs;

    await ColdLinkBooking.renderMyBookingsTable(document.getElementById('farmer-bookings-tbody'), currentUser.user_id, bookings);
  }

  function getSearchFiltersFromDOM() {
    return {
      location: document.getElementById('fs-location')?.value || '',
      crop: document.getElementById('fs-crop')?.value || '',
      qty: document.getElementById('fs-qty')?.value || '',
      startDate: document.getElementById('fs-start')?.value || '',
      endDate: document.getElementById('fs-end')?.value || '',
      maxPrice: document.getElementById('fs-max-price')?.value || ''
    };
  }

  document.addEventListener('DOMContentLoaded', async () => {
    const page = document.body.dataset.page;
    if (page !== 'farmer-dashboard' && page !== 'search-storage') return;

    if (page === 'farmer-dashboard') {
      currentUser = ColdLinkUI.initDashboardShell('farmer-dashboard', 'Farmer Dashboard', ['Farmer']);
      if (!currentUser) return;
    } else {
      currentUser = ColdLinkUI.initDashboardShell('search-storage', 'Search Cold Storage', null);
    }

    // Pre-fill location from URL query if present
    const params = new URLSearchParams(window.location.search);
    const preLoc = params.get('location');
    if (preLoc && document.getElementById('fs-location')) {
      document.getElementById('fs-location').value = preLoc;
    }

    const resultsEl = document.getElementById('storage-results-grid');
    const loadAndRender = async () => {
      cachedOverview = await ColdLinkAPI.getPublicOverview();
      const filters = getSearchFiltersFromDOM();
      const matches = searchStorageSlots(filters);
      renderStorageResults(resultsEl, matches, filters);
      if (page === 'farmer-dashboard') await refreshFarmerDashboard();
    };

    const runFilterOnly = () => {
      const filters = getSearchFiltersFromDOM();
      const matches = searchStorageSlots(filters);
      renderStorageResults(resultsEl, matches, filters);
    };

    try {
      await loadAndRender();
    } catch (err) {
      ColdLinkUI.toast(err.message || 'Failed to load cold storage data.', true);
    }

    const searchForm = document.getElementById('storage-search-form');
    if (searchForm) {
      searchForm.addEventListener('submit', (e) => {
        e.preventDefault();
        runFilterOnly();
      });
    }

    const resetBtn = document.getElementById('fs-reset-btn');
    if (resetBtn && searchForm) {
      resetBtn.addEventListener('click', () => {
        searchForm.reset();
        runFilterOnly();
      });
    }

    bindBookingForm(async () => {
      await loadAndRender();
    });
  });
})();

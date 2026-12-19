/**
 * ColdLink - Booking Logic & My Bookings Table Renderer
 */

(function (window) {
  'use strict';

  function createBookingLocal({ user_id, availability_id, truck_id, crop, quantity_tonnes, start_date, end_date }) {
    const qty = Number(quantity_tonnes);
    if (!user_id || !availability_id || !crop || !qty || qty <= 0 || !start_date || !end_date) {
      return { ok: false, error: 'Please complete all booking details.' };
    }
    const today = window.ColdLinkUI.getTodayIso();
    if (start_date < today) {
      return { ok: false, error: `Start date cannot be earlier than today (${today}).` };
    }
    if (end_date < start_date) {
      return { ok: false, error: 'End date must be on or after start date.' };
    }

    const slot = ColdLinkDB.getAvailabilityById(availability_id);
    if (!slot) {
      return { ok: false, error: 'Selected availability slot not found.' };
    }
    if (slot.from_date && start_date < slot.from_date) {
      return { ok: false, error: `Start date must be on or after ${slot.from_date}.` };
    }
    if (slot.to_date && end_date > slot.to_date) {
      return { ok: false, error: `End date must be on or before ${slot.to_date}.` };
    }
    if (Number(slot.free_capacity_tonnes) < qty) {
      return { ok: false, error: `Only ${slot.free_capacity_tonnes} MT free in this slot.` };
    }

    if (truck_id) {
      const truck = ColdLinkDB.getTruckById(truck_id);
      if (!truck || truck.is_available === false) {
        return { ok: false, error: 'Selected truck is no longer available.' };
      }
      if (Number(truck.capacity_tonnes) < qty) {
        return { ok: false, error: `Selected truck (${truck.capacity_tonnes} MT) cannot carry ${qty} MT.` };
      }
    }

    const facility = ColdLinkDB.getFacilityById(slot.facility_id);
    if (facility && Array.isArray(facility.supported_crops) && facility.supported_crops.length && !facility.supported_crops.includes(crop)) {
      return {
        ok: false,
        error: `${facility.name} does not support ${crop}. Supported crops: ${facility.supported_crops.join(', ')}.`
      };
    }

    const bookings = ColdLinkDB.getBookings();
    const newBooking = {
      booking_id: ColdLinkDB.generateId('BKG'),
      user_id,
      availability_id,
      truck_id: truck_id || null,
      crop,
      quantity_tonnes: qty,
      start_date,
      end_date,
      status: 'Requested',
      facility_name: facility ? facility.name : undefined,
      facility_location: facility ? facility.location : undefined,
      price_per_tonne: facility ? facility.price_per_tonne : undefined
    };

    bookings.unshift(newBooking);
    ColdLinkDB.saveBookings(bookings);
    return { ok: true, booking: newBooking };
  }

  function getEnrichedBookingsForUser(userId) {
    const bookings = ColdLinkDB.getBookings().filter(b => b.user_id === userId);
    const availabilities = ColdLinkDB.getAvailability();
    const facilities = ColdLinkDB.getFacilities();
    const payments = ColdLinkDB.getPayments();
    const trucks = ColdLinkDB.getTrucks();

    return bookings.map(b => {
      const slot = availabilities.find(a => a.availability_id === b.availability_id) || {};
      const facility = facilities.find(f => f.facility_id === slot.facility_id) || {};
      const payment = payments.find(p => p.booking_id === b.booking_id) || null;
      const truck = b.truck_id ? trucks.find(t => t.truck_id === b.truck_id) : null;
      return {
        ...b,
        facility_name: facility.name || b.facility_name || 'Unknown Facility',
        facility_location: facility.location || b.facility_location || '',
        price_per_tonne: facility.price_per_tonne || b.price_per_tonne || 0,
        payment_status: payment ? payment.payment_status : '—',
        payment_id: payment ? payment.payment_id : null,
        truck_info: truck ? `${truck.truck_id} (${truck.route_from} → ${truck.route_to})` : 'Self / None'
      };
    });
  }

  async function renderMyBookingsTable(tbodyEl, userId, preloadedRows = null, onRefresh = null) {
    if (!tbodyEl) return [];
    const rows = preloadedRows || await ColdLinkAPI.getMyBookings(userId);
    if (!rows.length) {
      tbodyEl.innerHTML = `<tr><td colspan="9" style="text-align:center; padding:2rem;" class="text-muted">No bookings found yet. Search cold storage to request your first booking!</td></tr>`;
      return rows;
    }

    tbodyEl.innerHTML = rows.map(r => {
      const payBadge = r.payment_status === '—'
        ? '<span class="text-muted text-xs">Not Billed</span>'
        : ColdLinkUI.statusBadge(r.payment_status);

      const canCancel = r.status === 'Requested' || r.status === 'Confirmed';
      const cancelBtn = canCancel
        ? `<button type="button" class="btn btn-danger btn-sm" data-cancel-bk="${ColdLinkUI.escapeHtml(r.booking_id)}">Cancel</button>`
        : '';

      const actionHtml = r.payment_status === 'Pending'
        ? `<a href="payments.html" class="btn btn-primary btn-sm">Pay Bill</a>`
        : `<div class="flex items-center gap-1 flex-wrap"><span class="text-xs text-muted">${ColdLinkUI.escapeHtml(r.truck_info)}</span>${cancelBtn}</div>`;

      return `
        <tr>
          <td class="fw-600">${ColdLinkUI.escapeHtml(r.booking_id)}</td>
          <td>
            <div class="fw-600">${ColdLinkUI.escapeHtml(r.facility_name)}</div>
            <div class="text-xs text-muted">${ColdLinkUI.escapeHtml(r.facility_location)}</div>
          </td>
          <td>${ColdLinkUI.escapeHtml(r.crop)}</td>
          <td>${r.quantity_tonnes} MT</td>
          <td>${r.start_date}</td>
          <td>${r.end_date}</td>
          <td>${ColdLinkUI.statusBadge(r.status)}</td>
          <td>${payBadge}</td>
          <td>${actionHtml}</td>
        </tr>
      `;
    }).join('');

    tbodyEl.querySelectorAll('[data-cancel-bk]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const bookingId = btn.getAttribute('data-cancel-bk');
        if (!confirm(`Cancel booking ${bookingId}?`)) return;
        try {
          await ColdLinkAPI.bookingAction(bookingId, 'cancel');
          ColdLinkUI.toast(`Booking ${bookingId} cancelled.`);
          if (typeof onRefresh === 'function') {
            await onRefresh();
          } else {
            await renderMyBookingsTable(tbodyEl, userId);
          }
        } catch (err) {
          ColdLinkUI.toast(err.message || 'Failed to cancel booking.', true);
        }
      });
    });

    return rows;
  }

  window.ColdLinkBooking = {
    createBookingLocal,
    createBooking: (payload) => ColdLinkAPI.createBooking(payload),
    getEnrichedBookingsForUser: (userId) => ColdLinkAPI.getMyBookings(userId),
    renderMyBookingsTable
  };

  document.addEventListener('DOMContentLoaded', async () => {
    const myBookingsTbody = document.getElementById('my-bookings-tbody');
    if (myBookingsTbody && document.body.dataset.page === 'my-bookings') {
      const user = ColdLinkUI.initDashboardShell('my-bookings', 'My Bookings', ['Farmer']);
      if (!user) return;
      try {
        await renderMyBookingsTable(myBookingsTbody, user.user_id);
      } catch (err) {
        ColdLinkUI.toast(err.message || 'Failed to load bookings.', true);
      }
    }
  });
})(window);

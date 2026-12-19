/**
 * ColdLink - Cold Storage Owner Dashboard Logic
 */

(function () {
  'use strict';

  let currentUser = null;
  let dashboardState = { facilities: [], availability: [], bookings: [] };

  function renderKPIs() {
    const myFacilities = dashboardState.facilities;
    const mySlots = dashboardState.availability;
    const myBookings = dashboardState.bookings;

    const totalFreeCap = mySlots.reduce((sum, s) => sum + Number(s.free_capacity_tonnes || 0), 0);
    const pendingCount = myBookings.filter(b => b.status === 'Requested').length;

    document.getElementById('own-kpi-facilities').textContent = myFacilities.length;
    document.getElementById('own-kpi-capacity').textContent = totalFreeCap.toLocaleString('en-IN') + ' MT';
    document.getElementById('own-kpi-bookings').textContent = myBookings.length;
    document.getElementById('own-kpi-pending').textContent = pendingCount;
  }

  function renderFacilitiesTable() {
    const tbody = document.getElementById('owner-facilities-tbody');
    const facSelect = document.getElementById('slot-facility-id');
    const myFacilities = dashboardState.facilities;

    if (facSelect) {
      facSelect.innerHTML = myFacilities.length
        ? myFacilities.map(f => `<option value="${ColdLinkUI.escapeHtml(f.facility_id)}">${ColdLinkUI.escapeHtml(f.name)} (${ColdLinkUI.escapeHtml(f.location)} • Max ${f.capacity_tonnes} MT)</option>`).join('')
        : `<option value="">Add a facility first</option>`;
      const slotCapInput = document.getElementById('slot-cap');
      const selectedFac = myFacilities.find(f => f.facility_id === facSelect.value) || myFacilities[0];
      if (slotCapInput) {
        slotCapInput.max = selectedFac ? String(selectedFac.capacity_tonnes) : '';
      }
    }

    if (!myFacilities.length) {
      tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; padding:1.5rem;" class="text-muted">No facilities added yet. Click "+ Add Facility" to get started.</td></tr>`;
      return;
    }

    tbody.innerHTML = myFacilities.map(f => `
      <tr>
        <td>
          <div class="fw-600">${ColdLinkUI.escapeHtml(f.name)}</div>
          <div class="text-xs text-muted">${ColdLinkUI.escapeHtml(f.facility_id)}</div>
        </td>
        <td>${ColdLinkUI.escapeHtml(f.location)}</td>
        <td>${f.capacity_tonnes} MT</td>
        <td>${ColdLinkUI.escapeHtml(f.temperature_range)}</td>
        <td class="fw-600">${ColdLinkUI.formatINR(f.price_per_tonne)}/t/day</td>
        <td>
          <div class="flex gap-1">
            <button type="button" class="btn btn-outline btn-sm" data-edit-fac="${ColdLinkUI.escapeHtml(f.facility_id)}">Edit</button>
            <button type="button" class="btn btn-danger btn-sm" data-del-fac="${ColdLinkUI.escapeHtml(f.facility_id)}">Delete</button>
          </div>
        </td>
      </tr>
    `).join('');

    tbody.querySelectorAll('[data-edit-fac]').forEach(btn => {
      btn.addEventListener('click', () => openFacilityModal(btn.getAttribute('data-edit-fac')));
    });

    tbody.querySelectorAll('[data-del-fac]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-del-fac');
        if (!confirm('Delete this facility and its availability slots?')) return;
        try {
          await ColdLinkAPI.deleteFacility(id);
          ColdLinkUI.toast('Facility deleted.');
          await refreshAll();
        } catch (err) {
          ColdLinkUI.toast(err.message || 'Cannot delete facility.', true);
        }
      });
    });
  }

  function renderAvailabilityTable() {
    const tbody = document.getElementById('owner-slots-tbody');
    const myFacMap = Object.fromEntries(dashboardState.facilities.map(f => [f.facility_id, f]));
    const mySlots = dashboardState.availability.filter(a => myFacMap[a.facility_id]);

    if (!mySlots.length) {
      tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; padding:1.5rem;" class="text-muted">No availability slots published yet.</td></tr>`;
      return;
    }

    tbody.innerHTML = mySlots.map(s => `
      <tr>
        <td class="fw-600">${ColdLinkUI.escapeHtml(s.availability_id)}</td>
        <td>${ColdLinkUI.escapeHtml(myFacMap[s.facility_id].name)}</td>
        <td>${s.from_date}</td>
        <td>${s.to_date}</td>
        <td class="fw-600 text-primary">${s.free_capacity_tonnes} MT</td>
        <td>
          <button type="button" class="btn btn-danger btn-sm" data-del-slot="${ColdLinkUI.escapeHtml(s.availability_id)}">Remove</button>
        </td>
      </tr>
    `).join('');

    tbody.querySelectorAll('[data-del-slot]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-del-slot');
        if (!confirm(`Remove availability slot ${id}?`)) return;
        try {
          await ColdLinkAPI.deleteAvailability(id);
          ColdLinkUI.toast('Availability slot removed.');
          await refreshAll();
        } catch (err) {
          ColdLinkUI.toast(err.message || 'Cannot remove slot.', true);
        }
      });
    });
  }

  function renderBookingsTable() {
    const tbody = document.getElementById('owner-bookings-tbody');
    const myFacMap = Object.fromEntries(dashboardState.facilities.map(f => [f.facility_id, f]));
    const mySlotMap = Object.fromEntries(dashboardState.availability.map(s => [s.availability_id, s]));
    const myBookings = dashboardState.bookings;

    if (!myBookings.length) {
      tbody.innerHTML = `<tr><td colspan="8" style="text-align:center; padding:1.5rem;" class="text-muted">No farmer booking requests received yet.</td></tr>`;
      return;
    }

    tbody.innerHTML = myBookings.map(b => {
      const slot = mySlotMap[b.availability_id];
      const facility = slot ? myFacMap[slot.facility_id] : null;
      const facilityName = (facility && facility.name) || b.facility_name || 'Facility';

      let actions = '';
      if (b.status === 'Requested') {
        actions = `
          <button type="button" class="btn btn-primary btn-sm" data-confirm-bk="${ColdLinkUI.escapeHtml(b.booking_id)}">Confirm</button>
          <button type="button" class="btn btn-danger btn-sm" data-decline-bk="${ColdLinkUI.escapeHtml(b.booking_id)}">Decline</button>
        `;
      } else if (b.status === 'Confirmed') {
        actions = `<button type="button" class="btn btn-dark btn-sm" data-complete-bk="${ColdLinkUI.escapeHtml(b.booking_id)}">Mark Completed</button>`;
      } else {
        actions = `<span class="text-xs text-muted">No action needed</span>`;
      }

      return `
        <tr>
          <td class="fw-600">${ColdLinkUI.escapeHtml(b.booking_id)}</td>
          <td>
            <div class="fw-600">${ColdLinkUI.escapeHtml(b.farmer_name || b.user_id)}</div>
            <div class="text-xs text-muted">${ColdLinkUI.escapeHtml(b.farmer_phone || '')}</div>
          </td>
          <td>${ColdLinkUI.escapeHtml(facilityName)}</td>
          <td>${ColdLinkUI.escapeHtml(b.crop)}</td>
          <td>${b.quantity_tonnes} MT</td>
          <td>${b.start_date} to ${b.end_date}</td>
          <td>${ColdLinkUI.statusBadge(b.status)}</td>
          <td><div class="flex gap-1">${actions}</div></td>
        </tr>
      `;
    }).join('');

    tbody.querySelectorAll('[data-confirm-bk]').forEach(btn => {
      btn.addEventListener('click', () => handleBookingAction(btn.getAttribute('data-confirm-bk'), 'confirm'));
    });

    tbody.querySelectorAll('[data-decline-bk]').forEach(btn => {
      btn.addEventListener('click', () => handleBookingAction(btn.getAttribute('data-decline-bk'), 'decline'));
    });

    tbody.querySelectorAll('[data-complete-bk]').forEach(btn => {
      btn.addEventListener('click', () => handleBookingAction(btn.getAttribute('data-complete-bk'), 'complete'));
    });
  }

  async function handleBookingAction(bookingId, action) {
    try {
      const res = await ColdLinkAPI.bookingAction(bookingId, action);
      if (action === 'confirm') {
        ColdLinkUI.toast(`Booking ${bookingId} confirmed!`);
      } else if (action === 'decline') {
        ColdLinkUI.toast(`Booking ${bookingId} declined.`);
      } else if (res.amount !== undefined) {
        ColdLinkUI.toast(`Booking ${bookingId} completed & bill of ${ColdLinkUI.formatINR(res.amount)} generated!`);
      } else {
        ColdLinkUI.toast(`Booking ${bookingId} marked completed.`);
      }
      await refreshAll();
    } catch (err) {
      ColdLinkUI.toast(err.message || 'Booking action failed.', true);
    }
  }

  function openFacilityModal(facilityId = null) {
    const form = document.getElementById('facility-form');
    form.reset();
    document.getElementById('fac-id').value = facilityId || '';
    document.getElementById('fac-modal-title').textContent = facilityId ? 'Edit Cold Storage Facility' : 'Add Cold Storage Facility';

    const cropCheckboxes = document.querySelectorAll('input[name="fac-crops"]');
    const defaultCrops = ['Onion', 'Mango', 'Tomato', 'Potato', 'Grapes'];

    if (facilityId) {
      const f = dashboardState.facilities.find(x => x.facility_id === facilityId);
      if (f) {
        document.getElementById('fac-name').value = f.name;
        document.getElementById('fac-location').value = f.location;
        document.getElementById('fac-lat').value = f.latitude;
        document.getElementById('fac-lng').value = f.longitude;
        document.getElementById('fac-cap').value = f.capacity_tonnes;
        document.getElementById('fac-temp').value = f.temperature_range;
        document.getElementById('fac-price').value = f.price_per_tonne;
        const crops = Array.isArray(f.supported_crops) ? f.supported_crops : defaultCrops;
        cropCheckboxes.forEach(cb => { cb.checked = crops.includes(cb.value); });
      }
    } else {
      cropCheckboxes.forEach(cb => { cb.checked = true; });
    }
    ColdLinkUI.openModal('facility-modal');
  }

  function bindForms() {
    document.getElementById('add-facility-btn').addEventListener('click', () => openFacilityModal(null));

    document.getElementById('facility-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const id = document.getElementById('fac-id').value;
      const selectedCrops = Array.from(document.querySelectorAll('input[name="fac-crops"]:checked')).map(cb => cb.value);
      const payload = {
        name: document.getElementById('fac-name').value.trim(),
        location: document.getElementById('fac-location').value,
        latitude: document.getElementById('fac-lat').value.trim() || '15.3647',
        longitude: document.getElementById('fac-lng').value.trim() || '75.1240',
        capacity_tonnes: Number(document.getElementById('fac-cap').value),
        temperature_range: document.getElementById('fac-temp').value.trim(),
        price_per_tonne: Number(document.getElementById('fac-price').value),
        supported_crops: selectedCrops.length ? selectedCrops : ['Onion', 'Mango', 'Tomato', 'Potato', 'Grapes']
      };

      try {
        await ColdLinkAPI.saveFacility(id || null, payload, currentUser.user_id);
        ColdLinkUI.toast(id ? 'Facility updated.' : 'New cold storage facility added!');
        ColdLinkUI.closeModal('facility-modal');
        await refreshAll();
      } catch (err) {
        ColdLinkUI.toast(err.message || 'Failed to save facility.', true);
      }
    });

    const facSelectEl = document.getElementById('slot-facility-id');
    const slotCapEl = document.getElementById('slot-cap');
    if (facSelectEl && slotCapEl) {
      facSelectEl.addEventListener('change', () => {
        const fac = dashboardState.facilities.find(f => f.facility_id === facSelectEl.value);
        slotCapEl.max = fac ? String(fac.capacity_tonnes) : '';
      });
    }

    const slotFromEl = document.getElementById('slot-from');
    const slotToEl = document.getElementById('slot-to');
    ColdLinkUI.bindDateRangeInputs(slotFromEl, slotToEl, { minDate: ColdLinkUI.getTodayIso() });

    document.getElementById('availability-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const facility_id = document.getElementById('slot-facility-id').value;
      const from_date = slotFromEl.value;
      const to_date = slotToEl.value;
      const free_capacity_tonnes = Number(document.getElementById('slot-cap').value);
      const today = ColdLinkUI.getTodayIso();

      if (!facility_id) {
        ColdLinkUI.toast('Please add a cold storage facility first.', true);
        return;
      }
      if (from_date < today) {
        ColdLinkUI.toast(`From Date cannot be earlier than today (${today}).`, true);
        return;
      }
      if (to_date < from_date) {
        ColdLinkUI.toast('To Date must be on or after From Date.', true);
        return;
      }
      const selectedFac = dashboardState.facilities.find(f => f.facility_id === facility_id);
      if (selectedFac && free_capacity_tonnes > Number(selectedFac.capacity_tonnes)) {
        ColdLinkUI.toast(`Free capacity (${free_capacity_tonnes} MT) cannot exceed facility capacity (${selectedFac.capacity_tonnes} MT).`, true);
        return;
      }
      const overlap = dashboardState.availability.find(s =>
        s.facility_id === facility_id &&
        s.from_date <= to_date &&
        s.to_date >= from_date
      );
      if (overlap) {
        ColdLinkUI.toast(`Date range overlaps with existing slot ${overlap.availability_id} (${overlap.from_date} to ${overlap.to_date}).`, true);
        return;
      }

      try {
        await ColdLinkAPI.addAvailability({
          facility_id,
          from_date,
          to_date,
          free_capacity_tonnes
        });
        e.target.reset();
        ColdLinkUI.bindDateRangeInputs(slotFromEl, slotToEl, { minDate: ColdLinkUI.getTodayIso() });
        ColdLinkUI.toast('Storage availability slot added!');
        await refreshAll();
      } catch (err) {
        ColdLinkUI.toast(err.message || 'Failed to publish slot.', true);
      }
    });
  }

  async function refreshAll() {
    try {
      dashboardState = await ColdLinkAPI.getOwnerDashboard(currentUser.user_id);
      renderKPIs();
      renderFacilitiesTable();
      renderAvailabilityTable();
      renderBookingsTable();
    } catch (err) {
      ColdLinkUI.toast(err.message || 'Failed to load owner dashboard.', true);
    }
  }

  document.addEventListener('DOMContentLoaded', async () => {
    currentUser = ColdLinkUI.initDashboardShell('owner-dashboard', 'Cold Storage Owner Dashboard', ['Owner']);
    if (!currentUser) return;
    bindForms();
    await refreshAll();
  });
})();

/**
 * ColdLink - Transporter Dashboard & Public Trucks Directory
 */

(function () {
  'use strict';

  let currentUser = null;
  let myTrucks = [];

  async function renderTransporterDashboard() {
    let assignedBookings = [];
    try {
      [myTrucks, assignedBookings] = await Promise.all([
        ColdLinkAPI.getTransporterTrucks(currentUser.user_id),
        ColdLinkAPI.getTransporterBookings(currentUser.user_id)
      ]);
    } catch (err) {
      ColdLinkUI.toast(err.message || 'Failed to load trucks.', true);
      return;
    }
    renderAssignedBookings(assignedBookings);
    const trucks = myTrucks;
    const availableCount = trucks.filter(t => t.is_available !== false).length;
    const totalCap = trucks.reduce((sum, t) => sum + Number(t.capacity_tonnes || 0), 0);

    document.getElementById('trn-kpi-total').textContent = trucks.length;
    document.getElementById('trn-kpi-available').textContent = availableCount;
    document.getElementById('trn-kpi-capacity').textContent = totalCap + ' MT';

    const tbody = document.getElementById('transporter-trucks-tbody');
    if (!trucks.length) {
      tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; padding:1.5rem;" class="text-muted">No trucks listed yet. Add your first refrigerated truck above.</td></tr>`;
      return;
    }

    tbody.innerHTML = trucks.map(t => {
      const avail = t.is_available !== false;
      return `
        <tr>
          <td class="fw-600">${ColdLinkUI.escapeHtml(t.truck_id)}</td>
          <td>${t.capacity_tonnes} MT</td>
          <td>${ColdLinkUI.escapeHtml(t.route_from)} &rarr; ${ColdLinkUI.escapeHtml(t.route_to)}</td>
          <td>${ColdLinkUI.escapeHtml(t.contact_number)}</td>
          <td>
            <button type="button" class="badge ${avail ? 'badge-available' : 'badge-unavailable'}" style="border:none; cursor:pointer;" data-toggle-avail="${ColdLinkUI.escapeHtml(t.truck_id)}">
              ${avail ? 'Available' : 'On Trip / Busy'}
            </button>
          </td>
          <td>
            <div class="flex gap-1">
              <button type="button" class="btn btn-outline btn-sm" data-edit-trk="${ColdLinkUI.escapeHtml(t.truck_id)}">Edit</button>
              <button type="button" class="btn btn-danger btn-sm" data-del-trk="${ColdLinkUI.escapeHtml(t.truck_id)}">Delete</button>
            </div>
          </td>
        </tr>
      `;
    }).join('');

    tbody.querySelectorAll('[data-toggle-avail]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-toggle-avail');
        try {
          const updated = await ColdLinkAPI.toggleTruckAvailability(id);
          ColdLinkUI.toast(`Truck ${id} marked ${updated.is_available ? 'Available' : 'Unavailable'}.`);
          await renderTransporterDashboard();
        } catch (err) {
          ColdLinkUI.toast(err.message || 'Failed to update availability.', true);
        }
      });
    });

    tbody.querySelectorAll('[data-edit-trk]').forEach(btn => {
      btn.addEventListener('click', () => openTruckModal(btn.getAttribute('data-edit-trk')));
    });

    tbody.querySelectorAll('[data-del-trk]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-del-trk');
        if (!confirm(`Delete truck ${id}?`)) return;
        try {
          await ColdLinkAPI.deleteTruck(id);
          ColdLinkUI.toast(`Truck ${id} deleted.`);
          await renderTransporterDashboard();
        } catch (err) {
          ColdLinkUI.toast(err.message || 'Failed to delete truck.', true);
        }
      });
    });
  }

  function renderAssignedBookings(bookings) {
    const tbody = document.getElementById('transporter-bookings-tbody');
    if (!tbody) return;
    if (!bookings.length) {
      tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding:1.5rem;" class="text-muted">No farmer bookings assigned to your trucks yet.</td></tr>`;
      return;
    }
    tbody.innerHTML = bookings.map(b => `
      <tr>
        <td class="fw-600">${ColdLinkUI.escapeHtml(b.booking_id)}</td>
        <td>
          <div class="fw-600">${ColdLinkUI.escapeHtml(b.truck_id)}</div>
          <div class="text-xs text-muted">${ColdLinkUI.escapeHtml(b.truck_route || '')}</div>
        </td>
        <td>
          <div class="fw-600">${ColdLinkUI.escapeHtml(b.farmer_name)}</div>
          <div class="text-xs text-muted">${ColdLinkUI.escapeHtml(b.farmer_phone || '')}</div>
        </td>
        <td>
          <div class="fw-600">${ColdLinkUI.escapeHtml(b.facility_name)}</div>
          <div class="text-xs text-muted">${ColdLinkUI.escapeHtml(b.facility_location || '')}</div>
        </td>
        <td>${ColdLinkUI.escapeHtml(b.crop)} (${b.quantity_tonnes} MT)</td>
        <td>${b.start_date} to ${b.end_date}</td>
        <td>${ColdLinkUI.statusBadge(b.status)}</td>
      </tr>
    `).join('');
  }

  function openTruckModal(truckId = null) {
    const form = document.getElementById('truck-form');
    form.reset();
    document.getElementById('trk-edit-mode').value = truckId || '';
    document.getElementById('trk-modal-title').textContent = truckId ? 'Edit Truck Details' : 'Add Refrigerated Truck';
    const idInput = document.getElementById('trk-id');

    if (truckId) {
      const t = myTrucks.find(x => x.truck_id === truckId);
      if (t) {
        idInput.value = t.truck_id;
        idInput.readOnly = true;
        document.getElementById('trk-cap').value = t.capacity_tonnes;
        document.getElementById('trk-from').value = t.route_from;
        document.getElementById('trk-to').value = t.route_to;
        document.getElementById('trk-phone').value = t.contact_number;
      }
    } else {
      idInput.readOnly = false;
      document.getElementById('trk-phone').value = currentUser.phone || '';
    }
    ColdLinkUI.openModal('truck-modal');
  }

  function bindTransporterForms() {
    document.getElementById('add-truck-btn').addEventListener('click', () => openTruckModal(null));

    document.getElementById('truck-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const editId = document.getElementById('trk-edit-mode').value;
      const truck_id = document.getElementById('trk-id').value.trim().toUpperCase();
      const capacity_tonnes = Number(document.getElementById('trk-cap').value);
      const route_from = document.getElementById('trk-from').value;
      const route_to = document.getElementById('trk-to').value;
      const contact_number = document.getElementById('trk-phone').value.trim();

      try {
        await ColdLinkAPI.saveTruck(editId || null, {
          truck_id,
          capacity_tonnes,
          route_from,
          route_to,
          contact_number
        }, currentUser.user_id);
        ColdLinkUI.toast(editId ? `Truck ${editId} updated!` : `Truck ${truck_id} added!`);
        ColdLinkUI.closeModal('truck-modal');
        await renderTransporterDashboard();
      } catch (err) {
        ColdLinkUI.toast(err.message || 'Failed to save truck.', true);
      }
    });
  }

  async function renderPublicTrucks() {
    const grid = document.getElementById('public-trucks-grid');
    if (!grid) return;

    const fromFilter = (document.getElementById('trk-filter-from')?.value || '').toLowerCase();
    const toFilter = (document.getElementById('trk-filter-to')?.value || '').toLowerCase();
    const minCap = Number(document.getElementById('trk-filter-cap')?.value || 0);

    let overview;
    try {
      overview = await ColdLinkAPI.getPublicOverview();
    } catch (err) {
      ColdLinkUI.toast(err.message || 'Failed to load trucks.', true);
      return;
    }

    const transporters = overview.transporters || {};
    const trucks = (overview.trucks || []).filter(t => {
      if (fromFilter && !t.route_from.toLowerCase().includes(fromFilter)) return false;
      if (toFilter && !t.route_to.toLowerCase().includes(toFilter)) return false;
      if (minCap && Number(t.capacity_tonnes) < minCap) return false;
      return true;
    });

    if (!trucks.length) {
      grid.innerHTML = `<div class="empty-state" style="grid-column:1/-1;">No refrigerated trucks match your route or capacity filters.</div>`;
      return;
    }

    grid.innerHTML = trucks.map(t => {
      const transporter = transporters[t.transporter_id] || { name: 'Verified Transporter', district: '' };
      const avail = t.is_available !== false;
      return `
        <div class="card card-hover">
          <div class="card-header">
            <div>
              <h3 class="card-title">${ColdLinkUI.escapeHtml(t.truck_id)}</h3>
              <div class="text-sm text-muted">${ColdLinkUI.escapeHtml(transporter.name)}</div>
            </div>
            <span class="badge ${avail ? 'badge-available' : 'badge-unavailable'}">${avail ? 'Available' : 'Busy'}</span>
          </div>
          <div class="facility-meta">
            <div><span class="text-muted">Route:</span><br/><strong>${ColdLinkUI.escapeHtml(t.route_from)} &rarr; ${ColdLinkUI.escapeHtml(t.route_to)}</strong></div>
            <div><span class="text-muted">Capacity:</span><br/><strong>${t.capacity_tonnes} Tonnes</strong></div>
          </div>
          <div class="flex items-center justify-between flex-wrap gap-1 mt-2">
            <span class="text-sm text-muted">📞 ${ColdLinkUI.escapeHtml(t.contact_number)}</span>
            <button type="button" class="btn btn-primary btn-sm" data-contact-trk="${ColdLinkUI.escapeHtml(t.truck_id)}">Contact Transporter</button>
          </div>
        </div>
      `;
    }).join('');

    grid.querySelectorAll('[data-contact-trk]').forEach(btn => {
      btn.addEventListener('click', () => {
        const tid = btn.getAttribute('data-contact-trk');
        const t = trucks.find(x => x.truck_id === tid);
        if (!t) return;
        const transporter = transporters[t.transporter_id] || { name: 'Transporter' };
        document.getElementById('contact-trk-name').textContent = transporter.name;
        document.getElementById('contact-trk-id').textContent = t.truck_id;
        document.getElementById('contact-trk-route').textContent = `${t.route_from} → ${t.route_to} (${t.capacity_tonnes} MT)`;
        document.getElementById('contact-trk-phone').textContent = t.contact_number;
        document.getElementById('contact-trk-call').href = `tel:${t.contact_number}`;
        ColdLinkUI.openModal('contact-truck-modal');
      });
    });
  }

  document.addEventListener('DOMContentLoaded', async () => {
    const page = document.body.dataset.page;
    if (page === 'transporter-dashboard') {
      currentUser = ColdLinkUI.initDashboardShell('transporter-dashboard', 'Transporter Dashboard', ['Transporter']);
      if (!currentUser) return;
      bindTransporterForms();
      await renderTransporterDashboard();
    } else if (page === 'trucks') {
      currentUser = ColdLinkUI.initDashboardShell('trucks', 'Refrigerated Trucks Directory', null);
      await renderPublicTrucks();
      const filterForm = document.getElementById('trucks-filter-form');
      if (filterForm) {
        filterForm.addEventListener('submit', (e) => {
          e.preventDefault();
          renderPublicTrucks();
        });
        document.getElementById('trk-filter-reset').addEventListener('click', () => {
          filterForm.reset();
          renderPublicTrucks();
        });
      }
    }
  });
})();

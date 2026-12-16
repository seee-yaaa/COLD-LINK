import { useCallback, useEffect, useState } from 'react';
import { coldlinkApi } from '../api/client.js';
import { DashboardLayout } from '../components/DashboardLayout.jsx';
import { BoxIcon, CheckIcon, TruckIcon } from '../components/Icons.jsx';
import { ConfirmModal } from '../components/ConfirmModal.jsx';
import { Modal } from '../components/Modal.jsx';
import { ErrorBanner, LoadingState } from '../components/StateViews.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { DISTRICTS } from '../utils/formatters.js';

export function TransporterDashboardPage() {
  const { user } = useAuth();
  const { showToast } = useToast();

  const [trucks, setTrucks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState('');
  const [deletingTruck, setDeletingTruck] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editId, setEditId] = useState('');
  const [truckId, setTruckId] = useState('');
  const [capacityTonnes, setCapacityTonnes] = useState('');
  const [routeFrom, setRouteFrom] = useState('Hubli');
  const [routeTo, setRouteTo] = useState('Bengaluru');
  const [contactNumber, setContactNumber] = useState('');
  const [saving, setSaving] = useState(false);

  const loadTrucks = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await coldlinkApi.getTransporterTrucks();
      setTrucks(res.trucks || []);
    } catch (err) {
      setError(err.message || 'Failed to load trucks.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadTrucks();
  }, [loadTrucks]);

  const availableCount = trucks.filter((t) => t.is_available !== false && !t.reserved_booking_id).length;
  const totalCap = trucks.reduce((sum, t) => sum + Number(t.capacity_tonnes || 0), 0);

  const openTruckModal = (truck = null) => {
    if (truck) {
      setEditId(truck.truck_id);
      setTruckId(truck.truck_id);
      setCapacityTonnes(String(truck.capacity_tonnes));
      setRouteFrom(truck.route_from);
      setRouteTo(truck.route_to);
      setContactNumber(truck.contact_number);
    } else {
      setEditId('');
      setTruckId('');
      setCapacityTonnes('');
      setRouteFrom('Hubli');
      setRouteTo('Bengaluru');
      setContactNumber(user?.phone || '');
    }
    setModalOpen(true);
  };

  const handleSaveTruck = async (e) => {
    e.preventDefault();
    if (routeFrom === routeTo) {
      showToast('Route From and Route To must be different districts.', true);
      return;
    }

    setSaving(true);
    const payload = {
      truck_id: truckId.trim().toUpperCase(),
      capacity_tonnes: Number(capacityTonnes),
      route_from: routeFrom,
      route_to: routeTo,
      contact_number: contactNumber.trim()
    };

    try {
      if (editId) {
        await coldlinkApi.updateTruck(editId, payload);
        showToast(`Truck ${editId} updated!`);
      } else {
        await coldlinkApi.createTruck(payload);
        showToast(`Truck ${payload.truck_id} added!`);
      }
      setModalOpen(false);
      await loadTrucks();
    } catch (err) {
      showToast(err.message || 'Failed to save truck.', true);
    } finally {
      setSaving(false);
    }
  };

  const handleToggle = async (id) => {
    setBusyId(id);
    try {
      const res = await coldlinkApi.toggleTruckAvailability(id);
      const isAvail = res?.truck?.is_available ?? res?.is_available;
      showToast(`Truck ${id} marked ${isAvail ? 'Available' : 'Unavailable'}.`);
      await loadTrucks();
    } catch (err) {
      showToast(err.message || 'Failed to update availability.', true);
    } finally {
      setBusyId('');
    }
  };

  const handleDelete = (id) => {
    setConfirmDeleteId(id);
  };

  const executeDeleteTruck = async () => {
    if (!confirmDeleteId || deletingTruck) return;
    setDeletingTruck(true);
    setBusyId(confirmDeleteId);
    try {
      await coldlinkApi.deleteTruck(confirmDeleteId);
      showToast(`Truck ${confirmDeleteId} deleted.`);
      setConfirmDeleteId('');
      await loadTrucks();
    } catch (err) {
      showToast(err.message || 'Failed to delete truck.', true);
    } finally {
      setDeletingTruck(false);
      setBusyId('');
    }
  };

  return (
    <DashboardLayout title="Transporter Dashboard">
      {error ? <div className="mb-3"><ErrorBanner message={error} onRetry={loadTrucks} /></div> : null}

      {/* KPIs */}
      <div className="grid-3 mb-3">
        <div className="kpi-card">
          <div>
            <div className="kpi-label">Listed Trucks</div>
            <div className="kpi-value">{trucks.length}</div>
          </div>
          <div className="kpi-icon"><TruckIcon /></div>
        </div>
        <div className="kpi-card">
          <div>
            <div className="kpi-label">Available Now</div>
            <div className="kpi-value">{availableCount}</div>
          </div>
          <div className="kpi-icon"><CheckIcon /></div>
        </div>
        <div className="kpi-card">
          <div>
            <div className="kpi-label">Total Fleet Capacity</div>
            <div className="kpi-value">{totalCap} MT</div>
          </div>
          <div className="kpi-icon"><BoxIcon /></div>
        </div>
      </div>

      {/* Fleet Table */}
      <section className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">My Refrigerated Trucks</h2>
            <p className="text-sm text-muted">
              Click the availability badge to toggle whether farmers can book your truck
            </p>
          </div>
          <button type="button" className="btn btn-primary" onClick={() => openTruckModal(null)}>
            + Add Truck
          </button>
        </div>

        {loading ? (
          <LoadingState message="Loading your fleet..." />
        ) : (
          <div className="table-responsive">
            <table className="table">
              <thead>
                <tr>
                  <th>Truck ID</th>
                  <th>Capacity</th>
                  <th>Route</th>
                  <th>Contact Number</th>
                  <th>Availability</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {!trucks.length ? (
                  <tr>
                    <td colSpan={6} style={{ textAlign: 'center', padding: '1.5rem' }} className="text-muted">
                      No trucks listed yet. Add your first refrigerated truck above.
                    </td>
                  </tr>
                ) : (
                  trucks.map((t) => {
                    const isReserved = Boolean(t.reserved_booking_id);
                    const avail = t.is_available !== false && !isReserved;
                    const isBusy = busyId === t.truck_id;

                    return (
                      <tr key={t.truck_id}>
                        <td className="fw-600">{t.truck_id}</td>
                        <td>{t.capacity_tonnes} MT</td>
                        <td>{t.route_from} → {t.route_to}</td>
                        <td>{t.contact_number}</td>
                        <td>
                          <button
                            type="button"
                            className={`badge badge-button ${avail ? 'badge-available' : 'badge-unavailable'}`}
                            disabled={isBusy || isReserved}
                            title={isReserved ? `Reserved by ${t.reserved_booking_id}` : 'Toggle availability'}
                            onClick={() => handleToggle(t.truck_id)}
                          >
                            {isReserved ? `Reserved (${t.reserved_booking_id})` : avail ? 'Available' : 'On Trip / Busy'}
                          </button>
                        </td>
                        <td>
                          <div className="flex gap-1">
                            <button
                              type="button"
                              className="btn btn-outline btn-sm"
                              disabled={isBusy || isReserved}
                              onClick={() => openTruckModal(t)}
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              disabled={isBusy || isReserved}
                              onClick={() => handleDelete(t.truck_id)}
                            >
                              Delete
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <Modal
        isOpen={modalOpen}
        title={editId ? 'Edit Truck Details' : 'Add Refrigerated Truck'}
        onClose={() => setModalOpen(false)}
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setModalOpen(false)} disabled={saving}>
              Cancel
            </button>
            <button type="submit" form="truck-form" className="btn btn-primary" disabled={saving}>
              {saving ? 'Saving...' : 'Save Truck'}
            </button>
          </>
        }
      >
        <form id="truck-form" className="flex flex-col gap-2" onSubmit={handleSaveTruck}>
          <div className="form-grid-2">
            <div className="form-group">
              <label className="form-label" htmlFor="trk-id">Truck ID / Reg. Number</label>
              <input
                id="trk-id"
                type="text"
                className="form-control"
                placeholder="e.g. KA-25-TR-9001"
                value={truckId}
                onChange={(e) => setTruckId(e.target.value)}
                readOnly={Boolean(editId)}
                required
              />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="trk-cap">Capacity (Tonnes)</label>
              <input
                id="trk-cap"
                type="number"
                className="form-control"
                min="1"
                placeholder="e.g. 14"
                value={capacityTonnes}
                onChange={(e) => setCapacityTonnes(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="form-grid-2">
            <div className="form-group">
              <label className="form-label" htmlFor="trk-from">Route From</label>
              <select
                id="trk-from"
                className="form-control"
                value={routeFrom}
                onChange={(e) => setRouteFrom(e.target.value)}
                required
              >
                {DISTRICTS.map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="trk-to">Route To</label>
              <select
                id="trk-to"
                className="form-control"
                value={routeTo}
                onChange={(e) => setRouteTo(e.target.value)}
                required
              >
                {DISTRICTS.map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="trk-phone">Contact Number</label>
            <input
              id="trk-phone"
              type="tel"
              className="form-control"
              placeholder="10-digit driver/dispatch number"
              value={contactNumber}
              onChange={(e) => setContactNumber(e.target.value)}
              required
            />
          </div>
        </form>
      </Modal>

      <ConfirmModal
        isOpen={Boolean(confirmDeleteId)}
        title="Delete Refrigerated Truck"
        message={`Delete truck ${confirmDeleteId}? Unreserved trucks will be removed from listings while historical booking snapshots remain preserved.`}
        confirmLabel="Delete Truck"
        busy={deletingTruck}
        onConfirm={executeDeleteTruck}
        onCancel={() => {
          if (!deletingTruck) setConfirmDeleteId('');
        }}
      />
    </DashboardLayout>
  );
}

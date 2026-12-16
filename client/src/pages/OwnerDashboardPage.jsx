import { useCallback, useEffect, useState } from 'react';
import { coldlinkApi } from '../api/client.js';
import { DashboardLayout } from '../components/DashboardLayout.jsx';
import { BoxIcon, CalendarIcon, ClockIcon, WarehouseIcon } from '../components/Icons.jsx';
import { ConfirmModal } from '../components/ConfirmModal.jsx';
import { Modal } from '../components/Modal.jsx';
import { ErrorBanner, LoadingState } from '../components/StateViews.jsx';
import { StatusBadge } from '../components/StatusBadge.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { CROPS, DISTRICTS, formatINR } from '../utils/formatters.js';

const EMPTY_FACILITY_FORM = {
  facility_id: '',
  name: '',
  location: 'Hubli',
  capacity_tonnes: '',
  latitude: '15.3647',
  longitude: '75.1240',
  temperature_range: '',
  price_per_tonne: '',
  supported_crops: [...CROPS]
};

export function OwnerDashboardPage() {
  const { showToast } = useToast();
  const [dashboard, setDashboard] = useState({ facilities: [], availability: [], bookings: [] });
  const [ownerBills, setOwnerBills] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Facility modal state
  const [facModalOpen, setFacModalOpen] = useState(false);
  const [facForm, setFacForm] = useState(EMPTY_FACILITY_FORM);
  const [savingFacility, setSavingFacility] = useState(false);

  // Add availability form state
  const [slotFacilityId, setSlotFacilityId] = useState('');
  const [slotFrom, setSlotFrom] = useState('');
  const [slotTo, setSlotTo] = useState('');
  const [slotCap, setSlotCap] = useState('');
  const [savingSlot, setSavingSlot] = useState(false);

  // Edit availability modal state
  const [editingSlot, setEditingSlot] = useState(null);
  const [editSlotFrom, setEditSlotFrom] = useState('');
  const [editSlotTo, setEditSlotTo] = useState('');
  const [editSlotCap, setEditSlotCap] = useState('');
  const [updatingSlot, setUpdatingSlot] = useState(false);

  const [busyId, setBusyId] = useState('');
  const [confirmAction, setConfirmAction] = useState(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  // Payment report rejection modal state
  const [rejectModalBill, setRejectModalBill] = useState(null);
  const [rejectReason, setRejectReason] = useState('');
  const [rejectError, setRejectError] = useState('');
  const [rejecting, setRejecting] = useState(false);

  const refreshAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [dashRes, billsRes] = await Promise.all([
        coldlinkApi.getOwnerDashboard(),
        coldlinkApi.getOwnerPayments()
      ]);
      const facilities = dashRes.facilities || [];
      setDashboard({
        facilities,
        availability: dashRes.availability || [],
        bookings: dashRes.bookings || []
      });
      setOwnerBills(billsRes.bills || []);
      setSlotFacilityId((prev) =>
        facilities.some((f) => f.facility_id === prev) ? prev : facilities[0]?.facility_id || ''
      );
    } catch (err) {
      setError(err.message || 'Failed to load owner dashboard.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  const facilities = dashboard.facilities;
  const availability = dashboard.availability;
  const bookings = dashboard.bookings;
  const facMap = Object.fromEntries(facilities.map((f) => [f.facility_id, f]));
  const slotMap = Object.fromEntries(availability.map((s) => [s.availability_id, s]));

  const totalFreeCap = availability.reduce((sum, s) => sum + Number(s.free_capacity_tonnes || 0), 0);
  const pendingRequests = bookings.filter((b) => b.status === 'Requested').length;

  const openFacilityModal = (facility = null) => {
    if (facility) {
      setFacForm({
        facility_id: facility.facility_id,
        name: facility.name,
        location: facility.location,
        capacity_tonnes: String(facility.capacity_tonnes),
        latitude: String(facility.latitude || '15.3647'),
        longitude: String(facility.longitude || '75.1240'),
        temperature_range: facility.temperature_range,
        price_per_tonne: String(facility.price_per_tonne),
        supported_crops: Array.isArray(facility.supported_crops) && facility.supported_crops.length
          ? [...facility.supported_crops]
          : [...CROPS]
      });
    } else {
      setFacForm({ ...EMPTY_FACILITY_FORM, supported_crops: [...CROPS] });
    }
    setFacModalOpen(true);
  };

  const toggleCrop = (crop) => {
    setFacForm((prev) => {
      const exists = prev.supported_crops.includes(crop);
      const next = exists
        ? prev.supported_crops.filter((c) => c !== crop)
        : [...prev.supported_crops, crop];
      return { ...prev, supported_crops: next };
    });
  };

  const handleFacilitySubmit = async (e) => {
    e.preventDefault();
    if (!facForm.supported_crops.length) {
      showToast('Select at least one supported crop.', true);
      return;
    }

    setSavingFacility(true);
    const payload = {
      name: facForm.name.trim(),
      location: facForm.location,
      latitude: facForm.latitude.trim() || '15.3647',
      longitude: facForm.longitude.trim() || '75.1240',
      capacity_tonnes: Number(facForm.capacity_tonnes),
      temperature_range: facForm.temperature_range.trim(),
      price_per_tonne: Number(facForm.price_per_tonne),
      supported_crops: facForm.supported_crops
    };

    try {
      if (facForm.facility_id) {
        await coldlinkApi.updateFacility(facForm.facility_id, payload);
        showToast('Facility updated.');
      } else {
        await coldlinkApi.createFacility(payload);
        showToast('New cold storage facility added!');
      }
      setFacModalOpen(false);
      await refreshAll();
    } catch (err) {
      showToast(err.message || 'Failed to save facility.', true);
    } finally {
      setSavingFacility(false);
    }
  };

  const handleDeleteFacility = (facilityId) => {
    setConfirmAction({
      type: 'facility',
      id: facilityId,
      title: 'Delete Cold Storage Facility',
      message: `Delete facility ${facilityId} and all its availability slots? Historical completed/declined booking records will be preserved, while active bookings block deletion.`,
      confirmLabel: 'Delete Facility'
    });
  };

  const handleCreateSlot = async (e) => {
    e.preventDefault();
    if (!slotFacilityId) {
      showToast('Please add a cold storage facility first.', true);
      return;
    }
    if (slotTo < slotFrom) {
      showToast('To Date must be on or after From Date.', true);
      return;
    }

    setSavingSlot(true);
    try {
      await coldlinkApi.createAvailability({
        facility_id: slotFacilityId,
        from_date: slotFrom,
        to_date: slotTo,
        free_capacity_tonnes: Number(slotCap)
      });
      setSlotFrom('');
      setSlotTo('');
      setSlotCap('');
      showToast('Storage availability slot added!');
      await refreshAll();
    } catch (err) {
      showToast(err.message || 'Failed to publish slot.', true);
    } finally {
      setSavingSlot(false);
    }
  };

  const openEditSlotModal = (slot) => {
    setEditingSlot(slot);
    setEditSlotFrom(slot.from_date);
    setEditSlotTo(slot.to_date);
    setEditSlotCap(String(slot.free_capacity_tonnes));
  };

  const handleUpdateSlot = async (e) => {
    e.preventDefault();
    if (!editingSlot) return;
    if (editSlotTo < editSlotFrom) {
      showToast('To Date must be on or after From Date.', true);
      return;
    }
    setUpdatingSlot(true);
    try {
      await coldlinkApi.updateAvailability(editingSlot.availability_id, {
        from_date: editSlotFrom,
        to_date: editSlotTo,
        free_capacity_tonnes: Number(editSlotCap)
      });
      showToast(`Availability slot ${editingSlot.availability_id} updated.`);
      setEditingSlot(null);
      await refreshAll();
    } catch (err) {
      showToast(err.message || 'Failed to update slot.', true);
    } finally {
      setUpdatingSlot(false);
    }
  };

  const handleDeleteSlot = (availabilityId) => {
    setConfirmAction({
      type: 'slot',
      id: availabilityId,
      title: 'Remove Availability Slot',
      message: `Remove availability slot ${availabilityId}? Farmers will no longer be able to book this capacity window.`,
      confirmLabel: 'Remove Slot'
    });
  };

  const executeConfirmedDelete = async () => {
    if (!confirmAction || confirmBusy) return;
    setConfirmBusy(true);
    setBusyId(confirmAction.id);
    try {
      if (confirmAction.type === 'facility') {
        await coldlinkApi.deleteFacility(confirmAction.id);
        showToast('Facility deleted.');
      } else if (confirmAction.type === 'slot') {
        await coldlinkApi.deleteAvailability(confirmAction.id);
        showToast('Availability slot removed.');
      } else if (confirmAction.type === 'verify-payment') {
        await coldlinkApi.verifyPayment(confirmAction.id);
        showToast(`Payment ${confirmAction.id} verified and marked Paid!`);
      }
      setConfirmAction(null);
      await refreshAll();
    } catch (err) {
      const fallback =
        confirmAction.type === 'facility'
          ? 'Cannot delete facility.'
          : confirmAction.type === 'slot'
            ? 'Cannot remove slot.'
            : 'Cannot verify payment report.';
      showToast(err.message || fallback, true);
    } finally {
      setConfirmBusy(false);
      setBusyId('');
    }
  };

  const openVerifyPaymentConfirm = (bill) => {
    const refText = bill.payment_reference ? ` (Ref: ${bill.payment_reference})` : '';
    setConfirmAction({
      type: 'verify-payment',
      id: bill.payment_id,
      title: 'Confirm Cash / UPI Receipt',
      message: `Confirm you have externally received ${formatINR(bill.reported_amount ?? bill.amount)} via ${bill.payment_method || 'Cash/UPI'}${refText} from ${bill.farmer_name || bill.user_id} for ${bill.payment_id}? Only verified payments are marked Paid.`,
      confirmLabel: 'Verify & Mark Paid',
      confirmVariant: 'primary'
    });
  };

  const openRejectPaymentModal = (bill) => {
    setRejectModalBill(bill);
    setRejectReason('');
    setRejectError('');
  };

  const handleRejectPaymentSubmit = async (e) => {
    e.preventDefault();
    if (!rejectModalBill || rejecting) return;
    const trimmedReason = rejectReason.trim();
    if (trimmedReason.length < 3) {
      setRejectError('Please provide a clear rejection reason (at least 3 characters).');
      return;
    }

    setRejecting(true);
    setRejectError('');
    try {
      await coldlinkApi.rejectPayment(rejectModalBill.payment_id, { reason: trimmedReason });
      showToast(`Payment report ${rejectModalBill.payment_id} rejected.`);
      setRejectModalBill(null);
      await refreshAll();
    } catch (err) {
      const msg = err.message || 'Failed to reject payment report.';
      setRejectError(msg);
      showToast(msg, true);
    } finally {
      setRejecting(false);
    }
  };

  const handleBookingAction = async (bookingId, action) => {
    setBusyId(bookingId);
    try {
      let res;
      if (action === 'confirm') res = await coldlinkApi.confirmBooking(bookingId);
      else if (action === 'decline') res = await coldlinkApi.declineBooking(bookingId);
      else res = await coldlinkApi.completeBooking(bookingId);

      if (action === 'confirm') showToast(`Booking ${bookingId} confirmed!`);
      else if (action === 'decline') showToast(`Booking ${bookingId} declined.`);
      else if (res?.amount !== undefined) {
        showToast(`Booking ${bookingId} completed & bill of ${formatINR(res.amount)} generated!`);
      } else {
        showToast(`Booking ${bookingId} marked completed.`);
      }
      await refreshAll();
    } catch (err) {
      showToast(err.message || 'Booking action failed.', true);
    } finally {
      setBusyId('');
    }
  };

  return (
    <DashboardLayout title="Cold Storage Owner Dashboard">
      {error ? <div className="mb-3"><ErrorBanner message={error} onRetry={refreshAll} /></div> : null}

      {/* KPIs */}
      <div className="grid-4 mb-3">
        <div className="kpi-card">
          <div>
            <div className="kpi-label">Total Facilities</div>
            <div className="kpi-value">{facilities.length}</div>
          </div>
          <div className="kpi-icon"><WarehouseIcon /></div>
        </div>
        <div className="kpi-card">
          <div>
            <div className="kpi-label">Available Capacity</div>
            <div className="kpi-value">{totalFreeCap.toLocaleString('en-IN')} MT</div>
          </div>
          <div className="kpi-icon"><BoxIcon /></div>
        </div>
        <div className="kpi-card">
          <div>
            <div className="kpi-label">Total Bookings</div>
            <div className="kpi-value">{bookings.length}</div>
          </div>
          <div className="kpi-icon"><CalendarIcon /></div>
        </div>
        <div className="kpi-card">
          <div>
            <div className="kpi-label">Pending Requests</div>
            <div className="kpi-value">{pendingRequests}</div>
          </div>
          <div className="kpi-icon"><ClockIcon /></div>
        </div>
      </div>

      {loading ? (
        <LoadingState message="Loading owner facilities, slots, and bookings..." />
      ) : (
        <>
          {/* Facilities */}
          <section className="card mb-3">
            <div className="card-header">
              <div>
                <h2 className="card-title">My Cold Storage Facilities</h2>
                <p className="text-sm text-muted">Manage your cold chain hubs, temperatures, and daily tariffs</p>
              </div>
              <button type="button" className="btn btn-primary" onClick={() => openFacilityModal(null)}>
                + Add Facility
              </button>
            </div>

            <div className="table-responsive">
              <table className="table">
                <thead>
                  <tr>
                    <th>Facility</th>
                    <th>Location</th>
                    <th>Total Capacity</th>
                    <th>Temp Range</th>
                    <th>Price</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {!facilities.length ? (
                    <tr>
                      <td colSpan={6} style={{ textAlign: 'center', padding: '1.5rem' }} className="text-muted">
                        No facilities added yet. Click &quot;+ Add Facility&quot; to get started.
                      </td>
                    </tr>
                  ) : (
                    facilities.map((f) => (
                      <tr key={f.facility_id}>
                        <td>
                          <div className="fw-600">{f.name}</div>
                          <div className="text-xs text-muted">{f.facility_id}</div>
                        </td>
                        <td>{f.location}</td>
                        <td>{f.capacity_tonnes} MT</td>
                        <td>{f.temperature_range}</td>
                        <td className="fw-600">{formatINR(f.price_per_tonne)}/t/day</td>
                        <td>
                          <div className="flex gap-1">
                            <button type="button" className="btn btn-outline btn-sm" onClick={() => openFacilityModal(f)}>
                              Edit
                            </button>
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              disabled={busyId === f.facility_id}
                              onClick={() => handleDeleteFacility(f.facility_id)}
                            >
                              Delete
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* Availability */}
          <div className="grid-2 mb-3">
            <section className="card">
              <div className="card-header">
                <div>
                  <h2 className="card-title">Add Available Storage Slot</h2>
                  <p className="text-sm text-muted">Publish free capacity for farmers to book</p>
                </div>
              </div>
              <form className="flex flex-col gap-2" onSubmit={handleCreateSlot}>
                <div className="form-group">
                  <label className="form-label" htmlFor="slot-facility-id">Facility</label>
                  <select
                    id="slot-facility-id"
                    className="form-control"
                    value={slotFacilityId}
                    onChange={(e) => setSlotFacilityId(e.target.value)}
                    required
                  >
                    {!facilities.length ? (
                      <option value="">Add a facility first</option>
                    ) : (
                      facilities.map((f) => (
                        <option key={f.facility_id} value={f.facility_id}>
                          {f.name} ({f.location})
                        </option>
                      ))
                    )}
                  </select>
                </div>

                <div className="form-grid-2">
                  <div className="form-group">
                    <label className="form-label" htmlFor="slot-from">From Date</label>
                    <input
                      id="slot-from"
                      type="date"
                      className="form-control"
                      value={slotFrom}
                      onChange={(e) => setSlotFrom(e.target.value)}
                      required
                    />
                  </div>
                  <div className="form-group">
                    <label className="form-label" htmlFor="slot-to">To Date</label>
                    <input
                      id="slot-to"
                      type="date"
                      className="form-control"
                      value={slotTo}
                      onChange={(e) => setSlotTo(e.target.value)}
                      required
                    />
                  </div>
                </div>

                <div className="form-group">
                  <label className="form-label" htmlFor="slot-cap">Free Capacity (Tonnes)</label>
                  <input
                    id="slot-cap"
                    type="number"
                    className="form-control"
                    min="1"
                    placeholder="e.g. 150"
                    value={slotCap}
                    onChange={(e) => setSlotCap(e.target.value)}
                    required
                  />
                </div>

                <button type="submit" className="btn btn-primary" disabled={savingSlot || !facilities.length}>
                  {savingSlot ? 'Publishing...' : 'Publish Availability Slot'}
                </button>
              </form>
            </section>

            <section className="card">
              <div className="card-header">
                <div>
                  <h2 className="card-title">Active Availability Slots</h2>
                  <p className="text-sm text-muted">Live capacity visible in farmer search</p>
                </div>
              </div>
              <div className="table-responsive">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Slot ID</th>
                      <th>Facility</th>
                      <th>From</th>
                      <th>To</th>
                      <th>Free Cap</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {!availability.length ? (
                      <tr>
                        <td colSpan={6} style={{ textAlign: 'center', padding: '1.5rem' }} className="text-muted">
                          No availability slots published yet.
                        </td>
                      </tr>
                    ) : (
                      availability.map((s) => (
                        <tr key={s.availability_id}>
                          <td className="fw-600">{s.availability_id}</td>
                          <td>{facMap[s.facility_id]?.name || s.facility_id}</td>
                          <td>{s.from_date}</td>
                          <td>{s.to_date}</td>
                          <td className="fw-600 text-primary">{s.free_capacity_tonnes} MT</td>
                          <td>
                            <div className="flex gap-1">
                              <button type="button" className="btn btn-outline btn-sm" onClick={() => openEditSlotModal(s)}>
                                Edit
                              </button>
                              <button
                                type="button"
                                className="btn btn-danger btn-sm"
                                disabled={busyId === s.availability_id}
                                onClick={() => handleDeleteSlot(s.availability_id)}
                              >
                                Remove
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </div>

          {/* Booking Management */}
          <section className="card mb-3">
            <div className="card-header">
              <div>
                <h2 className="card-title">Farmer Booking Requests</h2>
                <p className="text-sm text-muted">
                  Confirm, decline, or mark bookings completed to auto-generate bills
                </p>
              </div>
            </div>

            <div className="table-responsive">
              <table className="table">
                <thead>
                  <tr>
                    <th>Booking ID</th>
                    <th>Farmer</th>
                    <th>Facility</th>
                    <th>Crop</th>
                    <th>Qty</th>
                    <th>Dates</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {!bookings.length ? (
                    <tr>
                      <td colSpan={8} style={{ textAlign: 'center', padding: '1.5rem' }} className="text-muted">
                        No farmer booking requests received yet.
                      </td>
                    </tr>
                  ) : (
                    bookings.map((b) => {
                      const slot = slotMap[b.availability_id];
                      const fac = slot ? facMap[slot.facility_id] : null;
                      const facilityName = fac?.name || b.facility_name || 'Facility';
                      const isBusy = busyId === b.booking_id;

                      return (
                        <tr key={b.booking_id}>
                          <td className="fw-600">{b.booking_id}</td>
                          <td>
                            <div className="fw-600">{b.farmer_name || b.user_id}</div>
                            <div className="text-xs text-muted">{b.farmer_phone || ''}</div>
                          </td>
                          <td>{facilityName}</td>
                          <td>{b.crop}</td>
                          <td>{b.quantity_tonnes} MT</td>
                          <td>{b.start_date} to {b.end_date}</td>
                          <td><StatusBadge status={b.status} /></td>
                          <td>
                            <div className="flex gap-1">
                              {b.status === 'Requested' ? (
                                <>
                                  <button
                                    type="button"
                                    className="btn btn-primary btn-sm"
                                    disabled={isBusy}
                                    onClick={() => handleBookingAction(b.booking_id, 'confirm')}
                                  >
                                    Confirm
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-danger btn-sm"
                                    disabled={isBusy}
                                    onClick={() => handleBookingAction(b.booking_id, 'decline')}
                                  >
                                    Decline
                                  </button>
                                </>
                              ) : b.status === 'Confirmed' ? (
                                <button
                                  type="button"
                                  className="btn btn-dark btn-sm"
                                  disabled={isBusy}
                                  onClick={() => handleBookingAction(b.booking_id, 'complete')}
                                >
                                  Mark Completed
                                </button>
                              ) : (
                                <span className="text-xs text-muted">No action needed</span>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* Pending Payment Reports (Owner Verification) */}
          <section className="card mb-3">
            <div className="card-header">
              <div>
                <h2 className="card-title">Pending Cash / UPI Payment Reports</h2>
                <p className="text-sm text-muted">
                  Externally settled Cash/UPI transfers reported by farmers. Verify receipt before marking a bill Paid.
                </p>
              </div>
              <span className="badge badge-reported">
                {ownerBills.filter((b) => b.payment_status === 'Reported').length} Awaiting Verification
              </span>
            </div>
            <div className="table-responsive">
              <table className="table">
                <thead>
                  <tr>
                    <th>Bill &amp; Booking</th>
                    <th>Farmer</th>
                    <th>Facility</th>
                    <th>Reported Amount</th>
                    <th>Method</th>
                    <th>Reference / Note</th>
                    <th>Verification Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {!ownerBills.some((b) => b.payment_status === 'Reported') ? (
                    <tr>
                      <td colSpan={7} style={{ textAlign: 'center', padding: '1.5rem' }} className="text-muted">
                        No payment reports awaiting verification.
                      </td>
                    </tr>
                  ) : (
                    ownerBills
                      .filter((bill) => bill.payment_status === 'Reported')
                      .map((bill) => (
                        <tr key={`pending-${bill.payment_id}`}>
                          <td>
                            <div className="fw-600">{bill.payment_id}</div>
                            <div className="text-xs text-muted">{bill.booking_id}</div>
                          </td>
                          <td>
                            <div className="fw-600">{bill.farmer_name || bill.user_id}</div>
                            <div className="text-xs text-muted">{bill.user_id}</div>
                          </td>
                          <td>{bill.facility_name}</td>
                          <td className="fw-700">{formatINR(bill.reported_amount ?? bill.amount)}</td>
                          <td>{bill.payment_method || '—'}</td>
                          <td>{bill.payment_reference || <span className="text-muted">None provided</span>}</td>
                          <td>
                            <div className="flex gap-1">
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                disabled={busyId === bill.payment_id}
                                onClick={() => openVerifyPaymentConfirm(bill)}
                              >
                                Verify Payment
                              </button>
                              <button
                                type="button"
                                className="btn btn-danger btn-sm"
                                disabled={busyId === bill.payment_id}
                                onClick={() => openRejectPaymentModal(bill)}
                              >
                                Reject
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* Owner Facility Bills */}
          <section className="card">
            <div className="card-header">
              <div>
                <h2 className="card-title">Facility Billing Records</h2>
                <p className="text-sm text-muted">Bills generated for completed bookings across your hubs (Cash/UPI pilot)</p>
              </div>
            </div>
            <div className="table-responsive">
              <table className="table">
                <thead>
                  <tr>
                    <th>Bill ID</th>
                    <th>Booking ID</th>
                    <th>Farmer</th>
                    <th>Facility</th>
                    <th>Bill Date</th>
                    <th>Amount</th>
                    <th>Method &amp; Ref</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {!ownerBills.length ? (
                    <tr>
                      <td colSpan={8} style={{ textAlign: 'center', padding: '1.5rem' }} className="text-muted">
                        No bills generated yet. Complete a confirmed booking to generate an invoice.
                      </td>
                    </tr>
                  ) : (
                    ownerBills.map((bill) => (
                      <tr key={bill.payment_id}>
                        <td className="fw-600">{bill.payment_id}</td>
                        <td>{bill.booking_id}</td>
                        <td>{bill.farmer_name || bill.user_id}</td>
                        <td>{bill.facility_name}</td>
                        <td>{bill.bill_date}</td>
                        <td className="fw-700">{formatINR(bill.amount)}</td>
                        <td>
                          <div>{bill.payment_method || '—'}</div>
                          {bill.payment_reference ? (
                            <div className="text-xs text-muted">Ref: {bill.payment_reference}</div>
                          ) : null}
                        </td>
                        <td>
                          <div className="flex flex-col gap-1">
                            <StatusBadge status={bill.payment_status} />
                            {bill.payment_status === 'Rejected' && bill.rejection_reason ? (
                              <span className="text-xs" style={{ color: 'var(--status-declined-text)' }}>
                                {bill.rejection_reason}
                              </span>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      {/* Facility Add/Edit Modal */}
      <Modal
        isOpen={facModalOpen}
        title={facForm.facility_id ? 'Edit Cold Storage Facility' : 'Add Cold Storage Facility'}
        onClose={() => setFacModalOpen(false)}
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setFacModalOpen(false)} disabled={savingFacility}>
              Cancel
            </button>
            <button type="submit" form="facility-form" className="btn btn-primary" disabled={savingFacility}>
              {savingFacility ? 'Saving...' : 'Save Facility'}
            </button>
          </>
        }
      >
        <form id="facility-form" className="flex flex-col gap-2" onSubmit={handleFacilitySubmit}>
          <div className="form-group">
            <label className="form-label" htmlFor="fac-name">Facility Name</label>
            <input
              id="fac-name"
              type="text"
              className="form-control"
              placeholder="e.g. Sahyadri Agro Cold Hub"
              value={facForm.name}
              onChange={(e) => setFacForm((prev) => ({ ...prev, name: e.target.value }))}
              required
            />
          </div>

          <div className="form-grid-2">
            <div className="form-group">
              <label className="form-label" htmlFor="fac-location">Location / District</label>
              <select
                id="fac-location"
                className="form-control"
                value={facForm.location}
                onChange={(e) => setFacForm((prev) => ({ ...prev, location: e.target.value }))}
                required
              >
                {DISTRICTS.map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="fac-cap">Total Capacity (Tonnes)</label>
              <input
                id="fac-cap"
                type="number"
                className="form-control"
                min="1"
                placeholder="e.g. 1000"
                value={facForm.capacity_tonnes}
                onChange={(e) => setFacForm((prev) => ({ ...prev, capacity_tonnes: e.target.value }))}
                required
              />
            </div>
          </div>

          <div className="form-grid-2">
            <div className="form-group">
              <label className="form-label" htmlFor="fac-lat">Latitude</label>
              <input
                id="fac-lat"
                type="text"
                className="form-control"
                placeholder="e.g. 15.3647"
                value={facForm.latitude}
                onChange={(e) => setFacForm((prev) => ({ ...prev, latitude: e.target.value }))}
                required
              />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="fac-lng">Longitude</label>
              <input
                id="fac-lng"
                type="text"
                className="form-control"
                placeholder="e.g. 75.1240"
                value={facForm.longitude}
                onChange={(e) => setFacForm((prev) => ({ ...prev, longitude: e.target.value }))}
                required
              />
            </div>
          </div>

          <div className="form-grid-2">
            <div className="form-group">
              <label className="form-label" htmlFor="fac-temp">Temperature Range</label>
              <input
                id="fac-temp"
                type="text"
                className="form-control"
                placeholder="e.g. 0°C to 4°C"
                value={facForm.temperature_range}
                onChange={(e) => setFacForm((prev) => ({ ...prev, temperature_range: e.target.value }))}
                required
              />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="fac-price">Price per Tonne per Day (₹)</label>
              <input
                id="fac-price"
                type="number"
                className="form-control"
                min="1"
                placeholder="e.g. 140"
                value={facForm.price_per_tonne}
                onChange={(e) => setFacForm((prev) => ({ ...prev, price_per_tonne: e.target.value }))}
                required
              />
            </div>
          </div>

          <div className="form-group">
            <label className="form-label">Supported Crops</label>
            <div className="flex gap-2 flex-wrap">
              {CROPS.map((crop) => (
                <label key={crop} className="flex items-center gap-1 text-sm">
                  <input
                    type="checkbox"
                    checked={facForm.supported_crops.includes(crop)}
                    onChange={() => toggleCrop(crop)}
                  />
                  {crop}
                </label>
              ))}
            </div>
          </div>
        </form>
      </Modal>

      {/* Edit Availability Modal */}
      <Modal
        isOpen={Boolean(editingSlot)}
        title={`Edit Slot ${editingSlot?.availability_id || ''}`}
        onClose={() => setEditingSlot(null)}
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setEditingSlot(null)} disabled={updatingSlot}>
              Cancel
            </button>
            <button type="submit" form="edit-slot-form" className="btn btn-primary" disabled={updatingSlot}>
              {updatingSlot ? 'Updating...' : 'Update Slot'}
            </button>
          </>
        }
      >
        <form id="edit-slot-form" className="flex flex-col gap-2" onSubmit={handleUpdateSlot}>
          <div className="form-grid-2">
            <div className="form-group">
              <label className="form-label" htmlFor="edit-slot-from">From Date</label>
              <input
                id="edit-slot-from"
                type="date"
                className="form-control"
                value={editSlotFrom}
                onChange={(e) => setEditSlotFrom(e.target.value)}
                required
              />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="edit-slot-to">To Date</label>
              <input
                id="edit-slot-to"
                type="date"
                className="form-control"
                value={editSlotTo}
                onChange={(e) => setEditSlotTo(e.target.value)}
                required
              />
            </div>
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="edit-slot-cap">Free Capacity (Tonnes)</label>
            <input
              id="edit-slot-cap"
              type="number"
              className="form-control"
              min="0"
              step="any"
              value={editSlotCap}
              onChange={(e) => setEditSlotCap(e.target.value)}
              required
            />
          </div>
        </form>
      </Modal>

      <ConfirmModal
        isOpen={Boolean(confirmAction)}
        title={confirmAction?.title || 'Confirm Deletion'}
        message={confirmAction?.message || ''}
        confirmLabel={confirmAction?.confirmLabel || 'Delete'}
        confirmVariant={confirmAction?.confirmVariant || 'danger'}
        busy={confirmBusy}
        onConfirm={executeConfirmedDelete}
        onCancel={() => {
          if (!confirmBusy) setConfirmAction(null);
        }}
      />

      <Modal
        isOpen={Boolean(rejectModalBill)}
        title="Reject Payment Report"
        onClose={() => {
          if (!rejecting) setRejectModalBill(null);
        }}
        disableClose={rejecting}
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setRejectModalBill(null)} disabled={rejecting}>
              Cancel
            </button>
            <button type="submit" form="reject-payment-form" className="btn btn-danger" disabled={rejecting}>
              {rejecting ? 'Rejecting...' : 'Reject Report'}
            </button>
          </>
        }
      >
        {rejectModalBill ? (
          <form id="reject-payment-form" className="flex flex-col gap-2" onSubmit={handleRejectPaymentSubmit}>
            <p className="text-sm text-muted">
              Reject payment report for <strong>{rejectModalBill.payment_id}</strong> ({formatINR(rejectModalBill.reported_amount ?? rejectModalBill.amount)},{' '}
              {rejectModalBill.payment_method || 'Cash/UPI'}) from {rejectModalBill.farmer_name || rejectModalBill.user_id}.
            </p>
            {rejectError ? <div className="alert alert-error text-xs" role="alert">{rejectError}</div> : null}
            <div className="form-group">
              <label className="form-label" htmlFor="reject-payment-reason">Reason for Rejection</label>
              <textarea
                id="reject-payment-reason"
                className="form-control"
                rows={3}
                minLength={3}
                maxLength={300}
                placeholder="e.g. UPI transaction reference not received in facility account"
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                required
              />
            </div>
          </form>
        ) : null}
      </Modal>
    </DashboardLayout>
  );
}

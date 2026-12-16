import { useEffect, useMemo, useState } from 'react';
import { coldlinkApi } from '../api/client.js';
import { useToast } from '../context/ToastContext.jsx';
import { CROPS, daysBetween, formatINR } from '../utils/formatters.js';
import { Modal } from './Modal.jsx';

export function BookingModal({ isOpen, match, filters, trucks, onClose, onSuccess }) {
  const { showToast } = useToast();
  const [crop, setCrop] = useState('Onion');
  const [quantity, setQuantity] = useState('10');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [truckId, setTruckId] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen || !match) return;
    const { slot, facility } = match;
    const supported = Array.isArray(facility.supported_crops) && facility.supported_crops.length
      ? facility.supported_crops
      : CROPS;

    const initialCrop = filters?.crop && supported.includes(filters.crop) ? filters.crop : supported[0];
    const initialQty = filters?.qty ? Number(filters.qty) : Math.min(10, Number(slot.free_capacity_tonnes));
    const initialStart =
      filters?.startDate && filters.startDate >= slot.from_date && filters.startDate <= slot.to_date
        ? filters.startDate
        : slot.from_date;
    const initialEnd =
      filters?.endDate && filters.endDate >= initialStart && filters.endDate <= slot.to_date
        ? filters.endDate
        : initialStart;

    setCrop(initialCrop);
    setQuantity(String(initialQty || 1));
    setStartDate(initialStart);
    setEndDate(initialEnd);
    setTruckId('');
    setError('');
  }, [isOpen, match, filters]);

  const availableTrucks = useMemo(
    () => (trucks || []).filter((t) => t.is_available !== false),
    [trucks]
  );

  const numericQty = Number(quantity) || 0;

  useEffect(() => {
    if (!truckId) return;
    const selected = availableTrucks.find((t) => t.truck_id === truckId);
    if (!selected || (numericQty > 0 && Number(selected.capacity_tonnes) < numericQty)) {
      setTruckId('');
    }
  }, [numericQty, truckId, availableTrucks]);

  if (!match) return null;

  const { slot, facility } = match;
  const supportedCrops = Array.isArray(facility.supported_crops) && facility.supported_crops.length
    ? facility.supported_crops
    : CROPS;
  const days = daysBetween(startDate, endDate);
  const estimate = numericQty * days * Number(facility.price_per_tonne || 0);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!numericQty || numericQty <= 0) {
      setError('Quantity must be greater than 0.');
      return;
    }
    if (numericQty > Number(slot.free_capacity_tonnes)) {
      setError(`Only ${slot.free_capacity_tonnes} MT free in this slot.`);
      return;
    }
    if (endDate < startDate) {
      setError('End Date must be on or after Start Date.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await coldlinkApi.createBooking({
        availability_id: slot.availability_id,
        truck_id: truckId || null,
        crop,
        quantity_tonnes: numericQty,
        start_date: startDate,
        end_date: endDate
      });
      showToast(`Booking ${res.booking.booking_id} requested! Waiting for owner confirmation.`);
      onClose();
      if (onSuccess) await onSuccess();
    } catch (err) {
      setError(err.message || 'Booking failed.');
      showToast(err.message || 'Booking failed.', true);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      title="Request Cold Storage Booking"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={submitting}>
            Cancel
          </button>
          <button type="submit" form="booking-request-form" className="btn btn-primary" disabled={submitting}>
            {submitting ? 'Submitting...' : 'Submit Booking Request'}
          </button>
        </>
      }
    >
      <form id="booking-request-form" className="flex flex-col gap-2" onSubmit={handleSubmit}>
        <div className="text-sm fw-600 text-primary">
          {facility.name} ({facility.location}) — {slot.free_capacity_tonnes} MT free @ {formatINR(facility.price_per_tonne)}/t/day
        </div>

        {error ? <div className="alert alert-error">{error}</div> : null}

        <div className="form-grid-2">
          <div className="form-group">
            <label className="form-label" htmlFor="bk-crop">Crop</label>
            <select id="bk-crop" className="form-control" value={crop} onChange={(e) => setCrop(e.target.value)} required>
              {supportedCrops.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="bk-qty">Quantity (Tonnes)</label>
            <input
              id="bk-qty"
              type="number"
              className="form-control"
              min="1"
              step="any"
              max={slot.free_capacity_tonnes}
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              required
            />
          </div>
        </div>

        <div className="form-grid-2">
          <div className="form-group">
            <label className="form-label" htmlFor="bk-start">Start Date</label>
            <input
              id="bk-start"
              type="date"
              className="form-control"
              min={slot.from_date}
              max={slot.to_date}
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              required
            />
          </div>
          <div className="form-group">
            <label className="form-label" htmlFor="bk-end">End Date</label>
            <input
              id="bk-end"
              type="date"
              className="form-control"
              min={startDate || slot.from_date}
              max={slot.to_date}
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              required
            />
          </div>
        </div>

        <div className="form-group">
          <label className="form-label" htmlFor="bk-truck">Optional Refrigerated Truck</label>
          <select id="bk-truck" className="form-control" value={truckId} onChange={(e) => setTruckId(e.target.value)}>
            <option value="">No truck needed (Self-arranged)</option>
            {availableTrucks.map((t) => {
              const tooSmall = numericQty > 0 && Number(t.capacity_tonnes) < numericQty;
              return (
                <option key={t.truck_id} value={t.truck_id} disabled={tooSmall}>
                  {t.truck_id} — {t.route_from} → {t.route_to} ({t.capacity_tonnes} MT{tooSmall ? ' - too small' : ''})
                </option>
              );
            })}
          </select>
        </div>

        <div className="card" style={{ background: 'var(--bg-subtle)', padding: '0.85rem' }}>
          <div className="text-xs text-muted fw-600">ESTIMATED STORAGE BILL</div>
          <div className="fw-700 text-primary mt-1">
            {days} day(s) × {numericQty} MT × {formatINR(facility.price_per_tonne)} = {formatINR(estimate)}
          </div>
        </div>
      </form>
    </Modal>
  );
}

import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { CROPS, DISTRICTS, buildMapsUrl, formatINR } from '../utils/formatters.js';
import { BookingModal } from './BookingModal.jsx';
import { EmptyState, ErrorBanner, LoadingState } from './StateViews.jsx';

export function StorageSearchSection({
  facilities = [],
  availability = [],
  trucks = [],
  loading = false,
  error = '',
  onRetry,
  onBookingCreated,
  initialLocation = '',
  gridColumnsClass = 'grid-3',
  headerAction = null
}) {
  const { user, isAuthenticated } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [location, setLocation] = useState(initialLocation);
  const [crop, setCrop] = useState('');
  const [qty, setQty] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [appliedFilters, setAppliedFilters] = useState({
    location: initialLocation,
    crop: '',
    qty: '',
    startDate: '',
    endDate: '',
    maxPrice: ''
  });
  const [selectedMatch, setSelectedMatch] = useState(null);

  const results = useMemo(() => {
    const f = appliedFilters;
    return (availability || [])
      .filter((slot) => Number(slot.free_capacity_tonnes) > 0)
      .map((slot) => {
        const facility = (facilities || []).find((item) => item.facility_id === slot.facility_id);
        return facility ? { slot, facility } : null;
      })
      .filter(Boolean)
      .filter(({ slot, facility }) => {
        if (f.location && !facility.location.toLowerCase().includes(f.location.toLowerCase())) {
          return false;
        }
        if (f.crop && Array.isArray(facility.supported_crops) && !facility.supported_crops.includes(f.crop)) {
          return false;
        }
        if (f.qty && Number(slot.free_capacity_tonnes) < Number(f.qty)) {
          return false;
        }
        if (f.maxPrice && Number(facility.price_per_tonne) > Number(f.maxPrice)) {
          return false;
        }
        if (f.startDate && slot.from_date > f.startDate) {
          return false;
        }
        if (f.endDate && slot.to_date < f.endDate) {
          return false;
        }
        return true;
      });
  }, [facilities, availability, appliedFilters]);

  const handleApply = (e) => {
    e.preventDefault();
    setAppliedFilters({ location, crop, qty, startDate, endDate, maxPrice });
  };

  const handleReset = () => {
    setLocation('');
    setCrop('');
    setQty('');
    setStartDate('');
    setEndDate('');
    setMaxPrice('');
    setAppliedFilters({ location: '', crop: '', qty: '', startDate: '', endDate: '', maxPrice: '' });
  };

  const handleRequestBooking = (match) => {
    if (!isAuthenticated || !user) {
      showToast('Please login as a Farmer to request a booking.', true);
      navigate('/login');
      return;
    }
    if (user.role !== 'Farmer') {
      showToast('Only Farmer / FPO accounts can request storage bookings.', true);
      return;
    }
    setSelectedMatch(match);
  };

  return (
    <>
      <section className="card mb-3">
        <div className="card-header">
          <div>
            <h2 className="card-title">Find Cold Storage Capacity</h2>
            <p className="text-sm text-muted">
              Compare verified cold hubs across Karnataka by crop, tonnes, dates, and daily tariff
            </p>
          </div>
          {headerAction}
        </div>

        <form className="form-grid-3" onSubmit={handleApply}>
          <div className="form-group">
            <label className="form-label" htmlFor="fs-location">District / Location</label>
            <select id="fs-location" className="form-control" value={location} onChange={(e) => setLocation(e.target.value)}>
              <option value="">All Districts</option>
              {DISTRICTS.map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="fs-crop">Crop</label>
            <select id="fs-crop" className="form-control" value={crop} onChange={(e) => setCrop(e.target.value)}>
              <option value="">Any Crop</option>
              {CROPS.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="fs-qty">Required Quantity (Tonnes)</label>
            <input
              id="fs-qty"
              type="number"
              className="form-control"
              min="1"
              placeholder="e.g. 20"
              value={qty}
              onChange={(e) => setQty(e.target.value)}
            />
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="fs-start">Start Date</label>
            <input
              id="fs-start"
              type="date"
              className="form-control"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
            />
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="fs-end">End Date</label>
            <input
              id="fs-end"
              type="date"
              className="form-control"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
            />
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="fs-max-price">Max Price (₹ / tonne / day)</label>
            <div className="flex gap-1">
              <input
                id="fs-max-price"
                type="number"
                className="form-control"
                min="1"
                placeholder="e.g. 160"
                value={maxPrice}
                onChange={(e) => setMaxPrice(e.target.value)}
              />
              <button type="submit" className="btn btn-primary">Search</button>
              <button type="button" className="btn btn-ghost" onClick={handleReset}>Reset</button>
            </div>
          </div>
        </form>
      </section>

      {error ? <div className="mb-3"><ErrorBanner message={error} onRetry={onRetry} /></div> : null}

      {loading ? (
        <LoadingState message="Loading cold storage availability..." />
      ) : !results.length ? (
        <EmptyState
          title="No matching cold storage slots found"
          description="Try adjusting your district, dates, quantity, or maximum price filter."
        />
      ) : (
        <div className={gridColumnsClass}>
          {results.map((match) => {
            const { slot, facility } = match;
            return (
              <article key={slot.availability_id} className="card card-hover">
                <div className="card-header">
                  <div>
                    <h3 className="card-title">{facility.name}</h3>
                    <div className="text-sm text-muted">
                      {facility.location} • Slot {slot.availability_id}
                    </div>
                  </div>
                  <span className="badge badge-available">{slot.free_capacity_tonnes} MT Free</span>
                </div>

                <div className="facility-meta">
                  <div>
                    <span className="text-muted">Temperature:</span>
                    <br />
                    <strong>{facility.temperature_range}</strong>
                  </div>
                  <div>
                    <span className="text-muted">Total Capacity:</span>
                    <br />
                    <strong>{facility.capacity_tonnes} MT</strong>
                  </div>
                  <div>
                    <span className="text-muted">Available From:</span>
                    <br />
                    <strong>{slot.from_date}</strong>
                  </div>
                  <div>
                    <span className="text-muted">Available To:</span>
                    <br />
                    <strong>{slot.to_date}</strong>
                  </div>
                  {Array.isArray(facility.supported_crops) && facility.supported_crops.length ? (
                    <div style={{ gridColumn: '1 / -1' }}>
                      <span className="text-muted">Crops:</span>{' '}
                      <strong>{facility.supported_crops.join(', ')}</strong>
                    </div>
                  ) : null}
                </div>

                <div className="flex items-center justify-between mt-2">
                  <div>
                    <span className="facility-price">{formatINR(facility.price_per_tonne)}</span>
                    <span className="text-xs text-muted"> / tonne / day</span>
                  </div>
                  <div className="flex gap-1">
                    <a
                      href={buildMapsUrl(facility.latitude, facility.longitude)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-ghost btn-sm"
                    >
                      Map
                    </a>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => handleRequestBooking(match)}
                    >
                      Request Booking
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <BookingModal
        isOpen={Boolean(selectedMatch)}
        match={selectedMatch}
        filters={appliedFilters}
        trucks={trucks}
        onClose={() => setSelectedMatch(null)}
        onSuccess={onBookingCreated}
      />
    </>
  );
}

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { coldlinkApi } from '../api/client.js';
import { PublicNavbar } from '../components/PublicNavbar.jsx';
import { EmptyState, ErrorBanner, LoadingState } from '../components/StateViews.jsx';
import { CROPS, DISTRICTS, buildMapsUrl, formatINR } from '../utils/formatters.js';

export function HomePage() {
  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [location, setLocation] = useState('');
  const [crop, setCrop] = useState('');
  const [qty, setQty] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [filters, setFilters] = useState({});
  const gridRef = useRef(null);
  const locationObj = useLocation();

  useEffect(() => {
    if (locationObj.hash === '#how-it-works') {
      const target = document.getElementById('how-it-works');
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }
  }, [locationObj.hash]);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await coldlinkApi.getPublicOverview();
      setOverview(data);
    } catch (err) {
      setError(err.message || 'Unable to load cold storage network data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const facilities = overview?.facilities || [];
  const availability = overview?.availability || [];
  const trucks = overview?.trucks || [];
  const stats = overview?.stats || {
    facilities_count: facilities.length,
    total_free_capacity_tonnes: availability.reduce((sum, a) => sum + Number(a.free_capacity_tonnes || 0), 0),
    active_trucks_count: trucks.filter((t) => t.is_available !== false).length
  };

  const matchedFacilities = useMemo(() => {
    return facilities
      .map((f) => {
        const slots = availability.filter(
          (a) => a.facility_id === f.facility_id && Number(a.free_capacity_tonnes) > 0
        );
        const matchingSlot = slots.find((s) => {
          if (filters.qty && Number(s.free_capacity_tonnes) < Number(filters.qty)) return false;
          if (filters.start && s.from_date > filters.start) return false;
          if (filters.end && s.to_date < filters.end) return false;
          return true;
        });
        const totalSlotCap = slots.reduce((sum, s) => sum + Number(s.free_capacity_tonnes), 0);
        const hasMatch = Boolean(
          matchingSlot || (!filters.qty && !filters.start && !filters.end && slots.length)
        );
        return { facility: f, totalSlotCap, hasMatch };
      })
      .filter((item) => {
        if (filters.location && !item.facility.location.toLowerCase().includes(filters.location.toLowerCase())) {
          return false;
        }
        if (
          filters.crop &&
          Array.isArray(item.facility.supported_crops) &&
          !item.facility.supported_crops.includes(filters.crop)
        ) {
          return false;
        }
        return item.hasMatch;
      });
  }, [facilities, availability, filters]);

  const handleQuickSearch = (e) => {
    e.preventDefault();
    setFilters({ location, crop, qty, start: startDate, end: endDate });
    gridRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div>
      <PublicNavbar />

      {/* Hero Section */}
      <section className="hero">
        <div className="container hero-grid">
          <div>
            <div className="hero-pill">
              <span>Agri-Tech Cold Chain Network • Karnataka &amp; Beyond</span>
            </div>
            <h1>Preserve Freshness. Connect Cold Storage &amp; Reefer Trucks.</h1>
            <p>
              ColdLink bridges farmers, FPOs, cold storage owners, and refrigerated transporters on one transparent platform—reducing post-harvest losses and unlocking fair cold-chain pricing.
            </p>
            <div className="hero-cta">
              <Link to="/search-storage" className="btn btn-primary btn-lg">
                Find Cold Storage
              </Link>
              <Link to="/register" className="btn btn-outline btn-lg hero-outline-btn">
                Register Free
              </Link>
            </div>
            <div className="hero-stats">
              <div>
                <div className="hero-stat-value">{loading ? '—' : stats.facilities_count}</div>
                <div className="hero-stat-label">Verified Cold Hubs</div>
              </div>
              <div>
                <div className="hero-stat-value">
                  {loading ? '—' : `${Number(stats.total_free_capacity_tonnes || 0).toLocaleString('en-IN')} MT`}
                </div>
                <div className="hero-stat-label">Available Capacity</div>
              </div>
              <div>
                <div className="hero-stat-value">{loading ? '—' : stats.active_trucks_count}</div>
                <div className="hero-stat-label">Reefer Trucks Active</div>
              </div>
            </div>
          </div>

          <div className="hero-visual-card">
            <div className="flex items-center justify-between mb-2">
              <span className="fw-700" style={{ color: '#fff' }}>Live Cold Chain Snapshot</span>
              <span className="badge badge-available">Active</span>
            </div>
            {loading ? (
              <div className="text-sm" style={{ color: '#d1fae5', padding: '1rem 0' }}>
                Loading live facility capacity...
              </div>
            ) : facilities.length === 0 ? (
              <div className="text-sm" style={{ color: '#d1fae5', padding: '1rem 0' }}>
                No facilities available yet.
              </div>
            ) : (
              facilities.slice(0, 4).map((f) => {
                const free = availability
                  .filter((a) => a.facility_id === f.facility_id)
                  .reduce((s, a) => s + Number(a.free_capacity_tonnes || 0), 0);
                return (
                  <div key={f.facility_id} className="hero-mini-row">
                    <div>
                      <div className="fw-600" style={{ color: '#fff', fontSize: '0.95rem' }}>{f.name}</div>
                      <div className="text-xs" style={{ color: '#a7f3d0' }}>
                        {f.location} • {f.temperature_range}
                      </div>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <div className="fw-700" style={{ color: '#4ade80' }}>{free} MT free</div>
                      <div className="text-xs" style={{ color: '#d1fae5' }}>
                        {formatINR(f.price_per_tonne)}/t/day
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </section>

      {/* Quick Search Card */}
      <section className="container home-search-wrapper">
        <div className="search-box-card">
          <form className="search-grid" onSubmit={handleQuickSearch}>
            <div className="form-group">
              <label className="form-label" htmlFor="hs-location">District / Location</label>
              <select id="hs-location" className="form-control" value={location} onChange={(e) => setLocation(e.target.value)}>
                <option value="">All Locations</option>
                {DISTRICTS.map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="hs-crop">Crop Type</label>
              <select id="hs-crop" className="form-control" value={crop} onChange={(e) => setCrop(e.target.value)}>
                <option value="">Any Crop</option>
                {CROPS.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="hs-qty">Quantity (Tonnes)</label>
              <input
                id="hs-qty"
                type="number"
                className="form-control"
                min="1"
                placeholder="e.g. 15"
                value={qty}
                onChange={(e) => setQty(e.target.value)}
              />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="hs-start">From Date</label>
              <input id="hs-start" type="date" className="form-control" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
            </div>
            <div className="form-group">
              <label className="form-label" htmlFor="hs-end">To Date</label>
              <div className="flex gap-1">
                <input id="hs-end" type="date" className="form-control" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
                <button type="submit" className="btn btn-primary">Search</button>
              </div>
            </div>
          </form>
        </div>
      </section>

      {/* Facilities Grid */}
      <section className="section" ref={gridRef}>
        <div className="container">
          <div className="flex items-center justify-between flex-wrap gap-2 mb-3">
            <div>
              <h2 style={{ fontSize: '1.65rem', fontWeight: 800, color: 'var(--bg-dark)' }}>
                Available Cold Storage Facilities
              </h2>
              <p className="text-muted">Real-time available capacity from verified cold chain partners</p>
            </div>
            <Link to="/search-storage" className="btn btn-outline">
              Advanced Search &amp; Book
            </Link>
          </div>

          {error ? <div className="mb-3"><ErrorBanner message={error} onRetry={loadOverview} /></div> : null}

          {loading ? (
            <LoadingState message="Fetching verified cold storage hubs..." />
          ) : !matchedFacilities.length ? (
            <EmptyState
              title="No cold storage facilities match your selected filters"
              description="Try clearing dates or reducing required quantity."
            />
          ) : (
            <div className="grid-3">
              {matchedFacilities.map(({ facility: f, totalSlotCap }) => (
                <article key={f.facility_id} className="card card-hover">
                  <div className="card-header">
                    <div>
                      <h3 className="card-title">{f.name}</h3>
                      <div className="text-sm text-muted">{f.location}</div>
                    </div>
                    <span className="badge badge-available">{totalSlotCap} MT Free</span>
                  </div>
                  <div className="facility-meta">
                    <div>
                      <span className="text-muted">Temp Range:</span>
                      <br />
                      <strong>{f.temperature_range}</strong>
                    </div>
                    <div>
                      <span className="text-muted">Total Cap:</span>
                      <br />
                      <strong>{f.capacity_tonnes} MT</strong>
                    </div>
                    {Array.isArray(f.supported_crops) && f.supported_crops.length ? (
                      <div style={{ gridColumn: '1 / -1' }}>
                        <span className="text-muted">Crops:</span>{' '}
                        <strong>{f.supported_crops.join(', ')}</strong>
                      </div>
                    ) : null}
                  </div>
                  <div className="flex items-center justify-between mt-2">
                    <div>
                      <span className="facility-price">{formatINR(f.price_per_tonne)}</span>
                      <span className="text-xs text-muted"> / tonne / day</span>
                    </div>
                    <div className="flex gap-1">
                      <a
                        href={buildMapsUrl(f.latitude, f.longitude)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn btn-ghost btn-sm"
                      >
                        Map
                      </a>
                      <Link
                        to={`/search-storage?location=${encodeURIComponent(f.location)}`}
                        className="btn btn-primary btn-sm"
                      >
                        Book
                      </Link>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* How It Works */}
      <section className="section section-surface" id="how-it-works">
        <div className="container">
          <div className="section-header">
            <h2>How ColdLink Works</h2>
            <p>From farm harvest to temperature-controlled storage and transport in four simple steps.</p>
          </div>
          <div className="grid-4">
            <div className="card">
              <div className="step-number">1</div>
              <h3 className="card-title mb-1">Search Capacity</h3>
              <p className="text-sm text-muted">
                Farmers filter nearby cold storages by district, crop, required tonnes, dates, and daily rate.
              </p>
            </div>
            <div className="card">
              <div className="step-number">2</div>
              <h3 className="card-title mb-1">Request &amp; Book</h3>
              <p className="text-sm text-muted">
                Submit a storage request and optionally pair it with a refrigerated truck from our fleet directory.
              </p>
            </div>
            <div className="card">
              <div className="step-number">3</div>
              <h3 className="card-title mb-1">Owner Confirms</h3>
              <p className="text-sm text-muted">
                Storage owners review crop &amp; capacity details and confirm the slot, locking in your space.
              </p>
            </div>
            <div className="card">
              <div className="step-number">4</div>
              <h3 className="card-title mb-1">Auto-Bill &amp; Pay</h3>
              <p className="text-sm text-muted">
                Once completed, ColdLink generates an itemized bill based on tonnes × days × rate for easy payment.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Benefits */}
      <section className="section">
        <div className="container">
          <div className="section-header">
            <h2>Built for Every Cold Chain Stakeholder</h2>
            <p>Tailored dashboards and workflows for farmers, storage operators, and fleet owners.</p>
          </div>
          <div className="grid-3">
            <div className="card card-hover">
              <div className="icon-box">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                </svg>
              </div>
              <h3 className="card-title mb-1">For Farmers &amp; FPOs</h3>
              <p className="text-sm text-muted mb-2">
                Prevent distress sales and spoilage. Compare prices, check Google Maps locations, book storage, and pay transparently.
              </p>
              <Link to="/register?role=Farmer" className="text-sm fw-600 text-primary">
                Register as Farmer →
              </Link>
            </div>
            <div className="card card-hover">
              <div className="icon-box">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <path d="M3 21h18" />
                  <path d="M5 21V7l8-4 8 4v14" />
                </svg>
              </div>
              <h3 className="card-title mb-1">For Cold Storage Owners</h3>
              <p className="text-sm text-muted mb-2">
                Maximize chamber occupancy. List multiple facilities, publish seasonal capacity slots, and automate billing.
              </p>
              <Link to="/register?role=Owner" className="text-sm fw-600 text-primary">
                Register as Owner →
              </Link>
            </div>
            <div className="card card-hover">
              <div className="icon-box">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <rect x="1" y="3" width="15" height="13" />
                  <polygon points="16 8 20 8 23 11 23 16 16 16 16 8" />
                  <circle cx="5.5" cy="18.5" r="2.5" />
                  <circle cx="18.5" cy="18.5" r="2.5" />
                </svg>
              </div>
              <h3 className="card-title mb-1">For Transporters</h3>
              <p className="text-sm text-muted mb-2">
                Keep your reefer trucks moving. List routes, capacities, and availability so farmers can contact you directly.
              </p>
              <Link to="/register?role=Transporter" className="text-sm fw-600 text-primary">
                Register as Transporter →
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="footer">
        <div className="container footer-inner">
          <div>
            <div className="fw-700" style={{ fontSize: '1.15rem', color: '#fff' }}>ColdLink</div>
            <div className="text-sm" style={{ color: '#a7f3d0' }}>
              Cold Storage &amp; Transport Management System
            </div>
          </div>
          <div className="flex gap-2 flex-wrap text-sm">
            <Link to="/search-storage">Find Storage</Link>
            <Link to="/trucks">Reefer Trucks</Link>
            <Link to="/login">Login</Link>
            <Link to="/register">Register</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}

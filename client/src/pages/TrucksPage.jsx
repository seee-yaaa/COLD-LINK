import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { coldlinkApi } from '../api/client.js';
import { DashboardLayout } from '../components/DashboardLayout.jsx';
import { Modal } from '../components/Modal.jsx';
import { EmptyState, ErrorBanner, LoadingState } from '../components/StateViews.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { DISTRICTS } from '../utils/formatters.js';

export function TrucksPage() {
  const { isAuthenticated } = useAuth();
  const [routeFrom, setRouteFrom] = useState('');
  const [routeTo, setRouteTo] = useState('');
  const [minCap, setMinCap] = useState('');
  const [availableOnly, setAvailableOnly] = useState(false);

  const [trucks, setTrucks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [contactTruck, setContactTruck] = useState(null);

  const fetchTrucks = useCallback(
    async (params = {}) => {
      setLoading(true);
      setError('');
      try {
        const res = await coldlinkApi.listTrucks(params);
        setTrucks(res.trucks || []);
      } catch (err) {
        setError(err.message || 'Failed to load trucks.');
      } finally {
        setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    fetchTrucks({});
  }, [fetchTrucks, isAuthenticated]);

  const handleFilter = (e) => {
    e.preventDefault();
    fetchTrucks({
      from: routeFrom,
      to: routeTo,
      minCap: minCap ? Number(minCap) : undefined,
      availableOnly
    });
  };

  const handleReset = () => {
    setRouteFrom('');
    setRouteTo('');
    setMinCap('');
    setAvailableOnly(false);
    fetchTrucks({});
  };

  return (
    <DashboardLayout title="Refrigerated Trucks Directory">
      <section className="card mb-3">
        <div className="card-header">
          <div>
            <h2 className="card-title">Find Refrigerated Trucks</h2>
            <p className="text-sm text-muted">
              Connect directly with verified reefer transporters for farm-to-storage delivery
            </p>
          </div>
          <label className="flex items-center gap-1 text-sm fw-600">
            <input
              type="checkbox"
              checked={availableOnly}
              onChange={(e) => {
                const next = e.target.checked;
                setAvailableOnly(next);
                fetchTrucks({
                  from: routeFrom,
                  to: routeTo,
                  minCap: minCap ? Number(minCap) : undefined,
                  availableOnly: next
                });
              }}
            />
            Available Only
          </label>
        </div>

        <form className="form-grid-3" onSubmit={handleFilter}>
          <div className="form-group">
            <label className="form-label" htmlFor="trk-filter-from">Route From</label>
            <select id="trk-filter-from" className="form-control" value={routeFrom} onChange={(e) => setRouteFrom(e.target.value)}>
              <option value="">Any Origin</option>
              {DISTRICTS.map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="trk-filter-to">Route To</label>
            <select id="trk-filter-to" className="form-control" value={routeTo} onChange={(e) => setRouteTo(e.target.value)}>
              <option value="">Any Destination</option>
              {DISTRICTS.map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="trk-filter-cap">Min Capacity (Tonnes)</label>
            <div className="flex gap-1">
              <input
                id="trk-filter-cap"
                type="number"
                className="form-control"
                min="1"
                placeholder="e.g. 10"
                value={minCap}
                onChange={(e) => setMinCap(e.target.value)}
              />
              <button type="submit" className="btn btn-primary">Filter</button>
              <button type="button" className="btn btn-ghost" onClick={handleReset}>Reset</button>
            </div>
          </div>
        </form>
      </section>

      {error ? <div className="mb-3"><ErrorBanner message={error} onRetry={() => fetchTrucks({ from: routeFrom, to: routeTo, minCap, availableOnly })} /></div> : null}

      {loading ? (
        <LoadingState message="Loading refrigerated trucks..." />
      ) : !trucks.length ? (
        <EmptyState
          title="No refrigerated trucks match your route or capacity filters"
          description="Try broadening your origin, destination, or capacity requirements."
        />
      ) : (
        <div className="grid-3">
          {trucks.map((t) => {
            const avail = t.is_available !== false;
            return (
              <article key={t.truck_id} className="card card-hover">
                <div className="card-header">
                  <div>
                    <h3 className="card-title">{t.truck_id}</h3>
                    <div className="text-sm text-muted">{t.transporter_name || 'Verified Transporter'}</div>
                  </div>
                  <span className={`badge ${avail ? 'badge-available' : 'badge-unavailable'}`}>
                    {avail ? 'Available' : 'Busy'}
                  </span>
                </div>

                <div className="facility-meta">
                  <div>
                    <span className="text-muted">Route:</span>
                    <br />
                    <strong>{t.route_from} → {t.route_to}</strong>
                  </div>
                  <div>
                    <span className="text-muted">Capacity:</span>
                    <br />
                    <strong>{t.capacity_tonnes} Tonnes</strong>
                  </div>
                </div>

                <div className="flex items-center justify-between mt-2">
                  <span className="text-sm text-muted">
                    {t.contact_number ? `📞 ${t.contact_number}` : 'Sign in for dispatch phone'}
                  </span>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => setContactTruck(t)}
                  >
                    Contact Transporter
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <Modal
        isOpen={Boolean(contactTruck)}
        title="Contact Transporter"
        onClose={() => setContactTruck(null)}
        footer={
          contactTruck ? (
            <>
              <button type="button" className="btn btn-ghost" onClick={() => setContactTruck(null)}>
                Close
              </button>
              {contactTruck.contact_number ? (
                <a href={`tel:${contactTruck.contact_number}`} className="btn btn-primary">
                  Call Transporter
                </a>
              ) : (
                <Link to="/login" className="btn btn-primary" onClick={() => setContactTruck(null)}>
                  Sign In to View Phone
                </Link>
              )}
            </>
          ) : null
        }
      >
        {contactTruck ? (
          <div className="flex flex-col gap-1">
            <div>
              <span className="text-xs text-muted">TRANSPORTER</span>
              <div className="fw-700">{contactTruck.transporter_name || 'Verified Transporter'}</div>
            </div>
            <div>
              <span className="text-xs text-muted">TRUCK ID</span>
              <div className="fw-600">{contactTruck.truck_id}</div>
            </div>
            <div>
              <span className="text-xs text-muted">ROUTE &amp; CAPACITY</span>
              <div className="fw-600">
                {contactTruck.route_from} → {contactTruck.route_to} ({contactTruck.capacity_tonnes} MT)
              </div>
            </div>
            <div className="card mt-1" style={{ background: 'var(--bg-subtle)', padding: '1rem' }}>
              <div className="text-xs text-muted">DISPATCH PHONE</div>
              {contactTruck.contact_number ? (
                <div className="fw-700 text-primary" style={{ fontSize: '1.25rem' }}>
                  {contactTruck.contact_number}
                </div>
              ) : (
                <div className="text-sm text-muted mt-1">
                  Phone numbers are protected for guest visitors. Sign in to view the transporter&apos;s dispatch number.
                </div>
              )}
            </div>
          </div>
        ) : null}
      </Modal>
    </DashboardLayout>
  );
}

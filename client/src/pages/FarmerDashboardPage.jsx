import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { coldlinkApi } from '../api/client.js';
import { BookingsTable } from '../components/BookingsTable.jsx';
import { DashboardLayout } from '../components/DashboardLayout.jsx';
import { BoxIcon, CalendarIcon, CreditCardIcon, WarehouseIcon } from '../components/Icons.jsx';
import { ErrorBanner, LoadingState } from '../components/StateViews.jsx';
import { StorageSearchSection } from '../components/StorageSearchSection.jsx';
import { useToast } from '../context/ToastContext.jsx';

export function FarmerDashboardPage() {
  const { showToast } = useToast();
  const [overview, setOverview] = useState({ facilities: [], availability: [], trucks: [] });
  const [bookings, setBookings] = useState([]);
  const [bills, setBills] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [cancellingId, setCancellingId] = useState('');

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [ovRes, bkRes, payRes] = await Promise.all([
        coldlinkApi.getPublicOverview(),
        coldlinkApi.getMyBookings(),
        coldlinkApi.getMyPayments()
      ]);
      setOverview(ovRes);
      setBookings(bkRes.bookings || []);
      setBills(payRes.bills || []);
    } catch (err) {
      setError(err.message || 'Failed to load farmer dashboard.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const handleCancelBooking = async (booking) => {
    setCancellingId(booking.booking_id);
    try {
      await coldlinkApi.cancelBooking(booking.booking_id);
      showToast(`Booking ${booking.booking_id} cancelled and capacity released.`);
      await loadDashboard();
    } catch (err) {
      showToast(err.message || 'Unable to cancel booking.', true);
    } finally {
      setCancellingId('');
    }
  };

  const activeBookings = bookings.filter((b) => b.status === 'Requested' || b.status === 'Confirmed').length;
  const totalTonnes = bookings
    .filter((b) => b.status !== 'Declined' && b.status !== 'Cancelled')
    .reduce((sum, b) => sum + Number(b.quantity_tonnes || 0), 0);
  const pendingBills = bills.filter((p) => p.payment_status === 'Pending').length;
  const availableHubs = (overview.facilities || []).length;

  return (
    <DashboardLayout title="Farmer Dashboard">
      {error ? <div className="mb-3"><ErrorBanner message={error} onRetry={loadDashboard} /></div> : null}

      {/* KPI Cards */}
      <div className="grid-4 mb-3">
        <div className="kpi-card">
          <div>
            <div className="kpi-label">Active Bookings</div>
            <div className="kpi-value">{activeBookings}</div>
          </div>
          <div className="kpi-icon"><CalendarIcon /></div>
        </div>
        <div className="kpi-card">
          <div>
            <div className="kpi-label">Total Tonnes Booked</div>
            <div className="kpi-value">{totalTonnes} MT</div>
          </div>
          <div className="kpi-icon"><BoxIcon /></div>
        </div>
        <div className="kpi-card">
          <div>
            <div className="kpi-label">Pending Bills</div>
            <div className="kpi-value">{pendingBills}</div>
          </div>
          <div className="kpi-icon"><CreditCardIcon /></div>
        </div>
        <div className="kpi-card">
          <div>
            <div className="kpi-label">Cold Storage Hubs</div>
            <div className="kpi-value">{availableHubs}</div>
          </div>
          <div className="kpi-icon"><WarehouseIcon /></div>
        </div>
      </div>

      {/* Cold Storage Search */}
      <StorageSearchSection
        facilities={overview.facilities}
        availability={overview.availability}
        trucks={overview.trucks}
        loading={loading}
        error=""
        onRetry={loadDashboard}
        onBookingCreated={loadDashboard}
        gridColumnsClass="grid-2"
        headerAction={
          <Link to="/trucks" className="btn btn-outline btn-sm">
            Browse Reefer Trucks
          </Link>
        }
      />

      {/* Bookings Preview */}
      <section className="card mt-3">
        <div className="card-header">
          <div>
            <h2 className="card-title">My Bookings &amp; Billing Status</h2>
            <p className="text-sm text-muted">Track owner approvals and pay completed storage bills</p>
          </div>
          <div className="flex gap-1">
            <Link to="/farmer/bookings" className="btn btn-ghost btn-sm">Full Bookings</Link>
            <Link to="/farmer/payments" className="btn btn-primary btn-sm">Bills &amp; Payments</Link>
          </div>
        </div>

        {loading ? (
          <LoadingState message="Loading your bookings..." />
        ) : (
          <BookingsTable
            bookings={bookings}
            onCancelBooking={handleCancelBooking}
            cancellingId={cancellingId}
          />
        )}
      </section>
    </DashboardLayout>
  );
}

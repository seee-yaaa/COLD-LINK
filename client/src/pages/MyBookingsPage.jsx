import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { coldlinkApi } from '../api/client.js';
import { BookingsTable } from '../components/BookingsTable.jsx';
import { DashboardLayout } from '../components/DashboardLayout.jsx';
import { ErrorBanner, LoadingState } from '../components/StateViews.jsx';
import { useToast } from '../context/ToastContext.jsx';

export function MyBookingsPage() {
  const { showToast } = useToast();
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [cancellingId, setCancellingId] = useState('');

  const loadBookings = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await coldlinkApi.getMyBookings();
      setBookings(res.bookings || []);
    } catch (err) {
      setError(err.message || 'Failed to load bookings.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadBookings();
  }, [loadBookings]);

  const handleCancelBooking = async (booking) => {
    setCancellingId(booking.booking_id);
    try {
      await coldlinkApi.cancelBooking(booking.booking_id);
      showToast(`Booking ${booking.booking_id} cancelled and capacity released.`);
      await loadBookings();
    } catch (err) {
      showToast(err.message || 'Unable to cancel booking.', true);
    } finally {
      setCancellingId('');
    }
  };

  return (
    <DashboardLayout title="My Bookings">
      {error ? <div className="mb-3"><ErrorBanner message={error} onRetry={loadBookings} /></div> : null}

      <section className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">My Cold Storage Bookings</h2>
            <p className="text-sm text-muted">
              Track booking approvals from cold storage owners and associated billing status
            </p>
          </div>
          <div className="flex gap-1">
            <Link to="/search-storage" className="btn btn-primary btn-sm">+ New Booking</Link>
            <Link to="/farmer/payments" className="btn btn-outline btn-sm">View Bills</Link>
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

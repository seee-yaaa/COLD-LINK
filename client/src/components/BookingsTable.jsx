import { Link } from 'react-router-dom';
import { StatusBadge } from './StatusBadge.jsx';

export function BookingsTable({ bookings = [], onCancelBooking = null, cancellingId = '' }) {
  if (!bookings.length) {
    return (
      <div className="table-responsive">
        <table className="table">
          <tbody>
            <tr>
              <td colSpan={9} style={{ textAlign: 'center', padding: '2rem' }} className="text-muted">
                No bookings found yet. Search cold storage to request your first booking!
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    );
  }

  return (
    <div className="table-responsive">
      <table className="table">
        <thead>
          <tr>
            <th>Booking ID</th>
            <th>Facility</th>
            <th>Crop</th>
            <th>Qty</th>
            <th>Start Date</th>
            <th>End Date</th>
            <th>Status</th>
            <th>Payment</th>
            <th>Transport / Action</th>
          </tr>
        </thead>
        <tbody>
          {bookings.map((r) => (
            <tr key={r.booking_id}>
              <td className="fw-600">{r.booking_id}</td>
              <td>
                <div className="fw-600">{r.facility_name}</div>
                <div className="text-xs text-muted">{r.facility_location}</div>
              </td>
              <td>{r.crop}</td>
              <td>{r.quantity_tonnes} MT</td>
              <td>{r.start_date}</td>
              <td>{r.end_date}</td>
              <td>
                <StatusBadge status={r.status} />
              </td>
              <td>
                {r.payment_status === '—' || !r.payment_status ? (
                  <span className="text-muted text-xs">Not Billed</span>
                ) : (
                  <StatusBadge status={r.payment_status} />
                )}
              </td>
              <td>
                {r.payment_status === 'Pending' ? (
                  <Link to="/farmer/payments" className="btn btn-primary btn-sm">
                    Pay Bill
                  </Link>
                ) : r.status === 'Requested' && onCancelBooking ? (
                  <div className="flex items-center gap-1 flex-wrap">
                    <span className="text-xs text-muted">{r.truck_info || 'Self / None'}</span>
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      disabled={cancellingId === r.booking_id}
                      onClick={() => onCancelBooking(r)}
                    >
                      {cancellingId === r.booking_id ? 'Cancelling...' : 'Cancel'}
                    </button>
                  </div>
                ) : (
                  <span className="text-xs text-muted">{r.truck_info || 'Self / None'}</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

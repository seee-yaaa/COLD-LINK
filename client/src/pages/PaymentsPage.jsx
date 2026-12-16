import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { coldlinkApi } from '../api/client.js';
import { DashboardLayout } from '../components/DashboardLayout.jsx';
import { CheckIcon, ClockIcon, CreditCardIcon } from '../components/Icons.jsx';
import { Modal } from '../components/Modal.jsx';
import { ErrorBanner, LoadingState } from '../components/StateViews.jsx';
import { StatusBadge } from '../components/StatusBadge.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { PAYMENT_METHODS, formatINR } from '../utils/formatters.js';

export function PaymentsPage() {
  const { showToast } = useToast();
  const [bills, setBills] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [selectedBill, setSelectedBill] = useState(null);
  const [method, setMethod] = useState('UPI');
  const [amountInput, setAmountInput] = useState('');
  const [reference, setReference] = useState('');
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadBills = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await coldlinkApi.getMyPayments();
      setBills(res.bills || []);
    } catch (err) {
      setError(err.message || 'Failed to load bills.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadBills();
  }, [loadBills]);

  const totalPending = bills
    .filter((b) => b.payment_status === 'Pending' || b.payment_status === 'Rejected')
    .reduce((sum, b) => sum + Number(b.amount || 0), 0);
  const totalReported = bills
    .filter((b) => b.payment_status === 'Reported')
    .reduce((sum, b) => sum + Number(b.reported_amount ?? b.amount ?? 0), 0);
  const totalPaid = bills
    .filter((b) => b.payment_status === 'Paid')
    .reduce((sum, b) => sum + Number(b.amount || 0), 0);

  const openReportModal = (bill) => {
    setSelectedBill(bill);
    setMethod(bill.payment_method === 'Cash' ? 'Cash' : 'UPI');
    setAmountInput(String(bill.amount ?? ''));
    setReference('');
    setFormError('');
  };

  const handleReportSubmit = async (e) => {
    e.preventDefault();
    if (!selectedBill || submitting) return;
    setFormError('');

    const parsedAmount = Number(amountInput);
    if (!Number.isFinite(parsedAmount) || Math.abs(parsedAmount - Number(selectedBill.amount)) >= 0.01) {
      setFormError(`Enter the exact bill amount (${formatINR(selectedBill.amount)}).`);
      return;
    }

    setSubmitting(true);
    try {
      await coldlinkApi.reportPayment(selectedBill.payment_id, {
        payment_method: method,
        amount: parsedAmount,
        payment_reference: reference.trim()
      });
      showToast(`Payment report submitted for ${selectedBill.payment_id}. Awaiting owner verification.`);
      setSelectedBill(null);
      await loadBills();
    } catch (err) {
      const msg = err.message || 'Failed to submit payment report.';
      setFormError(msg);
      showToast(msg, true);
    } finally {
      setSubmitting(false);
    }
  };

  const methodMeta = PAYMENT_METHODS.find((m) => m.value === method) || PAYMENT_METHODS[0];

  return (
    <DashboardLayout title="Billing & External Cash/UPI Settlements">
      {error ? <div className="mb-3"><ErrorBanner message={error} onRetry={loadBills} /></div> : null}

      <div className="alert mb-3" style={{ background: 'var(--bg-subtle)', border: '1px solid var(--border-color)' }}>
        <div className="fw-600 mb-1" style={{ color: 'var(--bg-dark)' }}>
          Cash / UPI Settlement Pilot (External Transfer)
        </div>
        <p className="text-sm text-muted">
          Storage payments are settled directly with the facility owner outside ColdLink via Cash or UPI (not an online payment gateway).
          Submit your payment report below; your bill moves to <strong>Paid</strong> once the owner independently verifies receipt.
        </p>
      </div>

      {/* KPI Cards */}
      <div className="grid-3 mb-3">
        <div className="kpi-card">
          <div>
            <div className="kpi-label">Action Needed (Pending / Rejected)</div>
            <div className="kpi-value">{formatINR(totalPending)}</div>
          </div>
          <div className="kpi-icon"><CreditCardIcon /></div>
        </div>
        <div className="kpi-card">
          <div>
            <div className="kpi-label">Reported (Awaiting Verification)</div>
            <div className="kpi-value">{formatINR(totalReported)}</div>
          </div>
          <div className="kpi-icon"><ClockIcon /></div>
        </div>
        <div className="kpi-card">
          <div>
            <div className="kpi-label">Verified Paid</div>
            <div className="kpi-value">{formatINR(totalPaid)}</div>
          </div>
          <div className="kpi-icon"><CheckIcon /></div>
        </div>
      </div>

      {/* Bills Table */}
      <section className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Generated Storage Bills</h2>
            <p className="text-sm text-muted">
              Formula: Amount = Quantity (MT) × Number of Days × Price per Tonne per Day
            </p>
          </div>
          <Link to="/farmer/bookings" className="btn btn-ghost btn-sm">
            Back to Bookings
          </Link>
        </div>

        {loading ? (
          <LoadingState message="Loading storage bills..." />
        ) : !bills.length ? (
          <div className="table-responsive">
            <table className="table">
              <tbody>
                <tr>
                  <td colSpan={10} style={{ textAlign: 'center', padding: '2rem' }} className="text-muted">
                    No bills generated yet. Bills appear automatically once an owner marks a booking as Completed.
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        ) : (
          <div className="table-responsive">
            <table className="table">
              <thead>
                <tr>
                  <th>Bill ID</th>
                  <th>Booking</th>
                  <th>Bill Date</th>
                  <th>Qty × Days × Rate</th>
                  <th>Total Amount</th>
                  <th>Method &amp; Ref</th>
                  <th>Status</th>
                  <th>Action / Notes</th>
                </tr>
              </thead>
              <tbody>
                {bills.map((b) => {
                  const canReport = b.payment_status === 'Pending' || b.payment_status === 'Rejected';
                  return (
                    <tr key={b.payment_id}>
                      <td className="fw-600">{b.payment_id}</td>
                      <td>
                        <div>{b.booking_id}</div>
                        <div className="text-xs text-muted">{b.facility_name}</div>
                      </td>
                      <td>{b.bill_date}</td>
                      <td className="text-sm">
                        {b.qty} MT × {b.days}d × {formatINR(b.rate)}
                      </td>
                      <td className="fw-700">{formatINR(b.amount)}</td>
                      <td>
                        <div>{b.payment_method || '—'}</div>
                        {b.payment_reference ? (
                          <div className="text-xs text-muted">Ref: {b.payment_reference}</div>
                        ) : null}
                      </td>
                      <td><StatusBadge status={b.payment_status} /></td>
                      <td>
                        {canReport ? (
                          <div className="flex flex-col gap-1">
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              onClick={() => openReportModal(b)}
                            >
                              {b.payment_status === 'Rejected' ? 'Re-report Payment' : 'Report Payment'}
                            </button>
                            {b.payment_status === 'Rejected' && b.rejection_reason ? (
                              <div className="text-xs" style={{ color: 'var(--status-declined-text)' }}>
                                Rejected: {b.rejection_reason}
                              </div>
                            ) : null}
                          </div>
                        ) : b.payment_status === 'Reported' ? (
                          <span className="text-xs text-muted">
                            Awaiting owner verification
                          </span>
                        ) : (
                          <span className="text-xs text-muted">
                            Verified {b.payment_date || ''}
                            {b.verified_by ? ` (${b.verified_by})` : ''}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <Modal
        isOpen={Boolean(selectedBill)}
        title="Report External Cash / UPI Payment"
        onClose={() => {
          if (!submitting) setSelectedBill(null);
        }}
        disableClose={submitting}
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setSelectedBill(null)} disabled={submitting}>
              Cancel
            </button>
            <button type="submit" form="payment-report-form" className="btn btn-primary" disabled={submitting}>
              {submitting ? 'Submitting...' : 'Submit Payment Report'}
            </button>
          </>
        }
      >
        {selectedBill ? (
          <form id="payment-report-form" className="flex flex-col gap-2" onSubmit={handleReportSubmit}>
            <div className="text-sm text-muted">
              {selectedBill.payment_id} ({selectedBill.facility_name}) — {selectedBill.qty} MT × {selectedBill.days} day(s) × {formatINR(selectedBill.rate)}
            </div>

            {selectedBill.payment_status === 'Rejected' && selectedBill.rejection_reason ? (
              <div className="alert alert-error text-xs" role="alert">
                Previous report rejected: {selectedBill.rejection_reason}
              </div>
            ) : null}

            {formError ? <div className="alert alert-error text-xs" role="alert">{formError}</div> : null}

            <div className="card" style={{ background: 'var(--bg-subtle)', padding: '1rem' }}>
              <div className="text-xs text-muted fw-600">BILL AMOUNT DUE</div>
              <div className="fw-700 text-primary" style={{ fontSize: '1.5rem' }}>
                {formatINR(selectedBill.amount)}
              </div>
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="report-method">Settlement Method</label>
              <select
                id="report-method"
                className="form-control"
                value={method}
                onChange={(e) => setMethod(e.target.value)}
                required
              >
                {PAYMENT_METHODS.map((m) => (
                  <option key={m.value} value={m.value}>{m.label}</option>
                ))}
              </select>
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="report-amount">Amount Paid (INR)</label>
              <input
                id="report-amount"
                type="number"
                min="0"
                step="any"
                className="form-control"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                required
              />
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="report-ref">{methodMeta.refLabel}</label>
              <input
                id="report-ref"
                type="text"
                maxLength={120}
                className="form-control"
                placeholder={methodMeta.placeholder}
                value={reference}
                onChange={(e) => setReference(e.target.value)}
              />
            </div>

            <p className="text-xs text-muted">
              Note: Settlement happens outside ColdLink via Cash or UPI. Never enter UPI PINs, bank passwords, OTPs, or card numbers. The bill will remain <strong>Reported</strong> until the storage owner verifies receipt.
            </p>
          </form>
        ) : null}
      </Modal>
    </DashboardLayout>
  );
}

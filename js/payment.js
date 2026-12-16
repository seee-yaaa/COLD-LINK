/**
 * ColdLink - Billing & Payment Simulation
 */

(function () {
  'use strict';

  let currentUser = null;

  function getFarmerBills(userId) {
    const bookings = ColdLinkDB.getBookings().filter(b => b.user_id === userId);
    const bookingMap = Object.fromEntries(bookings.map(b => [b.booking_id, b]));
    const slots = ColdLinkDB.getAvailability();
    const facilities = ColdLinkDB.getFacilities();
    const payments = ColdLinkDB.getPayments().filter(p => bookingMap[p.booking_id]);

    return payments.map(p => {
      const b = bookingMap[p.booking_id];
      const slot = slots.find(s => s.availability_id === b.availability_id) || {};
      const facility = facilities.find(f => f.facility_id === slot.facility_id) || {};
      const days = ColdLinkUI.daysBetween(b.start_date, b.end_date);
      const rate = Number(facility.price_per_tonne ?? b.price_per_tonne ?? 0);
      const qty = Number(b.quantity_tonnes || 0);
      const computedAmount = p.amount || (qty * days * rate);

      return {
        ...p,
        facility_name: facility.name || b.facility_name || 'Cold Storage',
        qty,
        days,
        rate,
        amount: computedAmount
      };
    });
  }

  async function renderPaymentsPage() {
    let bills = [];
    try {
      bills = await ColdLinkAPI.getMyPayments(currentUser.user_id);
    } catch (err) {
      ColdLinkUI.toast(err.message || 'Failed to load bills.', true);
      return;
    }
    const totalPending = bills.filter(b => b.payment_status === 'Pending').reduce((s, b) => s + Number(b.amount), 0);
    const totalPaid = bills.filter(b => b.payment_status === 'Paid').reduce((s, b) => s + Number(b.amount), 0);

    document.getElementById('pay-kpi-total').textContent = bills.length;
    document.getElementById('pay-kpi-pending').textContent = ColdLinkUI.formatINR(totalPending);
    document.getElementById('pay-kpi-paid').textContent = ColdLinkUI.formatINR(totalPaid);

    const tbody = document.getElementById('payments-tbody');
    if (!bills.length) {
      tbody.innerHTML = `<tr><td colspan="10" style="text-align:center; padding:2rem;" class="text-muted">No bills generated yet. Bills appear automatically once an owner marks a booking as Completed.</td></tr>`;
      return;
    }

    tbody.innerHTML = bills.map(b => `
      <tr>
        <td class="fw-600">${ColdLinkUI.escapeHtml(b.payment_id)}</td>
        <td>${ColdLinkUI.escapeHtml(b.booking_id)}</td>
        <td>${b.bill_date}</td>
        <td>${b.qty} MT</td>
        <td>${b.days} day(s)</td>
        <td>${ColdLinkUI.formatINR(b.rate)}</td>
        <td class="fw-700">${ColdLinkUI.formatINR(b.amount)}</td>
        <td>${b.payment_method ? ColdLinkUI.escapeHtml(b.payment_method) : '—'}</td>
        <td>${ColdLinkUI.statusBadge(b.payment_status)}</td>
        <td>
          ${b.payment_status === 'Pending'
            ? `<button type="button" class="btn btn-primary btn-sm" data-pay-id="${ColdLinkUI.escapeHtml(b.payment_id)}">Pay Now</button>`
            : `<span class="text-xs text-muted">Paid ${b.payment_date || ''}</span>`}
        </td>
      </tr>
    `).join('');

    tbody.querySelectorAll('[data-pay-id]').forEach(btn => {
      btn.addEventListener('click', () => {
        const payId = btn.getAttribute('data-pay-id');
        const bill = bills.find(x => x.payment_id === payId);
        if (!bill) return;

        document.getElementById('sim-payment-id').value = bill.payment_id;
        document.getElementById('sim-bill-summary').textContent = `${bill.payment_id} (${bill.facility_name}) — ${bill.qty} MT × ${bill.days} day(s) × ${ColdLinkUI.formatINR(bill.rate)}`;
        document.getElementById('sim-bill-amount').textContent = ColdLinkUI.formatINR(bill.amount);
        ColdLinkUI.openModal('payment-modal');
      });
    });
  }

  function bindPaymentForm() {
    const methodSelect = document.getElementById('sim-method');
    const detailInput = document.getElementById('sim-ref');
    const detailLabel = document.getElementById('sim-ref-label');

    methodSelect.addEventListener('change', () => {
      const m = methodSelect.value;
      if (m === 'UPI') {
        detailLabel.textContent = 'UPI ID (Demo)';
        detailInput.placeholder = 'e.g. farmer@upi';
        detailInput.value = 'ramesh@okaxis';
      } else if (m === 'Card') {
        detailLabel.textContent = 'Card Last 4 Digits (Demo)';
        detailInput.placeholder = 'e.g. 4242';
        detailInput.value = '4242';
      } else {
        detailLabel.textContent = 'Cash Receipt Note (Demo)';
        detailInput.placeholder = 'Pay at facility counter';
        detailInput.value = 'Paid at Hub Counter';
      }
    });

    document.getElementById('payment-sim-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const payId = document.getElementById('sim-payment-id').value;
      const method = methodSelect.value;

      try {
        await ColdLinkAPI.payBill(payId, method);
        ColdLinkUI.closeModal('payment-modal');
        ColdLinkUI.toast(`Payment ${payId} completed via ${method}!`);
        await renderPaymentsPage();
      } catch (err) {
        ColdLinkUI.toast(err.message || 'Payment failed.', true);
      }
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    if (document.body.dataset.page !== 'payments') return;
    currentUser = ColdLinkUI.initDashboardShell('payments', 'Billing & Payments', ['Farmer']);
    if (!currentUser) return;
    bindPaymentForm();
    renderPaymentsPage();
  });
})();

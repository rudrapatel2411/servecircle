import { useState, useEffect, useCallback } from 'react';
import { HiOutlineCheckCircle, HiOutlinePrinter, HiOutlineReceiptPercent } from 'react-icons/hi2';
import { fetchB2BClientOverview, payB2BInvoiceApi } from '../../utils/b2bApi';
import { subscribeRealtimeEvent } from '../../utils/realtimeClient';
import InvoiceReceipt from '../../components/InvoiceReceipt';
import { SkeletonTable } from '../../components/ui';
import '../Dashboard.css';
import './B2BPages.css';

const B2BClientInvoices = () => {
  const [invoices, setInvoices] = useState([]);
  const [org, setOrg] = useState(null);
  const [activeInvoice, setActiveInvoice] = useState(null);
  const [loading, setLoading] = useState(true);
  const [payingId, setPayingId] = useState('');

  const loadInvoices = useCallback(async () => {
    try {
      const data = await fetchB2BClientOverview();
      setInvoices(data.invoices || []);
      if (data.organization) setOrg(data.organization);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadInvoices();
    return subscribeRealtimeEvent('b2b:invoice_updated', loadInvoices);
  }, [loadInvoices]);

  const handlePay = async (id) => {
    setPayingId(id);
    try {
      await payB2BInvoiceApi(id, 'Corporate UPI / NEFT');
      await loadInvoices();
    } finally {
      setPayingId('');
    }
  };

  return (
    <div className="page-content">
      {activeInvoice && (
        <InvoiceReceipt
          invoice={activeInvoice}
          type="b2b"
          onClose={() => setActiveInvoice(null)}
        />
      )}
      <div className="page-header">
        <div>
          <h1 className="page-title">GST Invoices &amp; Billing</h1>
          <p className="page-subtitle">Download or print official GST tax invoices for your work orders.</p>
        </div>
      </div>

      {loading ? (
        <SkeletonTable rows={4} columns={5} />
      ) : invoices.length === 0 ? (
        <div className="empty-state">
          <HiOutlineReceiptPercent style={{ fontSize: '2.2rem', color: '#94a3b8', marginBottom: '8px' }} />
          <p style={{ margin: 0, fontWeight: 600 }}>No B2B invoices generated yet. Completed Work Orders automatically create GST invoices here.</p>
        </div>
      ) : (
        <div className="b2b-card" style={{ padding: '16px' }}>
          <div className="sc-table-scroll">
            <table className="data-table b2b-table sc-table-cards">
              <thead>
                <tr>
                  <th>Invoice #</th>
                  <th>Description</th>
                  <th>Subtotal + GST</th>
                  <th>Total Payable</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {invoices.map((inv) => (
                  <tr key={inv.id}>
                    <td data-label="Invoice #"><strong>{inv.invoiceNumber}</strong></td>
                    <td data-label="Description">{inv.title}</td>
                    <td data-label="Subtotal + GST" className="sc-tnum">₹{inv.subtotalInr.toLocaleString('en-IN')} + ₹{inv.gstAmountInr.toLocaleString('en-IN')}</td>
                    <td data-label="Total Payable" className="sc-tnum"><strong>₹{inv.totalAmountInr.toLocaleString('en-IN')}</strong></td>
                    <td data-label="Status">
                      <span
                        className={`pl pill ${inv.status === 'PAID' ? 's-ok' : 's-wn'}`}
                        style={inv.status !== 'PAID' ? { background: '#fef3c7', color: '#92400e', border: '1px solid #fde68a' } : undefined}
                      >
                        {String(inv.status || '').replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase())}
                      </span>
                    </td>
                    <td data-label="Action">
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        {inv.status === 'PAID' ? (
                          <span style={{ color: '#16a34a', fontWeight: 700, fontSize: '0.82rem' }}>
                            <HiOutlineCheckCircle style={{ verticalAlign: 'middle' }} /> Paid
                          </span>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            disabled={payingId === inv.id}
                            onClick={() => handlePay(inv.id)}
                          >
                            {payingId === inv.id ? 'Paying...' : 'Pay Now'}
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          onClick={() => setActiveInvoice({ ...inv, organization: inv.organization || org })}
                        >
                          <HiOutlinePrinter /> Print / Save
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

export default B2BClientInvoices;

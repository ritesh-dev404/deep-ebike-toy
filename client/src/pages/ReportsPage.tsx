import React, { useState, useEffect } from 'react';
import api, { API_BASE_URL } from '../api/client';
import { Sale } from '../types';
import { useAuth } from '../context/AuthContext';
import { Badge } from '../components/common/Badge';
import { InvoiceModal } from '../components/billing/InvoiceModal';
import { Modal } from '../components/common/Modal';
import {
  BarChart3,
  Search,
  Download,
  Eye,
  Trash2,
  FileText,
  Calendar,
  AlertTriangle,
  CheckCircle2,
  AlertCircle,
  X,
  User,
  CreditCard,
} from 'lucide-react';

export const ReportsPage: React.FC = () => {
  const { isOwner } = useAuth();
  const [sales, setSales] = useState<Sale[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [paymentFilter, setPaymentFilter] = useState('ALL');
  const [isLoading, setIsLoading] = useState(true);

  // Notification state
  const [notification, setNotification] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // View Invoice Modal
  const [selectedSale, setSelectedSale] = useState<Sale | null>(null);
  const [showInvoiceModal, setShowInvoiceModal] = useState(false);

  // Delete / Cancel Invoice Modal State
  const [saleToDelete, setSaleToDelete] = useState<Sale | null>(null);
  const [deleteReason, setDeleteReason] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);

  useEffect(() => {
    fetchSales();
  }, [statusFilter, paymentFilter]);

  const fetchSales = async () => {
    setIsLoading(true);
    try {
      let url = `/billing?status=${statusFilter}&paymentMethod=${paymentFilter}`;
      const res = await api.get(url);
      if (res.data.success) setSales(res.data.data);
    } catch (e) {
      console.error(e);
    } finally {
      setIsLoading(false);
    }
  };

  const handleExportExcel = () => {
    window.open(`${API_BASE_URL}/reports/export/sales-excel`, '_blank');
  };

  const handleOpenInvoice = async (id: string) => {
    try {
      const res = await api.get(`/billing/${id}`);
      if (res.data.success) {
        setSelectedSale(res.data.data);
        setShowInvoiceModal(true);
      }
    } catch (err: any) {
      setNotification({
        type: 'error',
        message: err.message || 'Failed to fetch invoice details',
      });
    }
  };

  const handleConfirmDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!saleToDelete || !deleteReason.trim()) return;

    setIsDeleting(true);
    try {
      const res = await api.delete(`/billing/${saleToDelete.id}`, {
        data: { reason: deleteReason.trim() },
      });

      setNotification({
        type: 'success',
        message:
          res.data.message ||
          `Invoice #${saleToDelete.invoiceNumber} deleted/cancelled successfully and inventory restored.`,
      });
      setSaleToDelete(null);
      setDeleteReason('');
      fetchSales();
    } catch (err: any) {
      setNotification({
        type: 'error',
        message: err.response?.data?.message || err.message || 'Failed to delete/cancel invoice',
      });
    } finally {
      setIsDeleting(false);
    }
  };

  const filtered = sales.filter((s) => {
    const q = search.toLowerCase();
    return (
      s.invoiceNumber.toLowerCase().includes(q) ||
      s.customerName?.toLowerCase().includes(q) ||
      s.customerPhone?.includes(q)
    );
  });

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-black text-slate-900 dark:text-white">
            Sales Ledger & Invoicing Reports
          </h2>
          <p className="text-xs text-slate-500">
            View completed transactions, reprint receipts, or process authorized cancellations
          </p>
        </div>

        <button
          onClick={handleExportExcel}
          className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-navy-800 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-50 self-start sm:self-auto"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Export Sales Ledger (.xlsx)</span>
        </button>
      </div>

      {/* Notification Toast Banner */}
      {notification && (
        <div
          className={`p-3.5 rounded-xl border text-xs flex items-center justify-between transition-all ${
            notification.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
              : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-300'
          }`}
        >
          <div className="flex items-center gap-2">
            {notification.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 flex-shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 flex-shrink-0" />
            )}
            <span className="font-semibold">{notification.message}</span>
          </div>
          <button
            onClick={() => setNotification(null)}
            className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Filter Bar */}
      <div className="p-4 bg-white dark:bg-navy-850 rounded-2xl border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search invoice number, customer name or phone..."
            className="w-full pl-10 pr-4 py-2 text-xs bg-slate-50 dark:bg-navy-900 border rounded-xl focus:outline-none focus:border-orange-500"
          />
        </div>

        <div className="flex items-center gap-2">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 text-xs font-semibold bg-slate-50 dark:bg-navy-900 border rounded-xl"
          >
            <option value="ALL">All Statuses</option>
            <option value="COMPLETED">Completed Only</option>
            <option value="CANCELLED">Cancelled Only</option>
          </select>

          <select
            value={paymentFilter}
            onChange={(e) => setPaymentFilter(e.target.value)}
            className="px-3 py-2 text-xs font-semibold bg-slate-50 dark:bg-navy-900 border rounded-xl"
          >
            <option value="ALL">All Payment Methods</option>
            <option value="CASH">Cash</option>
            <option value="UPI">UPI / QR</option>
            <option value="CARD">Card</option>
            <option value="BANK_TRANSFER">Bank Transfer</option>
            <option value="EMI">EMI</option>
            <option value="OTHER">Other</option>
          </select>
        </div>
      </div>

      {/* Sales Table */}
      <div className="bg-white dark:bg-navy-850 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 dark:bg-navy-900 text-slate-500 uppercase font-bold">
              <tr>
                <th className="py-3 px-4">Invoice #</th>
                <th className="py-3 px-4">Date & Time</th>
                <th className="py-3 px-4">Customer</th>
                <th className="py-3 px-4">Payment</th>
                <th className="py-3 px-4 text-right">Taxable Subtotal</th>
                <th className="py-3 px-4 text-right">Tax (GST)</th>
                <th className="py-3 px-4 text-right">Grand Total</th>
                <th className="py-3 px-4 text-center">Status</th>
                <th className="py-3 px-4">Cashier</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filtered.map((s) => (
                <tr key={s.id} className="hover:bg-slate-50 dark:hover:bg-navy-900/40">
                  <td className="py-3.5 px-4 font-mono font-bold text-slate-900 dark:text-white">
                    {s.invoiceNumber}
                  </td>
                  <td className="py-3.5 px-4 text-slate-500">
                    {new Date(s.saleDate).toLocaleString()}
                  </td>
                  <td className="py-3.5 px-4">
                    <p className="font-semibold text-slate-800 dark:text-slate-200">
                      {s.customer?.name || s.customerName || 'Walk-in'}
                    </p>
                    {s.customerPhone && (
                      <p className="text-[10px] text-slate-400">{s.customerPhone}</p>
                    )}
                  </td>
                  <td className="py-3.5 px-4">
                    <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-semibold">
                      {s.paymentMethod}
                    </span>
                  </td>
                  <td className="py-3.5 px-4 text-right text-slate-600 dark:text-slate-300 font-mono">
                    ₹ {s.subtotal.toFixed(2)}
                  </td>
                  <td className="py-3.5 px-4 text-right text-slate-500 font-mono">
                    ₹ {s.taxAmount.toFixed(2)}
                  </td>
                  <td className="py-3.5 px-4 text-right font-black text-slate-900 dark:text-white">
                    ₹ {s.grandTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                  </td>
                  <td className="py-3.5 px-4 text-center">
                    <Badge variant={s.status === 'COMPLETED' ? 'success' : 'danger'} size="sm">
                      {s.status}
                    </Badge>
                  </td>
                  <td className="py-3.5 px-4 text-slate-500">
                    {s.createdBy?.fullName}
                  </td>
                  <td className="py-3.5 px-4 text-right">
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        onClick={() => handleOpenInvoice(s.id)}
                        title="View / Reprint Invoice"
                        className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-navy-800"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>

                      {isOwner && s.status === 'COMPLETED' && (
                        <button
                          onClick={() => setSaleToDelete(s)}
                          title="Delete / Cancel Invoice (Owner Only)"
                          className="p-1.5 rounded-lg text-rose-500 hover:text-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Invoice Viewer Modal */}
      <InvoiceModal
        sale={selectedSale}
        isOpen={showInvoiceModal}
        onClose={() => setShowInvoiceModal(false)}
      />

      {/* Delete / Cancel Invoice Confirmation Modal */}
      {saleToDelete && (
        <Modal
          isOpen={true}
          onClose={() => setSaleToDelete(null)}
          title={`Delete / Cancel Invoice #${saleToDelete.invoiceNumber}`}
          maxWidth="md"
        >
          <form onSubmit={handleConfirmDelete} className="space-y-4">
            {/* Invoice Highlights Badge */}
            <div className="p-4 bg-slate-50 dark:bg-navy-900 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-[10px] text-slate-400 uppercase font-bold block">Invoice Number</span>
                  <span className="font-mono font-bold text-slate-900 dark:text-white text-sm">
                    #{saleToDelete.invoiceNumber}
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-[10px] text-slate-400 uppercase font-bold block">Invoice Total</span>
                  <span className="font-mono font-black text-rose-600 dark:text-rose-400 text-sm">
                    ₹ {saleToDelete.grandTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                  </span>
                </div>
              </div>

              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 grid grid-cols-2 gap-2 text-xs text-slate-600 dark:text-slate-300">
                <div>
                  <span className="text-[10px] text-slate-400 block font-bold">Customer</span>
                  <span>{saleToDelete.customer?.name || saleToDelete.customerName || 'Walk-in'}</span>
                </div>
                <div>
                  <span className="text-[10px] text-slate-400 block font-bold">Payment Mode</span>
                  <span>{saleToDelete.paymentMethod}</span>
                </div>
              </div>
            </div>

            <div className="p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-xl text-rose-800 dark:text-rose-300 text-xs flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 flex-shrink-0" />
              <span>
                <strong>Warning:</strong> Deleting this invoice will mark it as CANCELLED, restore product stock back to inventory, and release any attached serial/chassis numbers.
              </span>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-500 uppercase block mb-1">
                Reason for Deletion / Cancellation <span className="text-rose-500">*</span>
              </label>
              <textarea
                required
                rows={3}
                value={deleteReason}
                onChange={(e) => setDeleteReason(e.target.value)}
                placeholder="e.g. Customer returned items, erroneous duplicate bill, order cancelled..."
                className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-navy-900 border rounded-xl text-slate-900 dark:text-white focus:outline-none focus:border-rose-500"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setSaleToDelete(null)}
                disabled={isDeleting}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-navy-800"
              >
                Dismiss
              </button>
              <button
                type="submit"
                disabled={isDeleting || !deleteReason.trim()}
                className="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold shadow-md shadow-rose-600/20 disabled:opacity-50 transition-all"
              >
                {isDeleting ? 'Deleting Invoice...' : 'Confirm Deletion & Restore Stock'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
};

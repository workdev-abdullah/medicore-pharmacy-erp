import { formatINR, rupeesToPaise } from '@medicore/shared-utils';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileText,
  IndianRupee,
  MessageCircle,
  Package,
  Plus,
  Printer,
  RotateCcw,
  Search,
  TrendingUp,
  Users,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useSelector } from 'react-redux';
import { apiClient } from '../../services/api';
import type { RootState } from '../../store';
import { InvoicePrintModal } from '../pos/InvoicePrintModal';
import { SaleReturnModal } from '../sales/SaleReturnModal';

type DashboardTab = 'invoices' | 'lowStock' | 'nearExpiry' | 'refills' | 'dues';

function buildWhatsAppUrl(phone: string, text: string) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return null;
  const intl = digits.length === 10 ? `91${digits}` : digits;
  return `https://wa.me/${intl}?text=${encodeURIComponent(text)}`;
}

export function DashboardPage() {
  const qc = useQueryClient();
  const branchId = useSelector((s: RootState) => s.auth.activeBranchId);

  const [activeTab, setActiveTab] = useState<DashboardTab>('invoices');
  const [invoiceSearch, setInvoiceSearch] = useState('');
  const [saleTypeFilter, setSaleTypeFilter] = useState<'ALL' | 'RETAIL' | 'WHOLESALE' | 'ONLINE'>('ALL');
  const [printSale, setPrintSale] = useState<any | null>(null);
  const [returnSale, setReturnSale] = useState<any | null>(null);

  // Quick Restock state directly from Low Stock Alerts
  const [restockItem, setRestockItem] = useState<any | null>(null);
  const [restockBatch, setRestockBatch] = useState('');
  const [restockExpiry, setRestockExpiry] = useState('2028-12-31');
  const [restockQty, setRestockQty] = useState('50');
  const [restockCost, setRestockCost] = useState('');
  const [restockMsg, setRestockMsg] = useState<string | null>(null);
  const [restockErr, setRestockErr] = useState<string | null>(null);

  const todayParams = useMemo(() => {
    const now = new Date();
    const from = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0).toISOString();
    const to = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999).toISOString();
    return { from, to };
  }, []);

  const { data: pnl } = useQuery({
    queryKey: ['pnl', branchId],
    queryFn: async () => (await apiClient.get('/finance/pnl')).data.data,
    enabled: Boolean(branchId),
  });

  const { data: todayOverview } = useQuery({
    queryKey: ['dash-today-overview', branchId, todayParams],
    queryFn: async () => (await apiClient.get('/analytics/overview', { params: todayParams })).data.data,
    enabled: Boolean(branchId),
  });

  const { data: custIntel } = useQuery({
    queryKey: ['dash-customer-intel', branchId],
    queryFn: async () => (await apiClient.get('/analytics/customers')).data.data,
    enabled: Boolean(branchId),
  });

  const { data: parties } = useQuery({
    queryKey: ['dash-parties', branchId],
    queryFn: async () => (await apiClient.get('/analytics/parties')).data.data,
    enabled: Boolean(branchId),
  });

  const { data: alerts } = useQuery({
    queryKey: ['alerts', branchId],
    queryFn: async () => (await apiClient.get('/inventory/alerts')).data.data,
    enabled: Boolean(branchId),
  });

  const { data: sales = [], isLoading: loadingSales } = useQuery({
    queryKey: ['sales', branchId],
    queryFn: async () => (await apiClient.get('/sales')).data.data,
    enabled: Boolean(branchId),
  });

  const { data: products = [] } = useQuery({
    queryKey: ['products'],
    queryFn: async () => (await apiClient.get('/catalog/products')).data.data,
    enabled: Boolean(restockItem),
  });

  const lowStockList: any[] = alerts?.lowStock ?? [];
  const nearExpiryList: any[] = alerts?.nearExpiry ?? [];
  const refillList: any[] = custIntel?.refillCandidates ?? [];
  const retailDuesList: any[] = custIntel?.retailCustomersWithDues ?? [];
  const wholesaleDuesList: any[] = parties?.wholesaleBuyersWithDues ?? [];

  const todayTotals = todayOverview?.totals ?? {};
  const totalPendingDuesPaise =
    (custIntel?.summary?.totalRetailOutstandingPaise ?? 0) + (parties?.wholesaleBuyerOutstandingPaise ?? 0);
  const totalDueAccounts = retailDuesList.length + wholesaleDuesList.length;

  const filteredSales = useMemo(() => {
    const q = invoiceSearch.trim().toLowerCase();
    return sales.filter((s: any) => {
      if (saleTypeFilter !== 'ALL' && s.saleType !== saleTypeFilter) return false;
      if (!q) return true;
      const buyer = s.wholesaleSnapshot?.businessName || s.customerSnapshot?.name || '';
      const phone = s.customerSnapshot?.phone || '';
      return (
        String(s.invoiceNumber || '').toLowerCase().includes(q) ||
        buyer.toLowerCase().includes(q) ||
        phone.toLowerCase().includes(q)
      );
    });
  }, [sales, invoiceSearch, saleTypeFilter]);

  const quickRestock = useMutation({
    mutationFn: async () => {
      if (!restockItem) return;
      const qtyNum = Math.floor(Number(restockQty) || 0);
      if (qtyNum <= 0) throw new Error('Restock quantity must be > 0');
      const prod = products.find((p: any) => String(p._id) === String(restockItem.productId));
      const mrpPaise = prod?.mrpPaise ?? 10000;
      const costNum = Number(restockCost);
      const unitCostPaise =
        restockCost.trim() && Number.isFinite(costNum) && costNum >= 0
          ? rupeesToPaise(costNum)
          : Math.round((prod?.defaultWholesalePricePaise ?? mrpPaise) * 0.85);
      return apiClient.post(
        '/inventory/adjust',
        {
          productId: restockItem.productId,
          batchNumber: restockBatch.trim().toUpperCase() || `B-${restockItem.sku}-${Date.now().toString().slice(-3)}`,
          expiryDate: restockExpiry || '2028-12-31',
          qtyDelta: qtyNum,
          unitCostPaise,
          mrpPaise,
          reason: 'Quick restock from Dashboard Low Stock Alert',
        },
        { headers: { 'Idempotency-Key': `dash-restock-${restockItem.productId}-${Date.now()}` } }
      );
    },
    onSuccess: () => {
      setRestockErr(null);
      setRestockMsg(`Added ${restockQty} stock for "${restockItem?.name}" — ready in POS!`);
      setRestockItem(null);
      setRestockBatch('');
      setRestockQty('50');
      setRestockCost('');
      qc.invalidateQueries({ queryKey: ['alerts'] });
      qc.invalidateQueries({ queryKey: ['batches'] });
    },
    onError: (err: any) => {
      setRestockMsg(null);
      setRestockErr(err?.response?.data?.error?.message || err?.message || 'Restock failed');
    },
  });

  function daysUntilExpiry(dateStr: string): number {
    return Math.ceil((new Date(dateStr).getTime() - Date.now()) / 86400000);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Pharmacy Dashboard</h1>
          <p className="text-xs text-slate-500">
            Live branch performance, today&apos;s pulse, invoice reprint &amp; returns, restock, expiry, and refill alerts.
          </p>
        </div>
      </div>

      {/* Today's Live Pulse Strip */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-emerald-800">
            <TrendingUp className="h-3.5 w-3.5" /> Today&apos;s Sales ({todayTotals.invoiceCount ?? 0} bills)
          </p>
          <p className="mt-1.5 text-xl font-bold text-emerald-900">{formatINR(todayTotals.grandTotalPaise ?? 0)}</p>
          <p className="mt-0.5 text-[11px] text-emerald-700">
            Avg Bill: {formatINR(todayTotals.avgBillValuePaise ?? 0)}
          </p>
        </div>

        <div className="rounded-xl border bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Today&apos;s Est. Gross Profit</p>
          <p className="mt-1.5 text-xl font-bold text-slate-900">{formatINR(todayTotals.grossProfitPaise ?? 0)}</p>
          <p className="mt-0.5 text-[11px] text-slate-500">
            Margin: {todayTotals.grossMarginPercent ?? 0}% • Cash In: {formatINR(todayOverview?.cashSummary?.inPaise ?? 0)}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setActiveTab('refills')}
          className={`rounded-xl border bg-white p-4 text-left transition hover:border-emerald-400 ${
            activeTab === 'refills' ? 'border-emerald-500 ring-1 ring-emerald-500' : ''
          }`}
        >
          <p className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
            <Users className="h-3.5 w-3.5 text-emerald-600" /> Refill Reminders Due
          </p>
          <p className="mt-1.5 text-xl font-bold text-emerald-700">{refillList.length}</p>
          <p className="mt-0.5 text-[11px] font-semibold text-emerald-700">Send WhatsApp reminders →</p>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('dues')}
          className={`rounded-xl border bg-white p-4 text-left transition hover:border-rose-400 ${
            activeTab === 'dues' ? 'border-rose-500 ring-1 ring-rose-500' : ''
          }`}
        >
          <p className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
            <IndianRupee className="h-3.5 w-3.5 text-rose-600" /> Total Pending Dues ({totalDueAccounts})
          </p>
          <p className="mt-1.5 text-xl font-bold text-rose-600">{formatINR(totalPendingDuesPaise)}</p>
          <p className="mt-0.5 text-[11px] font-semibold text-rose-700">View retail &amp; B2B dues →</p>
        </button>
      </div>

      {/* Overall KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <div className="rounded-xl border bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Overall Gross Sales</p>
          <p className="mt-1.5 text-lg font-bold text-emerald-700">{formatINR(pnl?.grossSalesPaise ?? 0)}</p>
        </div>

        <div className="rounded-xl border bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Overall Net Profit</p>
          <p className="mt-1.5 text-lg font-bold text-slate-900">{formatINR(pnl?.netProfitPaise ?? 0)}</p>
        </div>

        <button
          type="button"
          onClick={() => setActiveTab('invoices')}
          className={`rounded-xl border bg-white p-4 text-left transition hover:border-emerald-400 ${
            activeTab === 'invoices' ? 'border-emerald-500 ring-1 ring-emerald-500' : ''
          }`}
        >
          <p className="text-xs font-medium text-slate-500">Total Invoices</p>
          <p className="mt-1.5 text-lg font-bold text-slate-900">{pnl?.salesCount ?? sales.length}</p>
          <p className="mt-0.5 text-[11px] font-semibold text-emerald-700">View / Reprint / Return →</p>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('lowStock')}
          className={`rounded-xl border bg-white p-4 text-left transition hover:border-amber-400 ${
            activeTab === 'lowStock' ? 'border-amber-500 ring-1 ring-amber-500' : ''
          }`}
        >
          <p className="text-xs font-medium text-slate-500">Low Stock Alerts</p>
          <p className="mt-1.5 text-lg font-bold text-amber-600">{lowStockList.length}</p>
          <p className="mt-0.5 text-[11px] font-semibold text-amber-700">Click to restock →</p>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('nearExpiry')}
          className={`rounded-xl border bg-white p-4 text-left transition hover:border-rose-400 ${
            activeTab === 'nearExpiry' ? 'border-rose-500 ring-1 ring-rose-500' : ''
          }`}
        >
          <p className="text-xs font-medium text-slate-500">Expiring (≤ 90 Days)</p>
          <p className="mt-1.5 text-lg font-bold text-rose-600">{nearExpiryList.length}</p>
          <p className="mt-0.5 text-[11px] font-semibold text-rose-700">Check batches →</p>
        </button>
      </div>

      {/* Section Tabs */}
      <div className="flex flex-wrap gap-2 border-b pb-3">
        <button
          type="button"
          onClick={() => setActiveTab('invoices')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold ${
            activeTab === 'invoices' ? 'bg-slate-900 text-white' : 'border bg-white text-slate-700 hover:bg-slate-50'
          }`}
        >
          <FileText className="h-3.5 w-3.5" /> Recent Invoices ({sales.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('lowStock')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold ${
            activeTab === 'lowStock' ? 'bg-amber-600 text-white' : 'border bg-white text-slate-700 hover:bg-slate-50'
          }`}
        >
          <Package className="h-3.5 w-3.5" /> Low Stock ({lowStockList.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('nearExpiry')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold ${
            activeTab === 'nearExpiry' ? 'bg-rose-600 text-white' : 'border bg-white text-slate-700 hover:bg-slate-50'
          }`}
        >
          <Clock className="h-3.5 w-3.5" /> Expiring Soon ({nearExpiryList.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('refills')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold ${
            activeTab === 'refills' ? 'bg-emerald-600 text-white' : 'border bg-white text-slate-700 hover:bg-slate-50'
          }`}
        >
          <MessageCircle className="h-3.5 w-3.5" /> Refill Reminders ({refillList.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('dues')}
          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold ${
            activeTab === 'dues' ? 'bg-rose-700 text-white' : 'border bg-white text-slate-700 hover:bg-slate-50'
          }`}
        >
          <IndianRupee className="h-3.5 w-3.5" /> Pending Dues ({totalDueAccounts})
        </button>
      </div>

      {/* TAB 1: RECENT INVOICES WITH REPRINT & RETURN */}
      {activeTab === 'invoices' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative min-w-[240px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                value={invoiceSearch}
                onChange={(e) => setInvoiceSearch(e.target.value)}
                placeholder="Search invoice no, customer name, mobile, or wholesale buyer..."
                className="w-full rounded-xl border bg-white py-2 pl-9 pr-4 text-sm"
              />
            </div>
            <div className="flex rounded-xl border bg-white p-1 text-xs font-semibold">
              {(['ALL', 'RETAIL', 'WHOLESALE', 'ONLINE'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setSaleTypeFilter(t)}
                  className={`rounded-lg px-3 py-1 ${
                    saleTypeFilter === t ? 'bg-emerald-600 text-white' : 'text-slate-600'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border bg-white">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="p-3">Invoice / Date</th>
                  <th className="p-3">Type</th>
                  <th className="p-3">Customer / Buyer</th>
                  <th className="p-3 text-center">Items</th>
                  <th className="p-3 text-right">Amount</th>
                  <th className="p-3">Status</th>
                  <th className="p-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {loadingSales ? (
                  <tr>
                    <td colSpan={7} className="p-6 text-center text-xs text-slate-400">
                      Loading invoices...
                    </td>
                  </tr>
                ) : filteredSales.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-6 text-center text-xs text-slate-400">
                      No invoices found matching your filter.
                    </td>
                  </tr>
                ) : (
                  filteredSales.map((s: any) => {
                    const buyerName = s.wholesaleSnapshot?.businessName || s.customerSnapshot?.name || 'Walk-in';
                    const phone = s.customerSnapshot?.phone || '';
                    return (
                      <tr key={s._id} className="hover:bg-slate-50/60">
                        <td className="p-3">
                          <p className="font-mono text-xs font-bold text-slate-900">{s.invoiceNumber}</p>
                          <p className="text-[11px] text-slate-500">
                            {new Date(s.createdAt).toLocaleString('en-IN')}
                          </p>
                        </td>
                        <td className="p-3">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              s.saleType === 'WHOLESALE'
                                ? 'bg-blue-100 text-blue-800'
                                : s.saleType === 'ONLINE'
                                  ? 'bg-purple-100 text-purple-800'
                                  : 'bg-emerald-100 text-emerald-800'
                            }`}
                          >
                            {s.saleType}
                          </span>
                        </td>
                        <td className="p-3">
                          <p className="font-medium text-slate-900">{buyerName}</p>
                          {phone && <p className="text-[11px] text-slate-500">{phone}</p>}
                        </td>
                        <td className="p-3 text-center text-xs font-semibold text-slate-700">
                          {s.items?.length ?? 0}
                        </td>
                        <td className="p-3 text-right">
                          <p className="font-bold text-slate-900">{formatINR(s.grandTotalPaise)}</p>
                          {s.dueAmountPaise > 0 && (
                            <p className="text-[11px] font-semibold text-amber-700">
                              Due: {formatINR(s.dueAmountPaise)}
                            </p>
                          )}
                        </td>
                        <td className="p-3">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              s.status === 'CANCELLED'
                                ? 'bg-rose-100 text-rose-800'
                                : 'bg-emerald-100 text-emerald-800'
                            }`}
                          >
                            {s.status}
                          </span>
                          {s.refundedAmountPaise > 0 && (
                            <p className="mt-0.5 text-[10px] font-semibold text-amber-700">
                              Returned: {formatINR(s.refundedAmountPaise)}
                            </p>
                          )}
                        </td>
                        <td className="p-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setPrintSale(s)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:border-emerald-500 hover:text-emerald-700"
                            >
                              <Printer className="h-3.5 w-3.5" /> Reprint
                            </button>
                            <button
                              type="button"
                              onClick={() => setReturnSale(s)}
                              className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 hover:bg-amber-100"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                              {s.status === 'CANCELLED' ? 'Details' : 'Return / CN'}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: CLICKABLE LOW STOCK ALERTS WITH QUICK RESTOCK */}
      {activeTab === 'lowStock' && (
        <div className="space-y-4">
          {restockErr && (
            <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
              <AlertTriangle className="h-4 w-4 shrink-0" /> {restockErr}
            </div>
          )}
          {restockMsg && (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
              <CheckCircle2 className="h-4 w-4 shrink-0" /> {restockMsg}
            </div>
          )}

          {restockItem && (
            <div className="flex flex-wrap items-end gap-3 rounded-xl border border-blue-200 bg-blue-50 p-4">
              <div className="min-w-[180px] flex-1">
                <p className="text-xs font-bold text-blue-900">Quick Restock: {restockItem.name}</p>
                <p className="text-[11px] text-blue-700">
                  SKU: {restockItem.sku} • Current On-Hand: {restockItem.onHand}
                </p>
              </div>
              <div>
                <label className="block text-[10px] font-semibold text-blue-900">Batch No.</label>
                <input
                  value={restockBatch}
                  onChange={(e) => setRestockBatch(e.target.value)}
                  placeholder="Auto"
                  className="w-32 rounded border bg-white px-2 py-1 text-xs uppercase"
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold text-blue-900">Expiry</label>
                <input
                  type="date"
                  value={restockExpiry}
                  onChange={(e) => setRestockExpiry(e.target.value)}
                  className="rounded border bg-white px-2 py-1 text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold text-blue-900">Add Qty *</label>
                <input
                  type="number"
                  min="1"
                  value={restockQty}
                  onChange={(e) => setRestockQty(e.target.value)}
                  className="w-20 rounded border bg-white px-2 py-1 text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold text-blue-900">Unit Cost (₹)</label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={restockCost}
                  onChange={(e) => setRestockCost(e.target.value)}
                  placeholder="Auto"
                  className="w-24 rounded border bg-white px-2 py-1 text-xs"
                />
              </div>
              <button
                type="button"
                disabled={quickRestock.isPending}
                onClick={() => quickRestock.mutate()}
                className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white"
              >
                {quickRestock.isPending ? 'Adding...' : 'Save Stock'}
              </button>
              <button
                type="button"
                onClick={() => setRestockItem(null)}
                className="rounded-lg border bg-white px-3 py-1.5 text-xs"
              >
                Cancel
              </button>
            </div>
          )}

          <div className="overflow-x-auto rounded-xl border bg-white">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="p-3">Medicine Name</th>
                  <th className="p-3">SKU</th>
                  <th className="p-3 text-center">On Hand</th>
                  <th className="p-3 text-center">Reorder Level</th>
                  <th className="p-3">Severity</th>
                  <th className="p-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {lowStockList.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-6 text-center text-xs text-emerald-700">
                      All active medicines are above reorder levels.
                    </td>
                  </tr>
                ) : (
                  lowStockList.map((item: any) => (
                    <tr key={item.productId}>
                      <td className="p-3 font-semibold text-slate-900">{item.name}</td>
                      <td className="p-3 font-mono text-xs">{item.sku}</td>
                      <td className="p-3 text-center font-bold text-rose-600">{item.onHand}</td>
                      <td className="p-3 text-center text-slate-600">{item.reorderLevel}</td>
                      <td className="p-3">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            item.onHand === 0 ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {item.onHand === 0 ? 'OUT OF STOCK' : 'LOW STOCK'}
                        </span>
                      </td>
                      <td className="p-3 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setRestockItem(item);
                            setRestockMsg(null);
                            setRestockErr(null);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-100"
                        >
                          <Plus className="h-3.5 w-3.5" /> Quick Restock
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: EXPIRING SOON BATCHES (≤ 90 DAYS) */}
      {activeTab === 'nearExpiry' && (
        <div className="overflow-x-auto rounded-xl border bg-white">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="p-3">Medicine</th>
                <th className="p-3">Batch No.</th>
                <th className="p-3">Expiry Date</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-center">Qty On Hand</th>
                <th className="p-3 text-right">MRP</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {nearExpiryList.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-6 text-center text-xs text-emerald-700">
                    No batches expiring within the next 90 days.
                  </td>
                </tr>
              ) : (
                nearExpiryList.map((b: any) => {
                  const days = daysUntilExpiry(b.expiryDate);
                  return (
                    <tr key={b._id}>
                      <td className="p-3">
                        <p className="font-semibold text-slate-900">{b.productId?.name || 'Unknown'}</p>
                        <p className="font-mono text-[11px] text-slate-500">{b.productId?.sku}</p>
                      </td>
                      <td className="p-3 font-mono text-xs">{b.batchNumber}</td>
                      <td className="p-3">{new Date(b.expiryDate).toLocaleDateString('en-IN')}</td>
                      <td className="p-3">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            days <= 0
                              ? 'bg-rose-100 text-rose-800'
                              : days <= 30
                                ? 'bg-orange-100 text-orange-800'
                                : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {days <= 0 ? 'EXPIRED' : `${days} days left`}
                        </span>
                      </td>
                      <td className="p-3 text-center font-bold text-slate-800">{b.qtyOnHand}</td>
                      <td className="p-3 text-right">{formatINR(b.mrpPaise)}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 4: MONTHLY REFILL REMINDERS */}
      {activeTab === 'refills' && (
        <div className="overflow-x-auto rounded-xl border bg-white">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 uppercase text-slate-500">
              <tr>
                <th className="p-3">Patient</th>
                <th className="p-3">Last Visit</th>
                <th className="p-3">Last Medicines</th>
                <th className="p-3 text-right">Visits</th>
                <th className="p-3 text-right">WhatsApp</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {refillList.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-6 text-center text-xs text-slate-400">
                    No monthly refill reminders due right now.
                  </td>
                </tr>
              ) : (
                refillList.map((c: any) => {
                  const meds = (c.lastMedicines ?? []).slice(0, 3).join(', ');
                  const msg = `Namaskar ${c.name}, apnar last neya medicine (${meds || 'regular medicines'}) shesh howar somoy hoyeche. Refill dorkar hole amader reply korun ba dokane ashun.`;
                  const waUrl = buildWhatsAppUrl(c.phone, msg);
                  return (
                    <tr key={c.customerId}>
                      <td className="p-3">
                        <p className="font-semibold text-slate-900">{c.name}</p>
                        <p className="text-[11px] text-slate-500">{c.phone}</p>
                      </td>
                      <td className="p-3">
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                          {c.daysSinceLastVisit}d ago
                        </span>
                      </td>
                      <td className="max-w-xs truncate p-3 text-slate-600">{meds || '—'}</td>
                      <td className="p-3 text-right font-semibold">{c.visits}</td>
                      <td className="p-3 text-right">
                        {waUrl ? (
                          <a
                            href={waUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                          >
                            <MessageCircle className="h-3.5 w-3.5" /> Remind
                          </a>
                        ) : (
                          <span className="text-slate-400">No phone</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 5: PENDING DUES (RETAIL + WHOLESALE) */}
      {activeTab === 'dues' && (
        <div className="grid gap-5 lg:grid-cols-2">
          <div className="rounded-xl border bg-white p-4">
            <h2 className="mb-3 text-sm font-bold text-slate-900">
              Retail Customer Dues ({retailDuesList.length})
            </h2>
            {retailDuesList.length === 0 ? (
              <p className="py-4 text-xs text-slate-400">No pending retail customer dues.</p>
            ) : (
              <div className="space-y-2">
                {retailDuesList.map((c: any) => {
                  const waUrl = buildWhatsAppUrl(
                    c.phone,
                    `Namaskar ${c.name}, apnar pharmacy account-e ${formatINR(c.creditBalancePaise)} baki ache. Subidha moto clear kore deben. Dhanyabad.`
                  );
                  return (
                    <div key={c.id} className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-xs">
                      <div>
                        <p className="font-semibold text-slate-800">{c.name}</p>
                        <p className="text-[11px] text-slate-500">{c.phone || 'No phone'}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-rose-600">{formatINR(c.creditBalancePaise)}</span>
                        {waUrl && (
                          <a
                            href={waUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="rounded-md bg-emerald-600 p-1.5 text-white hover:bg-emerald-700"
                            title="Send WhatsApp Due Reminder"
                          >
                            <MessageCircle className="h-3.5 w-3.5" />
                          </a>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="rounded-xl border bg-white p-4">
            <h2 className="mb-3 text-sm font-bold text-slate-900">
              Wholesale Buyer Dues ({wholesaleDuesList.length})
            </h2>
            {wholesaleDuesList.length === 0 ? (
              <p className="py-4 text-xs text-slate-400">No pending wholesale buyer dues.</p>
            ) : (
              <div className="space-y-2">
                {wholesaleDuesList.map((b: any) => (
                  <div key={b.id} className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-xs">
                    <div>
                      <p className="font-semibold text-slate-800">{b.businessName}</p>
                      <p className="text-[11px] text-slate-500">{b.buyerType}</p>
                    </div>
                    <span className="font-bold text-rose-600">{formatINR(b.creditBalancePaise)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modals */}
      {printSale && <InvoicePrintModal sale={printSale} onClose={() => setPrintSale(null)} />}
      {returnSale && <SaleReturnModal sale={returnSale} onClose={() => setReturnSale(null)} />}
    </div>
  );
}
import { formatINR } from '@medicore/shared-utils';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle, BarChart3, Calendar, Clock, Download, IndianRupee,
  MessageCircle, Package, TrendingUp, Users,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useSelector } from 'react-redux';
import { apiClient } from '../../services/api';
import type { RootState } from '../../store';

type ReportTab = 'overview' | 'customers' | 'inventory' | 'gst';
type DatePreset = 'ALL' | 'TODAY' | '7D' | '30D' | 'MONTH' | 'CUSTOM';

function toInputDate(d: Date) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function buildWhatsAppUrl(phone: string, text: string) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return null;
  const intl = digits.length === 10 ? `91${digits}` : digits;
  return `https://wa.me/${intl}?text=${encodeURIComponent(text)}`;
}

function formatHourLabel(hour: number) {
  const h = hour % 12 || 12;
  return `${h}${hour < 12 ? 'am' : 'pm'}`;
}

function downloadCsv(filename: string, headers: string[], rows: Array<Array<string | number>>) {
  const escape = (val: string | number) => {
    const str = String(val ?? '');
    return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
  };
  const csv = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function ReportsPage() {
  const branchId = useSelector((s: RootState) => s.auth.activeBranchId);
  const [tab, setTab] = useState<ReportTab>('overview');
  const [preset, setPreset] = useState<DatePreset>('30D');
  const [customFrom, setCustomFrom] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 30);
    return toInputDate(d);
  });
  const [customTo, setCustomTo] = useState(() => toInputDate(new Date()));

  const dateParams = useMemo(() => {
    const now = new Date();
    if (preset === 'ALL') return {};
    let fromDate: Date;
    let toDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);

    if (preset === 'TODAY') {
      fromDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
    } else if (preset === '7D') {
      fromDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6, 0, 0, 0, 0);
    } else if (preset === '30D') {
      fromDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29, 0, 0, 0, 0);
    } else if (preset === 'MONTH') {
      fromDate = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
    } else {
      const params: Record<string, string> = {};
      if (customFrom) params.from = new Date(`${customFrom}T00:00:00`).toISOString();
      if (customTo) params.to = new Date(`${customTo}T23:59:59.999`).toISOString();
      return params;
    }

    return { from: fromDate.toISOString(), to: toDate.toISOString() };
  }, [preset, customFrom, customTo]);

  const { data: overview, isLoading: loadingOverview } = useQuery({
    queryKey: ['rep-overview', branchId, dateParams],
    queryFn: async () => (await apiClient.get('/analytics/overview', { params: dateParams })).data.data,
    enabled: Boolean(branchId),
  });

  const { data: custReport, isLoading: loadingCust } = useQuery({
    queryKey: ['rep-customers', branchId, dateParams],
    queryFn: async () => (await apiClient.get('/analytics/customers', { params: dateParams })).data.data,
    enabled: Boolean(branchId),
  });

  const { data: inv, isLoading: loadingInv } = useQuery({
    queryKey: ['rep-inv', branchId],
    queryFn: async () => (await apiClient.get('/analytics/inventory')).data.data,
    enabled: Boolean(branchId),
  });

  const { data: parties } = useQuery({
    queryKey: ['rep-parties', branchId],
    queryFn: async () => (await apiClient.get('/analytics/parties')).data.data,
    enabled: Boolean(branchId),
  });

  const { data: gst, isLoading: loadingGst } = useQuery({
    queryKey: ['rep-gst', branchId, dateParams],
    queryFn: async () => (await apiClient.get('/analytics/gst', { params: dateParams })).data.data,
    enabled: Boolean(branchId),
  });

  const t = overview?.totals ?? {};
  const cs = custReport?.summary ?? {};
  const dailyTrend: any[] = overview?.dailyTrend ?? [];
  const weekdaySummary: any[] = overview?.weekdaySummary ?? [];
  const peakHours: any[] = overview?.peakHours ?? [];
  const maxWeekdaySales = Math.max(1, ...weekdaySummary.map((w) => w.salesPaise ?? 0));
  const maxHourSales = Math.max(1, ...peakHours.map((h) => h.salesPaise ?? 0));

  function handleExportHsnCsv() {
    const rows = (gst?.hsnBreakdown ?? []).map((r: any) => [
      r.hsnCode,
      `${r.ratePercent}%`,
      r.totalQty,
      ((r.taxablePaise ?? 0) / 100).toFixed(2),
      ((r.cgstPaise ?? 0) / 100).toFixed(2),
      ((r.sgstPaise ?? 0) / 100).toFixed(2),
      ((r.igstPaise ?? 0) / 100).toFixed(2),
      ((r.totalTaxPaise ?? 0) / 100).toFixed(2),
    ]);
    downloadCsv(
      `medicore-gst-hsn-${toInputDate(new Date())}.csv`,
      ['HSN Code', 'GST Rate', 'Total Qty', 'Taxable (INR)', 'CGST (INR)', 'SGST (INR)', 'IGST (INR)', 'Total Tax (INR)'],
      rows,
    );
  }

  const tabs: Array<{ id: ReportTab; label: string; icon: typeof BarChart3; badge?: number }> = [
    { id: 'overview', label: 'Overview & Profit', icon: TrendingUp },
    { id: 'customers', label: 'Customers & Refills', icon: Users, badge: custReport?.refillCandidates?.length || undefined },
    { id: 'inventory', label: 'Inventory & Expiry', icon: Package, badge: (inv?.expiredCount ?? 0) + (inv?.nearExpiry30Count ?? 0) || undefined },
    { id: 'gst', label: 'GST & HSN', icon: IndianRupee },
  ];

  return (
    <div className="space-y-5">
      {/* Header + Date Presets */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="flex items-center gap-2 text-xl font-bold text-slate-900 sm:text-2xl">
          <BarChart3 className="h-6 w-6 shrink-0 text-emerald-600" />
          Business Reports &amp; Analytics
        </h1>

        <div className="flex flex-wrap items-center gap-1.5">
          <Calendar className="mr-1 hidden h-4 w-4 text-slate-400 sm:block" />
          {(['TODAY', '7D', '30D', 'MONTH', 'ALL', 'CUSTOM'] as DatePreset[]).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setPreset(p)}
              className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                preset === p
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              {p === 'MONTH' ? 'This Month' : p === 'TODAY' ? 'Today' : p === 'ALL' ? 'All Time' : p === 'CUSTOM' ? 'Custom' : p}
            </button>
          ))}
        </div>
      </div>

      {preset === 'CUSTOM' && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-white p-3 text-xs">
          <label className="flex items-center gap-2 font-medium text-slate-600">
            From
            <input
              type="date"
              value={customFrom}
              onChange={(e) => setCustomFrom(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-800"
            />
          </label>
          <label className="flex items-center gap-2 font-medium text-slate-600">
            To
            <input
              type="date"
              value={customTo}
              onChange={(e) => setCustomTo(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-800"
            />
          </label>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex gap-2 overflow-x-auto pb-1">
        {tabs.map(({ id, label, icon: Icon, badge }) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`inline-flex shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
              tab === id
                ? 'bg-slate-900 text-white shadow-sm'
                : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            <Icon className="h-4 w-4" />
            <span>{label}</span>
            {badge ? (
              <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${tab === id ? 'bg-emerald-500 text-white' : 'bg-amber-100 text-amber-800'}`}>
                {badge}
              </span>
            ) : null}
          </button>
        ))}
      </div>

      {/* TAB 1: OVERVIEW & PROFIT */}
      {tab === 'overview' && (
        <div className="space-y-5">
          {loadingOverview ? (
            <div className="rounded-2xl border bg-white p-8 text-center text-xs text-slate-500">Loading sales &amp; profit analytics...</div>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl border bg-white p-4">
                  <p className="text-xs text-slate-500">Retail Sales ({t.retailCount ?? 0} bills)</p>
                  <p className="mt-1 text-lg font-bold text-emerald-700">{formatINR(t.retailSalesPaise ?? 0)}</p>
                  <p className="mt-1 text-[11px] text-slate-500">Avg Bill: {formatINR(t.avgBillValuePaise ?? 0)}</p>
                </div>
                <div className="rounded-xl border bg-white p-4">
                  <p className="text-xs text-slate-500">Wholesale Sales ({t.wholesaleCount ?? 0} bills)</p>
                  <p className="mt-1 text-lg font-bold text-blue-700">{formatINR(t.wholesaleSalesPaise ?? 0)}</p>
                  <p className="mt-1 text-[11px] text-slate-500">Total Discount: {formatINR(t.totalDiscountPaise ?? 0)}</p>
                </div>
                <div className="rounded-xl border bg-white p-4">
                  <p className="text-xs text-slate-500">Gross Profit (WAC)</p>
                  <p className="mt-1 text-lg font-bold text-slate-900">{formatINR(t.grossProfitPaise ?? 0)}</p>
                  <p className="mt-1 text-[11px] font-medium text-emerald-700">Gross Margin: {t.grossMarginPercent ?? 0}%</p>
                </div>
                <div className="rounded-xl border bg-white p-4">
                  <p className="text-xs text-slate-500">Net Operational Profit</p>
                  <p className={`mt-1 text-lg font-bold ${(t.netOperationalProfitPaise ?? 0) >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>
                    {formatINR(t.netOperationalProfitPaise ?? 0)}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Expenses: {formatINR(t.totalExpensesPaise ?? 0)} • Net: {t.netMarginPercent ?? 0}%
                  </p>
                </div>
              </div>

              {/* Payment Modes + Weekday Sales */}
              <div className="grid gap-5 lg:grid-cols-2">
                <div className="rounded-2xl border bg-white p-5">
                  <h2 className="mb-3 text-sm font-bold text-slate-900">Cashflow &amp; Payment Modes</h2>
                  <div className="mb-3 flex flex-wrap gap-4 text-xs">
                    <span>Cash In: <b className="text-emerald-700">{formatINR(overview?.cashSummary?.inPaise ?? 0)}</b></span>
                    <span>Cash Out: <b className="text-rose-600">{formatINR(overview?.cashSummary?.outPaise ?? 0)}</b></span>
                    <span>Returns: <b>{formatINR(t.totalReturnsPaise ?? 0)}</b></span>
                  </div>
                  <div className="space-y-2">
                    {Object.entries(overview?.cashSummary?.byMethod ?? {}).length === 0 ? (
                      <p className="text-xs text-slate-400">No payment entries in selected period.</p>
                    ) : (
                      Object.entries(overview?.cashSummary?.byMethod ?? {}).map(([method, val]: any) => (
                        <div key={method} className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-xs">
                          <span className="font-semibold text-slate-700">{method}</span>
                          <div className="flex gap-3">
                            <span className="text-emerald-700">In: {formatINR(val.inPaise ?? 0)}</span>
                            {(val.outPaise ?? 0) > 0 && <span className="text-rose-600">Out: {formatINR(val.outPaise)}</span>}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                <div className="rounded-2xl border bg-white p-5">
                  <h2 className="mb-3 flex items-center gap-1.5 text-sm font-bold text-slate-900">
                    <Clock className="h-4 w-4 text-emerald-600" /> Busiest Days &amp; Peak Hours (IST)
                  </h2>
                  <div className="space-y-2">
                    {weekdaySummary.map((w) => (
                      <div key={w.day} className="flex items-center gap-2 text-xs">
                        <span className="w-8 font-semibold text-slate-600">{w.day}</span>
                        <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                          <div
                            className="h-full rounded-full bg-emerald-500"
                            style={{ width: `${Math.round(((w.salesPaise ?? 0) / maxWeekdaySales) * 100)}%` }}
                          />
                        </div>
                        <span className="w-24 text-right font-medium text-slate-700">{formatINR(w.salesPaise ?? 0)}</span>
                        <span className="w-10 text-right text-[11px] text-slate-400">{w.invoices}b</span>
                      </div>
                    ))}
                  </div>

                  {peakHours.length > 0 && (
                    <div className="mt-4 border-t pt-3">
                      <p className="mb-2 text-[11px] font-semibold uppercase text-slate-500">Top Rush Hours</p>
                      <div className="flex flex-wrap gap-1.5">
                        {[...peakHours]
                          .sort((a, b) => b.salesPaise - a.salesPaise)
                          .slice(0, 6)
                          .map((h) => (
                            <span
                              key={h.hour}
                              className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-medium text-emerald-800"
                            >
                              {formatHourLabel(h.hour)}: {h.invoices} bills ({Math.round((h.salesPaise / maxHourSales) * 100)}%)
                            </span>
                          ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Daily Sales & Profit Trend */}
              <div className="rounded-2xl border bg-white p-5">
                <h2 className="mb-3 text-sm font-bold text-slate-900">Daily Sales &amp; Estimated Profit Trend</h2>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 uppercase text-slate-500">
                      <tr>
                        <th className="p-2">Date</th>
                        <th className="p-2 text-right">Bills</th>
                        <th className="p-2 text-right">Retail</th>
                        <th className="p-2 text-right">Wholesale</th>
                        <th className="p-2 text-right">Est. Gross Profit</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {dailyTrend.length === 0 ? (
                        <tr><td colSpan={5} className="p-4 text-center text-slate-400">No sales in selected date range.</td></tr>
                      ) : (
                        [...dailyTrend].reverse().slice(0, 31).map((d) => (
                          <tr key={d.date}>
                            <td className="p-2 font-medium">{d.date}</td>
                            <td className="p-2 text-right">{d.invoices}</td>
                            <td className="p-2 text-right text-emerald-700">{formatINR(d.retailPaise ?? 0)}</td>
                            <td className="p-2 text-right text-blue-700">{formatINR(d.wholesalePaise ?? 0)}</td>
                            <td className="p-2 text-right font-semibold">{formatINR(d.profitPaise ?? 0)}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB 2: CUSTOMERS & REFILLS */}
      {tab === 'customers' && (
        <div className="space-y-5">
          {loadingCust ? (
            <div className="rounded-2xl border bg-white p-8 text-center text-xs text-slate-500">Analyzing customer purchase behavior...</div>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl border bg-white p-4">
                  <p className="text-xs text-slate-500">Repeat Rate</p>
                  <p className="mt-1 text-lg font-bold text-emerald-700">{cs.repeatRatePercent ?? 0}%</p>
                  <p className="mt-1 text-[11px] text-slate-500">Active: {cs.activeCustomers ?? 0} / Reg: {cs.totalRegisteredCustomers ?? 0}</p>
                </div>
                <div className="rounded-xl border bg-white p-4">
                  <p className="text-xs text-slate-500">VIP &amp; Repeat Patients</p>
                  <p className="mt-1 text-lg font-bold text-slate-900">{(cs.vipCustomers ?? 0) + (cs.repeatCustomers ?? 0)}</p>
                  <p className="mt-1 text-[11px] text-slate-500">VIP: {cs.vipCustomers ?? 0} • Repeat: {cs.repeatCustomers ?? 0} • New: {cs.newCustomers ?? 0}</p>
                </div>
                <div className="rounded-xl border bg-white p-4">
                  <p className="text-xs text-slate-500">Due for Refill (20–75d)</p>
                  <p className="mt-1 text-lg font-bold text-amber-600">{custReport?.refillCandidates?.length ?? 0}</p>
                  <p className="mt-1 text-[11px] text-slate-500">At-risk (30d+ inactive): {cs.atRiskCustomers ?? 0}</p>
                </div>
                <div className="rounded-xl border bg-white p-4">
                  <p className="text-xs text-slate-500">Total Customer Dues</p>
                  <p className="mt-1 text-lg font-bold text-rose-600">
                    {formatINR((cs.totalRetailOutstandingPaise ?? 0) + (parties?.wholesaleBuyerOutstandingPaise ?? 0))}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Retail: {formatINR(cs.totalRetailOutstandingPaise ?? 0)} • B2B: {formatINR(parties?.wholesaleBuyerOutstandingPaise ?? 0)}
                  </p>
                </div>
              </div>

              {/* Refill Candidates with 1-Click WhatsApp */}
              <div className="rounded-2xl border bg-white p-5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold text-slate-900">Monthly Medicine Refill Reminders</h2>
                    <p className="text-[11px] text-slate-500">Repeat / Rx patients who last bought 20–75 days ago. Click WhatsApp to send refill reminder.</p>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 uppercase text-slate-500">
                      <tr>
                        <th className="p-2">Patient</th>
                        <th className="p-2">Last Visit</th>
                        <th className="p-2">Last Medicines</th>
                        <th className="p-2 text-right">Visits</th>
                        <th className="p-2 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {(custReport?.refillCandidates ?? []).length === 0 ? (
                        <tr><td colSpan={5} className="p-4 text-center text-slate-400">No refill candidates found yet.</td></tr>
                      ) : (
                        (custReport?.refillCandidates ?? []).map((c: any) => {
                          const meds = (c.lastMedicines ?? []).slice(0, 3).join(', ');
                          const msg = `Namaskar ${c.name}, apnar last neya medicine (${meds || 'regular medicines'}) shesh howar somoy hoyeche. Refill dorkar hole amader reply korun ba dokane ashun.`;
                          const waUrl = buildWhatsAppUrl(c.phone, msg);
                          return (
                            <tr key={c.customerId}>
                              <td className="p-2">
                                <div className="font-semibold text-slate-900">{c.name}</div>
                                <div className="text-[11px] text-slate-500">{c.phone}</div>
                              </td>
                              <td className="p-2">
                                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                                  {c.daysSinceLastVisit}d ago
                                </span>
                              </td>
                              <td className="max-w-xs truncate p-2 text-slate-600">{meds || '-'}</td>
                              <td className="p-2 text-right">{c.visits}</td>
                              <td className="p-2 text-right">
                                {waUrl ? (
                                  <a
                                    href={waUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700"
                                  >
                                    <MessageCircle className="h-3.5 w-3.5" /> WhatsApp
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
              </div>

              {/* Top Customers Table */}
              <div className="rounded-2xl border bg-white p-5">
                <h2 className="mb-3 text-sm font-bold text-slate-900">Top Customers by Spend</h2>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 uppercase text-slate-500">
                      <tr>
                        <th className="p-2">Customer</th>
                        <th className="p-2">Segment</th>
                        <th className="p-2 text-right">Visits</th>
                        <th className="p-2 text-right">Avg Bill</th>
                        <th className="p-2 text-right">Total Spent</th>
                        <th className="p-2">Frequent Medicines</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {(custReport?.topCustomers ?? []).length === 0 ? (
                        <tr><td colSpan={6} className="p-4 text-center text-slate-400">No customer billing data in this range.</td></tr>
                      ) : (
                        (custReport?.topCustomers ?? []).map((c: any) => (
                          <tr key={c.customerId}>
                            <td className="p-2">
                              <div className="font-semibold text-slate-900">{c.name}</div>
                              <div className="text-[11px] text-slate-500">{c.phone || '-'}</div>
                            </td>
                            <td className="p-2">
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                  c.segment === 'VIP'
                                    ? 'bg-purple-100 text-purple-800'
                                    : c.segment === 'REPEAT'
                                      ? 'bg-emerald-100 text-emerald-800'
                                      : 'bg-slate-100 text-slate-700'
                                }`}
                              >
                                {c.segment}
                              </span>
                            </td>
                            <td className="p-2 text-right">{c.visits}</td>
                            <td className="p-2 text-right">{formatINR(c.avgBillPaise ?? 0)}</td>
                            <td className="p-2 text-right font-bold text-emerald-700">{formatINR(c.totalSpentPaise ?? 0)}</td>
                            <td className="max-w-xs truncate p-2 text-slate-600">{(c.topMedicines ?? []).join(', ') || '-'}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Retail & Wholesale Outstanding Dues */}
              <div className="grid gap-5 lg:grid-cols-2">
                <div className="rounded-2xl border bg-white p-5">
                  <h2 className="mb-3 text-sm font-bold text-slate-900">Retail Customer Dues</h2>
                  {(custReport?.retailCustomersWithDues ?? []).length === 0 ? (
                    <p className="text-xs text-slate-400">No pending retail dues.</p>
                  ) : (
                    <div className="space-y-2">
                      {(custReport?.retailCustomersWithDues ?? []).slice(0, 15).map((c: any) => {
                        const waUrl = buildWhatsAppUrl(
                          c.phone,
                          `Namaskar ${c.name}, apnar pharmacy account-e ${formatINR(c.creditBalancePaise)} baki ache. Subidha moto clear kore deben. Dhanyabad.`,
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
                                <a href={waUrl} target="_blank" rel="noreferrer" className="rounded-md bg-emerald-600 p-1.5 text-white hover:bg-emerald-700" title="Send WhatsApp Reminder">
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

                <div className="rounded-2xl border bg-white p-5">
                  <h2 className="mb-3 text-sm font-bold text-slate-900">Wholesale Dues &amp; Supplier Summary</h2>
                  <p className="mb-3 text-xs text-slate-600">
                    Supplier Dues: <b className="text-rose-600">{formatINR(parties?.supplierSummary?.totalSupplierOutstandingPaise ?? 0)}</b> • Total Purchases: <b>{formatINR(parties?.supplierSummary?.totalPurchasesPaise ?? 0)}</b>
                  </p>
                  {(parties?.wholesaleBuyersWithDues ?? []).length === 0 ? (
                    <p className="text-xs text-slate-400">No pending wholesale buyer dues.</p>
                  ) : (
                    <div className="space-y-2">
                      {(parties?.wholesaleBuyersWithDues ?? []).map((b: any) => (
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
            </>
          )}
        </div>
      )}

      {/* TAB 3: INVENTORY & EXPIRY */}
      {tab === 'inventory' && (
        <div className="space-y-5">
          {loadingInv ? (
            <div className="rounded-2xl border bg-white p-8 text-center text-xs text-slate-500">Loading inventory &amp; expiry analytics...</div>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl border bg-white p-4">
                  <p className="text-xs text-slate-500">Stock Cost Valuation (WAC)</p>
                  <p className="mt-1 text-lg font-bold text-slate-900">{formatINR(inv?.valuation?.totalCostValuationPaise ?? 0)}</p>
                  <p className="mt-1 text-[11px] text-slate-500">MRP Value: {formatINR(inv?.valuation?.totalMrpValuationPaise ?? 0)}</p>
                </div>
                <div className="rounded-xl border bg-white p-4">
                  <p className="text-xs text-slate-500">Expiry Risk Stock (≤90d)</p>
                  <p className="mt-1 text-lg font-bold text-rose-600">{formatINR(inv?.valuation?.expiryRiskValuePaise ?? 0)}</p>
                  <p className="mt-1 text-[11px] text-slate-500">Expired: {inv?.expiredCount ?? 0} • 30d: {inv?.nearExpiry30Count ?? 0} • 90d: {inv?.nearExpiry90Count ?? 0}</p>
                </div>
                <div className="rounded-xl border bg-white p-4">
                  <p className="text-xs text-slate-500">Low Stock Medicines</p>
                  <p className="mt-1 text-lg font-bold text-amber-600">{inv?.lowStock?.length ?? 0}</p>
                  <p className="mt-1 text-[11px] text-slate-500">At or below reorder level</p>
                </div>
                <div className="rounded-xl border bg-white p-4">
                  <p className="text-xs text-slate-500">Dead Stock (No Sale 60d)</p>
                  <p className="mt-1 text-lg font-bold text-slate-700">{inv?.deadStock?.length ?? 0}</p>
                  <p className="mt-1 text-[11px] text-slate-500">Active batches: {inv?.valuation?.totalBatches ?? 0}</p>
                </div>
              </div>

              {/* Expiring / Expired Batches */}
              <div className="rounded-2xl border bg-white p-5">
                <h2 className="mb-3 flex items-center gap-1.5 text-sm font-bold text-slate-900">
                  <AlertTriangle className="h-4 w-4 text-rose-600" /> Expired &amp; Near-Expiry Batches (Action List)
                </h2>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 uppercase text-slate-500">
                      <tr>
                        <th className="p-2">Medicine</th>
                        <th className="p-2">Batch</th>
                        <th className="p-2">Expiry</th>
                        <th className="p-2">Status</th>
                        <th className="p-2 text-right">Qty</th>
                        <th className="p-2 text-right">Cost at Risk</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {(inv?.expiringBatches ?? []).length === 0 ? (
                        <tr><td colSpan={6} className="p-4 text-center text-emerald-700">No expired or near-expiry batches within 90 days.</td></tr>
                      ) : (
                        (inv?.expiringBatches ?? []).map((b: any) => (
                          <tr key={b.batchId}>
                            <td className="p-2 font-semibold">{b.productName}</td>
                            <td className="p-2">{b.batchNumber}</td>
                            <td className="p-2">{new Date(b.expiryDate).toLocaleDateString('en-IN')}</td>
                            <td className="p-2">
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                  b.status === 'EXPIRED'
                                    ? 'bg-rose-100 text-rose-700'
                                    : b.status === 'EXPIRING_30D'
                                      ? 'bg-amber-100 text-amber-800'
                                      : 'bg-yellow-100 text-yellow-800'
                                }`}
                              >
                                {b.status === 'EXPIRED' ? 'EXPIRED' : `${b.daysRemaining}d left`}
                              </span>
                            </td>
                            <td className="p-2 text-right">{b.qtyOnHand}</td>
                            <td className="p-2 text-right font-semibold text-rose-600">{formatINR(b.costValuePaise ?? 0)}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Top Fast-Moving & Profitable Medicines */}
              <div className="rounded-2xl border bg-white p-5">
                <h2 className="mb-3 text-sm font-bold text-slate-900">Top Fast-Moving &amp; Profitable Medicines (Last 60 Days)</h2>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 uppercase text-slate-500">
                      <tr>
                        <th className="p-2">Medicine</th>
                        <th className="p-2 text-right">Qty Sold</th>
                        <th className="p-2 text-right">Revenue</th>
                        <th className="p-2 text-right">Est. Profit</th>
                        <th className="p-2 text-right">Margin %</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {(inv?.topProducts ?? []).length === 0 ? (
                        <tr><td colSpan={5} className="p-4 text-center text-slate-400">No sales in the last 60 days.</td></tr>
                      ) : (
                        (inv?.topProducts ?? []).map((p: any) => (
                          <tr key={p.productId}>
                            <td className="p-2 font-semibold">{p.name}</td>
                            <td className="p-2 text-right">{p.qtySold}</td>
                            <td className="p-2 text-right">{formatINR(p.revenuePaise ?? 0)}</td>
                            <td className="p-2 text-right font-semibold text-emerald-700">{formatINR(p.profitPaise ?? 0)}</td>
                            <td className="p-2 text-right">{p.marginPercent ?? 0}%</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Low Stock & Dead Stock */}
              <div className="grid gap-5 lg:grid-cols-2">
                <div className="rounded-2xl border bg-white p-5">
                  <h2 className="mb-3 text-sm font-bold text-slate-900">Low Stock Reorder List</h2>
                  <div className="max-h-64 space-y-1.5 overflow-y-auto">
                    {(inv?.lowStock ?? []).length === 0 ? (
                      <p className="text-xs text-slate-400">All products are above reorder level.</p>
                    ) : (
                      (inv?.lowStock ?? []).slice(0, 30).map((p: any) => (
                        <div key={p.productId} className="flex items-center justify-between rounded-lg bg-amber-50/70 px-3 py-1.5 text-xs">
                          <span className="truncate font-medium text-slate-800">{p.name}</span>
                          <span className="shrink-0 font-bold text-amber-800">
                            {p.onHand} / min {p.reorderLevel}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                <div className="rounded-2xl border bg-white p-5">
                  <h2 className="mb-3 text-sm font-bold text-slate-900">Dead Stock (Zero Sale in 60 Days)</h2>
                  <div className="max-h-64 space-y-1.5 overflow-y-auto">
                    {(inv?.deadStock ?? []).length === 0 ? (
                      <p className="text-xs text-slate-400">No dead stock detected.</p>
                    ) : (
                      (inv?.deadStock ?? []).slice(0, 30).map((p: any) => (
                        <div key={p.productId} className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-1.5 text-xs">
                          <span className="truncate font-medium text-slate-800">{p.name}</span>
                          <span className="shrink-0 text-slate-600">{p.onHand} in stock</span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB 4: GST & HSN */}
      {tab === 'gst' && (
        <div className="space-y-5">
          {loadingGst ? (
            <div className="rounded-2xl border bg-white p-8 text-center text-xs text-slate-500">Calculating GST &amp; HSN summary...</div>
          ) : (
            <>
              <div className="rounded-2xl border bg-white p-5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold text-slate-900">HSN-Wise GST Summary (GSTR-1 Helper)</h2>
                    <p className="text-[11px] text-slate-500">{gst?.disclaimer}</p>
                  </div>
                  <button
                    type="button"
                    onClick={handleExportHsnCsv}
                    disabled={(gst?.hsnBreakdown ?? []).length === 0}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    <Download className="h-3.5 w-3.5" /> Export HSN CSV (for CA)
                  </button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 uppercase text-slate-500">
                      <tr>
                        <th className="p-2">HSN</th>
                        <th className="p-2">Rate</th>
                        <th className="p-2 text-right">Qty</th>
                        <th className="p-2 text-right">Taxable</th>
                        <th className="p-2 text-right">CGST</th>
                        <th className="p-2 text-right">SGST</th>
                        <th className="p-2 text-right">IGST</th>
                        <th className="p-2 text-right">Total Tax</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {(gst?.hsnBreakdown ?? []).length === 0 ? (
                        <tr><td colSpan={8} className="p-4 text-center text-slate-400">No GST transactions in selected range.</td></tr>
                      ) : (
                        (gst?.hsnBreakdown ?? []).map((r: any, idx: number) => (
                          <tr key={`${r.hsnCode}-${idx}`}>
                            <td className="p-2 font-bold text-slate-900">{r.hsnCode}</td>
                            <td className="p-2">{r.ratePercent}%</td>
                            <td className="p-2 text-right">{r.totalQty}</td>
                            <td className="p-2 text-right">{formatINR(r.taxablePaise ?? 0)}</td>
                            <td className="p-2 text-right">{formatINR(r.cgstPaise ?? 0)}</td>
                            <td className="p-2 text-right">{formatINR(r.sgstPaise ?? 0)}</td>
                            <td className="p-2 text-right">{formatINR(r.igstPaise ?? 0)}</td>
                            <td className="p-2 text-right font-semibold">{formatINR(r.totalTaxPaise ?? 0)}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="rounded-2xl border bg-white p-5">
                <h2 className="mb-3 text-sm font-bold text-slate-900">Rate-Wise GST Operational Breakdown</h2>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 uppercase text-slate-500">
                      <tr>
                        <th className="p-2">Supply</th>
                        <th className="p-2">Rate</th>
                        <th className="p-2 text-right">Taxable</th>
                        <th className="p-2 text-right">CGST</th>
                        <th className="p-2 text-right">SGST</th>
                        <th className="p-2 text-right">IGST</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {(gst?.breakdown ?? []).length === 0 ? (
                        <tr><td colSpan={6} className="p-4 text-center text-slate-400">No rate breakdown available.</td></tr>
                      ) : (
                        (gst?.breakdown ?? []).map((r: any, idx: number) => (
                          <tr key={idx}>
                            <td className="p-2 font-semibold">{r.supplyType}</td>
                            <td className="p-2">{r.ratePercent}%</td>
                            <td className="p-2 text-right">{formatINR(r.taxablePaise)}</td>
                            <td className="p-2 text-right">{formatINR(r.cgstPaise)}</td>
                            <td className="p-2 text-right">{formatINR(r.sgstPaise)}</td>
                            <td className="p-2 text-right">{formatINR(r.igstPaise)}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
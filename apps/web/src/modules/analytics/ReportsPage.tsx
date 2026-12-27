import { useQuery } from '@tanstack/react-query';
import { formatINR } from '@medicore/shared-utils';
import { BarChart3 } from 'lucide-react';
import { useSelector } from 'react-redux';
import { apiClient } from '../../services/api';
import type { RootState } from '../../store';

export function ReportsPage() {
  const branchId = useSelector((s: RootState) => s.auth.activeBranchId);
  const { data: overview } = useQuery({ queryKey: ['rep-overview', branchId], queryFn: async () => (await apiClient.get('/analytics/overview')).data.data, enabled: Boolean(branchId) });
  const { data: inv } = useQuery({ queryKey: ['rep-inv', branchId], queryFn: async () => (await apiClient.get('/analytics/inventory')).data.data, enabled: Boolean(branchId) });
  const { data: parties } = useQuery({ queryKey: ['rep-parties', branchId], queryFn: async () => (await apiClient.get('/analytics/parties')).data.data, enabled: Boolean(branchId) });
  const { data: gst } = useQuery({ queryKey: ['rep-gst', branchId], queryFn: async () => (await apiClient.get('/analytics/gst')).data.data, enabled: Boolean(branchId) });

  const t = overview?.totals ?? {};
  return (
    <div className="space-y-6">
      <h1 className="flex items-center gap-2 text-2xl font-bold"><BarChart3 className="h-6 w-6 text-emerald-600" /> Business Reports & Analytics</h1>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border bg-white p-4"><p className="text-xs text-slate-500">Retail Sales ({t.retailCount ?? 0})</p><p className="mt-1 text-lg font-bold text-emerald-700">{formatINR(t.retailSalesPaise ?? 0)}</p></div>
        <div className="rounded-xl border bg-white p-4"><p className="text-xs text-slate-500">Wholesale Sales ({t.wholesaleCount ?? 0})</p><p className="mt-1 text-lg font-bold text-blue-700">{formatINR(t.wholesaleSalesPaise ?? 0)}</p></div>
        <div className="rounded-xl border bg-white p-4"><p className="text-xs text-slate-500">Gross Profit (WAC)</p><p className="mt-1 text-lg font-bold">{formatINR(t.grossProfitPaise ?? 0)}</p></div>
        <div className="rounded-xl border bg-white p-4"><p className="text-xs text-slate-500">Net Operational Profit</p><p className="mt-1 text-lg font-bold text-emerald-700">{formatINR(t.netOperationalProfitPaise ?? 0)}</p></div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border bg-white p-5">
          <h2 className="mb-3 text-sm font-bold">Inventory Valuation & Expiry Summary</h2>
          <p className="text-xs text-slate-600">Stock Cost Valuation (WAC): <b>{formatINR(inv?.valuation?.totalCostValuationPaise ?? 0)}</b></p>
          <p className="text-xs text-slate-600">Stock MRP Valuation: <b>{formatINR(inv?.valuation?.totalMrpValuationPaise ?? 0)}</b></p>
          <p className="mt-2 text-xs text-slate-600">Low Stock: <b>{inv?.lowStock?.length ?? 0}</b> • Dead Stock (60d): <b>{inv?.deadStock?.length ?? 0}</b> • Expiring 30d: <b>{inv?.nearExpiry30Count ?? 0}</b> • Expired: <b>{inv?.expiredCount ?? 0}</b></p>
        </div>

        <div className="rounded-2xl border bg-white p-5">
          <h2 className="mb-3 text-sm font-bold">Parties, Retention & Outstanding</h2>
          <p className="text-xs text-slate-600">Retail Repeat Rate: <b>{parties?.customerRetention?.repeatRatePercent ?? 0}%</b> ({parties?.customerRetention?.repeatRetailCustomers ?? 0} / {parties?.customerRetention?.activeRetailCustomers ?? 0})</p>
          <p className="text-xs text-slate-600">Wholesale Buyer Dues: <b>{formatINR(parties?.wholesaleBuyerOutstandingPaise ?? 0)}</b></p>
          <p className="text-xs text-slate-600">Supplier Dues: <b>{formatINR(parties?.supplierSummary?.totalSupplierOutstandingPaise ?? 0)}</b> (Purchases: {formatINR(parties?.supplierSummary?.totalPurchasesPaise ?? 0)})</p>
        </div>
      </div>

      <div className="rounded-2xl border bg-white p-5">
        <h2 className="mb-2 text-sm font-bold">GST Operational Reconciliation Breakdown</h2>
        <p className="mb-3 text-[11px] text-slate-500">{gst?.disclaimer}</p>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 uppercase text-slate-500"><tr><th className="p-2">Supply</th><th className="p-2">Rate</th><th className="p-2 text-right">Taxable</th><th className="p-2 text-right">CGST</th><th className="p-2 text-right">SGST</th><th className="p-2 text-right">IGST</th></tr></thead>
            <tbody className="divide-y">
              {(gst?.breakdown ?? []).map((r: any, idx: number) => (
                <tr key={idx}><td className="p-2 font-semibold">{r.supplyType}</td><td className="p-2">{r.ratePercent}%</td><td className="p-2 text-right">{formatINR(r.taxablePaise)}</td><td className="p-2 text-right">{formatINR(r.cgstPaise)}</td><td className="p-2 text-right">{formatINR(r.sgstPaise)}</td><td className="p-2 text-right">{formatINR(r.igstPaise)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

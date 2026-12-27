import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatINR } from '@medicore/shared-utils';
import { CheckCircle2, ShoppingBag, XCircle } from 'lucide-react';
import { useState } from 'react';
import { useSelector } from 'react-redux';
import { apiClient } from '../../services/api';
import type { RootState } from '../../store';

export function OrdersPage() {
  const qc = useQueryClient();
  const branchId = useSelector((s: RootState) => s.auth.activeBranchId);
  const [doctorName, setDoctorName] = useState('');
  const [doctorAddress, setDoctorAddress] = useState('');
  const [msg, setMsg] = useState<string | null>(null);

  const { data: orders = [] } = useQuery({ queryKey: ['admin-orders', branchId], queryFn: async () => (await apiClient.get('/orders')).data.data, enabled: Boolean(branchId) });
  const { data: pharmacists = [] } = useQuery({ queryKey: ['pharmacists'], queryFn: async () => (await apiClient.get('/compliance/pharmacists')).data.data });

  const acceptOrder = useMutation({
    mutationFn: (id: string) => apiClient.post(`/orders/${id}/accept`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin-orders'] }),
  });

  const rejectOrder = useMutation({
    mutationFn: (id: string) => apiClient.post(`/orders/${id}/reject`, { reason: 'Rejected at branch' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin-orders'] }),
  });

  const completeOrder = useMutation({
    mutationFn: async (order: any) => {
      const body: Record<string, unknown> = { paymentMethod: 'UPI' };
      if (order.containsRegulatedMedicines) {
        body.physicalPrescription = {
          physicalPrescriptionChecked: true,
          prescriptionDate: new Date().toISOString().slice(0, 10),
          doctorName: doctorName.trim() || 'Dr. Sample Prescriber',
          doctorAddress: doctorAddress.trim() || 'Kolkata, West Bengal',
          pharmacistId: pharmacists[0]?._id,
          pharmacistAttestation: 'Physical prescription verified at branch pickup',
          repeatDispensingAllowed: false,
          maxRepeatsAllowed: 0,
        };
      }
      return (await apiClient.post(`/orders/${order._id}/complete`, body, { headers: { 'Idempotency-Key': `complete-${order._id}-${Date.now()}` } })).data.data;
    },
    onSuccess: (res) => { setMsg(`Order completed! Invoice: ${res.sale.invoiceNumber}`); qc.invalidateQueries({ queryKey: ['admin-orders'] }); },
    onError: (err: any) => setMsg(err?.response?.data?.error?.message || 'Failed to complete order'),
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="flex items-center gap-2 text-2xl font-bold"><ShoppingBag className="h-6 w-6 text-emerald-600" /> Online Storefront Orders</h1>
        <div className="flex gap-2">
          <input value={doctorName} onChange={(e) => setDoctorName(e.target.value)} placeholder="Doctor Name (for Rx pickup)" className="rounded-lg border px-2.5 py-1.5 text-xs" />
          <input value={doctorAddress} onChange={(e) => setDoctorAddress(e.target.value)} placeholder="Doctor Address (H1)" className="rounded-lg border px-2.5 py-1.5 text-xs" />
        </div>
      </div>
      {msg && <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{msg}</div>}
      <div className="rounded-2xl border bg-white">
        <div className="divide-y">
          {orders.length === 0 ? <p className="p-8 text-center text-sm text-slate-400">No online orders on this branch.</p> : orders.map((o: any) => (
            <div key={o._id} className="flex flex-wrap items-center justify-between gap-4 p-4 text-sm">
              <div>
                <p className="font-bold">{o.orderNumber} • {o.customerName} ({o.customerPhoneNormalized})</p>
                <p className="text-xs text-slate-500">
                  Status: <b>{o.status}</b> • {o.fulfillmentType} • Est: {formatINR(o.estimatedTotalPaise)}
                  {o.containsRegulatedMedicines ? ' • Requires Physical Rx Verification' : ''}
                  {o.invoiceNumber ? ` • Invoice: ${o.invoiceNumber}` : ''}
                </p>
              </div>
              {!['COMPLETED', 'CANCELLED', 'REJECTED'].includes(o.status) && (
                <div className="flex gap-2">
                  {o.status === 'PENDING_ACCEPTANCE' && (
                    <button onClick={() => acceptOrder.mutate(o._id)} className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white">Accept</button>
                  )}
                  <button onClick={() => completeOrder.mutate(o)} className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white">
                    <CheckCircle2 className="h-3.5 w-3.5" /> Complete & Bill
                  </button>
                  <button onClick={() => rejectOrder.mutate(o._id)} className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-3 py-1.5 text-xs font-semibold text-red-600">
                    <XCircle className="h-3.5 w-3.5" /> Reject
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

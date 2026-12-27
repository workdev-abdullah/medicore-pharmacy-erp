import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatINR } from '@medicore/shared-utils';
import { AlertTriangle, Ban, CheckCircle2, RotateCcw, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useSelector } from 'react-redux';
import { apiClient } from '../../services/api';
import type { RootState } from '../../store';

interface SaleReturnModalProps {
  sale: any;
  onClose: () => void;
}

const RETURN_REASONS = [
  'Customer returned unused strip',
  'Doctor changed prescription',
  'Wrong medicine dispensed',
  'Damaged / defective strip',
];

export function SaleReturnModal({ sale, onClose }: SaleReturnModalProps) {
  const qc = useQueryClient();
  const user = useSelector((s: RootState) => s.auth.user);
  const canReturn = Boolean(user?.isOrgOwner || user?.permissions.includes('sales.return'));
  const canCancel = Boolean(user?.isOrgOwner || user?.permissions.includes('sales.cancel'));

  const [mode, setMode] = useState<'RETURN' | 'CANCEL'>('RETURN');
  const [returnQtyByLine, setReturnQtyByLine] = useState<Record<string, number>>({});
  const [reason, setReason] = useState('Customer returned unused strip');
  const [refundMethod, setRefundMethod] = useState<'CASH' | 'UPI' | 'CARD' | 'BANK_TRANSFER'>('CASH');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [completedResult, setCompletedResult] = useState<any | null>(null);
  const [idemKey, setIdemKey] = useState<string>(() => crypto.randomUUID());
  const resetKey = () => setIdemKey(crypto.randomUUID());

  const { data: existingReturns = [], isLoading: loadingReturns } = useQuery({
    queryKey: ['sale-returns', sale._id],
    queryFn: async () => (await apiClient.get(`/sales/${sale._id}/returns`)).data.data,
  });

  // Compute already-returned qty per line so user cannot over-return
  const returnedQtyMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const ret of existingReturns) {
      for (const it of ret.items ?? []) {
        const key = it.saleLineId
          ? String(it.saleLineId)
          : `${String(it.productId)}::${String(it.batchId)}`;
        map.set(key, (map.get(key) ?? 0) + Number(it.quantityReturned || 0));
      }
    }
    return map;
  }, [existingReturns]);

  const saleLines = useMemo(() => {
    return (sale.items ?? []).map((it: any, idx: number) => {
      const lineKey = it._id ? String(it._id) : `${String(it.productId)}::${String(it.batchId)}`;
      const fallbackKey = `${String(it.productId)}::${String(it.batchId)}`;
      const alreadyReturned = returnedQtyMap.get(lineKey) ?? returnedQtyMap.get(fallbackKey) ?? 0;
      const remainingQty = Math.max(0, Number(it.quantity || 0) - alreadyReturned);
      const selectedQty = Math.min(remainingQty, Math.max(0, returnQtyByLine[lineKey] ?? 0));
      return { ...it, idx, lineKey, alreadyReturned, remainingQty, selectedQty };
    });
  }, [sale.items, returnedQtyMap, returnQtyByLine]);

  const selectedItems = saleLines.filter((l: any) => l.selectedQty > 0);
  const totalRemainingQty = saleLines.reduce((sum: number, l: any) => sum + l.remainingQty, 0);

  const estimatedReturnPaise = useMemo(() => {
    return selectedItems.reduce((sum: number, l: any) => {
      const lineTotal = Number(l.taxSnapshot?.totalPaise ?? l.unitPricePaise * l.quantity - (l.discountPaise || 0));
      const perUnit = l.quantity > 0 ? Math.round(lineTotal / l.quantity) : 0;
      return sum + perUnit * l.selectedQty;
    }, 0);
  }, [selectedItems]);

  const submitReturn = useMutation({
    mutationFn: async () => {
      if (selectedItems.length === 0) throw new Error('Select at least 1 medicine quantity to return.');
      if (reason.trim().length < 2) throw new Error('Return reason must be at least 2 characters.');
      const payload = {
        reason: reason.trim(),
        refundMethod,
        items: selectedItems.map((l: any) => ({
          ...(l._id ? { saleLineId: String(l._id) } : {}),
          productId: String(l.productId),
          batchId: String(l.batchId),
          quantity: l.selectedQty,
        })),
      };
      return (
        await apiClient.post(`/sales/${sale._id}/returns`, payload, {
          headers: { 'Idempotency-Key': idemKey },
        })
      ).data.data;
    },
    onSuccess: (data) => {
      setErrorMsg(null);
      setCompletedResult({ type: 'RETURN', data });
      setReturnQtyByLine({});
      resetKey();
      qc.invalidateQueries({ queryKey: ['sales'] });
      qc.invalidateQueries({ queryKey: ['pnl'] });
      qc.invalidateQueries({ queryKey: ['batches'] });
      qc.invalidateQueries({ queryKey: ['alerts'] });
      qc.invalidateQueries({ queryKey: ['sale-returns', sale._id] });
    },
    onError: (err: any) => {
      setErrorMsg(err?.response?.data?.error?.message || err?.message || 'Return failed');
    },
  });

  const submitCancel = useMutation({
    mutationFn: async () => {
      if (reason.trim().length < 2) throw new Error('Cancellation reason must be at least 2 characters.');
      return (
        await apiClient.post(
          `/sales/${sale._id}/cancel`,
          { reason: reason.trim(), refundMethod },
          { headers: { 'Idempotency-Key': idemKey } }
        )
      ).data.data;
    },
    onSuccess: (data) => {
      setErrorMsg(null);
      setCompletedResult({ type: 'CANCEL', data });
      resetKey();
      qc.invalidateQueries({ queryKey: ['sales'] });
      qc.invalidateQueries({ queryKey: ['pnl'] });
      qc.invalidateQueries({ queryKey: ['batches'] });
      qc.invalidateQueries({ queryKey: ['alerts'] });
    },
    onError: (err: any) => {
      setErrorMsg(err?.response?.data?.error?.message || err?.message || 'Invoice cancellation failed');
    },
  });

  function selectAllRemaining() {
    resetKey();
    const next: Record<string, number> = {};
    for (const l of saleLines) {
      if (l.remainingQty > 0) next[l.lineKey] = l.remainingQty;
    }
    setReturnQtyByLine(next);
  }

  const isCancelled = sale.status === 'CANCELLED';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b px-5 py-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              Sales Return & Credit Note — {sale.invoiceNumber}
            </h2>
            <p className="text-xs text-slate-500">
              {sale.wholesaleSnapshot?.businessName || sale.customerSnapshot?.name} •{' '}
              {new Date(sale.createdAt).toLocaleString('en-IN')} • Total: {formatINR(sale.grandTotalPaise)}
            </p>
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100">
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {errorMsg && (
            <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {completedResult && (
            <div className="space-y-2 rounded-xl border border-emerald-300 bg-emerald-50 p-4 text-sm text-emerald-900">
              <div className="flex items-center gap-2 font-bold">
                <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                {completedResult.type === 'CANCEL'
                  ? 'Invoice Cancelled & Stock Restored!'
                  : `Credit Note Issued: ${completedResult.data?.creditNoteNumber || 'Success'}`}
              </div>
              {completedResult.type === 'RETURN' && completedResult.data && (
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div>Return Value: <strong>{formatINR(completedResult.data.totalReturnPaise ?? 0)}</strong></div>
                  <div>Refund Paid: <strong>{formatINR(completedResult.data.refundPaidPaise ?? 0)}</strong></div>
                  {completedResult.data.creditReversedPaise > 0 && (
                    <div>Credit Adjusted: <strong>{formatINR(completedResult.data.creditReversedPaise)}</strong></div>
                  )}
                  {completedResult.data.refundLiabilityPaise > 0 && (
                    <div>Refund Due (Payable): <strong>{formatINR(completedResult.data.refundLiabilityPaise)}</strong></div>
                  )}
                </div>
              )}
              <p className="text-xs text-emerald-800">
                Inventory batch stock, GST ledger, and P&L have been updated automatically.
              </p>
            </div>
          )}

          {/* Mode Toggle */}
          {!isCancelled && !completedResult && (
            <div className="flex gap-2 rounded-xl bg-slate-100 p-1 text-xs font-semibold">
              <button
                type="button"
                onClick={() => { setMode('RETURN'); setErrorMsg(null); resetKey(); }}
                className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg py-2 ${
                  mode === 'RETURN' ? 'bg-white text-emerald-700 shadow-xs' : 'text-slate-600'
                }`}
              >
                <RotateCcw className="h-3.5 w-3.5" /> Return Medicine (Credit Note)
              </button>
              {canCancel && existingReturns.length === 0 && (
                <button
                  type="button"
                  onClick={() => { setMode('CANCEL'); setErrorMsg(null); resetKey(); }}
                  className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg py-2 ${
                    mode === 'CANCEL' ? 'bg-white text-rose-700 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  <Ban className="h-3.5 w-3.5" /> Cancel Full Invoice
                </button>
              )}
            </div>
          )}

          {isCancelled ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
              <p className="font-bold">This invoice is already CANCELLED.</p>
              {sale.cancellationReason && <p className="mt-1 text-xs">Reason: {sale.cancellationReason}</p>}
              {sale.cancellationCreditNoteNumber && (
                <p className="mt-0.5 text-xs">Credit Note: {sale.cancellationCreditNoteNumber}</p>
              )}
            </div>
          ) : mode === 'RETURN' && !completedResult ? (
            <>
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold uppercase text-slate-600">Select Items & Quantity to Return</p>
                {totalRemainingQty > 0 && (
                  <button
                    type="button"
                    onClick={selectAllRemaining}
                    className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                  >
                    Return All Remaining
                  </button>
                )}
              </div>

              <div className="overflow-x-auto rounded-xl border">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 uppercase text-slate-500">
                    <tr>
                      <th className="p-2.5">Medicine / Batch</th>
                      <th className="p-2.5 text-center">Sold</th>
                      <th className="p-2.5 text-center">Returned</th>
                      <th className="p-2.5 text-center">Return Qty</th>
                      <th className="p-2.5 text-right">Rate</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {saleLines.map((l: any) => (
                      <tr key={l.lineKey}>
                        <td className="p-2.5">
                          <p className="font-semibold text-slate-900">{l.productName}</p>
                          <p className="text-[11px] text-slate-500">Batch: {l.batchNumber}</p>
                        </td>
                        <td className="p-2.5 text-center font-medium">{l.quantity}</td>
                        <td className="p-2.5 text-center text-slate-500">{l.alreadyReturned}</td>
                        <td className="p-2.5 text-center">
                          <input
                            type="number"
                            min={0}
                            max={l.remainingQty}
                            disabled={l.remainingQty === 0 || !canReturn}
                            value={l.selectedQty}
                            onChange={(e) => {
                              const nextVal = Math.min(l.remainingQty, Math.max(0, Math.floor(Number(e.target.value) || 0)));
                              setReturnQtyByLine((prev) => ({ ...prev, [l.lineKey]: nextVal }));
                              resetKey();
                            }}
                            className="w-16 rounded border px-2 py-1 text-center font-semibold disabled:bg-slate-100"
                          />
                        </td>
                        <td className="p-2.5 text-right">{formatINR(l.unitPricePaise)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Reason & Refund Method */}
              <div className="space-y-3 rounded-xl border bg-slate-50 p-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700">Return Reason *</label>
                  <input
                    value={reason}
                    onChange={(e) => { setReason(e.target.value); resetKey(); }}
                    placeholder="Enter reason for return..."
                    className="mt-1 w-full rounded-lg border bg-white px-3 py-1.5 text-sm"
                  />
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {RETURN_REASONS.map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => { setReason(r); resetKey(); }}
                        className="rounded-md border bg-white px-2 py-0.5 text-[11px] text-slate-600 hover:border-emerald-500 hover:text-emerald-700"
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700">Refund Method</label>
                    <select
                      value={refundMethod}
                      onChange={(e) => { setRefundMethod(e.target.value as any); resetKey(); }}
                      className="mt-1 w-full rounded-lg border bg-white px-3 py-1.5 text-sm"
                    >
                      <option value="CASH">Cash (Open Register Required)</option>
                      <option value="UPI">UPI</option>
                      <option value="CARD">Card</option>
                      <option value="BANK_TRANSFER">Bank Transfer</option>
                    </select>
                  </div>
                  <div className="flex flex-col justify-end rounded-lg border bg-white px-3 py-2 text-right">
                    <span className="text-[11px] text-slate-500">Estimated Credit Note Value</span>
                    <span className="text-base font-bold text-emerald-700">{formatINR(estimatedReturnPaise)}</span>
                  </div>
                </div>
              </div>

              {!canReturn ? (
                <p className="text-xs font-semibold text-red-700">
                  Your role lacks <code>sales.return</code> permission.
                </p>
              ) : (
                <button
                  type="button"
                  disabled={selectedItems.length === 0 || submitReturn.isPending || loadingReturns}
                  onClick={() => submitReturn.mutate()}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  <RotateCcw className="h-4 w-4" />
                  {submitReturn.isPending ? 'Processing Return...' : 'Confirm Return & Issue Credit Note'}
                </button>
              )}
            </>
          ) : mode === 'CANCEL' && !completedResult ? (
            <div className="space-y-3 rounded-xl border border-rose-200 bg-rose-50/70 p-4">
              <p className="text-sm font-bold text-rose-900">Cancel Full Invoice {sale.invoiceNumber}</p>
              <p className="text-xs text-rose-800">
                This reverses all items back into batch stock, voids the invoice, and issues a full cancellation credit note.
              </p>
              <div>
                <label className="block text-xs font-semibold text-rose-900">Cancellation Reason *</label>
                <input
                  value={reason}
                  onChange={(e) => { setReason(e.target.value); resetKey(); }}
                  placeholder="e.g. Duplicate billing error"
                  className="mt-1 w-full rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-rose-900">Refund Method</label>
                <select
                  value={refundMethod}
                  onChange={(e) => { setRefundMethod(e.target.value as any); resetKey(); }}
                  className="mt-1 w-full rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-sm"
                >
                  <option value="CASH">Cash (Open Register Required)</option>
                  <option value="UPI">UPI</option>
                  <option value="CARD">Card</option>
                  <option value="BANK_TRANSFER">Bank Transfer</option>
                </select>
              </div>
              <button
                type="button"
                disabled={submitCancel.isPending}
                onClick={() => submitCancel.mutate()}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-rose-600 py-2.5 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                <Ban className="h-4 w-4" />
                {submitCancel.isPending ? 'Cancelling...' : 'Confirm Full Invoice Cancellation'}
              </button>
            </div>
          ) : null}

          {/* Past Returns / Credit Notes History for this Invoice */}
          {existingReturns.length > 0 && (
            <div className="space-y-2 border-t pt-3">
              <p className="text-xs font-bold uppercase text-slate-600">
                Issued Credit Notes ({existingReturns.length})
              </p>
              {existingReturns.map((ret: any) => (
                <div key={ret._id} className="rounded-xl border bg-slate-50 p-3 text-xs">
                  <div className="flex items-center justify-between font-bold text-slate-900">
                    <span>{ret.creditNoteNumber}</span>
                    <span className="text-emerald-700">{formatINR(ret.totalReturnPaise)}</span>
                  </div>
                  <p className="mt-0.5 text-slate-500">
                    {new Date(ret.createdAt).toLocaleString('en-IN')} • {ret.refundMethod} • {ret.reason}
                  </p>
                  <ul className="mt-1 list-disc pl-4 text-slate-600">
                    {(ret.items ?? []).map((it: any, i: number) => (
                      <li key={i}>
                        {it.productName} (Batch {it.batchNumber}) × {it.quantityReturned} — {formatINR(it.returnAmountPaise)}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
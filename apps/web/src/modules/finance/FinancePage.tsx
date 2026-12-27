import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatINR, rupeesToPaise } from '@medicore/shared-utils';
import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  Lock,
  Plus,
  Receipt,
  Truck,
  Unlock,
  Wallet,
} from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { useSelector } from 'react-redux';
import { apiClient } from '../../services/api';
import type { RootState } from '../../store';

type FinanceTab = 'overview' | 'suppliers' | 'register' | 'expenses';
type PayMethod = 'BANK_TRANSFER' | 'UPI' | 'CHEQUE' | 'CASH' | 'CARD';
type ExpenseMethod = 'CASH' | 'UPI' | 'CARD' | 'BANK_TRANSFER';

export function FinancePage() {
  const qc = useQueryClient();
  const branchId = useSelector((s: RootState) => s.auth.activeBranchId);
  const user = useSelector((s: RootState) => s.auth.user);
  const canManage = Boolean(user?.isOrgOwner || user?.permissions.includes('finance.manage'));

  const [tab, setTab] = useState<FinanceTab>('overview');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Pay Supplier Due state
  const [paySupplierTarget, setPaySupplierTarget] = useState<any | null>(null);
  const [payAmountRupees, setPayAmountRupees] = useState('');
  const [payMethod, setPayMethod] = useState<PayMethod>('BANK_TRANSFER');
  const [allowAdvance, setAllowAdvance] = useState(false);
  const [payKey, setPayKey] = useState<string>(() => crypto.randomUUID());

  // Cash Register Open / Close state
  const [registerId, setRegisterId] = useState('POS-01');
  const [openingCashRupees, setOpeningCashRupees] = useState('2000');
  const [closingCashRupees, setClosingCashRupees] = useState('');
  const [varianceReason, setVarianceReason] = useState('');
  const [closeNotes, setCloseNotes] = useState('');

  // Expense Form state
  const [expCategory, setExpCategory] = useState('Shop Utilities');
  const [expDesc, setExpDesc] = useState('');
  const [expAmountRupees, setExpAmountRupees] = useState('');
  const [expMethod, setExpMethod] = useState<ExpenseMethod>('CASH');
  const [expKey, setExpKey] = useState<string>(() => crypto.randomUUID());

  const { data: pnl } = useQuery({
    queryKey: ['pnl', branchId],
    queryFn: async () => (await apiClient.get('/finance/pnl')).data.data,
    enabled: Boolean(branchId),
  });

  const { data: payments = [] } = useQuery({
    queryKey: ['payments', branchId],
    queryFn: async () => (await apiClient.get('/finance/payments')).data.data,
    enabled: Boolean(branchId),
  });

  const { data: suppliers = [] } = useQuery({
    queryKey: ['suppliers'],
    queryFn: async () => (await apiClient.get('/purchases/suppliers')).data.data,
  });

  const { data: currentRegister } = useQuery({
    queryKey: ['register-current', branchId],
    queryFn: async () => (await apiClient.get('/finance/register/current')).data.data,
    enabled: Boolean(branchId),
  });

  const { data: registerHistory = [] } = useQuery({
    queryKey: ['register-history', branchId],
    queryFn: async () => (await apiClient.get('/finance/register/history')).data.data,
    enabled: Boolean(branchId),
  });

  const { data: expenses = [] } = useQuery({
    queryKey: ['expenses', branchId],
    queryFn: async () => (await apiClient.get('/finance/expenses')).data.data,
    enabled: Boolean(branchId),
  });

  const { data: refundLiabilities = [] } = useQuery({
    queryKey: ['refund-liabilities', branchId],
    queryFn: async () => (await apiClient.get('/finance/refund-liabilities')).data.data,
    enabled: Boolean(branchId),
  });

  const suppliersWithDue = suppliers.filter((s: any) => (s.balancePaise ?? 0) > 0);
  const totalSupplierDuePaise = suppliers.reduce((sum: number, s: any) => sum + Math.max(0, s.balancePaise ?? 0), 0);

  const paySupplier = useMutation({
    mutationFn: async () => {
      if (!paySupplierTarget) return;
      const amtNum = Number(payAmountRupees);
      if (!Number.isFinite(amtNum) || amtNum <= 0) throw new Error('Enter a valid payment amount (> ₹0).');
      const amountPaise = rupeesToPaise(amtNum);
      return (
        await apiClient.post(
          `/finance/suppliers/${paySupplierTarget._id}/pay`,
          { method: payMethod, amountPaise, allowAdvance },
          { headers: { 'Idempotency-Key': payKey } }
        )
      ).data.data;
    },
    onSuccess: () => {
      setErrorMsg(null);
      setSuccessMsg(`Paid ${formatINR(rupeesToPaise(Number(payAmountRupees)))} to "${paySupplierTarget?.name}" via ${payMethod}!`);
      setPaySupplierTarget(null);
      setPayAmountRupees('');
      setAllowAdvance(false);
      setPayKey(crypto.randomUUID());
      qc.invalidateQueries({ queryKey: ['suppliers'] });
      qc.invalidateQueries({ queryKey: ['purchases'] });
      qc.invalidateQueries({ queryKey: ['payments'] });
      qc.invalidateQueries({ queryKey: ['pnl'] });
    },
    onError: (err: any) => {
      setSuccessMsg(null);
      setErrorMsg(err?.response?.data?.error?.message || err?.message || 'Supplier payment failed');
    },
  });

  const openRegister = useMutation({
    mutationFn: async () => {
      const amt = Math.max(0, Number(openingCashRupees) || 0);
      return (
        await apiClient.post('/finance/register/open', {
          registerId: registerId.trim() || 'POS-01',
          openingCashPaise: rupeesToPaise(amt),
        })
      ).data.data;
    },
    onSuccess: (reg) => {
      setErrorMsg(null);
      setSuccessMsg(`Cash Register "${reg.registerId}" opened with ${formatINR(reg.openingCashPaise)}.`);
      qc.invalidateQueries({ queryKey: ['register-current'] });
      qc.invalidateQueries({ queryKey: ['register-history'] });
    },
    onError: (err: any) => {
      setSuccessMsg(null);
      setErrorMsg(err?.response?.data?.error?.message || err?.message || 'Failed to open cash register');
    },
  });

  const closeRegister = useMutation({
    mutationFn: async () => {
      if (!currentRegister) throw new Error('No open cash register found.');
      const amt = Number(closingCashRupees);
      if (!Number.isFinite(amt) || amt < 0) throw new Error('Enter counted closing cash in ₹.');
      return (
        await apiClient.post('/finance/register/close', {
          registerId: currentRegister.registerId,
          closingCashPaise: rupeesToPaise(amt),
          ...(varianceReason.trim() ? { varianceReason: varianceReason.trim() } : {}),
          ...(closeNotes.trim() ? { notes: closeNotes.trim() } : {}),
        })
      ).data.data;
    },
    onSuccess: (closed) => {
      setErrorMsg(null);
      setSuccessMsg(
        `Register "${closed.registerId}" closed. Expected: ${formatINR(closed.expectedCashPaise ?? 0)} • Counted: ${formatINR(closed.closingCashPaise ?? 0)} • Variance: ${formatINR(closed.variancePaise ?? 0)}`
      );
      setClosingCashRupees('');
      setVarianceReason('');
      setCloseNotes('');
      qc.invalidateQueries({ queryKey: ['register-current'] });
      qc.invalidateQueries({ queryKey: ['register-history'] });
    },
    onError: (err: any) => {
      setSuccessMsg(null);
      setErrorMsg(err?.response?.data?.error?.message || err?.message || 'Failed to close cash register');
    },
  });

  const addExpense = useMutation({
    mutationFn: async () => {
      if (expDesc.trim().length < 2) throw new Error('Enter expense description (min 2 chars).');
      const amtNum = Number(expAmountRupees);
      if (!Number.isFinite(amtNum) || amtNum <= 0) throw new Error('Enter valid expense amount (> ₹0).');
      return (
        await apiClient.post(
          '/finance/expenses',
          {
            category: expCategory.trim() || 'General',
            description: expDesc.trim(),
            amountPaise: rupeesToPaise(amtNum),
            paymentMethod: expMethod,
          },
          { headers: { 'Idempotency-Key': expKey } }
        )
      ).data.data;
    },
    onSuccess: () => {
      setErrorMsg(null);
      setSuccessMsg(`Expense "${expDesc.trim()}" recorded and deducted from Net Profit.`);
      setExpDesc('');
      setExpAmountRupees('');
      setExpKey(crypto.randomUUID());
      qc.invalidateQueries({ queryKey: ['expenses'] });
      qc.invalidateQueries({ queryKey: ['payments'] });
      qc.invalidateQueries({ queryKey: ['pnl'] });
    },
    onError: (err: any) => {
      setSuccessMsg(null);
      setErrorMsg(err?.response?.data?.error?.message || err?.message || 'Failed to add expense');
    },
  });

  const settleLiability = useMutation({
    mutationFn: async ({ liabilityId, amountPaise, method }: { liabilityId: string; amountPaise: number; method: PayMethod }) =>
      (
        await apiClient.post(
          `/finance/refund-liabilities/${liabilityId}/settle`,
          { method, amountPaise, notes: 'Settled from Finance counter' },
          { headers: { 'Idempotency-Key': `settle-liab-${liabilityId}-${Date.now()}` } }
        )
      ).data.data,
    onSuccess: () => {
      setErrorMsg(null);
      setSuccessMsg('Pending customer refund settled!');
      qc.invalidateQueries({ queryKey: ['refund-liabilities'] });
      qc.invalidateQueries({ queryKey: ['payments'] });
    },
    onError: (err: any) => {
      setSuccessMsg(null);
      setErrorMsg(err?.response?.data?.error?.message || 'Failed to settle refund');
    },
  });

  function onPaySupplierSubmit(e: FormEvent) {
    e.preventDefault();
    paySupplier.mutate();
  }

  function onExpenseSubmit(e: FormEvent) {
    e.preventDefault();
    addExpense.mutate();
  }

  const openLiabilities = refundLiabilities.filter((l: any) => l.status !== 'SETTLED' && (l.remainingPaise ?? l.amountPaise ?? 0) > 0);
  const collectionsByMethod: Record<string, number> = pnl?.collectionsByMethod ?? {};

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900">
            <Wallet className="h-6 w-6 text-emerald-600" /> Finance, Due Payments &amp; Cash Register
          </h1>
          <p className="text-xs text-slate-500">
            Pay distributor dues, open/close daily cash counter, record shop expenses, and track live P&amp;L.
          </p>
        </div>

        <div className="flex flex-wrap rounded-xl border bg-white p-1 text-xs font-semibold">
          <button
            type="button"
            onClick={() => setTab('overview')}
            className={`rounded-lg px-3 py-1.5 ${tab === 'overview' ? 'bg-emerald-600 text-white' : 'text-slate-600'}`}
          >
            P&amp;L &amp; Payments
          </button>
          <button
            type="button"
            onClick={() => setTab('suppliers')}
            className={`rounded-lg px-3 py-1.5 ${tab === 'suppliers' ? 'bg-amber-600 text-white' : 'text-slate-600'}`}
          >
            Supplier Dues ({suppliersWithDue.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('register')}
            className={`rounded-lg px-3 py-1.5 ${tab === 'register' ? 'bg-slate-900 text-white' : 'text-slate-600'}`}
          >
            Cash Register ({currentRegister ? 'OPEN' : 'CLOSED'})
          </button>
          <button
            type="button"
            onClick={() => setTab('expenses')}
            className={`rounded-lg px-3 py-1.5 ${tab === 'expenses' ? 'bg-blue-600 text-white' : 'text-slate-600'}`}
          >
            Expenses ({expenses.length})
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* KPI Summary Strip */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <div className="rounded-xl border bg-white p-4">
          <p className="text-xs text-slate-500">Taxable Revenue</p>
          <p className="mt-1 text-lg font-bold">{formatINR(pnl?.revenuePaise ?? 0)}</p>
        </div>
        <div className="rounded-xl border bg-white p-4">
          <p className="text-xs text-slate-500">GST Collected</p>
          <p className="mt-1 text-lg font-bold">{formatINR(pnl?.totalTaxCollectedPaise ?? 0)}</p>
        </div>
        <div className="rounded-xl border bg-white p-4">
          <p className="text-xs text-slate-500">COGS (WAC) + Expenses</p>
          <p className="mt-1 text-lg font-bold">
            {formatINR((pnl?.cogsPaise ?? 0) + (pnl?.totalExpensesPaise ?? 0))}
          </p>
        </div>
        <div className="rounded-xl border bg-white p-4">
          <p className="text-xs text-slate-500">Net Profit</p>
          <p className="mt-1 text-lg font-bold text-emerald-700">{formatINR(pnl?.netProfitPaise ?? 0)}</p>
        </div>
        <button
          type="button"
          onClick={() => setTab('suppliers')}
          className="rounded-xl border bg-white p-4 text-left hover:border-amber-400"
        >
          <p className="text-xs text-slate-500">Total Supplier Dues</p>
          <p className="mt-1 text-lg font-bold text-amber-700">{formatINR(totalSupplierDuePaise)}</p>
        </button>
      </div>

      {/* TAB 1: OVERVIEW (Collections Breakdown, Refund Liabilities & Immutable Payments) */}
      {tab === 'overview' && (
        <div className="space-y-6">
          {Object.keys(collectionsByMethod).length > 0 && (
            <div className="rounded-xl border bg-white p-5">
              <h2 className="mb-3 text-sm font-bold text-slate-900">Collections by Payment Method</h2>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {Object.entries(collectionsByMethod).map(([method, amt]) => (
                  <div key={method} className="rounded-lg border bg-slate-50 p-3">
                    <p className="text-[11px] font-semibold uppercase text-slate-500">{method}</p>
                    <p className="mt-1 text-base font-bold text-emerald-700">{formatINR(amt)}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {openLiabilities.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-5">
              <h2 className="mb-3 text-sm font-bold text-amber-950">
                Pending Customer Refund Liabilities ({openLiabilities.length})
              </h2>
              <div className="divide-y">
                {openLiabilities.map((l: any) => {
                  const due = l.remainingPaise ?? Math.max(0, (l.amountPaise ?? 0) - (l.settledPaise ?? 0));
                  return (
                    <div key={l._id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs">
                      <div>
                        <span className="font-bold text-slate-900">{formatINR(due)}</span>{' '}
                        <span className="text-slate-600">• {l.reason || 'Sale Return Refund Pending'}</span>
                      </div>
                      {canManage && due > 0 && (
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            disabled={settleLiability.isPending}
                            onClick={() => settleLiability.mutate({ liabilityId: l._id, amountPaise: due, method: 'CASH' })}
                            className="rounded-lg bg-emerald-600 px-2.5 py-1 font-semibold text-white"
                          >
                            Settle Cash
                          </button>
                          <button
                            type="button"
                            disabled={settleLiability.isPending}
                            onClick={() => settleLiability.mutate({ liabilityId: l._id, amountPaise: due, method: 'UPI' })}
                            className="rounded-lg bg-blue-600 px-2.5 py-1 font-semibold text-white"
                          >
                            Settle UPI
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="rounded-xl border bg-white p-5">
            <h2 className="mb-3 text-sm font-bold text-slate-900">
              Recent Immutable Payments ({payments.length})
            </h2>
            {payments.length === 0 ? (
              <p className="py-4 text-center text-xs text-slate-400">No payments recorded yet.</p>
            ) : (
              <div className="divide-y">
                {payments.map((p: any) => (
                  <div key={p._id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                    <div className="flex items-center gap-2">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          p.direction === 'IN' ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                        }`}
                      >
                        {p.direction}
                      </span>
                      <span className="font-medium text-slate-900">
                        {p.entryType} • {p.method}
                      </span>
                      <span className="text-xs text-slate-500">({p.referenceType || 'LEDGER'})</span>
                    </div>
                    <div className="text-right">
                      <span
                        className={`font-bold ${p.direction === 'IN' ? 'text-emerald-700' : 'text-rose-700'}`}
                      >
                        {p.direction === 'IN' ? '+' : '-'}
                        {formatINR(p.amountPaise)}
                      </span>
                      <p className="text-[11px] text-slate-400">
                        {new Date(p.createdAt).toLocaleString('en-IN')}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: SUPPLIER DUE PAYMENTS */}
      {tab === 'suppliers' && (
        <div className="space-y-4">
          {paySupplierTarget && (
            <form
              onSubmit={onPaySupplierSubmit}
              className="space-y-3 rounded-2xl border border-amber-300 bg-amber-50/70 p-5"
            >
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-amber-950">
                    Pay Supplier Due: {paySupplierTarget.name}
                  </h3>
                  <p className="text-xs text-amber-800">
                    Current Balance Due: <b>{formatINR(paySupplierTarget.balancePaise ?? 0)}</b>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPaySupplierTarget(null)}
                  className="rounded-lg border bg-white px-2.5 py-1 text-xs font-semibold"
                >
                  Cancel
                </button>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="block text-[11px] font-semibold text-amber-950">Amount to Pay (₹) *</label>
                  <input
                    required
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={payAmountRupees}
                    onChange={(e) => {
                      setPayAmountRupees(e.target.value);
                      setPayKey(crypto.randomUUID());
                    }}
                    className="mt-1 w-full rounded-lg border bg-white px-3 py-1.5 text-sm font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-amber-950">Payment Method *</label>
                  <select
                    value={payMethod}
                    onChange={(e) => {
                      setPayMethod(e.target.value as PayMethod);
                      setPayKey(crypto.randomUUID());
                    }}
                    className="mt-1 w-full rounded-lg border bg-white px-3 py-1.5 text-sm"
                  >
                    <option value="BANK_TRANSFER">Bank Transfer / NEFT</option>
                    <option value="UPI">UPI</option>
                    <option value="CHEQUE">Cheque</option>
                    <option value="CASH">Cash (Open Register Required)</option>
                  </select>
                </div>
                <div className="flex items-end">
                  <button
                    type="submit"
                    disabled={paySupplier.isPending}
                    className="w-full rounded-xl bg-amber-600 py-2 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
                  >
                    {paySupplier.isPending ? 'Recording Payment...' : 'Confirm Supplier Payment'}
                  </button>
                </div>
              </div>

              <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-amber-900">
                <input
                  type="checkbox"
                  checked={allowAdvance}
                  onChange={(e) => {
                    setAllowAdvance(e.target.checked);
                    setPayKey(crypto.randomUUID());
                  }}
                />
                <span>Allow advance payment if paying more than current due balance</span>
              </label>
            </form>
          )}

          <div className="overflow-x-auto rounded-xl border bg-white">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="p-3">Supplier / Distributor</th>
                  <th className="p-3">Phone / GSTIN</th>
                  <th className="p-3 text-right">Balance Due</th>
                  <th className="p-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {suppliers.map((s: any) => (
                  <tr key={s._id}>
                    <td className="p-3 font-semibold text-slate-900">
                      <div className="flex items-center gap-2">
                        <Truck className="h-4 w-4 text-slate-400" />
                        {s.name}
                      </div>
                    </td>
                    <td className="p-3 text-xs text-slate-600">
                      {s.phone} {s.gstin ? `• ${s.gstin}` : ''}
                    </td>
                    <td className="p-3 text-right font-bold text-amber-700">
                      {formatINR(s.balancePaise ?? 0)}
                    </td>
                    <td className="p-3 text-right">
                      {canManage && (
                        <button
                          type="button"
                          onClick={() => {
                            setPaySupplierTarget(s);
                            setPayAmountRupees(((s.balancePaise ?? 0) / 100).toFixed(2));
                            setAllowAdvance((s.balancePaise ?? 0) <= 0);
                            setPayKey(crypto.randomUUID());
                            setErrorMsg(null);
                            setSuccessMsg(null);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                        >
                          <Banknote className="h-3.5 w-3.5" />
                          {(s.balancePaise ?? 0) > 0 ? 'Pay Due' : 'Pay Advance'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: CASH REGISTER (OPEN / CLOSE & HISTORY) */}
      {tab === 'register' && (
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="rounded-2xl border bg-white p-5">
            {currentRegister ? (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 text-sm font-bold text-emerald-800">
                    <Unlock className="h-4 w-4" /> Register Open: {currentRegister.registerId}
                  </div>
                  <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                    ACTIVE
                  </span>
                </div>
                <div className="rounded-xl border bg-slate-50 p-3 text-xs space-y-1">
                  <p>
                    Opened At: <b>{new Date(currentRegister.openedAt).toLocaleString('en-IN')}</b>
                  </p>
                  <p>
                    Opening Cash Float: <b>{formatINR(currentRegister.openingCashPaise)}</b>
                  </p>
                </div>

                {canManage && (
                  <div className="space-y-3 border-t pt-3">
                    <h3 className="text-xs font-bold uppercase text-slate-700">Close Shift / Counter</h3>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600">
                        Physical Counted Cash in Drawer (₹) *
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={closingCashRupees}
                        onChange={(e) => setClosingCashRupees(e.target.value)}
                        placeholder="Enter exact counted cash"
                        className="mt-1 w-full rounded-lg border px-3 py-1.5 text-sm font-semibold"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600">
                        Variance Reason (required if cash differs from system total)
                      </label>
                      <input
                        value={varianceReason}
                        onChange={(e) => setVarianceReason(e.target.value)}
                        placeholder="e.g. Loose change rounding / petty cash"
                        className="mt-1 w-full rounded-lg border px-3 py-1.5 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600">Shift Notes (optional)</label>
                      <input
                        value={closeNotes}
                        onChange={(e) => setCloseNotes(e.target.value)}
                        placeholder="Handover note"
                        className="mt-1 w-full rounded-lg border px-3 py-1.5 text-sm"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={closeRegister.isPending || closingCashRupees === ''}
                      onClick={() => closeRegister.mutate()}
                      className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-rose-600 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                    >
                      <Lock className="h-4 w-4" />
                      {closeRegister.isPending ? 'Closing Register...' : 'Close Cash Register'}
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                  <Lock className="h-4 w-4 text-rose-600" /> No Open Cash Register
                </div>
                <p className="text-xs text-slate-500">
                  Open a cash register counter before accepting Cash bills or paying Cash expenses/dues.
                </p>
                {canManage && (
                  <div className="space-y-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600">Register ID</label>
                      <input
                        value={registerId}
                        onChange={(e) => setRegisterId(e.target.value)}
                        className="mt-1 w-full rounded-lg border px-3 py-1.5 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600">Opening Cash Float (₹)</label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        value={openingCashRupees}
                        onChange={(e) => setOpeningCashRupees(e.target.value)}
                        className="mt-1 w-full rounded-lg border px-3 py-1.5 text-sm font-semibold"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={openRegister.isPending}
                      onClick={() => openRegister.mutate()}
                      className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      <Unlock className="h-4 w-4" />
                      {openRegister.isPending ? 'Opening...' : 'Open Cash Register'}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="rounded-2xl border bg-white p-5">
            <h2 className="mb-3 text-sm font-bold text-slate-900">
              Register Shift History ({registerHistory.length})
            </h2>
            <div className="max-h-96 divide-y overflow-y-auto text-xs">
              {registerHistory.map((r: any) => (
                <div key={r._id} className="space-y-1 py-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-900">
                      {r.registerId} • {new Date(r.openedAt).toLocaleDateString('en-IN')}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        r.status === 'OPEN' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {r.status}
                    </span>
                  </div>
                  <p className="text-slate-600">
                    Open: {formatINR(r.openingCashPaise)}
                    {r.status === 'CLOSED' && (
                      <>
                        {' '}
                        • Expected: {formatINR(r.expectedCashPaise ?? 0)} • Closed:{' '}
                        {formatINR(r.closingCashPaise ?? 0)} • Var:{' '}
                        <b className={(r.variancePaise ?? 0) !== 0 ? 'text-rose-600' : 'text-emerald-700'}>
                          {formatINR(r.variancePaise ?? 0)}
                        </b>
                      </>
                    )}
                  </p>
                  {r.varianceReason && <p className="text-[11px] text-amber-700">Reason: {r.varianceReason}</p>}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: SHOP EXPENSES */}
      {tab === 'expenses' && (
        <div className="grid gap-6 lg:grid-cols-3">
          {canManage && (
            <form onSubmit={onExpenseSubmit} className="space-y-3 rounded-2xl border bg-white p-5">
              <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <Plus className="h-4 w-4 text-blue-600" /> Record Shop Expense
              </h2>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600">Category *</label>
                <select
                  value={expCategory}
                  onChange={(e) => setExpCategory(e.target.value)}
                  className="mt-1 w-full rounded-lg border bg-white px-3 py-1.5 text-sm"
                >
                  <option value="Shop Utilities">Shop Utilities (Electricity / Internet)</option>
                  <option value="Shop Rent">Shop Rent</option>
                  <option value="Staff Salary">Staff Salary / Advance</option>
                  <option value="Packaging & Bags">Packaging &amp; Carry Bags</option>
                  <option value="Delivery & Transport">Delivery &amp; Transport</option>
                  <option value="Maintenance">Maintenance &amp; Misc</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600">Description *</label>
                <input
                  required
                  value={expDesc}
                  onChange={(e) => {
                    setExpDesc(e.target.value);
                    setExpKey(crypto.randomUUID());
                  }}
                  placeholder="e.g. December Electricity Bill"
                  className="mt-1 w-full rounded-lg border px-3 py-1.5 text-sm"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600">Amount (₹) *</label>
                <input
                  required
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={expAmountRupees}
                  onChange={(e) => {
                    setExpAmountRupees(e.target.value);
                    setExpKey(crypto.randomUUID());
                  }}
                  placeholder="0.00"
                  className="mt-1 w-full rounded-lg border px-3 py-1.5 text-sm font-semibold"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600">Paid Via</label>
                <select
                  value={expMethod}
                  onChange={(e) => {
                    setExpMethod(e.target.value as ExpenseMethod);
                    setExpKey(crypto.randomUUID());
                  }}
                  className="mt-1 w-full rounded-lg border bg-white px-3 py-1.5 text-sm"
                >
                  <option value="CASH">Cash (Open Register Required)</option>
                  <option value="UPI">UPI</option>
                  <option value="BANK_TRANSFER">Bank Transfer</option>
                  <option value="CARD">Card</option>
                </select>
              </div>
              <button
                type="submit"
                disabled={addExpense.isPending}
                className="w-full rounded-xl bg-blue-600 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {addExpense.isPending ? 'Saving Expense...' : 'Save Expense'}
              </button>
            </form>
          )}

          <div className="overflow-x-auto rounded-2xl border bg-white lg:col-span-2">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="p-3">Date / Category</th>
                  <th className="p-3">Description</th>
                  <th className="p-3">Method</th>
                  <th className="p-3 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {expenses.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="p-6 text-center text-xs text-slate-400">
                      No expenses recorded yet.
                    </td>
                  </tr>
                ) : (
                  expenses.map((ex: any) => (
                    <tr key={ex._id}>
                      <td className="p-3">
                        <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                          <Receipt className="h-3.5 w-3.5 text-slate-400" />
                          {ex.category}
                        </div>
                        <p className="text-[11px] text-slate-500">
                          {new Date(ex.expenseDate || ex.createdAt).toLocaleDateString('en-IN')}
                        </p>
                      </td>
                      <td className="p-3 text-xs text-slate-700">{ex.description}</td>
                      <td className="p-3 text-xs font-medium">{ex.paymentMethod}</td>
                      <td className="p-3 text-right font-bold text-rose-700">{formatINR(ex.amountPaise)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatINR, rupeesToPaise } from '@medicore/shared-utils';
import { AlertTriangle, Banknote, CheckCircle2, Search, ShieldCheck, UserPlus, X } from 'lucide-react';
import { type FormEvent, useMemo, useState } from 'react';
import { apiClient } from '../../services/api';

type CollectMethod = 'BANK_TRANSFER' | 'UPI' | 'CASH' | 'CHEQUE' | 'CARD';

interface CollectTarget {
  kind: 'WHOLESALE' | 'RETAIL';
  id: string;
  name: string;
  duePaise: number;
}

export function CustomersPage() {
  const qc = useQueryClient();
  const [tab, setTab] = useState<'wholesale' | 'retail'>('wholesale');
  const [search, setSearch] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Add Wholesale Buyer state
  const [bName, setBName] = useState('');
  const [bType, setBType] = useState<'RETAIL_PHARMACY' | 'HOSPITAL' | 'CLINIC' | 'WHOLESALE_DISTRIBUTOR'>('RETAIL_PHARMACY');
  const [bPhone, setBPhone] = useState('');
  const [bAddr, setBAddr] = useState('');
  const [bGstin, setBGstin] = useState('');
  const [bLic, setBLic] = useState('');
  const [bCreditLimitRupees, setBCreditLimitRupees] = useState('50000');

  // Add Retail Customer state
  const [cName, setCName] = useState('');
  const [cPhone, setCPhone] = useState('');
  const [cAddr, setCAddr] = useState('');

  // Collect Payment Modal state
  const [collectTarget, setCollectTarget] = useState<CollectTarget | null>(null);
  const [collectAmountRupees, setCollectAmountRupees] = useState('');
  const [collectMethod, setCollectMethod] = useState<CollectMethod>('UPI');
  const [allowAdvance, setAllowAdvance] = useState(false);
  const [collectKey, setCollectKey] = useState<string>(() => crypto.randomUUID());

  const { data: retailCustomers = [] } = useQuery({
    queryKey: ['customers'],
    queryFn: async () => (await apiClient.get('/customers')).data.data,
  });

  const { data: wholesaleBuyers = [] } = useQuery({
    queryKey: ['wholesale-buyers'],
    queryFn: async () => (await apiClient.get('/wholesale/buyers')).data.data,
  });

  const addBuyer = useMutation({
    mutationFn: () =>
      apiClient.post('/wholesale/buyers', {
        businessName: bName.trim(),
        buyerType: bType,
        contactPerson: bName.trim(),
        phone: bPhone.trim(),
        address: bAddr.trim(),
        ...(bGstin.trim() ? { gstin: bGstin.trim().toUpperCase() } : {}),
        drugLicenses: bLic.trim()
          ? [{ formType: 'Form 20/21', licenseNumber: bLic.trim().toUpperCase(), validUntil: '2028-12-31' }]
          : [],
        creditLimitPaise: rupeesToPaise(Math.max(0, Number(bCreditLimitRupees) || 0)),
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setSuccessMsg(`Wholesale buyer "${bName.trim()}" added! Click "Verify Licence" to enable billing.`);
      setBName('');
      setBPhone('');
      setBAddr('');
      setBGstin('');
      setBLic('');
      qc.invalidateQueries({ queryKey: ['wholesale-buyers'] });
    },
    onError: (err: any) => {
      setSuccessMsg(null);
      setErrorMsg(err?.response?.data?.error?.message || 'Failed to add wholesale buyer');
    },
  });

  const verifyBuyer = useMutation({
    mutationFn: (id: string) =>
      apiClient.post(`/wholesale/buyers/${id}/verify-license`, { licenseVerificationStatus: 'VERIFIED' }),
    onSuccess: () => {
      setErrorMsg(null);
      setSuccessMsg('Wholesale buyer Drug Licence verified — ready for B2B invoicing!');
      qc.invalidateQueries({ queryKey: ['wholesale-buyers'] });
    },
    onError: (err: any) => {
      setSuccessMsg(null);
      setErrorMsg(err?.response?.data?.error?.message || 'Verification failed');
    },
  });

  const addRetailCustomer = useMutation({
    mutationFn: () =>
      apiClient.post('/customers', {
        name: cName.trim(),
        type: 'RETAIL',
        ...(cPhone.trim() ? { phone: cPhone.trim() } : {}),
        ...(cAddr.trim() ? { address: cAddr.trim() } : {}),
      }),
    onSuccess: () => {
      setErrorMsg(null);
      setSuccessMsg(`Retail customer "${cName.trim()}" added!`);
      setCName('');
      setCPhone('');
      setCAddr('');
      qc.invalidateQueries({ queryKey: ['customers'] });
      qc.invalidateQueries({ queryKey: ['customers-retail'] });
    },
    onError: (err: any) => {
      setSuccessMsg(null);
      setErrorMsg(err?.response?.data?.error?.message || 'Failed to add customer');
    },
  });

  const collectPayment = useMutation({
    mutationFn: async () => {
      if (!collectTarget) return;
      const amtNum = Number(collectAmountRupees);
      if (!Number.isFinite(amtNum) || amtNum <= 0) throw new Error('Enter a valid amount (> ₹0).');
      const amountPaise = rupeesToPaise(amtNum);
      const endpoint =
        collectTarget.kind === 'WHOLESALE'
          ? `/wholesale/buyers/${collectTarget.id}/collect`
          : `/finance/customers/${collectTarget.id}/collect`;
      return (
        await apiClient.post(
          endpoint,
          { method: collectMethod, amountPaise, allowAdvance },
          { headers: { 'Idempotency-Key': collectKey } }
        )
      ).data.data;
    },
    onSuccess: () => {
      setErrorMsg(null);
      setSuccessMsg(
        `Collected ${formatINR(rupeesToPaise(Number(collectAmountRupees)))} from "${collectTarget?.name}" via ${collectMethod}!`
      );
      setCollectTarget(null);
      setCollectAmountRupees('');
      setAllowAdvance(false);
      setCollectKey(crypto.randomUUID());
      qc.invalidateQueries({ queryKey: ['wholesale-buyers'] });
      qc.invalidateQueries({ queryKey: ['customers'] });
      qc.invalidateQueries({ queryKey: ['payments'] });
      qc.invalidateQueries({ queryKey: ['pnl'] });
    },
    onError: (err: any) => {
      setSuccessMsg(null);
      setErrorMsg(err?.response?.data?.error?.message || err?.message || 'Payment collection failed');
    },
  });

  const filteredWholesale = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return wholesaleBuyers;
    return wholesaleBuyers.filter(
      (b: any) =>
        String(b.businessName || '').toLowerCase().includes(q) ||
        String(b.phoneNormalized || '').toLowerCase().includes(q) ||
        String(b.gstin || '').toLowerCase().includes(q)
    );
  }, [wholesaleBuyers, search]);

  const filteredRetail = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return retailCustomers;
    return retailCustomers.filter(
      (c: any) =>
        String(c.name || '').toLowerCase().includes(q) ||
        String(c.phoneNormalized || '').toLowerCase().includes(q) ||
        String(c.customerCode || '').toLowerCase().includes(q)
    );
  }, [retailCustomers, search]);

  function openCollectModal(target: CollectTarget) {
    setCollectTarget(target);
    setCollectAmountRupees((target.duePaise / 100).toFixed(2));
    setCollectMethod(target.kind === 'WHOLESALE' ? 'BANK_TRANSFER' : 'UPI');
    setAllowAdvance(target.duePaise <= 0);
    setCollectKey(crypto.randomUUID());
    setErrorMsg(null);
    setSuccessMsg(null);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Customers &amp; Wholesale Buyers</h1>
          <p className="text-xs text-slate-500">
            Manage B2B buyers, verify Drug Licences, and collect pending credit balances.
          </p>
        </div>
        <div className="flex rounded-xl border bg-white p-1 text-xs font-semibold">
          <button
            type="button"
            onClick={() => setTab('wholesale')}
            className={`rounded-lg px-3 py-1.5 ${tab === 'wholesale' ? 'bg-blue-600 text-white' : 'text-slate-600'}`}
          >
            Wholesale Buyers ({wholesaleBuyers.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('retail')}
            className={`rounded-lg px-3 py-1.5 ${tab === 'retail' ? 'bg-emerald-600 text-white' : 'text-slate-600'}`}
          >
            Retail Customers ({retailCustomers.length})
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

      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search buyer/customer name, phone, code, or GSTIN..."
          className="w-full rounded-xl border bg-white py-2 pl-9 pr-4 text-sm"
        />
      </div>

      {tab === 'wholesale' ? (
        <div className="space-y-4">
          <form
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              addBuyer.mutate();
            }}
            className="grid gap-2.5 rounded-xl border bg-white p-4 sm:grid-cols-2 lg:grid-cols-4"
          >
            <input
              required
              value={bName}
              onChange={(e) => setBName(e.target.value)}
              placeholder="Business / Pharmacy Name *"
              className="rounded-lg border px-3 py-1.5 text-sm"
            />
            <select
              value={bType}
              onChange={(e) => setBType(e.target.value as any)}
              className="rounded-lg border bg-white px-3 py-1.5 text-sm"
            >
              <option value="RETAIL_PHARMACY">Retail Pharmacy</option>
              <option value="HOSPITAL">Hospital</option>
              <option value="CLINIC">Clinic</option>
              <option value="WHOLESALE_DISTRIBUTOR">Distributor</option>
            </select>
            <input
              required
              value={bPhone}
              onChange={(e) => setBPhone(e.target.value)}
              placeholder="Mobile *"
              className="rounded-lg border px-3 py-1.5 text-sm"
            />
            <input
              value={bGstin}
              onChange={(e) => setBGstin(e.target.value.toUpperCase())}
              placeholder="GSTIN (Optional)"
              maxLength={15}
              className="rounded-lg border px-3 py-1.5 font-mono text-sm uppercase"
            />
            <input
              required
              value={bAddr}
              onChange={(e) => setBAddr(e.target.value)}
              placeholder="Premises Address *"
              className="rounded-lg border px-3 py-1.5 text-sm sm:col-span-2"
            />
            <input
              value={bLic}
              onChange={(e) => setBLic(e.target.value)}
              placeholder="Drug Licence No."
              className="rounded-lg border px-3 py-1.5 text-sm uppercase"
            />
            <div className="flex gap-2">
              <input
                type="number"
                min="0"
                value={bCreditLimitRupees}
                onChange={(e) => setBCreditLimitRupees(e.target.value)}
                placeholder="Credit Limit ₹"
                className="w-28 rounded-lg border px-2.5 py-1.5 text-sm"
              />
              <button
                type="submit"
                disabled={addBuyer.isPending}
                className="flex-1 rounded-lg bg-blue-600 px-4 py-1.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
              >
                Add Buyer
              </button>
            </div>
          </form>

          <div className="overflow-x-auto rounded-xl border bg-white">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="p-3">Business</th>
                  <th className="p-3">Type</th>
                  <th className="p-3">Licence Status</th>
                  <th className="p-3 text-right">Credit Limit</th>
                  <th className="p-3 text-right">Balance Due</th>
                  <th className="p-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {filteredWholesale.map((b: any) => (
                  <tr key={b._id}>
                    <td className="p-3">
                      <p className="font-semibold text-slate-900">{b.businessName}</p>
                      <p className="text-xs text-slate-500">
                        {b.phoneNormalized} • {b.address}
                      </p>
                    </td>
                    <td className="p-3 text-xs">{b.buyerType}</td>
                    <td className="p-3">
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold ${
                          b.licenseVerificationStatus === 'VERIFIED'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        <ShieldCheck className="h-3 w-3" />
                        {b.licenseVerificationStatus}
                      </span>
                    </td>
                    <td className="p-3 text-right">{formatINR(b.creditLimitPaise)}</td>
                    <td className="p-3 text-right font-bold text-amber-700">{formatINR(b.creditBalancePaise)}</td>
                    <td className="p-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {b.licenseVerificationStatus !== 'VERIFIED' && (
                          <button
                            type="button"
                            onClick={() => verifyBuyer.mutate(b._id)}
                            className="rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700"
                          >
                            Verify Licence
                          </button>
                        )}
                        {(b.creditBalancePaise ?? 0) > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              openCollectModal({
                                kind: 'WHOLESALE',
                                id: b._id,
                                name: b.businessName,
                                duePaise: b.creditBalancePaise,
                              })
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-800 hover:bg-blue-100"
                          >
                            <Banknote className="h-3.5 w-3.5" /> Collect Due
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
      ) : (
        <div className="space-y-4">
          <form
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              addRetailCustomer.mutate();
            }}
            className="flex flex-wrap gap-2 rounded-xl border bg-white p-4"
          >
            <input
              required
              value={cName}
              onChange={(e) => setCName(e.target.value)}
              placeholder="Customer Name *"
              className="rounded-lg border px-3 py-1.5 text-sm"
            />
            <input
              value={cPhone}
              onChange={(e) => setCPhone(e.target.value)}
              placeholder="Mobile Number"
              className="w-44 rounded-lg border px-3 py-1.5 text-sm"
            />
            <input
              value={cAddr}
              onChange={(e) => setCAddr(e.target.value)}
              placeholder="Address (optional)"
              className="min-w-[180px] flex-1 rounded-lg border px-3 py-1.5 text-sm"
            />
            <button
              type="submit"
              disabled={addRetailCustomer.isPending}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-1.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              <UserPlus className="h-4 w-4" /> Add Customer
            </button>
          </form>

          <div className="overflow-x-auto rounded-xl border bg-white">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="p-3">Code</th>
                  <th className="p-3">Name</th>
                  <th className="p-3">Mobile (Non-Unique)</th>
                  <th className="p-3 text-right">Balance Due</th>
                  <th className="p-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {filteredRetail.map((c: any) => (
                  <tr key={c._id}>
                    <td className="p-3 font-mono text-xs">{c.customerCode}</td>
                    <td className="p-3 font-medium text-slate-900">{c.name}</td>
                    <td className="p-3">{c.phoneNormalized || '—'}</td>
                    <td className="p-3 text-right font-semibold text-amber-700">
                      {formatINR(c.creditBalancePaise)}
                    </td>
                    <td className="p-3 text-right">
                      {(c.creditBalancePaise ?? 0) > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            openCollectModal({
                              kind: 'RETAIL',
                              id: c._id,
                              name: c.name,
                              duePaise: c.creditBalancePaise,
                            })
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                        >
                          <Banknote className="h-3.5 w-3.5" /> Collect Due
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

      {/* COLLECT DUE PAYMENT MODAL */}
      {collectTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white shadow-xl">
            <div className="flex items-center justify-between border-b px-5 py-4">
              <div>
                <h2 className="text-base font-bold text-slate-900">Collect Payment — {collectTarget.name}</h2>
                <p className="text-xs text-slate-500">
                  Outstanding Due: <b>{formatINR(collectTarget.duePaise)}</b>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCollectTarget(null)}
                className="rounded p-1 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-4 p-5">
              <div>
                <label className="block text-xs font-semibold text-slate-700">Amount Received (₹) *</label>
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={collectAmountRupees}
                  onChange={(e) => {
                    setCollectAmountRupees(e.target.value);
                    setCollectKey(crypto.randomUUID());
                  }}
                  className="mt-1 w-full rounded-lg border px-3 py-2 text-sm font-bold"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700">Payment Method</label>
                <select
                  value={collectMethod}
                  onChange={(e) => {
                    setCollectMethod(e.target.value as CollectMethod);
                    setCollectKey(crypto.randomUUID());
                  }}
                  className="mt-1 w-full rounded-lg border bg-white px-3 py-2 text-sm"
                >
                  <option value="BANK_TRANSFER">Bank Transfer / NEFT</option>
                  <option value="UPI">UPI</option>
                  <option value="CASH">Cash (Open Register Required)</option>
                  <option value="CHEQUE">Cheque</option>
                  <option value="CARD">Card</option>
                </select>
              </div>
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-600">
                <input
                  type="checkbox"
                  checked={allowAdvance}
                  onChange={(e) => {
                    setAllowAdvance(e.target.checked);
                    setCollectKey(crypto.randomUUID());
                  }}
                />
                <span>Allow advance if receiving more than current due</span>
              </label>
              <button
                type="button"
                disabled={collectPayment.isPending}
                onClick={() => collectPayment.mutate()}
                className="w-full rounded-xl bg-emerald-600 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {collectPayment.isPending ? 'Recording Receipt...' : 'Confirm Payment Receipt'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatINR, rupeesToPaise } from '@medicore/shared-utils';
import { AlertTriangle, CheckCircle2, Printer, Search, ShieldCheck, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useSelector } from 'react-redux';
import { apiClient } from '../../services/api';
import type { RootState } from '../../store';
import { InvoicePrintModal } from './InvoicePrintModal';

type DiscountMode = 'PERCENT' | 'RUPEES';

interface CartLine {
  batchId: string;
  productId: string;
  name: string;
  batchNumber: string;
  expiryDate: string;
  pricePaise: number;
  quantity: number;
  discountMode: DiscountMode;
  discountValue: string;
  maxAvailable: number;
  scheduleFlags: string[];
  prescriptionRequired: boolean;
  requiresH1Register: boolean;
}

function getLineDiscountPaise(line: CartLine): number {
  const gross = line.pricePaise * line.quantity;
  const num = Math.max(0, Number(line.discountValue) || 0);
  if (gross <= 0 || num <= 0) return 0;
  if (line.discountMode === 'PERCENT') {
    return Math.min(gross, Math.round((gross * Math.min(100, num)) / 100));
  }
  return Math.min(gross, rupeesToPaise(num));
}

export function RetailPosPage() {
  const qc = useQueryClient();
  const branchId = useSelector((s: RootState) => s.auth.activeBranchId);
  const user = useSelector((s: RootState) => s.auth.user);
  const canApproveRx = Boolean(user?.isOrgOwner || user?.permissions.includes('prescriptions.review'));

  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [doctorSearch, setDoctorSearch] = useState('');
  const [selectedPrescriberId, setSelectedPrescriberId] = useState('');
  const [doctorAddress, setDoctorAddress] = useState('');
  const [patientNameOverride, setPatientNameOverride] = useState('');
  const [selectedPharmacistId, setSelectedPharmacistId] = useState('');
  const [physicalChecked, setPhysicalChecked] = useState(false);

  const [search, setSearch] = useState('');
  const [cart, setCart] = useState<CartLine[]>([]);
  const [paymentMethod, setPaymentMethod] = useState<'CASH' | 'UPI' | 'CARD' | 'BANK_TRANSFER'>('CASH');
  const [cartDiscountMode, setCartDiscountMode] = useState<DiscountMode>('PERCENT');
  const [cartDiscountValue, setCartDiscountValue] = useState('');
  const [lastSale, setLastSale] = useState<any | null>(null);
  const [showPrint, setShowPrint] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [checkoutKey, setCheckoutKey] = useState<string>(() => crypto.randomUUID());
  const resetKey = () => setCheckoutKey(crypto.randomUUID());

  const { data: batches = [] } = useQuery({
    queryKey: ['batches', branchId],
    queryFn: async () => (await apiClient.get('/inventory/batches')).data.data,
    enabled: Boolean(branchId),
  });
  const { data: customers = [] } = useQuery({
    queryKey: ['customers-retail'],
    queryFn: async () => (await apiClient.get('/customers?type=RETAIL')).data.data,
  });

  const needsPhysicalRx = useMemo(() => cart.some((c) => c.prescriptionRequired), [cart]);
  const needsH1Register = useMemo(() => cart.some((c) => c.requiresH1Register), [cart]);

  const { data: prescribers = [] } = useQuery({
    queryKey: ['prescribers-search', doctorSearch],
    queryFn: async () =>
      (await apiClient.get(`/compliance/prescribers?search=${encodeURIComponent(doctorSearch)}`)).data.data,
    enabled: needsPhysicalRx,
  });
  const { data: pharmacists = [] } = useQuery({
    queryKey: ['pharmacists-active'],
    queryFn: async () => (await apiClient.get('/compliance/pharmacists')).data.data,
    enabled: needsPhysicalRx,
  });

  const selectedDoctorObj = prescribers.find((p: any) => p._id === selectedPrescriberId);
  const effectiveDoctorName = selectedDoctorObj ? selectedDoctorObj.fullName : doctorSearch.trim();
  const effectiveDoctorAddress = selectedDoctorObj?.professionalAddress || doctorAddress.trim();

  const grossBeforeDiscountPaise = cart.reduce((s, i) => s + i.pricePaise * i.quantity, 0);
  const totalLineDiscountPaise = cart.reduce((s, i) => s + getLineDiscountPaise(i), 0);
  const subtotalAfterLineDiscountPaise = Math.max(0, grossBeforeDiscountPaise - totalLineDiscountPaise);

  const billDiscNum = Math.max(0, Number(cartDiscountValue) || 0);
  const cartDiscountPaise =
    subtotalAfterLineDiscountPaise <= 0 || billDiscNum <= 0
      ? 0
      : cartDiscountMode === 'PERCENT'
        ? Math.min(
            subtotalAfterLineDiscountPaise,
            Math.round((subtotalAfterLineDiscountPaise * Math.min(100, billDiscNum)) / 100)
          )
        : Math.min(subtotalAfterLineDiscountPaise, rupeesToPaise(billDiscNum));

  const totalDiscountPaise = totalLineDiscountPaise + cartDiscountPaise;
  const netEstimatedPaise = Math.max(0, subtotalAfterLineDiscountPaise - cartDiscountPaise);

  const checkout = useMutation({
    mutationFn: async () => {
      const payload: Record<string, unknown> = {
        saleType: 'RETAIL',
        taxMode: 'INCLUSIVE',
        paymentMethod,
        cartDiscountPaise,
        items: cart.map((c) => ({
          productId: c.productId,
          batchId: c.batchId,
          quantity: c.quantity,
          discountPaise: getLineDiscountPaise(c),
        })),
      };
      if (selectedCustomerId) payload.customerId = selectedCustomerId;
      else {
        payload.customerName = customerName.trim();
        payload.customerPhone = customerPhone.trim();
      }
      if (needsPhysicalRx) {
        payload.physicalPrescription = {
          physicalPrescriptionChecked: true,
          prescriptionDate: new Date().toISOString().slice(0, 10),
          ...(selectedPrescriberId ? { prescriberId: selectedPrescriberId } : {}),
          doctorName: effectiveDoctorName,
          ...(effectiveDoctorAddress ? { doctorAddress: effectiveDoctorAddress } : {}),
          ...(patientNameOverride.trim() ? { patientName: patientNameOverride.trim() } : {}),
          pharmacistId: selectedPharmacistId || pharmacists[0]?._id,
          pharmacistAttestation: 'Physical prescription inspected and verified by Registered Pharmacist',
          repeatDispensingAllowed: false,
          maxRepeatsAllowed: 0,
        };
      }
      return (await apiClient.post('/sales', payload, { headers: { 'Idempotency-Key': checkoutKey } })).data.data;
    },
    onSuccess: (sale) => {
      setErrorMsg(null);
      setLastSale(sale);
      setShowPrint(true);
      setCart([]);
      setCartDiscountValue('');
      setDoctorSearch('');
      setSelectedPrescriberId('');
      setDoctorAddress('');
      setPatientNameOverride('');
      setPhysicalChecked(false);
      resetKey();
      qc.invalidateQueries({ queryKey: ['batches'] });
      qc.invalidateQueries({ queryKey: ['pnl'] });
    },
    onError: (err: any) => setErrorMsg(err?.response?.data?.error?.message || 'Checkout failed'),
  });

  function addToCart(b: any) {
    const avail = b.qtyOnHand - b.qtyReserved;
    if (avail <= 0) return;
    const prod = b.productId ?? {};
    const flags: string[] = prod.scheduleFlags ?? ['OTC'];
    const rxReq = Boolean(prod.prescriptionRequired) || flags.includes('H') || flags.includes('H1');
    const h1Req = Boolean(prod.separateH1RegisterRequired) || flags.includes('H1');
    resetKey();
    setCart((prev) => {
      const idx = prev.findIndex((i) => i.batchId === b._id);
      if (idx >= 0) {
        return prev.map((it, i) => (i === idx ? { ...it, quantity: Math.min(it.quantity + 1, it.maxAvailable) } : it));
      }
      return [
        ...prev,
        {
          batchId: b._id,
          productId: prod._id,
          name: prod.name,
          batchNumber: b.batchNumber,
          expiryDate: b.expiryDate,
          pricePaise: b.retailPricePaise,
          quantity: 1,
          discountMode: 'PERCENT',
          discountValue: '',
          maxAvailable: avail,
          scheduleFlags: flags,
          prescriptionRequired: rxReq,
          requiresH1Register: h1Req,
        },
      ];
    });
  }

  function updateQty(batchId: string, delta: number) {
    resetKey();
    setCart((prev) =>
      prev
        .map((c) => (c.batchId === batchId ? { ...c, quantity: Math.min(c.maxAvailable, c.quantity + delta) } : c))
        .filter((c) => c.quantity > 0)
    );
  }

  function updateLineDiscount(batchId: string, patch: Partial<Pick<CartLine, 'discountMode' | 'discountValue'>>) {
    resetKey();
    setCart((prev) => prev.map((c) => (c.batchId === batchId ? { ...c, ...patch } : c)));
  }

  const now = Date.now();
  const filteredBatches = useMemo(() => {
    const q = search.trim().toLowerCase();
    return batches.filter((b: any) => {
      if (b.qtyOnHand - b.qtyReserved <= 0 || new Date(b.expiryDate).getTime() <= now) return false;
      const p = b.productId ?? {};
      if (
        !p.regulatoryVerified ||
        ['PROHIBITED_BANNED_WITHDRAWN', 'SCHEDULE_X', 'NDPS_CONTROLLED', 'UNKNOWN'].includes(p.classification)
      ) {
        return false;
      }
      if (!q) return true;
      return (
        String(p.name || '').toLowerCase().includes(q) ||
        String(p.genericName || '').toLowerCase().includes(q) ||
        String(p.sku || '').toLowerCase().includes(q) ||
        String(b.batchNumber || '').toLowerCase().includes(q)
      );
    });
  }, [batches, search, now]);

  const missingCustomer = !selectedCustomerId && (!customerName.trim() || !customerPhone.trim());
  const missingRxFields =
    needsPhysicalRx &&
    (!canApproveRx || !physicalChecked || !effectiveDoctorName || (needsH1Register && !effectiveDoctorAddress));

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="space-y-4 lg:col-span-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Retail POS Counter</h1>
            <p className="text-xs text-slate-500">
              Direct billing for non-prescription items; physical Rx + pharmacist check only for Schedule H/H1.
            </p>
          </div>
          {lastSale && (
            <button
              onClick={() => setShowPrint(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800"
            >
              <Printer className="h-3.5 w-3.5" /> Reprint {lastSale.invoiceNumber}
            </button>
          )}
        </div>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Scan barcode or search medicine name, generic, SKU, batch..."
            className="w-full rounded-xl border bg-white py-2 pl-9 pr-4 text-sm"
          />
        </div>
        {errorMsg && (
          <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          {filteredBatches.map((b: any) => {
            const p = b.productId ?? {};
            const flags: string[] = p.scheduleFlags ?? ['OTC'];
            const isRx = Boolean(p.prescriptionRequired) || flags.includes('H') || flags.includes('H1');
            return (
              <button
                key={b._id}
                onClick={() => addToCart(b)}
                className="rounded-xl border bg-white p-4 text-left hover:border-emerald-500"
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="font-semibold text-slate-900">{p.name}</p>
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      isRx ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-700'
                    }`}
                  >
                    {flags.join('/')}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  Batch: {b.batchNumber} • Exp: {new Date(b.expiryDate).toLocaleDateString('en-IN')} • Avail:{' '}
                  {b.qtyOnHand - b.qtyReserved}
                </p>
                <p className="mt-2 font-bold text-emerald-700">{formatINR(b.retailPricePaise)}</p>
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-col space-y-4 rounded-2xl border bg-white p-5 shadow-xs">
        <h2 className="text-lg font-bold">Retail Bill</h2>

        <div className="space-y-2 rounded-xl border bg-slate-50 p-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase text-slate-600">Customer</span>
            <select
              value={selectedCustomerId}
              onChange={(e) => {
                setSelectedCustomerId(e.target.value);
                resetKey();
              }}
              className="max-w-[160px] rounded border bg-white px-2 py-0.5 text-xs"
            >
              <option value="">Enter Name & Mobile</option>
              {customers.map((c: any) => (
                <option key={c._id} value={c._id}>
                  {c.name} ({c.phoneNormalized})
                </option>
              ))}
            </select>
          </div>
          {!selectedCustomerId && (
            <>
              <input
                value={customerName}
                onChange={(e) => {
                  setCustomerName(e.target.value);
                  resetKey();
                }}
                placeholder="Customer Name *"
                className="w-full rounded-lg border bg-white px-3 py-1.5 text-sm"
              />
              <input
                value={customerPhone}
                onChange={(e) => {
                  setCustomerPhone(e.target.value);
                  resetKey();
                }}
                placeholder="Mobile Number * (non-unique)"
                className="w-full rounded-lg border bg-white px-3 py-1.5 text-sm"
              />
            </>
          )}
        </div>

        {needsPhysicalRx && (
          <div className="space-y-2 rounded-xl border border-amber-300 bg-amber-50/70 p-3">
            <div className="flex items-center gap-1.5 text-xs font-bold text-amber-900">
              <ShieldCheck className="h-4 w-4 text-amber-700" /> Physical Prescription Check (
              {needsH1Register ? 'Schedule H1 — 3Y Register' : 'Schedule H'})
            </div>
            {!canApproveRx ? (
              <p className="text-xs font-semibold text-red-700">
                Cashier lacks Registered Pharmacist approval permission (prescriptions.review).
              </p>
            ) : (
              <>
                <input
                  value={doctorSearch}
                  onChange={(e) => {
                    setDoctorSearch(e.target.value);
                    setSelectedPrescriberId('');
                    resetKey();
                  }}
                  placeholder="Doctor Name (search or type)..."
                  className="w-full rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-xs"
                />
                {prescribers.length > 0 && (
                  <select
                    value={selectedPrescriberId}
                    onChange={(e) => {
                      setSelectedPrescriberId(e.target.value);
                      resetKey();
                    }}
                    className="w-full rounded-lg border bg-white px-2.5 py-1.5 text-xs"
                  >
                    <option value="">-- Auto-populate saved Doctor --</option>
                    {prescribers.map((d: any) => (
                      <option key={d._id} value={d._id}>
                        {d.fullName} {d.registrationNumber ? `(${d.registrationNumber})` : ''}
                      </option>
                    ))}
                  </select>
                )}
                {needsH1Register && !selectedDoctorObj?.professionalAddress && (
                  <input
                    value={doctorAddress}
                    onChange={(e) => {
                      setDoctorAddress(e.target.value);
                      resetKey();
                    }}
                    placeholder="Doctor Address * (required for H1 Register)"
                    className="w-full rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-xs"
                  />
                )}
                <input
                  value={patientNameOverride}
                  onChange={(e) => {
                    setPatientNameOverride(e.target.value);
                    resetKey();
                  }}
                  placeholder="Patient Name (blank if same as Customer)"
                  className="w-full rounded-lg border bg-white px-2.5 py-1.5 text-xs"
                />
                <select
                  value={selectedPharmacistId || pharmacists[0]?._id || ''}
                  onChange={(e) => {
                    setSelectedPharmacistId(e.target.value);
                    resetKey();
                  }}
                  className="w-full rounded-lg border bg-white px-2.5 py-1.5 text-xs"
                >
                  {pharmacists.map((ph: any) => (
                    <option key={ph._id} value={ph._id}>
                      R.Ph. {ph.fullLegalName} ({ph.registrationNumber})
                    </option>
                  ))}
                </select>
                <label className="flex cursor-pointer items-start gap-2 text-xs font-medium text-amber-950">
                  <input
                    type="checkbox"
                    checked={physicalChecked}
                    onChange={(e) => {
                      setPhysicalChecked(e.target.checked);
                      resetKey();
                    }}
                    className="mt-0.5"
                  />
                  <span>Confirmed physical inspection of valid original prescription.</span>
                </label>
              </>
            )}
          </div>
        )}

        {/* Cart Items + Per-Item Discount (% or ₹) */}
        <div className="flex-1 divide-y divide-slate-100">
          {cart.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-400">Select medicines from the left to start billing.</p>
          ) : (
            cart.map((c) => {
              const lineGross = c.pricePaise * c.quantity;
              const lineDisc = getLineDiscountPaise(c);
              return (
                <div key={c.batchId} className="space-y-1.5 py-2 text-sm">
                  <div className="flex items-center justify-between">
                    <div className="min-w-0 pr-2">
                      <p className="truncate font-medium">{c.name}</p>
                      <p className="text-[11px] text-slate-500">
                        Batch: {c.batchNumber} • {formatINR(c.pricePaise)}/u
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => updateQty(c.batchId, -1)}
                        className="h-6 w-6 rounded border text-xs font-bold"
                      >
                        -
                      </button>
                      <span className="w-5 text-center text-xs font-bold">{c.quantity}</span>
                      <button
                        onClick={() => updateQty(c.batchId, 1)}
                        className="h-6 w-6 rounded border text-xs font-bold"
                      >
                        +
                      </button>
                      <span className="w-16 text-right text-xs font-bold">{formatINR(lineGross - lineDisc)}</span>
                      <button onClick={() => updateQty(c.batchId, -c.quantity)} className="text-rose-500">
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600">
                    <span>Item Discount</span>
                    <div className="flex items-center gap-1">
                      <div className="flex overflow-hidden rounded border bg-slate-50 text-[10px] font-bold">
                        <button
                          type="button"
                          onClick={() => updateLineDiscount(c.batchId, { discountMode: 'PERCENT' })}
                          className={`px-1.5 py-0.5 ${
                            c.discountMode === 'PERCENT' ? 'bg-emerald-600 text-white' : 'text-slate-600'
                          }`}
                        >
                          %
                        </button>
                        <button
                          type="button"
                          onClick={() => updateLineDiscount(c.batchId, { discountMode: 'RUPEES' })}
                          className={`px-1.5 py-0.5 ${
                            c.discountMode === 'RUPEES' ? 'bg-emerald-600 text-white' : 'text-slate-600'
                          }`}
                        >
                          ₹
                        </button>
                      </div>
                      <input
                        type="number"
                        min="0"
                        step="0.5"
                        value={c.discountValue}
                        onChange={(e) => updateLineDiscount(c.batchId, { discountValue: e.target.value })}
                        placeholder="0"
                        className="w-16 rounded border px-1.5 py-0.5 text-right text-xs"
                      />
                      {lineDisc > 0 && <span className="text-emerald-700">(-{formatINR(lineDisc)})</span>}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Bill / Cart Discount (% or ₹ + Quick Presets) */}
        <div className="space-y-2.5 border-t pt-3">
          <div className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50 p-2.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-700">Bill Discount</span>
              <div className="flex items-center gap-1.5">
                <div className="flex overflow-hidden rounded border bg-white text-[11px] font-bold">
                  <button
                    type="button"
                    onClick={() => {
                      setCartDiscountMode('PERCENT');
                      resetKey();
                    }}
                    className={`px-2 py-0.5 ${
                      cartDiscountMode === 'PERCENT' ? 'bg-emerald-600 text-white' : 'text-slate-600'
                    }`}
                  >
                    %
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCartDiscountMode('RUPEES');
                      resetKey();
                    }}
                    className={`px-2 py-0.5 ${
                      cartDiscountMode === 'RUPEES' ? 'bg-emerald-600 text-white' : 'text-slate-600'
                    }`}
                  >
                    ₹
                  </button>
                </div>
                <input
                  type="number"
                  min="0"
                  step="0.5"
                  value={cartDiscountValue}
                  onChange={(e) => {
                    setCartDiscountValue(e.target.value);
                    resetKey();
                  }}
                  placeholder="0"
                  className="w-20 rounded border bg-white px-2 py-1 text-right text-sm font-semibold"
                />
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {[0, 5, 10, 15, 20].map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => {
                    setCartDiscountMode('PERCENT');
                    setCartDiscountValue(pct === 0 ? '' : String(pct));
                    resetKey();
                  }}
                  className="rounded-md border bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:border-emerald-500 hover:text-emerald-700"
                >
                  {pct === 0 ? 'Clear' : `${pct}%`}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1 text-xs text-slate-600">
            <div className="flex justify-between">
              <span>Gross Total</span>
              <span>{formatINR(grossBeforeDiscountPaise)}</span>
            </div>
            {totalDiscountPaise > 0 && (
              <div className="flex justify-between font-semibold text-emerald-700">
                <span>Total Discount</span>
                <span>-{formatINR(totalDiscountPaise)}</span>
              </div>
            )}
          </div>

          <div className="flex justify-between text-base font-bold">
            <span>Net Payable</span>
            <span>{formatINR(netEstimatedPaise)}</span>
          </div>

          <select
            value={paymentMethod}
            onChange={(e) => {
              setPaymentMethod(e.target.value as any);
              resetKey();
            }}
            className="w-full rounded-lg border px-3 py-2 text-sm"
          >
            <option value="CASH">Cash (Open Register Required)</option>
            <option value="UPI">UPI</option>
            <option value="CARD">Card</option>
            <option value="BANK_TRANSFER">Bank Transfer</option>
          </select>

          <button
            disabled={cart.length === 0 || checkout.isPending || missingCustomer || missingRxFields}
            onClick={() => checkout.mutate()}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
          >
            <CheckCircle2 className="h-4 w-4" />
            {checkout.isPending ? 'Processing...' : 'Complete Retail Sale & Print'}
          </button>
        </div>
      </div>
      {showPrint && lastSale && <InvoicePrintModal sale={lastSale} onClose={() => setShowPrint(false)} />}
    </div>
  );
}
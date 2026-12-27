import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatINR, rupeesToPaise } from '@medicore/shared-utils';
import { AlertTriangle, Building2, Printer, Search, ShieldCheck, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useSelector } from 'react-redux';
import { apiClient } from '../../services/api';
import type { RootState } from '../../store';
import { InvoicePrintModal } from '../pos/InvoicePrintModal';

type DiscountMode = 'PERCENT' | 'RUPEES';

interface WholesaleCartLine {
  batchId: string;
  productId: string;
  name: string;
  batchNumber: string;
  expiryDate: string;
  pricePaise: number;
  taxRateBps: number;
  quantity: number;
  discountMode: DiscountMode;
  discountValue: string;
  maxAvailable: number;
}

function getLineDiscountPaise(line: WholesaleCartLine): number {
  const gross = line.pricePaise * line.quantity;
  const num = Math.max(0, Number(line.discountValue) || 0);
  if (gross <= 0 || num <= 0) return 0;
  if (line.discountMode === 'PERCENT') {
    return Math.min(gross, Math.round((gross * Math.min(100, num)) / 100));
  }
  return Math.min(gross, rupeesToPaise(num));
}

export function WholesalePosPage() {
  const qc = useQueryClient();
  const branchId = useSelector((s: RootState) => s.auth.activeBranchId);

  const [buyerId, setBuyerId] = useState('');
  const [signedOrderRef, setSignedOrderRef] = useState('');
  const [competentPersonName, setCompetentPersonName] = useState('');
  const [search, setSearch] = useState('');
  const [cart, setCart] = useState<WholesaleCartLine[]>([]);
  const [cartDiscountMode, setCartDiscountMode] = useState<DiscountMode>('PERCENT');
  const [cartDiscountValue, setCartDiscountValue] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'BANK_TRANSFER' | 'CHEQUE' | 'UPI' | 'CASH'>('BANK_TRANSFER');
  const [paidAmountRupees, setPaidAmountRupees] = useState('');
  const [lastSale, setLastSale] = useState<any | null>(null);
  const [showPrint, setShowPrint] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [checkoutKey, setCheckoutKey] = useState<string>(() => crypto.randomUUID());
  const resetKey = () => setCheckoutKey(crypto.randomUUID());

  const { data: buyers = [] } = useQuery({
    queryKey: ['wholesale-buyers'],
    queryFn: async () => (await apiClient.get('/wholesale/buyers')).data.data,
  });

  const { data: batches = [] } = useQuery({
    queryKey: ['batches', branchId],
    queryFn: async () => (await apiClient.get('/inventory/batches')).data.data,
    enabled: Boolean(branchId),
  });

  const selectedBuyer = buyers.find((b: any) => b._id === buyerId);

  const grossBeforeDiscountPaise = cart.reduce((s, i) => s + i.pricePaise * i.quantity, 0);
  const totalLineDiscountPaise = cart.reduce((s, i) => s + getLineDiscountPaise(i), 0);
  const afterLineDiscountPaise = Math.max(0, grossBeforeDiscountPaise - totalLineDiscountPaise);

  const billDiscNum = Math.max(0, Number(cartDiscountValue) || 0);
  const cartDiscountPaise =
    afterLineDiscountPaise <= 0 || billDiscNum <= 0
      ? 0
      : cartDiscountMode === 'PERCENT'
        ? Math.min(afterLineDiscountPaise, Math.round((afterLineDiscountPaise * Math.min(100, billDiscNum)) / 100))
        : Math.min(afterLineDiscountPaise, rupeesToPaise(billDiscNum));

  const totalDiscountPaise = totalLineDiscountPaise + cartDiscountPaise;
  const taxableSubtotalPaise = Math.max(0, afterLineDiscountPaise - cartDiscountPaise);

  // Exclusive GST estimate per item after proportional cart discount
  const estimatedGstPaise = useMemo(() => {
    if (taxableSubtotalPaise <= 0 || afterLineDiscountPaise <= 0) return 0;
    return cart.reduce((sum, item) => {
      const lineAfterDisc = Math.max(0, item.pricePaise * item.quantity - getLineDiscountPaise(item));
      const share = lineAfterDisc / afterLineDiscountPaise;
      const lineTaxable = Math.max(0, lineAfterDisc - Math.round(cartDiscountPaise * share));
      return sum + Math.round((lineTaxable * item.taxRateBps) / 10000);
    }, 0);
  }, [cart, afterLineDiscountPaise, cartDiscountPaise, taxableSubtotalPaise]);

  const estimatedGrandTotalPaise = taxableSubtotalPaise + estimatedGstPaise;
  const paidPaisePreview =
    paidAmountRupees === '' ? estimatedGrandTotalPaise : rupeesToPaise(Math.max(0, Number(paidAmountRupees) || 0));
  const creditDuePreviewPaise = Math.max(0, estimatedGrandTotalPaise - paidPaisePreview);

  const checkout = useMutation({
    mutationFn: async () =>
      (
        await apiClient.post(
          '/sales',
          {
            saleType: 'WHOLESALE',
            taxMode: 'EXCLUSIVE',
            wholesaleBuyerId: buyerId,
            ...(signedOrderRef.trim() ? { wholesaleSignedOrderRef: signedOrderRef.trim() } : {}),
            ...(competentPersonName.trim() ? { competentPersonName: competentPersonName.trim() } : {}),
            paymentMethod,
            cartDiscountPaise,
            ...(paidAmountRupees !== ''
              ? { paidAmountPaise: rupeesToPaise(Math.max(0, Number(paidAmountRupees) || 0)) }
              : {}),
            items: cart.map((c) => ({
              productId: c.productId,
              batchId: c.batchId,
              quantity: c.quantity,
              discountPaise: getLineDiscountPaise(c),
            })),
          },
          { headers: { 'Idempotency-Key': checkoutKey } }
        )
      ).data.data,
    onSuccess: (sale) => {
      setErrorMsg(null);
      setLastSale(sale);
      setShowPrint(true);
      setCart([]);
      setCartDiscountValue('');
      setPaidAmountRupees('');
      setSignedOrderRef('');
      resetKey();
      qc.invalidateQueries({ queryKey: ['batches'] });
      qc.invalidateQueries({ queryKey: ['wholesale-buyers'] });
      qc.invalidateQueries({ queryKey: ['pnl'] });
      qc.invalidateQueries({ queryKey: ['sales'] });
    },
    onError: (err: any) => setErrorMsg(err?.response?.data?.error?.message || 'Wholesale billing failed'),
  });

  function addToCart(b: any) {
    const avail = b.qtyOnHand - b.qtyReserved;
    if (avail <= 0) return;
    resetKey();
    setCart((prev) => {
      const idx = prev.findIndex((i) => i.batchId === b._id);
      if (idx >= 0) {
        return prev.map((it, i) => (i === idx ? { ...it, quantity: Math.min(it.quantity + 5, it.maxAvailable) } : it));
      }
      return [
        ...prev,
        {
          batchId: b._id,
          productId: b.productId._id,
          name: b.productId.name,
          batchNumber: b.batchNumber,
          expiryDate: b.expiryDate,
          pricePaise: b.wholesalePricePaise,
          taxRateBps: Number(b.productId?.taxRateBps ?? 1200),
          quantity: Math.min(5, avail),
          discountMode: 'PERCENT',
          discountValue: '',
          maxAvailable: avail,
        },
      ];
    });
  }

  function updateLineDiscount(batchId: string, patch: Partial<Pick<WholesaleCartLine, 'discountMode' | 'discountValue'>>) {
    resetKey();
    setCart((prev) => prev.map((c) => (c.batchId === batchId ? { ...c, ...patch } : c)));
  }

  const now = Date.now();
  const filteredBatches = useMemo(() => {
    const q = search.trim().toLowerCase();
    return batches.filter(
      (b: any) =>
        b.qtyOnHand - b.qtyReserved > 0 &&
        new Date(b.expiryDate).getTime() > now &&
        (!q ||
          String(b.productId?.name || '').toLowerCase().includes(q) ||
          String(b.productId?.genericName || '').toLowerCase().includes(q) ||
          String(b.productId?.sku || '').toLowerCase().includes(q) ||
          String(b.batchNumber || '').toLowerCase().includes(q))
    );
  }, [batches, search, now]);

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="space-y-4 lg:col-span-2">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Wholesale B2B Billing</h1>
            <p className="text-xs text-slate-500">
              Buyer Drug Licence verification, item &amp; bill trade discounts, exclusive GST B2B &amp; credit ledger.
            </p>
          </div>
          {lastSale && (
            <button
              type="button"
              onClick={() => setShowPrint(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-800"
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
            placeholder="Search medicine name, generic, SKU, or batch..."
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
          {filteredBatches.map((b: any) => (
            <button
              key={b._id}
              type="button"
              onClick={() => addToCart(b)}
              className="rounded-xl border bg-white p-4 text-left hover:border-blue-500"
            >
              <div className="flex items-start justify-between gap-2">
                <p className="font-semibold text-slate-900">{b.productId?.name}</p>
                <span className="shrink-0 rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-700">
                  GST {((b.productId?.taxRateBps ?? 1200) / 100).toFixed(0)}%
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-500">
                Batch: {b.batchNumber} • Exp: {new Date(b.expiryDate).toLocaleDateString('en-IN')} • Avail:{' '}
                {b.qtyOnHand - b.qtyReserved}
              </p>
              <div className="mt-2 flex items-center justify-between">
                <span className="font-bold text-blue-700">{formatINR(b.wholesalePricePaise)}</span>
                <span className="text-[11px] text-slate-400">MRP {formatINR(b.mrpPaise)}</span>
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Right Column: Wholesale Invoice Builder */}
      <div className="flex flex-col space-y-4 rounded-2xl border bg-white p-5 shadow-xs">
        <h2 className="flex items-center gap-2 text-lg font-bold">
          <Building2 className="h-5 w-5 text-blue-600" /> Wholesale Invoice
        </h2>

        <div className="space-y-2 rounded-xl border bg-slate-50 p-3">
          <select
            value={buyerId}
            onChange={(e) => {
              const nextId = e.target.value;
              setBuyerId(nextId);
              const found = buyers.find((b: any) => b._id === nextId);
              if (found?.defaultDiscountBps > 0 && !cartDiscountValue) {
                setCartDiscountMode('PERCENT');
                setCartDiscountValue(String(found.defaultDiscountBps / 100));
              }
              resetKey();
            }}
            className="w-full rounded-lg border bg-white px-2.5 py-2 text-xs font-medium"
          >
            <option value="">-- Select Registered Business Buyer * --</option>
            {buyers.map((b: any) => (
              <option key={b._id} value={b._id}>
                {b.businessName} ({b.buyerType}) — Lic: {b.licenseVerificationStatus}
              </option>
            ))}
          </select>

          {selectedBuyer && (
            <div className="rounded-lg border border-blue-100 bg-white p-2 text-xs">
              <div className="flex items-center justify-between">
                <span>Drug Licence:</span>
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    selectedBuyer.licenseVerificationStatus === 'VERIFIED'
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-red-100 text-red-700'
                  }`}
                >
                  <ShieldCheck className="h-3 w-3" />
                  {selectedBuyer.licenseVerificationStatus}
                </span>
              </div>
              <p className="mt-1 text-slate-600">
                Credit Limit: {formatINR(selectedBuyer.creditLimitPaise)} • Due:{' '}
                <b>{formatINR(selectedBuyer.creditBalancePaise)}</b>
              </p>
              {selectedBuyer.defaultDiscountBps > 0 && (
                <p className="mt-0.5 text-[11px] font-semibold text-blue-700">
                  Buyer Default Trade Discount: {(selectedBuyer.defaultDiscountBps / 100).toFixed(1)}%
                </p>
              )}
            </div>
          )}

          <input
            value={signedOrderRef}
            onChange={(e) => {
              setSignedOrderRef(e.target.value);
              resetKey();
            }}
            placeholder="Signed Order / PO Reference"
            className="w-full rounded-lg border bg-white px-2.5 py-1.5 text-xs"
          />
          <input
            value={competentPersonName}
            onChange={(e) => {
              setCompetentPersonName(e.target.value);
              resetKey();
            }}
            placeholder="Competent Person Supervision Name"
            className="w-full rounded-lg border bg-white px-2.5 py-1.5 text-xs"
          />
        </div>

        {/* Cart Items + Per-Item Trade Discount */}
        <div className="flex-1 divide-y divide-slate-100">
          {cart.length === 0 ? (
            <p className="py-6 text-center text-xs text-slate-400">Select bulk items from the left to build invoice.</p>
          ) : (
            cart.map((c) => {
              const lineGross = c.pricePaise * c.quantity;
              const lineDisc = getLineDiscountPaise(c);
              return (
                <div key={c.batchId} className="space-y-1.5 py-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0 pr-1">
                      <p className="truncate font-semibold text-slate-900">{c.name}</p>
                      <p className="text-[11px] text-slate-500">
                        Batch: {c.batchNumber} • {formatINR(c.pricePaise)}/u
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        min="1"
                        max={c.maxAvailable}
                        value={c.quantity}
                        onChange={(e) => {
                          resetKey();
                          setCart((p) =>
                            p.map((x) =>
                              x.batchId === c.batchId
                                ? { ...x, quantity: Math.max(1, Math.min(x.maxAvailable, Number(e.target.value) || 1)) }
                                : x
                            )
                          );
                        }}
                        className="w-14 rounded border px-1.5 py-0.5 text-right font-bold"
                      />
                      <span className="w-16 text-right font-bold">{formatINR(lineGross - lineDisc)}</span>
                      <button
                        type="button"
                        onClick={() => {
                          resetKey();
                          setCart((p) => p.filter((x) => x.batchId !== c.batchId));
                        }}
                        className="text-rose-500"
                      >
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
                            c.discountMode === 'PERCENT' ? 'bg-blue-600 text-white' : 'text-slate-600'
                          }`}
                        >
                          %
                        </button>
                        <button
                          type="button"
                          onClick={() => updateLineDiscount(c.batchId, { discountMode: 'RUPEES' })}
                          className={`px-1.5 py-0.5 ${
                            c.discountMode === 'RUPEES' ? 'bg-blue-600 text-white' : 'text-slate-600'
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
                      {lineDisc > 0 && <span className="text-blue-700">(-{formatINR(lineDisc)})</span>}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Bill Discount + Tax + Payment */}
        <div className="space-y-2.5 border-t pt-3">
          <div className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50 p-2.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-700">Bill Trade Discount</span>
              <div className="flex items-center gap-1.5">
                <div className="flex overflow-hidden rounded border bg-white text-[11px] font-bold">
                  <button
                    type="button"
                    onClick={() => {
                      setCartDiscountMode('PERCENT');
                      resetKey();
                    }}
                    className={`px-2 py-0.5 ${
                      cartDiscountMode === 'PERCENT' ? 'bg-blue-600 text-white' : 'text-slate-600'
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
                      cartDiscountMode === 'RUPEES' ? 'bg-blue-600 text-white' : 'text-slate-600'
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
              {[0, 2, 5, 10, 15].map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => {
                    setCartDiscountMode('PERCENT');
                    setCartDiscountValue(pct === 0 ? '' : String(pct));
                    resetKey();
                  }}
                  className="rounded-md border bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:border-blue-500 hover:text-blue-700"
                >
                  {pct === 0 ? 'Clear' : `${pct}%`}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1 text-xs text-slate-600">
            <div className="flex justify-between">
              <span>Gross Subtotal</span>
              <span>{formatINR(grossBeforeDiscountPaise)}</span>
            </div>
            {totalDiscountPaise > 0 && (
              <div className="flex justify-between font-semibold text-blue-700">
                <span>Total Discount</span>
                <span>-{formatINR(totalDiscountPaise)}</span>
              </div>
            )}
            <div className="flex justify-between">
              <span>Taxable Value</span>
              <span>{formatINR(taxableSubtotalPaise)}</span>
            </div>
            <div className="flex justify-between">
              <span>Est. GST (Exclusive)</span>
              <span>+{formatINR(estimatedGstPaise)}</span>
            </div>
          </div>

          <div className="flex justify-between text-base font-bold text-slate-900">
            <span>Est. Grand Total</span>
            <span>{formatINR(estimatedGrandTotalPaise)}</span>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-slate-600">
              <span>Paid Now (₹)</span>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setPaidAmountRupees('0');
                    resetKey();
                  }}
                  className="rounded border px-1.5 py-0.5 font-semibold hover:border-blue-500 hover:text-blue-700"
                >
                  Full Credit (₹0)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPaidAmountRupees('');
                    resetKey();
                  }}
                  className="rounded border px-1.5 py-0.5 font-semibold hover:border-blue-500 hover:text-blue-700"
                >
                  Paid Full
                </button>
              </div>
            </div>
            <input
              type="number"
              min="0"
              step="0.01"
              value={paidAmountRupees}
              onChange={(e) => {
                setPaidAmountRupees(e.target.value);
                resetKey();
              }}
              placeholder="Leave blank for full payment, or enter 0 for credit"
              className="w-full rounded-lg border px-3 py-1.5 text-xs"
            />
            {creditDuePreviewPaise > 0 && (
              <p className="text-[11px] font-semibold text-amber-700">
                Balance added to Buyer Credit Ledger: {formatINR(creditDuePreviewPaise)}
              </p>
            )}
          </div>

          <select
            value={paymentMethod}
            onChange={(e) => {
              setPaymentMethod(e.target.value as any);
              resetKey();
            }}
            className="w-full rounded-lg border px-3 py-2 text-sm"
          >
            <option value="BANK_TRANSFER">Bank Transfer</option>
            <option value="CHEQUE">Cheque</option>
            <option value="UPI">UPI</option>
            <option value="CASH">Cash</option>
          </select>

          <button
            type="button"
            disabled={cart.length === 0 || !buyerId || checkout.isPending}
            onClick={() => checkout.mutate()}
            className="w-full rounded-xl bg-blue-600 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {checkout.isPending ? 'Generating...' : 'Generate Wholesale Invoice'}
          </button>
        </div>
      </div>

      {showPrint && lastSale && <InvoicePrintModal sale={lastSale} onClose={() => setShowPrint(false)} />}
    </div>
  );
}
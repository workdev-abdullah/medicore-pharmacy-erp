import axios from 'axios';
import { formatINR } from '@medicore/shared-utils';
import { Activity, AlertCircle, CheckCircle2, MapPin, Search, ShieldCheck, ShoppingCart, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';

const api = axios.create({ baseURL: '/api/v1/storefront' });

interface CatalogItem {
  id: string; name: string; genericName?: string; strengthFormulation?: string;
  manufacturer: string; category: string; mrpPaise: number; retailPricePaise: number;
  availableQty: number; inStock: boolean; prescriptionRequired: boolean; scheduleFlags: string[];
}

export function App() {
  const [branches, setBranches] = useState<any[]>([]);
  const [branchId, setBranchId] = useState('');
  const [search, setSearch] = useState('');
  const [items, setItems] = useState<CatalogItem[]>([]);
  const [cart, setCart] = useState<Array<{ item: CatalogItem; quantity: number }>>([]);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [placedOrder, setPlacedOrder] = useState<{ order: any; token: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Optional OTP Order History
  const [otpPhone, setOtpPhone] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [otpSentInfo, setOtpSentInfo] = useState<string | null>(null);
  const [myOrders, setMyOrders] = useState<any[]>([]);

  useEffect(() => {
    api.get('/branches').then((r) => {
      const list = r.data.data ?? [];
      setBranches(list);
      if (list[0]) setBranchId(list[0]._id);
    });
  }, []);

  useEffect(() => {
    if (!branchId) return;
    api.get(`/catalog?branchId=${branchId}&search=${encodeURIComponent(search)}`).then((r) => {
      setItems(r.data.data?.items ?? []);
    });
  }, [branchId, search]);

  function addToCart(item: CatalogItem) {
    if (!item.inStock) return;
    setCart((prev) => {
      const idx = prev.findIndex((c) => c.item.id === item.id);
      if (idx >= 0) return prev.map((c, i) => (i === idx ? { ...c, quantity: Math.min(item.availableQty, c.quantity + 1) } : c));
      return [...prev, { item, quantity: 1 }];
    });
  }

  async function placeOrder() {
    setError(null); setLoading(true);
    try {
      const res = await api.post('/orders', {
        branchId, customerName: customerName.trim(), customerPhone: customerPhone.trim(),
        fulfillmentType: 'BRANCH_PICKUP', notes: notes.trim() || undefined,
        items: cart.map((c) => ({ productId: c.item.id, quantity: c.quantity })),
      }, { headers: { 'Idempotency-Key': crypto.randomUUID() } });
      setPlacedOrder({ order: res.data.data.order, token: res.data.data.orderAccessToken });
      setCart([]);
    } catch (err: any) {
      setError(err?.response?.data?.error?.message || 'Could not place order');
    } finally { setLoading(false); }
  }

  async function requestOtp() {
    setError(null);
    try {
      const res = await api.post('/auth/otp/request', { phone: otpPhone });
      setOtpSentInfo(res.data.data.devPreviewCode ? `Dev OTP: ${res.data.data.devPreviewCode}` : 'OTP sent to your mobile.');
    } catch (err: any) { setError(err?.response?.data?.error?.message || 'OTP request failed'); }
  }

  async function verifyOtpAndLoadOrders() {
    setError(null);
    try {
      const res = await api.post('/auth/otp/verify', { phone: otpPhone, code: otpCode });
      const tok = res.data.data.customerToken;
      const ordRes = await api.get('/orders', { headers: { Authorization: `Bearer ${tok}` } });
      setMyOrders(ordRes.data.data ?? []);
    } catch (err: any) { setError(err?.response?.data?.error?.message || 'OTP verification failed'); }
  }

  const hasRegulated = cart.some((c) => c.item.prescriptionRequired);
  const cartTotal = cart.reduce((s, c) => s + c.item.retailPricePaise * c.quantity, 0);

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="sticky top-0 z-20 border-b bg-white px-4 py-3 shadow-xs">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2"><Activity className="h-6 w-6 text-emerald-600" /><span className="text-lg font-bold">MEDICORE Storefront</span></div>
          <div className="flex items-center gap-2 text-xs">
            <MapPin className="h-4 w-4 text-emerald-600" />
            <select value={branchId} onChange={(e) => setBranchId(e.target.value)} className="rounded-lg border px-2.5 py-1.5 font-medium">
              {branches.map((b) => <option key={b._id} value={b._id}>{b.name} ({b.code})</option>)}
            </select>
          </div>
        </div>
      </header>

      <main className="mx-auto grid max-w-5xl gap-6 p-4 md:grid-cols-3">
        <div className="space-y-4 md:col-span-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search medicines by brand or generic name..." className="w-full rounded-xl border bg-white py-2 pl-9 pr-4 text-sm" />
          </div>

          {error && <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700"><AlertCircle className="h-4 w-4 shrink-0" /><span>{error}</span></div>}

          {placedOrder && (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
              <p className="flex items-center gap-1.5 font-bold"><CheckCircle2 className="h-4 w-4" /> Order Placed: {placedOrder.order.orderNumber}</p>
              <p className="mt-1 text-xs">Status: <b>{placedOrder.order.status}</b> — {placedOrder.order.message}</p>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            {items.map((item) => (
              <div key={item.id} className="flex flex-col justify-between rounded-xl border bg-white p-4">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-semibold text-slate-900">{item.name}</p>
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${item.prescriptionRequired ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800'}`}>
                      {item.prescriptionRequired ? 'Rx Required at Pickup' : 'OTC'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500">{item.genericName} • {item.manufacturer}</p>
                </div>
                <div className="mt-3 flex items-center justify-between">
                  <div>
                    <span className="font-bold text-emerald-700">{formatINR(item.retailPricePaise)}</span>
                    <span className="ml-2 text-[11px] text-slate-400">{item.inStock ? `${item.availableQty} in stock` : 'Out of stock'}</span>
                  </div>
                  <button disabled={!item.inStock} onClick={() => addToCart(item)} className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40">Add</button>
                </div>
              </div>
            ))}
          </div>

          {/* Optional OTP Verification for Order History */}
          <div className="rounded-2xl border bg-white p-4">
            <h2 className="mb-2 text-sm font-bold">Track Your Orders (Optional OTP Login)</h2>
            <div className="flex flex-wrap gap-2">
              <input value={otpPhone} onChange={(e) => setOtpPhone(e.target.value)} placeholder="Mobile Number" className="rounded-lg border px-3 py-1.5 text-xs" />
              <button onClick={requestOtp} className="rounded-lg border px-3 py-1.5 text-xs font-semibold">Send OTP</button>
              <input value={otpCode} onChange={(e) => setOtpCode(e.target.value)} placeholder="6-digit OTP" className="w-28 rounded-lg border px-3 py-1.5 text-xs" />
              <button onClick={verifyOtpAndLoadOrders} className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white">Verify</button>
            </div>
            {otpSentInfo && <p className="mt-2 text-xs text-emerald-700">{otpSentInfo}</p>}
            {myOrders.length > 0 && (
              <div className="mt-3 divide-y text-xs">
                {myOrders.map((o) => <div key={o._id} className="flex justify-between py-1.5"><span><b>{o.orderNumber}</b> • {o.status}</span><span>{formatINR(o.estimatedTotalPaise)}</span></div>)}
              </div>
            )}
          </div>
        </div>

        {/* Cart & Checkout (Name + Mobile ONLY; NO forced prescription upload) */}
        <div className="flex flex-col space-y-4 rounded-2xl border bg-white p-5">
          <h2 className="flex items-center gap-2 text-base font-bold"><ShoppingCart className="h-4 w-4 text-emerald-600" /> Your Basket</h2>
          {hasRegulated && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
              <span>Your basket contains Schedule H/H1 medicine(s). No photo upload is needed — reserve now and show the original physical prescription to our Registered Pharmacist at branch pickup.</span>
            </div>
          )}
          <div className="flex-1 divide-y text-xs">
            {cart.length === 0 ? <p className="py-6 text-center text-slate-400">Basket is empty.</p> : cart.map((c) => (
              <div key={c.item.id} className="flex items-center justify-between py-2">
                <span>{c.item.name} × {c.quantity}</span>
                <div className="flex items-center gap-2">
                  <b>{formatINR(c.item.retailPricePaise * c.quantity)}</b>
                  <button onClick={() => setCart((p) => p.filter((x) => x.item.id !== c.item.id))} className="text-rose-500"><Trash2 className="h-3.5 w-3.5" /></button>
                </div>
              </div>
            ))}
          </div>
          <div className="space-y-2 border-t pt-3">
            <div className="flex justify-between text-sm font-bold"><span>Estimated Total</span><span>{formatINR(cartTotal)}</span></div>
            <input value={customerName} onChange={(e) => setCustomerName(e.target.value)} placeholder="Your Name *" className="w-full rounded-lg border px-3 py-1.5 text-sm" />
            <input value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} placeholder="Mobile Number *" className="w-full rounded-lg border px-3 py-1.5 text-sm" />
            <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Pickup note (optional)" className="w-full rounded-lg border px-3 py-1.5 text-xs" />
            <button disabled={cart.length === 0 || !customerName.trim() || !customerPhone.trim() || loading} onClick={placeOrder} className="w-full rounded-xl bg-emerald-600 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
              {loading ? 'Reserving Stock...' : 'Reserve for Branch Pickup'}
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}

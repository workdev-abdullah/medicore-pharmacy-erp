import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatINR, rupeesToPaise } from '@medicore/shared-utils';
import { AlertTriangle, CheckCircle2, Package, Plus, Search, ShieldCheck } from 'lucide-react';
import { type FormEvent, useMemo, useState } from 'react';
import { useSelector } from 'react-redux';
import { apiClient } from '../../services/api';
import type { RootState } from '../../store';

type SchedulePreset = 'OTC' | 'H' | 'H1' | 'X';

function buildRegulatoryFields(preset: SchedulePreset) {
  switch (preset) {
    case 'OTC':
      return {
        classification: 'NON_PRESCRIPTION',
        scheduleFlags: ['OTC'],
        prescriptionRequired: false,
        retailSaleRestricted: false,
        pharmacistSupervisionRequired: false,
        separateH1RegisterRequired: false,
        scheduleXDuplicateRetentionRequired: false,
        regulatoryVerified: true,
      };
    case 'H':
      return {
        classification: 'SCHEDULE_H',
        scheduleFlags: ['H'],
        prescriptionRequired: true,
        retailSaleRestricted: true,
        pharmacistSupervisionRequired: true,
        separateH1RegisterRequired: false,
        scheduleXDuplicateRetentionRequired: false,
        regulatoryVerified: true,
      };
    case 'H1':
      return {
        classification: 'SCHEDULE_H1',
        scheduleFlags: ['H1'],
        prescriptionRequired: true,
        retailSaleRestricted: true,
        pharmacistSupervisionRequired: true,
        separateH1RegisterRequired: true,
        scheduleXDuplicateRetentionRequired: false,
        regulatoryVerified: true,
      };
    case 'X':
      return {
        classification: 'SCHEDULE_X',
        scheduleFlags: ['X'],
        prescriptionRequired: true,
        retailSaleRestricted: true,
        pharmacistSupervisionRequired: true,
        separateH1RegisterRequired: false,
        scheduleXDuplicateRetentionRequired: true,
        regulatoryVerified: true,
      };
  }
}

function detectPreset(p: any): SchedulePreset {
  if (p.classification === 'SCHEDULE_X' || p.scheduleFlags?.includes('X')) return 'X';
  if (p.classification === 'SCHEDULE_H1' || p.separateH1RegisterRequired || p.scheduleFlags?.includes('H1')) return 'H1';
  if (p.classification === 'SCHEDULE_H' || p.prescriptionRequired || p.scheduleFlags?.includes('H')) return 'H';
  return 'OTC';
}

export function InventoryPage() {
  const qc = useQueryClient();
  const branchId = useSelector((s: RootState) => s.auth.activeBranchId);

  const [tab, setTab] = useState<'catalog' | 'batches'>('catalog');
  const [search, setSearch] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Add Medicine Form
  const [name, setName] = useState('');
  const [genericName, setGenericName] = useState('');
  const [sku, setSku] = useState('');
  const [manufacturer, setManufacturer] = useState('');
  const [category, setCategory] = useState('Medicine');
  const [schedulePreset, setSchedulePreset] = useState<SchedulePreset>('OTC');
  const [gstRateBps, setGstRateBps] = useState('1200');
  const [mrp, setMrp] = useState('');
  const [retailPrice, setRetailPrice] = useState('');
  const [wholesalePrice, setWholesalePrice] = useState('');

  // Opening Stock (so medicine shows immediately in Retail & Wholesale POS)
  const [batchNumber, setBatchNumber] = useState('');
  const [expiryDate, setExpiryDate] = useState('2028-12-31');
  const [openingQty, setOpeningQty] = useState('50');
  const [purchaseCost, setPurchaseCost] = useState('');

  // Quick Add Stock Bar for existing medicines
  const [stockTarget, setStockTarget] = useState<any | null>(null);
  const [quickBatch, setQuickBatch] = useState('');
  const [quickExpiry, setQuickExpiry] = useState('2028-12-31');
  const [quickQty, setQuickQty] = useState('20');
  const [quickCost, setQuickCost] = useState('');

  const { data: products = [] } = useQuery({
    queryKey: ['products'],
    queryFn: async () => (await apiClient.get('/catalog/products')).data.data,
  });

  const { data: batches = [] } = useQuery({
    queryKey: ['batches', branchId],
    queryFn: async () => (await apiClient.get('/inventory/batches')).data.data,
    enabled: Boolean(branchId),
  });

  const stockByProduct = useMemo(() => {
    const map = new Map<string, number>();
    for (const b of batches) {
      const pid = String(b.productId?._id ?? b.productId);
      map.set(pid, (map.get(pid) ?? 0) + Math.max(0, (b.qtyOnHand ?? 0) - (b.qtyReserved ?? 0)));
    }
    return map;
  }, [batches]);

  const addMedicine = useMutation({
    mutationFn: async () => {
      const mrpNum = Number(mrp);
      if (!Number.isFinite(mrpNum) || mrpNum <= 0) throw new Error('Valid MRP (₹) is required');

      const mrpPaise = rupeesToPaise(mrpNum);
      const retailNum = Number(retailPrice);
      const wholesaleNum = Number(wholesalePrice);
      const retailPaise =
        retailPrice.trim() && Number.isFinite(retailNum) && retailNum > 0 ? rupeesToPaise(retailNum) : mrpPaise;
      const wholesalePaise =
        wholesalePrice.trim() && Number.isFinite(wholesaleNum) && wholesaleNum > 0
          ? rupeesToPaise(wholesaleNum)
          : Math.round(mrpPaise * 0.8);

      const alphaPrefix = name.trim().replace(/[^A-Za-z0-9]/g, '').slice(0, 8).toUpperCase() || 'MED';
      const cleanSku = sku.trim().toUpperCase() || `${alphaPrefix}${Math.floor(100 + Math.random() * 900)}`;
      const regFields = buildRegulatoryFields(schedulePreset);

      const prodRes = await apiClient.post('/catalog/products', {
        name: name.trim(),
        ...(genericName.trim() ? { genericName: genericName.trim() } : {}),
        sku: cleanSku,
        manufacturerId: (manufacturer.trim() || 'DEFAULT_MFR').toUpperCase().replace(/\s+/g, '_').slice(0, 100),
        ...(manufacturer.trim() ? { manufacturer: manufacturer.trim() } : {}),
        category: category.trim() || 'Medicine',
        taxRateBps: Number(gstRateBps),
        mrpPaise,
        defaultRetailPricePaise: retailPaise,
        defaultWholesalePricePaise: wholesalePaise,
        ...regFields,
      });

      const createdProduct = prodRes.data.data;
      const qtyNum = Math.floor(Number(openingQty) || 0);

      if (qtyNum > 0 && branchId) {
        const costNum = Number(purchaseCost);
        const costPaise =
          purchaseCost.trim() && Number.isFinite(costNum) && costNum >= 0
            ? rupeesToPaise(costNum)
            : Math.round(wholesalePaise * 0.9);
        const batchNo = batchNumber.trim().toUpperCase() || `B-${cleanSku}-01`;
        await apiClient.post(
          '/inventory/adjust',
          {
            productId: createdProduct._id,
            batchNumber: batchNo,
            expiryDate: expiryDate || '2028-12-31',
            qtyDelta: qtyNum,
            unitCostPaise: costPaise,
            mrpPaise,
            reason: 'Opening stock added with new medicine',
          },
          { headers: { 'Idempotency-Key': `init-stock-${createdProduct._id}-${Date.now()}` } }
        );
      }

      return { createdProduct, qtyNum };
    },
    onSuccess: ({ createdProduct, qtyNum }) => {
      setErrorMsg(null);
      setSuccessMsg(
        `"${createdProduct.name}" (${schedulePreset}) added${qtyNum > 0 ? ` with ${qtyNum} opening stock — ready in POS!` : ' to catalogue.'}`
      );
      setName('');
      setGenericName('');
      setSku('');
      setManufacturer('');
      setMrp('');
      setRetailPrice('');
      setWholesalePrice('');
      setBatchNumber('');
      setOpeningQty('50');
      setPurchaseCost('');
      qc.invalidateQueries({ queryKey: ['products'] });
      qc.invalidateQueries({ queryKey: ['batches'] });
    },
    onError: (err: any) => {
      setSuccessMsg(null);
      setErrorMsg(err?.response?.data?.error?.message || err?.message || 'Failed to add medicine');
    },
  });

  const updateSchedule = useMutation({
    mutationFn: async ({ productId, preset }: { productId: string; preset: SchedulePreset }) => {
      const regFields = buildRegulatoryFields(preset);
      return (await apiClient.patch(`/catalog/products/${productId}`, regFields)).data.data;
    },
    onSuccess: (updated) => {
      setErrorMsg(null);
      setSuccessMsg(`Updated prescription rule for "${updated.name}" → ${updated.classification}`);
      qc.invalidateQueries({ queryKey: ['products'] });
      qc.invalidateQueries({ queryKey: ['batches'] });
    },
    onError: (err: any) => {
      setSuccessMsg(null);
      setErrorMsg(err?.response?.data?.error?.message || 'Failed to update schedule');
    },
  });

  const addQuickStock = useMutation({
    mutationFn: async () => {
      if (!stockTarget) return;
      const qtyNum = Math.floor(Number(quickQty) || 0);
      if (qtyNum <= 0) throw new Error('Quantity must be > 0');
      const costNum = Number(quickCost);
      const costPaise =
        quickCost.trim() && Number.isFinite(costNum) && costNum >= 0
          ? rupeesToPaise(costNum)
          : Math.round((stockTarget.defaultWholesalePricePaise ?? stockTarget.mrpPaise) * 0.9);
      return apiClient.post(
        '/inventory/adjust',
        {
          productId: stockTarget._id,
          batchNumber: quickBatch.trim().toUpperCase() || `B-${stockTarget.sku}-${Date.now().toString().slice(-3)}`,
          expiryDate: quickExpiry || '2028-12-31',
          qtyDelta: qtyNum,
          unitCostPaise: costPaise,
          mrpPaise: stockTarget.mrpPaise,
          reason: 'Manual stock addition',
        },
        { headers: { 'Idempotency-Key': `quick-stock-${stockTarget._id}-${Date.now()}` } }
      );
    },
    onSuccess: () => {
      setErrorMsg(null);
      setSuccessMsg(`Stock added for "${stockTarget?.name}" — ready in POS!`);
      setStockTarget(null);
      setQuickBatch('');
      setQuickQty('20');
      setQuickCost('');
      qc.invalidateQueries({ queryKey: ['batches'] });
    },
    onError: (err: any) => {
      setSuccessMsg(null);
      setErrorMsg(err?.response?.data?.error?.message || err?.message || 'Failed to add stock');
    },
  });

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p: any) =>
        String(p.name || '').toLowerCase().includes(q) ||
        String(p.genericName || '').toLowerCase().includes(q) ||
        String(p.sku || '').toLowerCase().includes(q)
    );
  }, [products, search]);

  const filteredBatches = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return batches;
    return batches.filter(
      (b: any) =>
        String(b.productId?.name || '').toLowerCase().includes(q) ||
        String(b.batchNumber || '').toLowerCase().includes(q)
    );
  }, [batches, search]);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    addMedicine.mutate();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900">
            <Package className="h-6 w-6 text-emerald-600" /> Inventory & Medicine Catalogue
          </h1>
          <p className="text-xs text-slate-500">
            Add medicines, choose Prescription rules (OTC / Schedule H / Schedule H1), and manage batch stock.
          </p>
        </div>
        <div className="flex rounded-xl border bg-white p-1 text-xs font-semibold">
          <button
            onClick={() => setTab('catalog')}
            className={`rounded-lg px-3 py-1.5 ${tab === 'catalog' ? 'bg-emerald-600 text-white' : 'text-slate-600'}`}
          >
            Medicine Catalogue ({products.length})
          </button>
          <button
            onClick={() => setTab('batches')}
            className={`rounded-lg px-3 py-1.5 ${tab === 'batches' ? 'bg-emerald-600 text-white' : 'text-slate-600'}`}
          >
            Batch Stock FEFO ({batches.length})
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

      {/* Add New Medicine Form */}
      <form onSubmit={onSubmit} className="space-y-4 rounded-2xl border bg-white p-5 shadow-xs">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
          <Plus className="h-4 w-4 text-emerald-600" /> Add New Medicine
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="block text-[11px] font-semibold text-slate-600">Medicine Name *</label>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Azithral 500mg (5 Tabs)"
              className="mt-1 w-full rounded-lg border px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600">Generic / Composition</label>
            <input
              value={genericName}
              onChange={(e) => setGenericName(e.target.value)}
              placeholder="e.g. Azithromycin"
              className="mt-1 w-full rounded-lg border px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600">SKU Code (auto if blank)</label>
            <input
              value={sku}
              onChange={(e) => setSku(e.target.value)}
              placeholder="e.g. AZI500"
              className="mt-1 w-full rounded-lg border px-3 py-1.5 text-sm uppercase"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600">Manufacturer</label>
            <input
              value={manufacturer}
              onChange={(e) => setManufacturer(e.target.value)}
              placeholder="e.g. Alembic / Cipla"
              className="mt-1 w-full rounded-lg border px-3 py-1.5 text-sm"
            />
          </div>
        </div>

        {/* Prescription & Schedule Control */}
        <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3">
          <label className="mb-2 flex items-center gap-1.5 text-xs font-bold text-amber-950">
            <ShieldCheck className="h-4 w-4 text-amber-700" /> Prescription & Schedule Rule *
          </label>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { id: 'OTC' as const, title: 'Non-Prescription (OTC)', desc: 'No prescription needed — direct billing' },
              { id: 'H' as const, title: 'Schedule H (Rx Required)', desc: 'Physical Rx + Pharmacist check' },
              { id: 'H1' as const, title: 'Schedule H1 (Rx + H1 Reg)', desc: 'Physical Rx + 3-year H1 register' },
              { id: 'X' as const, title: 'Schedule X (Restricted)', desc: 'Blocked by default in Release 1' },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSchedulePreset(opt.id)}
                className={`rounded-xl border p-2.5 text-left transition ${
                  schedulePreset === opt.id
                    ? 'border-emerald-600 bg-emerald-50 ring-1 ring-emerald-600'
                    : 'border-slate-200 bg-white hover:border-slate-400'
                }`}
              >
                <p className="text-xs font-bold text-slate-900">{opt.title}</p>
                <p className="mt-0.5 text-[11px] text-slate-500">{opt.desc}</p>
              </button>
            ))}
          </div>
        </div>

        {/* Pricing + GST + Category */}
        <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
          <div>
            <label className="block text-[11px] font-semibold text-slate-600">MRP (₹) *</label>
            <input
              required
              type="number"
              min="0.01"
              step="0.01"
              value={mrp}
              onChange={(e) => setMrp(e.target.value)}
              placeholder="e.g. 120"
              className="mt-1 w-full rounded-lg border px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600">Retail Rate (₹)</label>
            <input
              type="number"
              min="0.01"
              step="0.01"
              value={retailPrice}
              onChange={(e) => setRetailPrice(e.target.value)}
              placeholder="Same as MRP if blank"
              className="mt-1 w-full rounded-lg border px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600">Wholesale Rate (₹)</label>
            <input
              type="number"
              min="0.01"
              step="0.01"
              value={wholesalePrice}
              onChange={(e) => setWholesalePrice(e.target.value)}
              placeholder="80% of MRP if blank"
              className="mt-1 w-full rounded-lg border px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600">GST Slab</label>
            <select
              value={gstRateBps}
              onChange={(e) => setGstRateBps(e.target.value)}
              className="mt-1 w-full rounded-lg border bg-white px-3 py-1.5 text-sm"
            >
              <option value="0">0% (Exempt / Nil)</option>
              <option value="500">5% GST</option>
              <option value="1200">12% GST (Standard)</option>
              <option value="1800">18% GST</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600">Category</label>
            <input
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder="e.g. Antibiotic"
              className="mt-1 w-full rounded-lg border px-3 py-1.5 text-sm"
            />
          </div>
        </div>

        {/* Opening Batch Stock */}
        <div className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="block text-[11px] font-semibold text-slate-600">Opening Batch No.</label>
            <input
              value={batchNumber}
              onChange={(e) => setBatchNumber(e.target.value)}
              placeholder="Auto if blank"
              className="mt-1 w-full rounded-lg border bg-white px-3 py-1.5 text-sm uppercase"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600">Expiry Date</label>
            <input
              type="date"
              value={expiryDate}
              onChange={(e) => setExpiryDate(e.target.value)}
              className="mt-1 w-full rounded-lg border bg-white px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600">Opening Stock Qty (0 to skip)</label>
            <input
              type="number"
              min="0"
              value={openingQty}
              onChange={(e) => setOpeningQty(e.target.value)}
              className="mt-1 w-full rounded-lg border bg-white px-3 py-1.5 text-sm"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-600">Purchase Cost / Unit (₹)</label>
            <input
              type="number"
              min="0"
              step="0.01"
              value={purchaseCost}
              onChange={(e) => setPurchaseCost(e.target.value)}
              placeholder="Auto if blank"
              className="mt-1 w-full rounded-lg border bg-white px-3 py-1.5 text-sm"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={addMedicine.isPending}
          className="rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
        >
          {addMedicine.isPending ? 'Saving Medicine...' : 'Save Medicine & Opening Stock'}
        </button>
      </form>

      {/* Quick Add Stock Bar for an Existing Product */}
      {stockTarget && (
        <div className="flex flex-wrap items-end gap-3 rounded-xl border border-blue-200 bg-blue-50 p-4">
          <div className="min-w-[180px] flex-1">
            <p className="text-xs font-bold text-blue-900">Add Stock Batch: {stockTarget.name}</p>
            <p className="text-[11px] text-blue-700">
              SKU: {stockTarget.sku} • MRP: {formatINR(stockTarget.mrpPaise)}
            </p>
          </div>
          <div>
            <label className="block text-[10px] font-semibold text-blue-900">Batch No.</label>
            <input
              value={quickBatch}
              onChange={(e) => setQuickBatch(e.target.value)}
              placeholder="Auto"
              className="w-32 rounded border bg-white px-2 py-1 text-xs uppercase"
            />
          </div>
          <div>
            <label className="block text-[10px] font-semibold text-blue-900">Expiry</label>
            <input
              type="date"
              value={quickExpiry}
              onChange={(e) => setQuickExpiry(e.target.value)}
              className="rounded border bg-white px-2 py-1 text-xs"
            />
          </div>
          <div>
            <label className="block text-[10px] font-semibold text-blue-900">Qty *</label>
            <input
              type="number"
              min="1"
              value={quickQty}
              onChange={(e) => setQuickQty(e.target.value)}
              className="w-20 rounded border bg-white px-2 py-1 text-xs"
            />
          </div>
          <div>
            <label className="block text-[10px] font-semibold text-blue-900">Cost (₹)</label>
            <input
              type="number"
              min="0"
              step="0.01"
              value={quickCost}
              onChange={(e) => setQuickCost(e.target.value)}
              placeholder="Auto"
              className="w-24 rounded border bg-white px-2 py-1 text-xs"
            />
          </div>
          <button
            onClick={() => addQuickStock.mutate()}
            disabled={addQuickStock.isPending}
            className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white"
          >
            {addQuickStock.isPending ? 'Adding...' : 'Add Batch'}
          </button>
          <button onClick={() => setStockTarget(null)} className="rounded-lg border bg-white px-3 py-1.5 text-xs">
            Cancel
          </button>
        </div>
      )}

      {/* Search */}
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search medicine name, generic, SKU or batch..."
          className="w-full rounded-xl border bg-white py-2 pl-9 pr-4 text-sm"
        />
      </div>

      {/* Catalogue Table (with inline OTC/H/H1/X switcher + Add Stock) */}
      {tab === 'catalog' ? (
        <div className="overflow-x-auto rounded-xl border bg-white">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="p-3">Medicine / Generic</th>
                <th className="p-3">SKU</th>
                <th className="p-3">Prescription / Schedule</th>
                <th className="p-3">Avail Stock</th>
                <th className="p-3">MRP / Retail / WS</th>
                <th className="p-3">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {filteredProducts.map((p: any) => {
                const currentPreset = detectPreset(p);
                const avail = stockByProduct.get(String(p._id)) ?? 0;
                return (
                  <tr key={p._id}>
                    <td className="p-3">
                      <p className="font-semibold text-slate-900">{p.name}</p>
                      <p className="text-xs text-slate-500">
                        {p.genericName || p.category} {p.manufacturer ? `• ${p.manufacturer}` : ''}
                      </p>
                    </td>
                    <td className="p-3 font-mono text-xs">{p.sku}</td>
                    <td className="p-3">
                      <select
                        value={currentPreset}
                        onChange={(e) =>
                          updateSchedule.mutate({
                            productId: p._id,
                            preset: e.target.value as SchedulePreset,
                          })
                        }
                        className={`rounded-lg border px-2 py-1 text-xs font-semibold ${
                          currentPreset === 'OTC'
                            ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                            : currentPreset === 'X'
                              ? 'border-red-300 bg-red-50 text-red-800'
                              : 'border-amber-300 bg-amber-50 text-amber-900'
                        }`}
                      >
                        <option value="OTC">OTC (No Rx)</option>
                        <option value="H">Schedule H (Rx Required)</option>
                        <option value="H1">Schedule H1 (Rx + H1 Reg)</option>
                        <option value="X">Schedule X (Blocked)</option>
                      </select>
                    </td>
                    <td className="p-3 font-bold text-emerald-700">{avail}</td>
                    <td className="p-3 text-xs">
                      MRP {formatINR(p.mrpPaise)}
                      <div className="text-slate-500">
                        Ret {formatINR(p.defaultRetailPricePaise)} • WS {formatINR(p.defaultWholesalePricePaise)}
                      </div>
                    </td>
                    <td className="p-3">
                      <button
                        onClick={() => setStockTarget(p)}
                        className="rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-100"
                      >
                        + Add Stock
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-white">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="p-3">Product</th>
                <th className="p-3">Schedule</th>
                <th className="p-3">Batch</th>
                <th className="p-3">Expiry</th>
                <th className="p-3">Available</th>
                <th className="p-3">Reserved</th>
                <th className="p-3">MRP</th>
                <th className="p-3">WAC</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {filteredBatches.map((b: any) => (
                <tr key={b._id}>
                  <td className="p-3 font-medium">{b.productId?.name}</td>
                  <td className="p-3 text-xs font-bold">{(b.productId?.scheduleFlags ?? ['OTC']).join('/')}</td>
                  <td className="p-3 font-mono text-xs">{b.batchNumber}</td>
                  <td className="p-3">{new Date(b.expiryDate).toLocaleDateString('en-IN')}</td>
                  <td className="p-3 font-semibold text-emerald-700">{b.qtyOnHand - b.qtyReserved}</td>
                  <td className="p-3 text-slate-500">{b.qtyReserved}</td>
                  <td className="p-3">{formatINR(b.mrpPaise)}</td>
                  <td className="p-3">{formatINR(b.wacPaise)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
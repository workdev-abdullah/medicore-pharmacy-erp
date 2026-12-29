import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatINR, rupeesToPaise } from '@medicore/shared-utils';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  Download,
  MessageCircle,
  PackagePlus,
  Plus,
  RotateCcw,
  Search,
  ShoppingCart,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import { type FormEvent, useMemo, useState } from 'react';
import { useSelector } from 'react-redux';
import { apiClient } from '../../services/api';
import type { RootState } from '../../store';

interface GrnRow {
  rowId: string;
  productId: string;
  batchNumber: string;
  expiryDate: string;
  quantity: string;
  unitCostRupees: string;
  mrpRupees: string;
  retailPriceRupees: string;
  wholesalePriceRupees: string;
}

function makeEmptyRow(): GrnRow {
  return {
    rowId: crypto.randomUUID(),
    productId: '',
    batchNumber: '',
    expiryDate: '2028-12-31',
    quantity: '10',
    unitCostRupees: '',
    mrpRupees: '',
    retailPriceRupees: '',
    wholesalePriceRupees: '',
  };
}

function normalizeWhatsAppPhone(phone: string): string {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 11 && digits.startsWith('0')) return `91${digits.slice(1)}`;
  return digits;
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

export function PurchasesPage() {
  const qc = useQueryClient();
  const branchId = useSelector((s: RootState) => s.auth.activeBranchId);

  const [tab, setTab] = useState<'grn' | 'reorder' | 'history' | 'suppliers'>('grn');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // GRN (Purchase Bill) Form state
  const [supplierId, setSupplierId] = useState('');
  const [supplierInvoiceNo, setSupplierInvoiceNo] = useState('');
  const [invoiceDate, setInvoiceDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [paidAmountRupees, setPaidAmountRupees] = useState('0');
  const [paymentMethod, setPaymentMethod] = useState<'BANK_TRANSFER' | 'CHEQUE' | 'UPI' | 'CASH'>('BANK_TRANSFER');
  const [rows, setRows] = useState<GrnRow[]>([makeEmptyRow()]);
  const [grnKey, setGrnKey] = useState<string>(() => crypto.randomUUID());
  const resetGrnKey = () => setGrnKey(crypto.randomUUID());

  // Smart Auto-Reorder state
  const [reorderSupplierId, setReorderSupplierId] = useState('');
  const [reorderFilter, setReorderFilter] = useState<'ALL' | 'OUT_OF_STOCK' | 'LOW_STOCK' | 'FAST_MOVING'>('ALL');
  const [reorderSearch, setReorderSearch] = useState('');
  const [selectedReorderIds, setSelectedReorderIds] = useState<Record<string, boolean>>({});
  const [orderQtyMap, setOrderQtyMap] = useState<Record<string, number>>({});
  const [poCopied, setPoCopied] = useState(false);

  // Add Supplier state
  const [supName, setSupName] = useState('');
  const [supPhone, setSupPhone] = useState('');
  const [supGstin, setSupGstin] = useState('');
  const [supDlNo, setSupDlNo] = useState('');
  const [supStateCode, setSupStateCode] = useState('19');
  const [supAddress, setSupAddress] = useState('');
  const [supCreditDays, setSupCreditDays] = useState('30');

  // Purchase Return (Debit Note) Modal state
  const [returnTarget, setReturnTarget] = useState<any | null>(null);
  const [returnQtyMap, setReturnQtyMap] = useState<Record<string, number>>({});
  const [returnReason, setReturnReason] = useState('Damaged or near-expiry stock returned to distributor');
  const [returnKey, setReturnKey] = useState<string>(() => crypto.randomUUID());

  const { data: suppliers = [] } = useQuery({
    queryKey: ['suppliers'],
    queryFn: async () => (await apiClient.get('/purchases/suppliers')).data.data,
  });

  const { data: purchases = [] } = useQuery({
    queryKey: ['purchases', branchId],
    queryFn: async () => (await apiClient.get('/purchases')).data.data,
    enabled: Boolean(branchId),
  });

  const { data: reorderSuggestions = [], isLoading: loadingReorder } = useQuery({
    queryKey: ['reorder-suggestions', branchId],
    queryFn: async () => (await apiClient.get('/purchases/reorder-suggestions')).data.data,
    enabled: Boolean(branchId),
  });

  const { data: products = [] } = useQuery({
    queryKey: ['products'],
    queryFn: async () => (await apiClient.get('/catalog/products')).data.data,
  });

  const filteredReorder = useMemo(() => {
    const q = reorderSearch.trim().toLowerCase();
    return (reorderSuggestions as any[]).filter((item) => {
      if (reorderFilter !== 'ALL' && item.priority !== reorderFilter) return false;
      if (!q) return true;
      return (
        String(item.name || '').toLowerCase().includes(q) ||
        String(item.sku || '').toLowerCase().includes(q) ||
        String(item.lastSupplierName || '').toLowerCase().includes(q)
      );
    });
  }, [reorderSuggestions, reorderFilter, reorderSearch]);

  const selectedReorderItems = useMemo(() => {
    return (reorderSuggestions as any[])
      .filter((item) => Boolean(selectedReorderIds[item.productId]))
      .map((item) => ({
        ...item,
        orderQty: Math.max(1, orderQtyMap[item.productId] ?? item.suggestedQty ?? 10),
      }));
  }, [reorderSuggestions, selectedReorderIds, orderQtyMap]);

  const selectedEstimatedTotalPaise = selectedReorderItems.reduce(
    (sum, item) => sum + item.orderQty * (item.estimatedUnitCostPaise ?? 0),
    0,
  );

  const selectedReorderSupplier = useMemo(
    () => (suppliers as any[]).find((s) => s._id === reorderSupplierId) ?? null,
    [suppliers, reorderSupplierId],
  );

  function toggleReorderSelect(productId: string, defaultQty: number) {
    setSelectedReorderIds((prev) => ({ ...prev, [productId]: !prev[productId] }));
    setOrderQtyMap((prev) => (prev[productId] ? prev : { ...prev, [productId]: defaultQty }));
  }

  function selectAllFilteredReorder(select: boolean) {
    setSelectedReorderIds((prev) => {
      const next = { ...prev };
      for (const item of filteredReorder) next[item.productId] = select;
      return next;
    });
    if (select) {
      setOrderQtyMap((prev) => {
        const next = { ...prev };
        for (const item of filteredReorder) {
          if (!next[item.productId]) next[item.productId] = item.suggestedQty ?? 10;
        }
        return next;
      });
    }
  }

  function buildSupplierOrderText(): string {
    const today = new Date().toLocaleDateString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric' });
    const lines: string[] = [];
    lines.push('*PURCHASE ORDER REQUEST*');
    if (selectedReorderSupplier?.name) {
      lines.push(`To: ${selectedReorderSupplier.name}`);
    }
    lines.push(`Date: ${today}`);
    lines.push('------------------------');
    selectedReorderItems.forEach((item, idx) => {
      const pack = item.packSize ? ` (${item.packSize})` : '';
      lines.push(`${idx + 1}. ${item.name}${pack} — *Qty: ${item.orderQty}*`);
    });
    lines.push('------------------------');
    lines.push(`Total Items: ${selectedReorderItems.length}`);
    if (selectedEstimatedTotalPaise > 0) {
      lines.push(`Est. Value: ~${formatINR(selectedEstimatedTotalPaise)}`);
    }
    lines.push('Please confirm availability & dispatch time. Thank you!');
    return lines.join('\n');
  }

  function handleSendWhatsAppPo() {
    if (selectedReorderItems.length === 0) return;
    const text = buildSupplierOrderText();
    const intlPhone = normalizeWhatsAppPhone(selectedReorderSupplier?.phone ?? '');
    const url = intlPhone
      ? `https://wa.me/${intlPhone}?text=${encodeURIComponent(text)}`
      : `https://wa.me/?text=${encodeURIComponent(text)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  async function handleCopyPoText() {
    if (selectedReorderItems.length === 0) return;
    try {
      await navigator.clipboard.writeText(buildSupplierOrderText());
      setPoCopied(true);
      setTimeout(() => setPoCopied(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  }

  function handleDownloadPoCsv() {
    if (selectedReorderItems.length === 0) return;
    const rowsCsv = selectedReorderItems.map((item) => [
      item.name,
      item.sku || '',
      item.onHand,
      item.sold30d,
      item.orderQty,
      ((item.estimatedUnitCostPaise ?? 0) / 100).toFixed(2),
      ((item.orderQty * (item.estimatedUnitCostPaise ?? 0)) / 100).toFixed(2),
      item.lastSupplierName || '',
    ]);
    downloadCsv(
      `medicore-purchase-order-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Medicine', 'SKU', 'Current Stock', 'Sold (30d)', 'Order Qty', 'Est. Unit Cost (INR)', 'Est. Line Total (INR)', 'Last Supplier'],
      rowsCsv,
    );
  }

  function handleLoadSelectedIntoGrn() {
    if (selectedReorderItems.length === 0) return;
    const mappedRows: GrnRow[] = selectedReorderItems.map((item) => {
      const prod = (products as any[]).find((p) => String(p._id) === String(item.productId));
      const mrpPaise = prod?.mrpPaise ?? item.mrpPaise ?? 0;
      const costPaise = item.estimatedUnitCostPaise ?? Math.round((prod?.defaultWholesalePricePaise ?? mrpPaise) * 0.85);
      return {
        rowId: crypto.randomUUID(),
        productId: item.productId,
        batchNumber: '',
        expiryDate: '2028-12-31',
        quantity: String(item.orderQty),
        unitCostRupees: costPaise > 0 ? (costPaise / 100).toFixed(2) : '',
        mrpRupees: mrpPaise > 0 ? (mrpPaise / 100).toFixed(2) : '',
        retailPriceRupees: prod?.defaultRetailPricePaise ? String(prod.defaultRetailPricePaise / 100) : '',
        wholesalePriceRupees: prod?.defaultWholesalePricePaise ? String(prod.defaultWholesalePricePaise / 100) : '',
      };
    });

    if (reorderSupplierId) setSupplierId(reorderSupplierId);
    setRows(mappedRows);
    resetGrnKey();
    setErrorMsg(null);
    setSuccessMsg(`Loaded ${mappedRows.length} reorder items into the GRN form. Enter supplier invoice no. & batch numbers to receive stock.`);
    setTab('grn');
  }

  const grnTotalPaise = rows.reduce((sum, r) => {
    const qty = Math.max(0, Math.floor(Number(r.quantity) || 0));
    const costPaise = rupeesToPaise(Math.max(0, Number(r.unitCostRupees) || 0));
    return sum + qty * costPaise;
  }, 0);

  const paidPaise = rupeesToPaise(Math.max(0, Number(paidAmountRupees) || 0));
  const duePaise = Math.max(0, grnTotalPaise - paidPaise);

  function updateRow(rowId: string, patch: Partial<GrnRow>) {
    resetGrnKey();
    setRows((prev) => prev.map((r) => (r.rowId === rowId ? { ...r, ...patch } : r)));
  }

  function onSelectProduct(rowId: string, productId: string) {
    const prod = products.find((p: any) => p._id === productId);
    if (!prod) {
      updateRow(rowId, { productId });
      return;
    }
    const estCost = Math.round((prod.defaultWholesalePricePaise ?? prod.mrpPaise) * 0.85) / 100;
    updateRow(rowId, {
      productId,
      mrpRupees: String((prod.mrpPaise ?? 0) / 100),
      retailPriceRupees: String((prod.defaultRetailPricePaise ?? prod.mrpPaise ?? 0) / 100),
      wholesalePriceRupees: String((prod.defaultWholesalePricePaise ?? prod.mrpPaise ?? 0) / 100),
      unitCostRupees: estCost > 0 ? estCost.toFixed(2) : '',
    });
  }

  const createPurchase = useMutation({
    mutationFn: async () => {
      if (!supplierId) throw new Error('Select a supplier/distributor first.');
      if (!supplierInvoiceNo.trim()) throw new Error('Enter the Supplier Invoice Number.');

      const validItems = rows.map((r, idx) => {
        if (!r.productId) throw new Error(`Row ${idx + 1}: Please select a medicine.`);
        if (!r.batchNumber.trim()) throw new Error(`Row ${idx + 1}: Enter a batch number.`);
        const qty = Math.floor(Number(r.quantity) || 0);
        if (qty < 1) throw new Error(`Row ${idx + 1}: Quantity must be at least 1.`);
        const unitCostPaise = rupeesToPaise(Number(r.unitCostRupees));
        const mrpPaise = rupeesToPaise(Number(r.mrpRupees));
        if (unitCostPaise < 0 || !Number.isFinite(unitCostPaise)) throw new Error(`Row ${idx + 1}: Invalid unit cost.`);
        if (mrpPaise <= 0 || !Number.isFinite(mrpPaise)) throw new Error(`Row ${idx + 1}: Valid MRP is required.`);

        const retNum = Number(r.retailPriceRupees);
        const wsNum = Number(r.wholesalePriceRupees);
        return {
          productId: r.productId,
          batchNumber: r.batchNumber.trim().toUpperCase(),
          expiryDate: r.expiryDate || '2028-12-31',
          quantity: qty,
          unitCostPaise,
          mrpPaise,
          ...(r.retailPriceRupees.trim() && Number.isFinite(retNum) && retNum > 0
            ? { retailPricePaise: rupeesToPaise(retNum) }
            : {}),
          ...(r.wholesalePriceRupees.trim() && Number.isFinite(wsNum) && wsNum > 0
            ? { wholesalePricePaise: rupeesToPaise(wsNum) }
            : {}),
        };
      });

      if (paidPaise > grnTotalPaise) {
        throw new Error('Paid amount cannot exceed total purchase bill amount.');
      }

      return (
        await apiClient.post(
          '/purchases',
          {
            supplierId,
            supplierInvoiceNo: supplierInvoiceNo.trim(),
            invoiceDate,
            paidAmountPaise: paidPaise,
            paymentMethod,
            items: validItems,
          },
          { headers: { 'Idempotency-Key': grnKey } }
        )
      ).data.data;
    },
    onSuccess: (created) => {
      setErrorMsg(null);
      setSuccessMsg(
        `Purchase Bill "${created.supplierInvoiceNo}" (${formatINR(created.totalAmountPaise)}) received! Batch stock & supplier ledger updated.`
      );
      setSupplierInvoiceNo('');
      setPaidAmountRupees('0');
      setRows([makeEmptyRow()]);
      resetGrnKey();
      qc.invalidateQueries({ queryKey: ['purchases'] });
      qc.invalidateQueries({ queryKey: ['suppliers'] });
      qc.invalidateQueries({ queryKey: ['batches'] });
      qc.invalidateQueries({ queryKey: ['alerts'] });
      qc.invalidateQueries({ queryKey: ['reorder-suggestions'] });
    },
    onError: (err: any) => {
      setSuccessMsg(null);
      setErrorMsg(err?.response?.data?.error?.message || err?.message || 'Failed to record purchase');
    },
  });

  const createSupplier = useMutation({
    mutationFn: async () => {
      if (supName.trim().length < 2) throw new Error('Supplier name must be at least 2 characters.');
      if (supPhone.trim().length < 6) throw new Error('Valid supplier phone number is required.');
      return (
        await apiClient.post('/purchases/suppliers', {
          name: supName.trim(),
          phone: supPhone.trim(),
          ...(supGstin.trim() ? { gstin: supGstin.trim().toUpperCase() } : {}),
          ...(supDlNo.trim() ? { drugLicenseNo: supDlNo.trim().toUpperCase() } : {}),
          stateCode: supStateCode.trim() || '19',
          ...(supAddress.trim() ? { address: supAddress.trim() } : {}),
          creditDays: Math.max(0, Math.floor(Number(supCreditDays) || 30)),
        })
      ).data.data;
    },
    onSuccess: (sup) => {
      setErrorMsg(null);
      setSuccessMsg(`Supplier "${sup.name}" added! You can now receive purchase bills from them.`);
      setSupName('');
      setSupPhone('');
      setSupGstin('');
      setSupDlNo('');
      setSupAddress('');
      setSupCreditDays('30');
      setSupplierId(sup._id);
      qc.invalidateQueries({ queryKey: ['suppliers'] });
    },
    onError: (err: any) => {
      setSuccessMsg(null);
      setErrorMsg(err?.response?.data?.error?.message || err?.message || 'Failed to add supplier');
    },
  });

  const submitPurchaseReturn = useMutation({
    mutationFn: async () => {
      if (!returnTarget) return;
      const items = (returnTarget.items ?? [])
        .map((it: any) => {
          const key = `${String(it.productId)}::${it.batchNumber}`;
          const qty = Math.min(it.quantity, Math.max(0, Math.floor(returnQtyMap[key] ?? 0)));
          return qty > 0
            ? { productId: String(it.productId), batchNumber: it.batchNumber, quantity: qty }
            : null;
        })
        .filter(Boolean);

      if (items.length === 0) throw new Error('Enter return quantity for at least 1 batch.');
      if (returnReason.trim().length < 2) throw new Error('Return reason is required.');

      return (
        await apiClient.post(
          `/purchases/${returnTarget._id}/returns`,
          { reason: returnReason.trim(), items },
          { headers: { 'Idempotency-Key': returnKey } }
        )
      ).data.data;
    },
    onSuccess: (dn) => {
      setErrorMsg(null);
      setSuccessMsg(
        `Debit Note ${dn.debitNoteNumber} issued for ${formatINR(dn.totalReturnPaise)}! Stock deducted & supplier balance adjusted.`
      );
      setReturnTarget(null);
      setReturnQtyMap({});
      setReturnKey(crypto.randomUUID());
      qc.invalidateQueries({ queryKey: ['purchases'] });
      qc.invalidateQueries({ queryKey: ['suppliers'] });
      qc.invalidateQueries({ queryKey: ['batches'] });
      qc.invalidateQueries({ queryKey: ['alerts'] });
      qc.invalidateQueries({ queryKey: ['reorder-suggestions'] });
    },
    onError: (err: any) => {
      setSuccessMsg(null);
      setErrorMsg(err?.response?.data?.error?.message || err?.message || 'Purchase return failed');
    },
  });

  function onGrnSubmit(e: FormEvent) {
    e.preventDefault();
    createPurchase.mutate();
  }

  function onSupplierSubmit(e: FormEvent) {
    e.preventDefault();
    createSupplier.mutate();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900">
            <Truck className="h-6 w-6 text-emerald-600" /> Purchases (GRN) &amp; Suppliers
          </h1>
          <p className="text-xs text-slate-500">
            Record distributor purchase bills into FEFO batch stock, generate Smart Reorder WhatsApp POs, and issue Debit Notes.
          </p>
        </div>

        <div className="flex flex-wrap rounded-xl border bg-white p-1 text-xs font-semibold">
          <button
            type="button"
            onClick={() => setTab('grn')}
            className={`rounded-lg px-3 py-1.5 ${tab === 'grn' ? 'bg-emerald-600 text-white' : 'text-slate-600'}`}
          >
            + Receive Purchase (GRN)
          </button>
          <button
            type="button"
            onClick={() => setTab('reorder')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 ${
              tab === 'reorder' ? 'bg-amber-600 text-white' : 'text-slate-600'
            }`}
          >
            <ShoppingCart className="h-3.5 w-3.5" /> Smart Reorder
            {reorderSuggestions.length > 0 && (
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                  tab === 'reorder' ? 'bg-white text-amber-700' : 'bg-amber-100 text-amber-800'
                }`}
              >
                {reorderSuggestions.length}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setTab('history')}
            className={`rounded-lg px-3 py-1.5 ${tab === 'history' ? 'bg-emerald-600 text-white' : 'text-slate-600'}`}
          >
            Purchase History ({purchases.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('suppliers')}
            className={`rounded-lg px-3 py-1.5 ${tab === 'suppliers' ? 'bg-emerald-600 text-white' : 'text-slate-600'}`}
          >
            Suppliers ({suppliers.length})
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

      {/* TAB 1: RECEIVE PURCHASE (GRN) */}
      {tab === 'grn' && (
        <form onSubmit={onGrnSubmit} className="space-y-4 rounded-2xl border bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <PackagePlus className="h-4 w-4 text-emerald-600" /> New Distributor Purchase Bill (GRN)
            </h2>
            <button
              type="button"
              onClick={() => setTab('suppliers')}
              className="text-xs font-semibold text-emerald-700 hover:underline"
            >
              + Add New Supplier
            </button>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-semibold text-slate-600">Supplier / Distributor *</label>
              <select
                required
                value={supplierId}
                onChange={(e) => {
                  setSupplierId(e.target.value);
                  resetGrnKey();
                }}
                className="mt-1 w-full rounded-lg border bg-white px-3 py-2 text-sm"
              >
                <option value="">-- Select Supplier --</option>
                {suppliers.map((s: any) => (
                  <option key={s._id} value={s._id}>
                    {s.name} ({s.phone}) {s.gstin ? `— ${s.gstin}` : ''}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600">Supplier Invoice No. *</label>
              <input
                required
                value={supplierInvoiceNo}
                onChange={(e) => {
                  setSupplierInvoiceNo(e.target.value);
                  resetGrnKey();
                }}
                placeholder="e.g. BPD/26-27/1045"
                className="mt-1 w-full rounded-lg border px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600">Invoice Date</label>
              <input
                type="date"
                value={invoiceDate}
                onChange={(e) => {
                  setInvoiceDate(e.target.value);
                  resetGrnKey();
                }}
                className="mt-1 w-full rounded-lg border px-3 py-2 text-sm"
              />
            </div>
          </div>

          {/* Medicine Batch Rows */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase text-slate-600">Medicine Batches ({rows.length})</span>
              <button
                type="button"
                onClick={() => {
                  resetGrnKey();
                  setRows((prev) => [...prev, makeEmptyRow()]);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
              >
                <Plus className="h-3.5 w-3.5" /> Add Row
              </button>
            </div>

            <div className="overflow-x-auto rounded-xl border">
              <table className="w-full min-w-[820px] text-left text-xs">
                <thead className="bg-slate-50 uppercase text-slate-500">
                  <tr>
                    <th className="p-2.5">Medicine *</th>
                    <th className="p-2.5">Batch No. *</th>
                    <th className="p-2.5">Expiry *</th>
                    <th className="p-2.5">Qty *</th>
                    <th className="p-2.5">Cost/u (₹) *</th>
                    <th className="p-2.5">MRP (₹) *</th>
                    <th className="p-2.5">Retail (₹)</th>
                    <th className="p-2.5">WS (₹)</th>
                    <th className="p-2.5 text-right">Line Total</th>
                    <th className="p-2.5"></th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {rows.map((r) => {
                    const lineTotalPaise =
                      Math.max(0, Math.floor(Number(r.quantity) || 0)) *
                      rupeesToPaise(Math.max(0, Number(r.unitCostRupees) || 0));
                    return (
                      <tr key={r.rowId}>
                        <td className="p-2">
                          <select
                            required
                            value={r.productId}
                            onChange={(e) => onSelectProduct(r.rowId, e.target.value)}
                            className="w-48 rounded border bg-white px-2 py-1.5 text-xs"
                          >
                            <option value="">-- Select Medicine --</option>
                            {products.map((p: any) => (
                              <option key={p._id} value={p._id}>
                                {p.name} ({p.sku})
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="p-2">
                          <input
                            required
                            value={r.batchNumber}
                            onChange={(e) => updateRow(r.rowId, { batchNumber: e.target.value.toUpperCase() })}
                            placeholder="BATCH01"
                            className="w-24 rounded border px-2 py-1.5 font-mono uppercase"
                          />
                        </td>
                        <td className="p-2">
                          <input
                            required
                            type="date"
                            value={r.expiryDate}
                            onChange={(e) => updateRow(r.rowId, { expiryDate: e.target.value })}
                            className="w-32 rounded border px-1.5 py-1.5"
                          />
                        </td>
                        <td className="p-2">
                          <input
                            required
                            type="number"
                            min="1"
                            value={r.quantity}
                            onChange={(e) => updateRow(r.rowId, { quantity: e.target.value })}
                            className="w-16 rounded border px-2 py-1.5 text-right font-semibold"
                          />
                        </td>
                        <td className="p-2">
                          <input
                            required
                            type="number"
                            min="0"
                            step="0.01"
                            value={r.unitCostRupees}
                            onChange={(e) => updateRow(r.rowId, { unitCostRupees: e.target.value })}
                            placeholder="0.00"
                            className="w-20 rounded border px-2 py-1.5 text-right"
                          />
                        </td>
                        <td className="p-2">
                          <input
                            required
                            type="number"
                            min="0.01"
                            step="0.01"
                            value={r.mrpRupees}
                            onChange={(e) => updateRow(r.rowId, { mrpRupees: e.target.value })}
                            placeholder="0.00"
                            className="w-20 rounded border px-2 py-1.5 text-right"
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={r.retailPriceRupees}
                            onChange={(e) => updateRow(r.rowId, { retailPriceRupees: e.target.value })}
                            placeholder="Auto"
                            className="w-20 rounded border px-2 py-1.5 text-right"
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={r.wholesalePriceRupees}
                            onChange={(e) => updateRow(r.rowId, { wholesalePriceRupees: e.target.value })}
                            placeholder="Auto"
                            className="w-20 rounded border px-2 py-1.5 text-right"
                          />
                        </td>
                        <td className="p-2 text-right font-bold text-slate-900">{formatINR(lineTotalPaise)}</td>
                        <td className="p-2 text-center">
                          {rows.length > 1 && (
                            <button
                              type="button"
                              onClick={() => {
                                resetGrnKey();
                                setRows((prev) => prev.filter((x) => x.rowId !== r.rowId));
                              }}
                              className="text-rose-500 hover:text-rose-700"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Payment & Summary Footer */}
          <div className="grid gap-4 rounded-xl border bg-slate-50 p-4 sm:grid-cols-3">
            <div>
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-semibold text-slate-700">Paid Now (₹)</label>
                <div className="flex gap-1 text-[10px]">
                  <button
                    type="button"
                    onClick={() => {
                      setPaidAmountRupees('0');
                      resetGrnKey();
                    }}
                    className="rounded border bg-white px-1.5 py-0.5 font-semibold"
                  >
                    Credit (₹0)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPaidAmountRupees((grnTotalPaise / 100).toFixed(2));
                      resetGrnKey();
                    }}
                    className="rounded border bg-white px-1.5 py-0.5 font-semibold"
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
                  resetGrnKey();
                }}
                className="mt-1 w-full rounded-lg border bg-white px-3 py-1.5 text-sm font-semibold"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-slate-700">Payment Method</label>
              <select
                value={paymentMethod}
                onChange={(e) => {
                  setPaymentMethod(e.target.value as any);
                  resetGrnKey();
                }}
                className="mt-1 w-full rounded-lg border bg-white px-3 py-1.5 text-sm"
              >
                <option value="BANK_TRANSFER">Bank Transfer / NEFT</option>
                <option value="UPI">UPI</option>
                <option value="CHEQUE">Cheque</option>
                <option value="CASH">Cash (Open Register Required)</option>
              </select>
            </div>

            <div className="flex flex-col justify-center rounded-lg border bg-white px-4 py-2 text-right">
              <div className="flex justify-between text-xs text-slate-500">
                <span>Bill Total:</span>
                <span className="font-bold text-slate-900">{formatINR(grnTotalPaise)}</span>
              </div>
              <div className="mt-0.5 flex justify-between text-xs">
                <span className="text-slate-500">Supplier Due:</span>
                <span className={`font-bold ${duePaise > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                  {formatINR(duePaise)}
                </span>
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={createPurchase.isPending}
            className="rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
          >
            {createPurchase.isPending ? 'Saving GRN & Updating Stock...' : 'Save Purchase Bill & Add Batch Stock'}
          </button>
        </form>
      )}

      {/* TAB 2: SMART AUTO-REORDER + SUPPLIER WHATSAPP ORDER */}
      {tab === 'reorder' && (
        <div className="space-y-4">
          {/* Action & Supplier Toolbar */}
          <div className="flex flex-col gap-3 rounded-2xl border bg-white p-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={reorderSupplierId}
                onChange={(e) => setReorderSupplierId(e.target.value)}
                className="rounded-lg border bg-white px-3 py-1.5 text-xs font-medium text-slate-800"
              >
                <option value="">Select Distributor for WhatsApp PO (Optional)</option>
                {suppliers.map((s: any) => (
                  <option key={s._id} value={s._id}>
                    {s.name} ({s.phone})
                  </option>
                ))}
              </select>

              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                <input
                  value={reorderSearch}
                  onChange={(e) => setReorderSearch(e.target.value)}
                  placeholder="Search medicine or supplier..."
                  className="w-52 rounded-lg border py-1.5 pl-8 pr-3 text-xs"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(['ALL', 'OUT_OF_STOCK', 'LOW_STOCK', 'FAST_MOVING'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setReorderFilter(f)}
                  className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                    reorderFilter === f
                      ? 'bg-slate-900 text-white'
                      : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {f === 'ALL'
                    ? 'All'
                    : f === 'OUT_OF_STOCK'
                      ? 'Out of Stock'
                      : f === 'LOW_STOCK'
                        ? 'Low Stock'
                        : 'Fast Moving'}
                </button>
              ))}
            </div>
          </div>

          {/* Sticky Selection & Dispatch Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4">
            <div className="text-xs">
              <span className="font-bold text-emerald-950">
                {selectedReorderItems.length} medicine{selectedReorderItems.length === 1 ? '' : 's'} selected
              </span>
              <span className="mx-2 text-emerald-400">•</span>
              <span className="text-emerald-800">
                Est. PO Value: <b>{formatINR(selectedEstimatedTotalPaise)}</b>
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleSendWhatsAppPo}
                disabled={selectedReorderItems.length === 0}
                className="inline-flex items-center gap-1.5 rounded-lg bg-green-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-green-700 disabled:opacity-50"
              >
                <MessageCircle className="h-3.5 w-3.5" />
                {selectedReorderSupplier ? `WhatsApp ${selectedReorderSupplier.name}` : 'Send WhatsApp PO'}
              </button>
              <button
                type="button"
                onClick={handleCopyPoText}
                disabled={selectedReorderItems.length === 0}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                {poCopied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                {poCopied ? 'Copied' : 'Copy PO'}
              </button>
              <button
                type="button"
                onClick={handleDownloadPoCsv}
                disabled={selectedReorderItems.length === 0}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" /> CSV
              </button>
              <button
                type="button"
                onClick={handleLoadSelectedIntoGrn}
                disabled={selectedReorderItems.length === 0}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                Load into GRN <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Suggestions Table */}
          <div className="overflow-x-auto rounded-xl border bg-white">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 uppercase text-slate-500">
                <tr>
                  <th className="w-10 p-3 text-center">
                    <input
                      type="checkbox"
                      checked={
                        filteredReorder.length > 0 &&
                        filteredReorder.every((it) => Boolean(selectedReorderIds[it.productId]))
                      }
                      onChange={(e) => selectAllFilteredReorder(e.target.checked)}
                      aria-label="Select all reorder items"
                    />
                  </th>
                  <th className="p-3">Medicine / Last Supplier</th>
                  <th className="p-3">Status</th>
                  <th className="p-3 text-right">Usable Stock</th>
                  <th className="p-3 text-right">Sold (30d)</th>
                  <th className="p-3 text-center">Order Qty</th>
                  <th className="p-3 text-right">Est. Cost</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {loadingReorder ? (
                  <tr>
                    <td colSpan={7} className="p-6 text-center text-slate-400">
                      Calculating low-stock &amp; fast-moving reorder list...
                    </td>
                  </tr>
                ) : filteredReorder.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-6 text-center text-emerald-700">
                      All medicines have healthy stock levels right now!
                    </td>
                  </tr>
                ) : (
                  filteredReorder.map((item: any) => {
                    const isChecked = Boolean(selectedReorderIds[item.productId]);
                    const qty = orderQtyMap[item.productId] ?? item.suggestedQty ?? 10;
                    return (
                      <tr key={item.productId} className={isChecked ? 'bg-emerald-50/40' : 'hover:bg-slate-50/60'}>
                        <td className="p-3 text-center">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleReorderSelect(item.productId, item.suggestedQty ?? 10)}
                          />
                        </td>
                        <td className="p-3">
                          <p className="font-semibold text-slate-900">{item.name}</p>
                          <p className="text-[11px] text-slate-500">
                            {item.sku ? `SKU: ${item.sku}` : ''}
                            {item.lastSupplierName ? ` • Last: ${item.lastSupplierName}` : ''}
                          </p>
                        </td>
                        <td className="p-3">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              item.priority === 'OUT_OF_STOCK'
                                ? 'bg-rose-100 text-rose-800'
                                : item.priority === 'LOW_STOCK'
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-blue-100 text-blue-800'
                            }`}
                          >
                            {item.priority === 'OUT_OF_STOCK'
                              ? 'OUT OF STOCK'
                              : item.priority === 'LOW_STOCK'
                                ? 'LOW STOCK'
                                : `FAST (${item.daysOfCover}d left)`}
                          </span>
                        </td>
                        <td className="p-3 text-right">
                          <span className="font-bold text-slate-900">{item.onHand}</span>
                          <span className="text-[11px] text-slate-400"> / min {item.reorderLevel}</span>
                        </td>
                        <td className="p-3 text-right font-medium text-slate-700">{item.sold30d}</td>
                        <td className="p-3 text-center">
                          <input
                            type="number"
                            min={1}
                            value={qty}
                            onChange={(e) => {
                              const v = Math.max(1, Math.floor(Number(e.target.value) || 1));
                              setOrderQtyMap((prev) => ({ ...prev, [item.productId]: v }));
                              setSelectedReorderIds((prev) => ({ ...prev, [item.productId]: true }));
                            }}
                            className="w-20 rounded border bg-white px-2 py-1 text-center font-bold text-slate-900"
                          />
                        </td>
                        <td className="p-3 text-right font-semibold text-slate-800">
                          {formatINR(qty * (item.estimatedUnitCostPaise ?? 0))}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: PURCHASE HISTORY + DEBIT NOTE RETURN */}
      {tab === 'history' && (
        <div className="overflow-x-auto rounded-xl border bg-white">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="p-3">Supplier Invoice / Date</th>
                <th className="p-3">Supplier</th>
                <th className="p-3">Items Received</th>
                <th className="p-3 text-right">Total</th>
                <th className="p-3 text-right">Paid / Due</th>
                <th className="p-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {purchases.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-6 text-center text-xs text-slate-400">
                    No purchase bills recorded yet. Click &quot;+ Receive Purchase (GRN)&quot; to add your first stock bill.
                  </td>
                </tr>
              ) : (
                purchases.map((p: any) => (
                  <tr key={p._id} className="hover:bg-slate-50/60">
                    <td className="p-3">
                      <p className="font-mono text-xs font-bold text-slate-900">{p.supplierInvoiceNo}</p>
                      <p className="text-[11px] text-slate-500">
                        {new Date(p.invoiceDate || p.createdAt).toLocaleDateString('en-IN')}
                      </p>
                    </td>
                    <td className="p-3">
                      <p className="font-medium text-slate-900">{p.supplierId?.name || 'Supplier'}</p>
                      <p className="text-[11px] text-slate-500">{p.supplierId?.phone}</p>
                    </td>
                    <td className="p-3 text-xs text-slate-600">
                      {(p.items ?? []).map((it: any, i: number) => (
                        <div key={i}>
                          {it.productName} ({it.batchNumber}) × <b>{it.quantity}</b>
                        </div>
                      ))}
                    </td>
                    <td className="p-3 text-right font-bold">{formatINR(p.totalAmountPaise)}</td>
                    <td className="p-3 text-right text-xs">
                      <div className="text-emerald-700">Paid: {formatINR(p.paidAmountPaise)}</div>
                      {p.dueAmountPaise > 0 && (
                        <div className="font-bold text-amber-700">Due: {formatINR(p.dueAmountPaise)}</div>
                      )}
                    </td>
                    <td className="p-3 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          setReturnTarget(p);
                          setReturnQtyMap({});
                          setReturnKey(crypto.randomUUID());
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 hover:bg-amber-100"
                      >
                        <RotateCcw className="h-3.5 w-3.5" /> Return / DN
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 4: SUPPLIERS DIRECTORY + ADD NEW SUPPLIER */}
      {tab === 'suppliers' && (
        <div className="grid gap-6 lg:grid-cols-3">
          <form onSubmit={onSupplierSubmit} className="space-y-3 rounded-2xl border bg-white p-5">
            <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Building2 className="h-4 w-4 text-emerald-600" /> Add Distributor / Supplier
            </h2>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600">Business Name *</label>
              <input
                required
                value={supName}
                onChange={(e) => setSupName(e.target.value)}
                placeholder="e.g. Kolkata Pharma Agency"
                className="mt-1 w-full rounded-lg border px-3 py-1.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600">Phone *</label>
              <input
                required
                value={supPhone}
                onChange={(e) => setSupPhone(e.target.value)}
                placeholder="+9198XXXXXXXX"
                className="mt-1 w-full rounded-lg border px-3 py-1.5 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600">GSTIN</label>
                <input
                  value={supGstin}
                  onChange={(e) => setSupGstin(e.target.value.toUpperCase())}
                  placeholder="Optional"
                  maxLength={15}
                  className="mt-1 w-full rounded-lg border px-2.5 py-1.5 font-mono text-xs uppercase"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600">State Code</label>
                <input
                  value={supStateCode}
                  onChange={(e) => setSupStateCode(e.target.value)}
                  maxLength={2}
                  className="mt-1 w-full rounded-lg border px-2.5 py-1.5 font-mono text-xs"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600">Drug Licence No.</label>
                <input
                  value={supDlNo}
                  onChange={(e) => setSupDlNo(e.target.value)}
                  placeholder="Form 20B/21B"
                  className="mt-1 w-full rounded-lg border px-2.5 py-1.5 text-xs uppercase"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600">Credit Days</label>
                <input
                  type="number"
                  min="0"
                  value={supCreditDays}
                  onChange={(e) => setSupCreditDays(e.target.value)}
                  className="mt-1 w-full rounded-lg border px-2.5 py-1.5 text-xs"
                />
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600">Address</label>
              <input
                value={supAddress}
                onChange={(e) => setSupAddress(e.target.value)}
                placeholder="City / Market address"
                className="mt-1 w-full rounded-lg border px-3 py-1.5 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={createSupplier.isPending}
              className="w-full rounded-xl bg-emerald-600 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {createSupplier.isPending ? 'Saving...' : 'Save Supplier'}
            </button>
          </form>

          <div className="overflow-x-auto rounded-2xl border bg-white lg:col-span-2">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="p-3">Supplier</th>
                  <th className="p-3">GSTIN / DL</th>
                  <th className="p-3 text-center">Credit Days</th>
                  <th className="p-3 text-right">Balance Due</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {suppliers.map((s: any) => (
                  <tr key={s._id}>
                    <td className="p-3">
                      <p className="font-semibold text-slate-900">{s.name}</p>
                      <p className="text-xs text-slate-500">
                        {s.phone} {s.address ? `• ${s.address}` : ''}
                      </p>
                    </td>
                    <td className="p-3 text-xs text-slate-600">
                      <div className="font-mono">{s.gstin || 'No GSTIN'}</div>
                      {s.drugLicenseNo && <div className="text-[11px] text-slate-400">DL: {s.drugLicenseNo}</div>}
                    </td>
                    <td className="p-3 text-center text-xs">{s.creditDays ?? 30}d</td>
                    <td className="p-3 text-right font-bold text-amber-700">{formatINR(s.balancePaise ?? 0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* PURCHASE RETURN (DEBIT NOTE) MODAL */}
      {returnTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="w-full max-w-xl rounded-2xl bg-white shadow-xl">
            <div className="flex items-center justify-between border-b px-5 py-4">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Purchase Return (Debit Note) — {returnTarget.supplierInvoiceNo}
                </h2>
                <p className="text-xs text-slate-500">{returnTarget.supplierId?.name}</p>
              </div>
              <button onClick={() => setReturnTarget(null)} className="rounded p-1 text-slate-500 hover:bg-slate-100">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-4 p-5">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 uppercase text-slate-500">
                  <tr>
                    <th className="p-2">Medicine / Batch</th>
                    <th className="p-2 text-center">Received</th>
                    <th className="p-2 text-center">Return Qty</th>
                    <th className="p-2 text-right">Unit Cost</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {(returnTarget.items ?? []).map((it: any) => {
                    const key = `${String(it.productId)}::${it.batchNumber}`;
                    return (
                      <tr key={key}>
                        <td className="p-2">
                          <div className="font-semibold">{it.productName}</div>
                          <div className="font-mono text-[11px] text-slate-500">{it.batchNumber}</div>
                        </td>
                        <td className="p-2 text-center">{it.quantity}</td>
                        <td className="p-2 text-center">
                          <input
                            type="number"
                            min={0}
                            max={it.quantity}
                            value={returnQtyMap[key] ?? 0}
                            onChange={(e) => {
                              const v = Math.min(it.quantity, Math.max(0, Math.floor(Number(e.target.value) || 0)));
                              setReturnQtyMap((prev) => ({ ...prev, [key]: v }));
                              setReturnKey(crypto.randomUUID());
                            }}
                            className="w-16 rounded border px-2 py-1 text-center font-bold"
                          />
                        </td>
                        <td className="p-2 text-right">{formatINR(it.unitCostPaise)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              <div>
                <label className="block text-xs font-semibold text-slate-700">Return Reason *</label>
                <input
                  value={returnReason}
                  onChange={(e) => {
                    setReturnReason(e.target.value);
                    setReturnKey(crypto.randomUUID());
                  }}
                  className="mt-1 w-full rounded-lg border px-3 py-1.5 text-sm"
                />
              </div>

              <button
                type="button"
                disabled={submitPurchaseReturn.isPending}
                onClick={() => submitPurchaseReturn.mutate()}
                className="w-full rounded-xl bg-amber-600 py-2.5 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
              >
                {submitPurchaseReturn.isPending ? 'Issuing Debit Note...' : 'Confirm Purchase Return & Issue Debit Note'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
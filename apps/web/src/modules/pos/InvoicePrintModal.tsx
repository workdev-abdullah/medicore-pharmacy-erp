import { formatINR } from '@medicore/shared-utils';
import { Printer, X } from 'lucide-react';
import { useState } from 'react';

type PrintLayout = 'A4' | '80MM' | '58MM';
const PRINT_LAYOUT_STORAGE_KEY = 'medicore_preferred_print_layout';

function getInitialLayout(): PrintLayout {
  try {
    const saved = localStorage.getItem(PRINT_LAYOUT_STORAGE_KEY);
    if (saved === 'A4' || saved === '80MM' || saved === '58MM') return saved;
  } catch {
    // ignore storage errors
  }
  return 'A4';
}

export function InvoicePrintModal({ sale, onClose }: { sale: any; onClose: () => void }) {
  const [layout, setLayout] = useState<PrintLayout>(getInitialLayout);
  if (!sale) return null;

  function changeLayout(next: PrintLayout) {
    setLayout(next);
    try {
      localStorage.setItem(PRINT_LAYOUT_STORAGE_KEY, next);
    } catch {
      // ignore storage errors
    }
  }

  const pharm = sale.pharmacySnapshot ?? {};
  const cust = sale.customerSnapshot ?? {};
  const rx = sale.prescriptionSnapshot;
  const ws = sale.wholesaleSnapshot;
  const isWholesale = sale.saleType === 'WHOLESALE';
  const isCancelled = sale.status === 'CANCELLED';
  const isRxSale = !isWholesale && sale.purchaseBasis === 'PRESCRIPTION_PROVIDED' && Boolean(rx);

  const items: any[] = sale.items ?? [];
  const totalDiscountPaise = items.reduce((s, i) => s + (i.discountPaise ?? 0), 0);
  const totalMrpPaise = items.reduce((s, i) => s + (i.mrpPaise ?? 0) * (i.quantity ?? 0), 0);
  const totalSavingsPaise = Math.max(0, totalMrpPaise - (sale.grandTotalPaise ?? 0));
  const cgstTotal = items.reduce((s, i) => s + (i.taxSnapshot?.cgstPaise ?? 0), 0);
  const sgstTotal = items.reduce((s, i) => s + (i.taxSnapshot?.sgstPaise ?? 0), 0);
  const igstTotal = items.reduce((s, i) => s + (i.taxSnapshot?.igstPaise ?? 0), 0);

  const displayLicenses = isWholesale
    ? pharm.wholesaleLicenseNos?.length
      ? pharm.wholesaleLicenseNos
      : pharm.drugLicenseNos
    : pharm.drugLicenseNos;

  const paymentSummary = (sale.payments ?? []).length > 0
    ? (sale.payments as any[]).map((p) => `${p.method} (${formatINR(p.amountPaise)})`).join(', ')
    : null;

  const dynamicPrintCss =
    layout === 'A4'
      ? `@media print { @page { size: A4 portrait; margin: 10mm; } body * { visibility: hidden; } #medicore-print-root, #medicore-print-root * { visibility: visible; } #medicore-print-root { position: absolute; left: 0; top: 0; width: 100%; max-width: 100%; border: none !important; box-shadow: none !important; padding: 0 !important; } }`
      : layout === '80MM'
        ? `@media print { @page { size: 80mm auto; margin: 2mm; } body * { visibility: hidden; } #medicore-print-root, #medicore-print-root * { visibility: visible; } #medicore-print-root { position: absolute; left: 0; top: 0; width: 76mm !important; max-width: 76mm !important; font-size: 10px !important; line-height: 1.3 !important; border: none !important; box-shadow: none !important; padding: 2mm !important; } }`
        : `@media print { @page { size: 58mm auto; margin: 1.5mm; } body * { visibility: hidden; } #medicore-print-root, #medicore-print-root * { visibility: visible; } #medicore-print-root { position: absolute; left: 0; top: 0; width: 54mm !important; max-width: 54mm !important; font-size: 9px !important; line-height: 1.25 !important; border: none !important; box-shadow: none !important; padding: 1.5mm !important; } }`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
      <style>{dynamicPrintCss}</style>
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl">
        {/* Toolbar */}
        <div className="no-print flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-bold text-slate-900">
              {isWholesale ? 'Wholesale Tax Invoice' : 'Retail Pharmacy Invoice'}
            </span>
            <div className="flex rounded-lg border bg-slate-50 p-0.5 text-xs font-semibold">
              {(['A4', '80MM', '58MM'] as PrintLayout[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => changeLayout(mode)}
                  className={`rounded-md px-3 py-1 ${
                    layout === mode ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {mode === 'A4' ? 'A4 Invoice' : `${mode} Thermal`}
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              <Printer className="h-3.5 w-3.5" /> Print / Save PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Printable Document Preview */}
        <div className="flex-1 overflow-auto bg-slate-100 p-6">
          <div
            id="medicore-print-root"
            className={`mx-auto bg-white text-slate-900 shadow-sm ${
              layout === 'A4'
                ? 'max-w-[210mm] rounded-lg border p-8 text-xs'
                : layout === '80MM'
                  ? 'w-[80mm] border p-3 text-[11px] leading-tight'
                  : 'w-[58mm] border p-2 text-[10px] leading-tight'
            }`}
          >
            {isCancelled && (
              <div className="mb-2 border-2 border-rose-600 bg-rose-50 py-1 text-center text-xs font-extrabold uppercase tracking-wider text-rose-700">
                CANCELLED INVOICE {sale.cancellationCreditNoteNumber ? `• CN: ${sale.cancellationCreditNoteNumber}` : ''}
              </div>
            )}

            {/* Pharmacy Header */}
            <div className="border-b border-slate-400 pb-2 text-center">
              <p className={`${layout === 'A4' ? 'text-base' : 'text-xs'} font-bold uppercase`}>
                {pharm.legalName || 'MEDICORE Pharmacy'}
              </p>
              <p className="font-semibold">
                {pharm.branchName} ({pharm.branchCode})
              </p>
              {pharm.address && <p>{pharm.address}</p>}
              {pharm.phone && <p>Tel: {pharm.phone}</p>}
              {displayLicenses?.length > 0 && (
                <p>
                  {isWholesale ? 'Wholesale DL:' : 'Retail DL:'} {displayLicenses.join(', ')}
                </p>
              )}
              {pharm.gstin && (
                <p>
                  GSTIN: {pharm.gstin} (State: {pharm.stateCode})
                </p>
              )}
              <p className="mt-1 font-bold uppercase">
                {isWholesale
                  ? `WHOLESALE ${sale.documentTitle || 'TAX INVOICE'}`
                  : sale.documentTitle || 'CASH MEMO / TAX INVOICE'}
              </p>
            </div>

            {/* Invoice & Customer Info */}
            <div className="mt-2 space-y-0.5 border-b border-dashed border-slate-400 pb-2">
              <div className={layout === 'A4' ? 'flex justify-between gap-2' : 'space-y-0.5'}>
                <p>
                  <b>Invoice:</b> {sale.invoiceNumber}
                </p>
                <p>
                  <b>Date:</b> {new Date(sale.createdAt).toLocaleString('en-IN')}
                </p>
              </div>
              {isWholesale && ws ? (
                <>
                  <p>
                    <b>Buyer:</b> {ws.businessName} ({ws.buyerType})
                  </p>
                  <p>
                    <b>Address:</b> {ws.address}
                  </p>
                  {ws.gstin && (
                    <p>
                      <b>Buyer GSTIN:</b> {ws.gstin} • PoS: {ws.stateCode}
                    </p>
                  )}
                  {ws.drugLicenses?.length > 0 && (
                    <p>
                      <b>Buyer Lic:</b>{' '}
                      {ws.drugLicenses.map((l: any) => `${l.formType}:${l.licenseNumber}`).join(', ')}
                    </p>
                  )}
                  {ws.signedOrderRef && (
                    <p>
                      <b>Order Ref:</b> {ws.signedOrderRef}
                    </p>
                  )}
                  {ws.competentPersonName && (
                    <p>
                      <b>Competent Person:</b> {ws.competentPersonName}
                    </p>
                  )}
                </>
              ) : (
                <>
                  <p>
                    <b>Customer:</b> {cust.name} {cust.phone ? `(${cust.phone})` : ''}
                  </p>
                  {cust.statutoryAddress && (
                    <p>
                      <b>Address:</b> {cust.statutoryAddress}
                    </p>
                  )}
                </>
              )}
            </div>

            {/* Prescription Details (Schedule H / H1) */}
            {isRxSale && (
              <div className="mt-2 space-y-0.5 border-b border-dashed border-slate-400 pb-2">
                <p>
                  <b>Patient:</b> {rx.patientName}
                </p>
                <p>
                  <b>Prescriber:</b> {rx.prescriberName}
                  {rx.prescriberRegNo ? ` (Reg: ${rx.prescriberRegNo})` : ''}
                </p>
                <p>
                  <b>Rx Reg Serial:</b> {rx.prescriptionRegisterSerialNo}
                </p>
                <p>
                  <b>Pharmacist:</b> {rx.pharmacistName} (Reg: {rx.pharmacistRegNo})
                </p>
              </div>
            )}

            {/* Line Items */}
            {layout === 'A4' ? (
              <table className="mt-3 w-full border-collapse text-left text-[11px]">
                <thead>
                  <tr className="border-b border-slate-400 bg-slate-50">
                    <th className="py-1.5 pr-2">Medicine / Mfr</th>
                    <th className="py-1.5 pr-2">Batch / Exp</th>
                    <th className="py-1.5 pr-2">HSN</th>
                    <th className="py-1.5 pr-2 text-right">Qty</th>
                    <th className="py-1.5 pr-2 text-right">MRP</th>
                    <th className="py-1.5 pr-2 text-right">Rate</th>
                    <th className="py-1.5 pr-2 text-right">Disc</th>
                    <th className="py-1.5 pr-2 text-right">Taxable</th>
                    <th className="py-1.5 pr-2 text-right">GST</th>
                    <th className="py-1.5 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {items.map((item: any, idx: number) => (
                    <tr key={item._id || idx}>
                      <td className="py-1.5 pr-2">
                        <div className="font-semibold">{item.productName}</div>
                        <div className="text-[10px] text-slate-500">{item.manufacturer}</div>
                      </td>
                      <td className="py-1.5 pr-2">
                        <div>{item.batchNumber}</div>
                        <div className="text-[10px] text-slate-500">
                          {new Date(item.expiryDate).toLocaleDateString('en-IN')}
                        </div>
                      </td>
                      <td className="py-1.5 pr-2">{item.taxSnapshot?.hsnSacCode || '3004'}</td>
                      <td className="py-1.5 pr-2 text-right">{item.quantity}</td>
                      <td className="py-1.5 pr-2 text-right">{formatINR(item.mrpPaise)}</td>
                      <td className="py-1.5 pr-2 text-right">{formatINR(item.unitPricePaise)}</td>
                      <td className="py-1.5 pr-2 text-right">{formatINR(item.discountPaise ?? 0)}</td>
                      <td className="py-1.5 pr-2 text-right">{formatINR(item.taxSnapshot?.taxableValuePaise ?? 0)}</td>
                      <td className="py-1.5 pr-2 text-right">
                        {((item.taxSnapshot?.rateBps ?? 0) / 100).toFixed(0)}% (
                        {formatINR(item.taxSnapshot?.totalTaxPaise ?? 0)})
                      </td>
                      <td className="py-1.5 text-right font-semibold">
                        {formatINR(item.taxSnapshot?.lineTotalPaise ?? 0)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="mt-2 divide-y divide-dashed border-b border-dashed border-slate-400 pb-2">
                {items.map((item: any, idx: number) => (
                  <div key={item._id || idx} className="py-1">
                    <div className="break-words font-bold">{item.productName}</div>
                    <div className="break-words text-[9px] text-slate-600">
                      B:{item.batchNumber} | Exp:{new Date(item.expiryDate).toLocaleDateString('en-IN')} | MRP:
                      {formatINR(item.mrpPaise)}
                    </div>
                    <div className="flex justify-between">
                      <span>
                        {item.quantity} × {formatINR(item.unitPricePaise)}
                        {(item.discountPaise ?? 0) > 0 ? ` (-${formatINR(item.discountPaise)})` : ''}
                      </span>
                      <span className="font-bold">{formatINR(item.taxSnapshot?.lineTotalPaise ?? 0)}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Totals & Tax Summary */}
            <div className="mt-2.5 space-y-0.5 border-b border-dashed border-slate-400 pb-2">
              <div className="flex justify-between">
                <span>Taxable Value</span>
                <span>{formatINR(sale.subtotalPaise)}</span>
              </div>
              {totalDiscountPaise > 0 && (
                <div className="flex justify-between">
                  <span>Total Discount</span>
                  <span>-{formatINR(totalDiscountPaise)}</span>
                </div>
              )}
              {cgstTotal > 0 && (
                <div className="flex justify-between">
                  <span>CGST</span>
                  <span>{formatINR(cgstTotal)}</span>
                </div>
              )}
              {sgstTotal > 0 && (
                <div className="flex justify-between">
                  <span>SGST</span>
                  <span>{formatINR(sgstTotal)}</span>
                </div>
              )}
              {igstTotal > 0 && (
                <div className="flex justify-between">
                  <span>IGST</span>
                  <span>{formatINR(igstTotal)}</span>
                </div>
              )}
              <div className="flex justify-between pt-1 text-sm font-bold">
                <span>Grand Total</span>
                <span>{formatINR(sale.grandTotalPaise)}</span>
              </div>
              <div className="flex justify-between">
                <span>Paid</span>
                <span>{formatINR(sale.paidAmountPaise)}</span>
              </div>
              {sale.dueAmountPaise > 0 && (
                <div className="flex justify-between font-semibold">
                  <span>Balance Due</span>
                  <span>{formatINR(sale.dueAmountPaise)}</span>
                </div>
              )}
              {paymentSummary && (
                <p className="pt-0.5 text-[10px] text-slate-600">
                  <b>Mode:</b> {paymentSummary}
                </p>
              )}
              {totalSavingsPaise > 0 && !isWholesale && (
                <p className="pt-0.5 text-center text-[10px] font-bold">
                  You Saved {formatINR(totalSavingsPaise)} on MRP!
                </p>
              )}
            </div>

            <p className="mt-2 text-center text-[10px] text-slate-600">
              Computer-generated pharmacy memo • Verify batch &amp; expiry before leaving counter.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
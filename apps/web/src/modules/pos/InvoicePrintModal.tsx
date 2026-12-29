import { formatINR } from '@medicore/shared-utils';
import { Check, Copy, MessageCircle, Printer, X } from 'lucide-react';
import { useState } from 'react';

type PrintLayout = 'A4' | '80MM' | '58MM';
const PRINT_LAYOUT_STORAGE_KEY = 'medicore_preferred_print_layout';

function getInitialLayout(): PrintLayout {
  try {
    const saved = localStorage.getItem(PRINT_LAYOUT_STORAGE_KEY);
    if (saved === 'A4' || saved === '80MM' || saved === '58MM') return saved;
  } catch {
    // Ignore storage errors (for example, browser privacy settings).
  }
  return 'A4';
}

function formatDateIN(value: unknown): string {
  if (!value) return '-';
  const date = value instanceof Date ? value : new Date(value as string | number);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

function formatDateTimeIN(value: unknown): string {
  if (!value) return '-';
  const date = value instanceof Date ? value : new Date(value as string | number);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString('en-IN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

function formatExpiryMMYY(value: unknown): string {
  if (!value) return '-';
  const date = value instanceof Date ? value : new Date(value as string | number);
  if (Number.isNaN(date.getTime())) return String(value);
  return `${String(date.getMonth() + 1).padStart(2, '0')}/${String(date.getFullYear()).slice(-2)}`;
}

function textOrDash(value: unknown): string {
  if (value === null || value === undefined || value === '') return '-';
  return String(value);
}

function normalizeWhatsAppPhone(phone: string): string {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 10) return `91${digits}`;
  if (digits.length === 11 && digits.startsWith('0')) return `91${digits.slice(1)}`;
  return digits;
}

const ONES = [
  '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
  'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
  'Seventeen', 'Eighteen', 'Nineteen',
];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function twoDigitWords(value: number): string {
  if (value < 20) return ONES[value] || '';
  return `${TENS[Math.floor(value / 10)]}${value % 10 ? ` ${ONES[value % 10]}` : ''}`;
}

function numberToIndianWords(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return 'Zero';
  let number = Math.floor(value);
  if (number > 999999999) return String(number);

  const parts: string[] = [];
  const crore = Math.floor(number / 10000000);
  number %= 10000000;
  const lakh = Math.floor(number / 100000);
  number %= 100000;
  const thousand = Math.floor(number / 1000);
  number %= 1000;
  const hundred = Math.floor(number / 100);
  const remainder = number % 100;

  if (crore) parts.push(`${numberToIndianWords(crore)} Crore`);
  if (lakh) parts.push(`${twoDigitWords(lakh)} Lakh`);
  if (thousand) parts.push(`${twoDigitWords(thousand)} Thousand`);
  if (hundred) parts.push(`${ONES[hundred]} Hundred`);
  if (remainder) parts.push(twoDigitWords(remainder));
  return parts.join(' ');
}

function amountInWords(amountPaise: number): string {
  const safeAmount = Math.max(0, Math.round(amountPaise || 0));
  const rupees = Math.floor(safeAmount / 100);
  const paise = safeAmount % 100;
  const rupeeWords = `${numberToIndianWords(rupees)} Rupees`;
  return paise ? `${rupeeWords} and ${numberToIndianWords(paise)} Paise Only` : `${rupeeWords} Only`;
}

function getLineAmount(item: any): number {
  return item.taxSnapshot?.lineTotalPaise ?? item.lineTotalPaise ?? item.amountPaise ?? 0;
}

function getTaxRateLabel(item: any): string {
  const rateBps = item.taxSnapshot?.rateBps;
  if (typeof rateBps !== 'number') return '-';
  return `${(rateBps / 100).toFixed(rateBps % 100 === 0 ? 0 : 2)}%`;
}

export function InvoicePrintModal({ sale, onClose }: { sale: any; onClose: () => void }) {
  const [layout, setLayout] = useState<PrintLayout>(getInitialLayout);
  const [showWaPrompt, setShowWaPrompt] = useState(false);
  const [waPhoneInput, setWaPhoneInput] = useState(
    () => String(sale?.customerSnapshot?.phone || sale?.customerPhone || sale?.wholesaleSnapshot?.phone || ''),
  );
  const [copied, setCopied] = useState(false);

  if (!sale) return null;

  function changeLayout(next: PrintLayout) {
    setLayout(next);
    try {
      localStorage.setItem(PRINT_LAYOUT_STORAGE_KEY, next);
    } catch {
      // Ignore storage errors.
    }
  }

  const pharm = sale.pharmacySnapshot ?? {};
  const cust = sale.customerSnapshot ?? {};
  const rx = sale.prescriptionSnapshot;
  const ws = sale.wholesaleSnapshot;
  const pharmacist = sale.pharmacistSnapshot ?? {};
  const isWholesale = sale.saleType === 'WHOLESALE';
  const isCancelled = sale.status === 'CANCELLED';
  const isRxSale = !isWholesale && sale.purchaseBasis === 'PRESCRIPTION_PROVIDED' && Boolean(rx);

  const items: any[] = Array.isArray(sale.items) ? sale.items : [];
  const totalDiscountPaise = items.reduce((sum, item) => sum + (item.discountPaise ?? 0), 0);
  const totalMrpPaise = items.reduce(
    (sum, item) => sum + (item.mrpPaise ?? 0) * (item.quantity ?? 0),
    0,
  );
  const totalSavingsPaise = Math.max(0, totalMrpPaise - (sale.grandTotalPaise ?? 0));
  const cgstTotal = items.reduce((sum, item) => sum + (item.taxSnapshot?.cgstPaise ?? 0), 0);
  const sgstTotal = items.reduce((sum, item) => sum + (item.taxSnapshot?.sgstPaise ?? 0), 0);
  const igstTotal = items.reduce((sum, item) => sum + (item.taxSnapshot?.igstPaise ?? 0), 0);
  const totalTaxPaise = items.reduce(
    (sum, item) => sum + (item.taxSnapshot?.totalTaxPaise ?? 0),
    0,
  );

  const displayLicenses = isWholesale
    ? pharm.wholesaleLicenseNos?.length
      ? pharm.wholesaleLicenseNos
      : pharm.drugLicenseNos
    : pharm.drugLicenseNos;

  const paymentSummary = (sale.payments ?? []).length > 0
    ? (sale.payments as any[])
        .map((payment) => `${payment.method} (${formatINR(payment.amountPaise)})`)
        .join(', ')
    : null;

  const invoiceDate = sale.createdAt ?? sale.invoiceDate ?? sale.date;
  const invoiceNumber = sale.invoiceNumber ?? sale.memoNumber ?? sale.memoNo ?? '-';
  const memoNumber = sale.memoNumber ?? sale.memoNo ?? sale.invoiceNumber ?? '-';
  const registerSerial = rx?.prescriptionRegisterSerialNo ?? sale.prescriptionRegisterSerialNo;
  const patientName = rx?.patientName ?? sale.patientSnapshot?.name ?? cust.patientName;
  const prescriberName = rx?.prescriberName ?? sale.doctorSnapshot?.name;
  const prescriberRegNo = rx?.prescriberRegNo ?? sale.doctorSnapshot?.registrationNumber;
  const pharmacistName = rx?.pharmacistName ?? pharmacist.name ?? pharmacist.legalName;
  const pharmacistRegNo = rx?.pharmacistRegNo ?? pharmacist.registrationNumber;
  const pharmacistDisplay = pharmacistName
    ? `${pharmacistName}${pharmacistRegNo ? ` (Reg: ${pharmacistRegNo})` : ''}`
    : '';
  const footerText = pharm.invoiceFooterText ?? pharm.termsAndConditions;
  const billHeading = isWholesale
    ? `WHOLESALE ${sale.documentTitle || 'TAX INVOICE'}`
    : sale.documentTitle || 'CASH MEMO / TAX INVOICE';

  const savedCustomerPhone = String(cust.phone || sale.customerPhone || ws?.phone || '').trim();
  const netAmountPaise = sale.netAmountPaise ?? sale.grandTotalPaise ?? 0;

  function buildWhatsAppBillText(): string {
    const lines: string[] = [];
    lines.push(`*${pharm.legalName || 'MEDICORE Pharmacy'}*`);
    const pharmPhone = pharm.phone || pharm.mobile;
    if (pharmPhone) lines.push(`Phone: ${pharmPhone}`);
    if (pharm.gstin) lines.push(`GSTIN: ${pharm.gstin}`);
    lines.push('------------------------');
    if (isCancelled) lines.push('*[CANCELLED INVOICE]*');
    lines.push(`*${billHeading}*`);
    lines.push(`Invoice: ${invoiceNumber}`);
    lines.push(`Date: ${formatDateTimeIN(invoiceDate)}`);
    if (isWholesale && ws?.businessName) {
      lines.push(`Buyer: ${ws.businessName}`);
    } else if (patientName || cust.name) {
      lines.push(`Customer: ${patientName || cust.name}`);
    }
    if (isRxSale && prescriberName) {
      lines.push(`Doctor: ${prescriberName}`);
    }
    lines.push('------------------------');
    lines.push('*Medicines:*');
    items.forEach((item, idx) => {
      const exp = formatExpiryMMYY(item.expiryDate);
      const batch = item.batchNumber ? `B:${item.batchNumber}` : '';
      const meta = [batch, exp !== '-' ? `Exp:${exp}` : ''].filter(Boolean).join(' ');
      lines.push(
        `${idx + 1}. ${textOrDash(item.productName)} × ${textOrDash(item.quantity)} — *${formatINR(getLineAmount(item))}*${meta ? ` (${meta})` : ''}`,
      );
    });
    lines.push('------------------------');
    if (totalDiscountPaise > 0) lines.push(`Discount: -${formatINR(totalDiscountPaise)}`);
    if (totalTaxPaise > 0) lines.push(`Total GST: ${formatINR(totalTaxPaise)}`);
    lines.push(`*Net Amount: ${formatINR(netAmountPaise)}*`);
    lines.push(`Paid: ${formatINR(sale.paidAmountPaise ?? 0)}`);
    if ((sale.dueAmountPaise ?? 0) > 0) {
      lines.push(`*Balance Due: ${formatINR(sale.dueAmountPaise)}*`);
    }
    if (paymentSummary) lines.push(`Mode: ${paymentSummary}`);
    if (totalSavingsPaise > 0 && !isWholesale) {
      lines.push(`You Saved *${formatINR(totalSavingsPaise)}* on MRP!`);
    }
    lines.push('------------------------');
    lines.push('Thank you! Get well soon.');
    return lines.join('\n');
  }

  function openWhatsApp(phoneRaw?: string) {
    const text = buildWhatsAppBillText();
    const intl = normalizeWhatsAppPhone(phoneRaw ?? '');
    const url = intl
      ? `https://wa.me/${intl}?text=${encodeURIComponent(text)}`
      : `https://wa.me/?text=${encodeURIComponent(text)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  function handleWhatsAppClick() {
    if (normalizeWhatsAppPhone(savedCustomerPhone)) {
      openWhatsApp(savedCustomerPhone);
    } else {
      setShowWaPrompt((prev) => !prev);
    }
  }

  async function handleCopyBillText() {
    try {
      await navigator.clipboard.writeText(buildWhatsAppBillText());
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback ignored if clipboard permission denied
    }
  }

  const dynamicPrintCss =
    layout === 'A4'
      ? `@media print {
          @page { size: A4 portrait; margin: 7mm; }
          html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; }
          body * { visibility: hidden !important; }
          #medicore-print-root, #medicore-print-root * { visibility: visible !important; }
          #medicore-print-root { position: absolute !important; left: 0 !important; top: 0 !important; width: 100% !important; max-width: none !important; margin: 0 !important; padding: 0 !important; border: 0 !important; border-radius: 0 !important; box-shadow: none !important; font-size: 8px !important; line-height: 1.25 !important; }
          #medicore-print-root table { width: 100% !important; table-layout: fixed !important; border-collapse: collapse !important; }
          #medicore-print-root th, #medicore-print-root td { padding: 3px 2px !important; overflow-wrap: anywhere !important; }
          #medicore-print-root thead { display: table-header-group; }
          #medicore-print-root tr, #medicore-print-root .print-avoid-break { break-inside: avoid !important; page-break-inside: avoid !important; }
          .no-print { display: none !important; }
        }`
      : layout === '80MM'
        ? `@media print {
            @page { size: 80mm auto; margin: 2mm; }
            html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; }
            body * { visibility: hidden !important; }
            #medicore-print-root, #medicore-print-root * { visibility: visible !important; }
            #medicore-print-root { position: absolute !important; left: 0 !important; top: 0 !important; width: 76mm !important; max-width: 76mm !important; margin: 0 !important; padding: 2mm !important; border: 0 !important; box-shadow: none !important; font-size: 9px !important; line-height: 1.28 !important; }
            #medicore-print-root .thermal-hide { display: none !important; }
            .no-print { display: none !important; }
          }`
        : `@media print {
            @page { size: 58mm auto; margin: 1.5mm; }
            html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; }
            body * { visibility: hidden !important; }
            #medicore-print-root, #medicore-print-root * { visibility: visible !important; }
            #medicore-print-root { position: absolute !important; left: 0 !important; top: 0 !important; width: 54mm !important; max-width: 54mm !important; margin: 0 !important; padding: 1.5mm !important; border: 0 !important; box-shadow: none !important; font-size: 8px !important; line-height: 1.22 !important; }
            #medicore-print-root .thermal-hide { display: none !important; }
            .no-print { display: none !important; }
          }`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
      <style>{dynamicPrintCss}</style>
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl">
        {/* Existing print toolbar and saved paper-size preference are retained. */}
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
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleWhatsAppClick}
              className="inline-flex items-center gap-1.5 rounded-lg bg-green-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-green-700"
              title={savedCustomerPhone ? `Send bill to ${savedCustomerPhone}` : 'Share bill on WhatsApp'}
            >
              <MessageCircle className="h-3.5 w-3.5" />
              {savedCustomerPhone ? 'WhatsApp Bill' : 'Share WhatsApp'}
            </button>
            <button
              type="button"
              onClick={handleCopyBillText}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Copied' : 'Copy Text'}
            </button>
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
              aria-label="Close invoice preview"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Optional Walk-in WhatsApp Number Bar */}
        {showWaPrompt && (
          <div className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-green-200 bg-green-50 px-5 py-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-green-900">Walk-in WhatsApp No:</span>
              <input
                type="tel"
                value={waPhoneInput}
                onChange={(e) => setWaPhoneInput(e.target.value)}
                placeholder="10-digit mobile number"
                className="w-44 rounded-lg border border-green-300 bg-white px-2.5 py-1 text-xs text-slate-900 focus:border-green-600 focus:outline-none"
              />
              <button
                type="button"
                disabled={!normalizeWhatsAppPhone(waPhoneInput)}
                onClick={() => openWhatsApp(waPhoneInput)}
                className="rounded-lg bg-green-600 px-3 py-1 font-semibold text-white hover:bg-green-700 disabled:opacity-50"
              >
                Send to Number
              </button>
            </div>
            <button
              type="button"
              onClick={() => openWhatsApp('')}
              className="font-semibold text-green-800 underline hover:text-green-950"
            >
              Or pick contact in WhatsApp →
            </button>
          </div>
        )}

        {/* Printable document preview. Existing retail/wholesale data is preserved. */}
        <div className="flex-1 overflow-auto bg-slate-100 p-6">
          <div
            id="medicore-print-root"
            className={`mx-auto bg-white text-slate-900 shadow-sm ${
              layout === 'A4'
                ? 'max-w-[210mm] rounded-lg border p-6 text-[10px]'
                : layout === '80MM'
                  ? 'w-[80mm] border p-3 text-[10px] leading-tight'
                  : 'w-[58mm] border p-2 text-[9px] leading-tight'
            }`}
          >
            {isCancelled && (
              <div className="mb-2 border-2 border-rose-600 bg-rose-50 py-1 text-center text-xs font-extrabold uppercase tracking-wider text-rose-700">
                CANCELLED INVOICE {sale.cancellationCreditNoteNumber ? `• CN: ${sale.cancellationCreditNoteNumber}` : ''}
              </div>
            )}

            {/* Pharmacy identity and licence header */}
            <div className="print-avoid-break border-b-2 border-slate-700 pb-2 text-center">
              <p className={`${layout === 'A4' ? 'text-base' : 'text-xs'} font-extrabold uppercase tracking-wide`}>
                {pharm.legalName || 'MEDICORE Pharmacy'}
              </p>
              {(pharm.businessDescription || pharm.pharmacyType) && (
                <p className="font-semibold">{pharm.businessDescription || pharm.pharmacyType}</p>
              )}
              <p className="font-semibold">
                {[pharm.addressLine1, pharm.addressLine2, pharm.city, pharm.district, pharm.state, pharm.pinCode]
                  .filter(Boolean)
                  .join(', ') || pharm.address || ''}
              </p>
              <p>
                {[
                  pharm.phone ? `Phone: ${pharm.phone}` : '',
                  pharm.mobile ? `Mobile: ${pharm.mobile}` : '',
                  pharm.email ? `Email: ${pharm.email}` : '',
                ].filter(Boolean).join(' | ')}
              </p>
              <p className="font-semibold">
                {displayLicenses?.length > 0
                  ? `${isWholesale ? 'Wholesale Drug Licence' : 'Retail Drug Licence'}: ${displayLicenses.join(', ')}`
                  : ''}
                {pharm.gstin ? `  |  GSTIN: ${pharm.gstin}` : ''}
              </p>
              {pharm.stateCode && <p>State Code: {pharm.stateCode}</p>}
              <p className="mt-1 border-y border-slate-500 py-1 font-extrabold uppercase tracking-wide">
                {billHeading}
              </p>
            </div>

            {/* Memo, invoice number, date/time and party information. */}
            <div className="print-avoid-break mt-2 grid grid-cols-2 gap-x-3 gap-y-1 border-b border-dashed border-slate-500 pb-2">
              <p><b>Memo No:</b> {textOrDash(memoNumber)}</p>
              <p className="text-right"><b>Invoice No:</b> {textOrDash(invoiceNumber)}</p>
              <p><b>Date:</b> {formatDateIN(invoiceDate)}</p>
              <p className="text-right"><b>Time:</b> {invoiceDate ? new Date(invoiceDate).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true }) : '-'}</p>
              {!isWholesale && (
                <>
                  <p><b>Patient / Customer:</b> {textOrDash(patientName || cust.name)}</p>
                  <p className="text-right"><b>Mobile:</b> {textOrDash(cust.phone || sale.customerPhone)}</p>
                  {(cust.statutoryAddress || cust.address) && (
                    <p className="col-span-2"><b>Address:</b> {cust.statutoryAddress || cust.address}</p>
                  )}
                </>
              )}
              {isWholesale && ws && (
                <>
                  <p className="col-span-2"><b>Buyer:</b> {textOrDash(ws.businessName)} ({textOrDash(ws.buyerType)})</p>
                  <p className="col-span-2"><b>Address:</b> {textOrDash(ws.address)}</p>
                  {ws.gstin && <p><b>Buyer GSTIN:</b> {ws.gstin}</p>}
                  {ws.stateCode && <p><b>Place of Supply:</b> {ws.stateCode}</p>}
                  {ws.drugLicenses?.length > 0 && (
                    <p className="col-span-2">
                      <b>Buyer Drug Licence:</b>{' '}
                      {ws.drugLicenses.map((license: any) => `${license.formType}:${license.licenseNumber}`).join(', ')}
                    </p>
                  )}
                  {ws.signedOrderRef && <p><b>Order Ref:</b> {ws.signedOrderRef}</p>}
                  {ws.competentPersonName && <p><b>Competent Person:</b> {ws.competentPersonName}</p>}
                </>
              )}
              {!isWholesale && isRxSale && (
                <>
                  <p><b>Doctor:</b> {textOrDash(prescriberName)}</p>
                  {prescriberRegNo && <p className="text-right"><b>Reg. No:</b> {prescriberRegNo}</p>}
                  {registerSerial && <p className="col-span-2"><b>Prescription Register No:</b> {registerSerial}</p>}
                </>
              )}
              {sale.deliveryType && <p className="col-span-2"><b>Delivery:</b> {sale.deliveryType}</p>}
            </div>

            {/* Prescription and pharmacist information is retail-only; never shown on wholesale invoices. */}
            {isRxSale && (
              <div className="print-avoid-break mt-2 grid grid-cols-2 gap-x-3 gap-y-1 border-b border-dashed border-slate-500 pb-2">
                <p><b>Patient:</b> {textOrDash(rx.patientName)}</p>
                <p><b>Prescriber:</b> {textOrDash(rx.prescriberName)}</p>
                {rx.prescriberRegNo && <p><b>Doctor Reg.:</b> {rx.prescriberRegNo}</p>}
                {registerSerial && <p><b>Rx Register Serial:</b> {registerSerial}</p>}
                <p className="col-span-2"><b>Dispensed / Checked by:</b> {textOrDash(pharmacistDisplay || rx.pharmacistName)}</p>
              </div>
            )}

            {/* A4 item register-style grid */}
            {layout === 'A4' ? (
              <table className="mt-2 w-full border-collapse text-left text-[8px] leading-tight">
                <thead>
                  <tr className="border-y border-slate-700 bg-slate-100">
                    <th className="w-[4%] px-1 py-1 text-left">Qty</th>
                    <th className="w-[17%] px-1 py-1">Product Name</th>
                    <th className="w-[4%] px-1 py-1">Sch.</th>
                    <th className="w-[6%] px-1 py-1">HSN</th>
                    <th className="w-[6%] px-1 py-1">Pack</th>
                    <th className="w-[8%] px-1 py-1">Mfg.</th>
                    <th className="w-[9%] px-1 py-1">Batch</th>
                    <th className="w-[6%] px-1 py-1">Expiry</th>
                    <th className="w-[7%] px-1 py-1 text-right">Old MRP</th>
                    <th className="w-[7%] px-1 py-1 text-right">MRP</th>
                    <th className="w-[6%] px-1 py-1 text-right">Disc.</th>
                    <th className="w-[7%] px-1 py-1 text-right">GST</th>
                    <th className="w-[13%] px-1 py-1 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item: any, index: number) => (
                    <tr key={item._id || index} className="border-b border-slate-300 align-top">
                      <td className="px-1 py-1">{textOrDash(item.quantity)}</td>
                      <td className="px-1 py-1">
                        <div className="font-bold">{textOrDash(item.productName)}</div>
                        {item.genericName && <div>{item.genericName}</div>}
                      </td>
                      <td className="px-1 py-1">{textOrDash(item.schedule || item.regulatorySchedule)}</td>
                      <td className="px-1 py-1">{textOrDash(item.taxSnapshot?.hsnSacCode || item.hsnSacCode)}</td>
                      <td className="px-1 py-1">{textOrDash(item.packSize || item.pack || item.unit)}</td>
                      <td className="px-1 py-1">{textOrDash(item.manufacturer || item.manufacturerName)}</td>
                      <td className="px-1 py-1 break-all">{textOrDash(item.batchNumber)}</td>
                      <td className="px-1 py-1">{formatExpiryMMYY(item.expiryDate)}</td>
                      <td className="px-1 py-1 text-right">{formatINR(item.oldMrpPaise ?? item.mrpPaise ?? 0)}</td>
                      <td className="px-1 py-1 text-right">{formatINR(item.mrpPaise ?? 0)}</td>
                      <td className="px-1 py-1 text-right">{formatINR(item.discountPaise ?? 0)}</td>
                      <td className="px-1 py-1 text-right">
                        <div>{getTaxRateLabel(item)}</div>
                        <div>{formatINR(item.taxSnapshot?.totalTaxPaise ?? 0)}</div>
                      </td>
                      <td className="px-1 py-1 text-right font-bold">{formatINR(getLineAmount(item))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <div className="mt-2 divide-y divide-dashed border-b border-dashed border-slate-500 pb-2">
                {items.map((item: any, index: number) => (
                  <div key={item._id || index} className="py-1.5">
                    <div className="break-words font-bold">{textOrDash(item.productName)}</div>
                    <div className="break-words text-[9px] text-slate-600">
                      Qty: {textOrDash(item.quantity)} | Sch: {textOrDash(item.schedule || item.regulatorySchedule)} | Pack: {textOrDash(item.packSize || item.pack || item.unit)}
                    </div>
                    <div className="break-words text-[9px] text-slate-600">
                      Mfr: {textOrDash(item.manufacturer || item.manufacturerName)} | Batch: {textOrDash(item.batchNumber)} | Exp: {formatExpiryMMYY(item.expiryDate)}
                    </div>
                    <div className="flex justify-between gap-2">
                      <span>
                        MRP {formatINR(item.mrpPaise ?? 0)}
                        {(item.discountPaise ?? 0) > 0 ? ` | Disc ${formatINR(item.discountPaise)}` : ''}
                      </span>
                      <span className="font-bold">{formatINR(getLineAmount(item))}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Tax, discount, rounding, payment and net amount summary */}
            <div className="print-avoid-break mt-2 space-y-0.5 border-b border-dashed border-slate-500 pb-2">
              <div className="flex justify-between">
                <span>Taxable Value / Subtotal</span>
                <span>{formatINR(sale.subtotalPaise ?? 0)}</span>
              </div>
              {totalDiscountPaise > 0 && (
                <div className="flex justify-between">
                  <span>Total Discount</span>
                  <span>-{formatINR(totalDiscountPaise)}</span>
                </div>
              )}
              {cgstTotal > 0 && <div className="flex justify-between"><span>CGST</span><span>{formatINR(cgstTotal)}</span></div>}
              {sgstTotal > 0 && <div className="flex justify-between"><span>SGST</span><span>{formatINR(sgstTotal)}</span></div>}
              {igstTotal > 0 && <div className="flex justify-between"><span>IGST</span><span>{formatINR(igstTotal)}</span></div>}
              {totalTaxPaise > 0 && (
                <div className="flex justify-between"><span>Total GST</span><span>{formatINR(totalTaxPaise)}</span></div>
              )}
              <div className="flex justify-between">
                <span>Grand Total</span>
                <span>{formatINR(sale.grandTotalPaise ?? 0)}</span>
              </div>
              {(sale.roundOffPaise ?? 0) !== 0 && (
                <div className="flex justify-between"><span>Round Off</span><span>{formatINR(sale.roundOffPaise)}</span></div>
              )}
              <div className="flex justify-between border-t border-slate-500 pt-1 text-sm font-extrabold">
                <span>NET AMOUNT</span>
                <span>{formatINR(netAmountPaise)}</span>
              </div>
              <div className="flex justify-between"><span>Paid</span><span>{formatINR(sale.paidAmountPaise ?? 0)}</span></div>
              {sale.dueAmountPaise > 0 && (
                <div className="flex justify-between font-semibold"><span>Balance Due</span><span>{formatINR(sale.dueAmountPaise)}</span></div>
              )}
              {paymentSummary && (
                <p className="pt-0.5 text-[9px] text-slate-600"><b>Payment Mode:</b> {paymentSummary}</p>
              )}
              <p className="pt-1 text-[9px] font-semibold">
                Amount in words: {amountInWords(netAmountPaise)}
              </p>
              {totalSavingsPaise > 0 && !isWholesale && (
                <p className="pt-1 text-center text-[10px] font-bold">You Saved {formatINR(totalSavingsPaise)} on MRP!</p>
              )}
            </div>

            {/* Footer & Signatory */}
            <div className="print-avoid-break mt-2 grid grid-cols-2 gap-2 text-[9px]">
              <div>
                {footerText ? (
                  <p className="whitespace-pre-wrap">{footerText}</p>
                ) : (
                  <>
                    <p>Goods once sold are subject to applicable pharmacy return rules.</p>
                    <p>Please check medicines, batch and expiry before leaving the counter.</p>
                  </>
                )}
                <p className="mt-1 font-semibold">E. &amp; O.E.</p>
              </div>
              <div className="flex min-h-12 flex-col items-end justify-end text-right">
                {(pharmacistName || isRxSale) && (
                  <p className="mb-1">{textOrDash(pharmacistName || rx?.pharmacistName)}</p>
                )}
                <div className="w-32 border-t border-slate-700 pt-1 text-center">
                  <p className="font-semibold">{pharm.legalName ? `For ${pharm.legalName}` : 'Authorised Signatory'}</p>
                  <p>Sign of Qualified Person</p>
                  {pharmacistRegNo && <p>Reg. No: {pharmacistRegNo}</p>}
                </div>
              </div>
            </div>
            <p className="mt-2 text-center text-[9px] text-slate-600">
              Computer-generated pharmacy memo • {isWholesale ? 'Wholesale supply' : 'Retail sale'} • Keep this bill for reference.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
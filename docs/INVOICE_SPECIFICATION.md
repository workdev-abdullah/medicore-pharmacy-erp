# MEDICORE — Final Invoice & Cash Memo Specification

Implemented in `apps/server/src/modules/sales/sale.models.ts` and `apps/web/src/modules/pos/InvoicePrintModal.tsx`:
- **Header**: Legal pharmacy name, branch name/code, address, contact phone, Retail Drug Licence number(s), GSTIN & state code, legal title (`TAX INVOICE`, `BILL OF SUPPLY`, or `CASH MEMO`), unique FY invoice number, date & time.
- **Customer Block**: Customer Name, Mobile Number, Purchase Basis (no DOB/gender/age/diagnosis). Buyer GSTIN / Rule 65(4) address printed only when applicable.
- **Prescription Block**: Rendered ONLY for `PRESCRIPTION_PROVIDED` sales (Patient Name, Prescriber Name & Reg No, Rx Register Serial No, Responsible Registered Pharmacist Name & Reg No). Self-purchase receipts NEVER display a fake or N/A doctor.
- **Item Table**: Quantity, Medicine Name, Strength/Formulation, Manufacturer, Batch Number, Expiry Date, HSN, MRP, Selling Price, Discount, Taxable Value, GST Rate, CGST/SGST/IGST, Line Amount. Multi-batch allocations display each batch slice explicitly.
- **Print Formats**: A4 Invoice, 80mm Thermal Receipt, and 58mm Thermal Receipt (multi-line wrapped so zero critical batch/expiry details are omitted).

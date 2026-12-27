export type SaleType = 'RETAIL' | 'WHOLESALE' | 'ONLINE';
export type InvoiceDocType = 'RETAIL' | 'WHOLESALE' | 'CREDIT_NOTE' | 'DEBIT_NOTE';
export type PurchaseBasis = 'PRESCRIPTION_PROVIDED' | 'SELF_PURCHASE_NO_PRESCRIPTION' | 'WHOLESALE_B2B';
export type TaxMode = 'INCLUSIVE' | 'EXCLUSIVE';
export type TaxTreatment = 'TAXABLE' | 'EXEMPT' | 'NIL_RATED' | 'NON_GST';
export type SupplyType = 'B2B' | 'B2C' | 'EXPORT' | 'SEZ' | 'STOCK_TRANSFER';
export type GstScope = 'INTRA_STATE' | 'INTER_STATE' | 'NONE';
export type GstRegistrationStatus = 'REGISTERED' | 'UNREGISTERED' | 'COMPOSITION';
export type PaymentDirection = 'IN' | 'OUT';
export type PaymentMethod = 'CASH' | 'UPI' | 'CARD' | 'BANK_TRANSFER' | 'CHEQUE' | 'CREDIT_NOTE';
export type PaymentEntryType = 'PAYMENT' | 'REFUND' | 'REVERSAL' | 'ADVANCE';
export type CustomerType = 'RETAIL' | 'WHOLESALE';
export type WholesaleBuyerType = 'RETAIL_PHARMACY' | 'WHOLESALE_DISTRIBUTOR' | 'HOSPITAL' | 'CLINIC' | 'INSTITUTION';
export type LicenseVerificationStatus = 'PENDING' | 'VERIFIED' | 'EXPIRED' | 'REJECTED';
export type AccountingStatus = 'NOT_POSTED' | 'POSTED' | 'EXCLUDED';
export type CashRegisterStatus = 'OPEN' | 'CLOSED';
export type HandoverStatus = 'PENDING_HANDOVER' | 'HANDED_OVER';

export type MedicineClassification =
  | 'NON_PRESCRIPTION'
  | 'SCHEDULE_H'
  | 'SCHEDULE_H1'
  | 'SCHEDULE_X'
  | 'NDPS_CONTROLLED'
  | 'PROHIBITED_BANNED_WITHDRAWN'
  | 'LICENCE_RESTRICTED'
  | 'UNKNOWN';

export type LegalScheduleFlag = 'OTC' | 'H' | 'H1' | 'H2' | 'X' | 'NDPS' | 'C' | 'C1' | 'K' | 'BANNED' | 'UNKNOWN';
export type RegulatoryRuleStatus = 'EFFECTIVE' | 'FUTURE_DATED' | 'DRAFT' | 'SUPERSEDED';
export type PrescriberVerificationStatus = 'UNVERIFIED' | 'VERIFIED' | 'REJECTED';
export type PatientIdentitySource = 'SELF_PURCHASE' | 'PRESCRIPTION' | 'STAFF_VERIFIED';

export type OnlineOrderStatus =
  | 'PENDING_ACCEPTANCE'
  | 'PENDING_PHARMACIST_VERIFICATION'
  | 'CONFIRMED_READY_FOR_PICKUP'
  | 'COMPLETED'
  | 'CANCELLED'
  | 'REJECTED';

export type ReservationStatus =
  | 'ACTIVE'
  | 'PARTIALLY_FULFILLED'
  | 'FULFILLED'
  | 'CANCELLED'
  | 'REJECTED'
  | 'EXPIRED';

export type DisposalSourceState = 'DAMAGED' | 'EXPIRED' | 'QUARANTINED';

export type InventoryMovementType =
  | 'OPENING_STOCK'
  | 'PURCHASE_RECEIPT'
  | 'PURCHASE_RETURN'
  | 'RETAIL_SALE'
  | 'WHOLESALE_SALE'
  | 'SALE_CANCELLATION_RESTOCK'
  | 'SALES_RETURN_QUARANTINE'
  | 'QUARANTINE_RELEASED'
  | 'QUARANTINE_MARKED_DAMAGED'
  | 'RESERVATION_CREATED'
  | 'RESERVATION_RELEASED'
  | 'RESERVATION_FULFILLED'
  | 'STOCK_MARKED_DAMAGED'
  | 'DAMAGED_DISPOSAL'
  | 'EXPIRED_STOCK_SWEPT'
  | 'EXPIRED_DISPOSAL'
  | 'QUARANTINE_DISPOSAL'
  | 'TRANSFER_OUT'
  | 'TRANSFER_IN'
  | 'AUTHORIZED_ADJUSTMENT';

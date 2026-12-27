import { z } from 'zod';

export const objectIdSchema = z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid MongoDB ObjectId');
export const paiseSchema = z.number().int().min(0);
export const positivePaiseSchema = z.number().int().min(1);
export const idempotencyKeySchema = z
  .string()
  .trim()
  .min(16, 'Idempotency-Key must be at least 16 characters')
  .max(128, 'Idempotency-Key must be at most 128 characters')
  .regex(/^[A-Za-z0-9._:-]+$/, 'Idempotency-Key contains invalid characters');

export const indianGstinSchema = z
  .string().trim().toUpperCase()
  .regex(/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/, 'Invalid Indian GSTIN');

export const indianMobileSchema = z
  .string()
  .trim()
  .min(10, 'Valid Indian mobile number is required')
  .max(16, 'Mobile number too long')
  .regex(/^(\+?91[\s-]?)?[0]?[6-9]\d{9}$/, 'Enter a valid 10-digit Indian mobile number (with or without +91)');

export const paymentMethodEnum = z.enum(['CASH', 'UPI', 'CARD', 'BANK_TRANSFER', 'CHEQUE']);
export const legalScheduleFlagEnum = z.enum(['OTC', 'H', 'H1', 'H2', 'X', 'NDPS', 'C', 'C1', 'K', 'BANNED', 'UNKNOWN']);
export const medicineClassificationEnum = z.enum([
  'NON_PRESCRIPTION',
  'SCHEDULE_H',
  'SCHEDULE_H1',
  'SCHEDULE_X',
  'NDPS_CONTROLLED',
  'PROHIBITED_BANNED_WITHDRAWN',
  'LICENCE_RESTRICTED',
  'UNKNOWN',
]);
export const purchaseBasisEnum = z.enum(['PRESCRIPTION_PROVIDED', 'SELF_PURCHASE_NO_PRESCRIPTION', 'WHOLESALE_B2B']);

export const loginSchema = z.object({
  email: z.string().trim().email().toLowerCase(),
  password: z.string().min(6),
});

export const createProductSchema = z.object({
  name: z.string().trim().min(2).max(150),
  genericName: z.string().trim().max(150).optional(),
  strengthFormulation: z.string().trim().max(100).optional(),
  sku: z.string().trim().toUpperCase().min(2).max(40),
  barcode: z.string().trim().max(60).optional(),
  hsnSacCode: z.string().trim().max(20).default('3004'),
  manufacturerId: z.string().trim().min(1).max(100).default('DEFAULT_MFR'),
  manufacturer: z.string().trim().max(100).optional(),
  category: z.string().trim().max(60).default('Medicine'),
  classification: medicineClassificationEnum.default('UNKNOWN'),
  scheduleFlags: z.array(legalScheduleFlagEnum).default(['UNKNOWN']),
  prescriptionRequired: z.boolean().default(false),
  retailSaleRestricted: z.boolean().default(false),
  pharmacistSupervisionRequired: z.boolean().default(false),
  separateH1RegisterRequired: z.boolean().default(false),
  scheduleXDuplicateRetentionRequired: z.boolean().default(false),
  ndpsControlled: z.boolean().default(false),
  scheduleCPurchaserAddressRequired: z.boolean().default(false),
  qrTrackAndTraceRequired: z.boolean().default(false),
  alcoholPercentVv: z.number().min(0).max(100).optional(),
  packVolumeMl: z.number().min(0).optional(),
  activeIngredients: z.array(z.string().trim().min(1)).default([]),
  regulatoryRuleCodes: z.array(z.string().trim().min(1)).default([]),
  regulatoryVerified: z.boolean().default(false),
  taxRateBps: z.number().int().min(0).max(2800).default(1200),
  taxTreatment: z.enum(['TAXABLE', 'EXEMPT', 'NIL_RATED', 'NON_GST']).default('TAXABLE'),
  mrpPaise: paiseSchema,
  defaultRetailPricePaise: paiseSchema,
  defaultWholesalePricePaise: paiseSchema,
  reorderLevel: z.number().int().min(0).default(10),
});

export const updateProductSchema = createProductSchema.partial().extend({
  isActive: z.boolean().optional(),
});

export const createManufacturerSchema = z.object({
  code: z.string().trim().toUpperCase().min(2).max(40),
  name: z.string().trim().min(2).max(150),
  licenseNo: z.string().trim().max(80).optional(),
  address: z.string().trim().max(300).optional(),
});

export const adjustStockSchema = z.object({
  productId: objectIdSchema,
  manufacturerId: z.string().trim().min(1).max(100).optional(),
  batchNumber: z.string().trim().toUpperCase().min(1),
  expiryDate: z.string().min(4),
  qtyDelta: z.number().int().refine((n) => n !== 0, 'qtyDelta cannot be 0'),
  unitCostPaise: paiseSchema.optional(),
  mrpPaise: paiseSchema.optional(),
  reason: z.string().trim().min(2).max(200),
});

export const transferStockSchema = z.object({
  destinationBranchId: objectIdSchema,
  batchId: objectIdSchema,
  quantity: z.number().int().min(1),
  reason: z.string().trim().min(2).max(200),
});

export const createReservationSchema = z.object({
  productId: objectIdSchema,
  batchId: objectIdSchema,
  quantity: z.number().int().min(1),
  referenceType: z.enum(['ONLINE_ORDER', 'WHOLESALE_ORDER', 'MANUAL']).default('MANUAL'),
  referenceId: objectIdSchema.optional(),
  customerId: objectIdSchema.optional(),
  expiresInMinutes: z.number().int().min(5).max(10080).default(60),
});

export const fulfillReservationSchema = z.object({ quantity: z.number().int().min(1) });

export const cancelReservationSchema = z.object({
  status: z.enum(['CANCELLED', 'REJECTED']).default('CANCELLED'),
  reason: z.string().trim().min(2).max(200),
});

export const disposeStockSchema = z.object({
  batchId: objectIdSchema,
  sourceState: z.enum(['DAMAGED', 'EXPIRED', 'QUARANTINED']),
  quantity: z.number().int().min(1),
  disposalMethod: z.string().trim().min(2).max(100),
  reason: z.string().trim().min(2).max(200),
});

export const quarantineDispositionSchema = z.object({
  batchId: objectIdSchema,
  quantity: z.number().int().min(1),
  action: z.enum(['RELEASE_TO_SELLABLE', 'MARK_DAMAGED']),
  reason: z.string().trim().min(2).max(200),
});

export const createSupplierSchema = z.object({
  name: z.string().trim().min(2).max(150),
  phone: z.string().trim().min(6).max(20),
  email: z.string().trim().email().optional().or(z.literal('')),
  gstin: indianGstinSchema.optional().or(z.literal('')),
  drugLicenseNo: z.string().trim().max(80).optional(),
  stateCode: z.string().trim().regex(/^[0-9]{2}$/).default('19'),
  address: z.string().trim().max(300).optional(),
  creditDays: z.number().int().min(0).default(30),
});

export const createPurchaseSchema = z.object({
  supplierId: objectIdSchema,
  supplierInvoiceNo: z.string().trim().min(1).max(60),
  invoiceDate: z.string().optional(),
  paidAmountPaise: paiseSchema.default(0),
  paymentMethod: paymentMethodEnum.default('BANK_TRANSFER'),
  items: z.array(z.object({
    productId: objectIdSchema,
    manufacturerId: z.string().trim().min(1).max(100).optional(),
    batchNumber: z.string().trim().toUpperCase().min(1),
    expiryDate: z.string().min(4),
    mfgDate: z.string().optional(),
    mfgLicenseNo: z.string().trim().max(80).optional(),
    quantity: z.number().int().min(1),
    unitCostPaise: paiseSchema,
    mrpPaise: paiseSchema,
    retailPricePaise: paiseSchema.optional(),
    wholesalePricePaise: paiseSchema.optional(),
  })).min(1),
});

export const createPurchaseReturnSchema = z.object({
  reason: z.string().trim().min(2).max(200),
  items: z.array(z.object({
    productId: objectIdSchema,
    batchNumber: z.string().trim().toUpperCase().min(1),
    quantity: z.number().int().min(1),
  })).min(1),
});

export const createCustomerSchema = z.object({
  name: z.string().trim().min(2).max(150),
  type: z.enum(['RETAIL', 'WHOLESALE']).default('RETAIL'),
  phone: z.string().trim().max(20).optional().or(z.literal('')),
  email: z.string().trim().email().optional().or(z.literal('')),
  gstin: indianGstinSchema.optional().or(z.literal('')),
  stateCode: z.string().trim().regex(/^[0-9]{2}$/).default('19'),
  address: z.string().trim().max(300).optional(),
  creditLimitPaise: paiseSchema.default(0),
});

export const createWholesaleBuyerSchema = z.object({
  businessName: z.string().trim().min(2).max(180),
  buyerType: z.enum(['RETAIL_PHARMACY', 'WHOLESALE_DISTRIBUTOR', 'HOSPITAL', 'CLINIC', 'INSTITUTION']),
  contactPerson: z.string().trim().min(2).max(120),
  phone: indianMobileSchema,
  email: z.string().trim().email().optional().or(z.literal('')),
  address: z.string().trim().min(4).max(300),
  stateCode: z.string().trim().regex(/^[0-9]{2}$/).default('19'),
  gstin: indianGstinSchema.optional().or(z.literal('')),
  drugLicenses: z.array(z.object({
    formType: z.string().trim().min(2).max(40),
    licenseNumber: z.string().trim().min(3).max(80),
    validUntil: z.string().min(4),
  })).default([]),
  creditLimitPaise: paiseSchema.default(0),
  creditDays: z.number().int().min(0).max(180).default(30),
  defaultDiscountBps: z.number().int().min(0).max(5000).default(0),
});

export const verifyWholesaleBuyerLicenseSchema = z.object({
  licenseVerificationStatus: z.enum(['VERIFIED', 'REJECTED', 'EXPIRED']),
  notes: z.string().trim().max(300).optional(),
});

export const createWholesalePriceListSchema = z.object({
  name: z.string().trim().min(2).max(120),
  buyerId: objectIdSchema.optional(),
  items: z.array(z.object({
    productId: objectIdSchema,
    minOrderQty: z.number().int().min(1).default(1),
    unitPricePaise: paiseSchema,
    tiers: z.array(z.object({
      minQty: z.number().int().min(1),
      unitPricePaise: paiseSchema,
    })).default([]),
  })).min(1),
});

export const createPrescriberSchema = z.object({
  fullName: z.string().trim().min(2).max(150),
  registrationAuthority: z.string().trim().max(120).optional(),
  registrationNumber: z.string().trim().max(60).optional(),
  professionalAddress: z.string().trim().max(300).optional(),
  qualification: z.string().trim().max(100).optional(),
  specialty: z.string().trim().max(100).optional(),
  clinicAffiliation: z.string().trim().max(150).optional(),
});

export const verifyPrescriberSchema = z.object({
  verificationStatus: z.enum(['VERIFIED', 'REJECTED']),
  registrationAuthority: z.string().trim().max(120).optional(),
  registrationNumber: z.string().trim().max(60).optional(),
  professionalAddress: z.string().trim().max(300).optional(),
  notes: z.string().trim().max(300).optional(),
});

export const createPharmacistSchema = z.object({
  fullLegalName: z.string().trim().min(2).max(150),
  statePharmacyCouncil: z.string().trim().min(2).max(120),
  registrationNumber: z.string().trim().min(2).max(60),
  qualification: z.string().trim().min(2).max(100),
  linkedUserId: objectIdSchema.optional(),
  assignedBranchIds: z.array(objectIdSchema).default([]),
  validUntil: z.string().optional(),
});

export const saleTenderSchema = z.object({
  method: paymentMethodEnum,
  amountPaise: positivePaiseSchema,
});

export const physicalPrescriptionCheckSchema = z.object({
  physicalPrescriptionChecked: z.literal(true),
  prescriptionRefNo: z.string().trim().min(2).max(80).optional(),
  prescriptionDate: z.string().min(4),
  prescriberId: objectIdSchema.optional(),
  doctorName: z.string().trim().min(2).max(150),
  doctorAddress: z.string().trim().max(300).optional(),
  doctorRegistrationAuthority: z.string().trim().max(120).optional(),
  doctorRegistrationNumber: z.string().trim().max(60).optional(),
  patientId: objectIdSchema.optional(),
  patientName: z.string().trim().min(2).max(150).optional(),
  patientAddress: z.string().trim().max(300).optional(),
  pharmacistId: objectIdSchema,
  pharmacistAttestation: z.string().trim().min(4).max(300).default('Physical prescription inspected and verified by Registered Pharmacist'),
  repeatDispensingAllowed: z.boolean().default(false),
  maxRepeatsAllowed: z.number().int().min(0).max(12).default(0),
});

export const createSaleSchema = z.object({
  saleType: z.enum(['RETAIL', 'WHOLESALE']).default('RETAIL'),
  purchaseBasis: purchaseBasisEnum.optional(),
  taxMode: z.enum(['INCLUSIVE', 'EXCLUSIVE']).default('INCLUSIVE'),
  deliveryMode: z.enum(['COUNTER_IMMEDIATE', 'COUNTER_PENDING_HANDOVER']).default('COUNTER_IMMEDIATE'),
  customerId: objectIdSchema.optional(),
  customerName: z.string().trim().min(2).max(150).optional(),
  customerPhone: indianMobileSchema.optional(),
  statutoryPurchaserAddress: z.string().trim().max(300).optional(),
  physicalPrescription: physicalPrescriptionCheckSchema.optional(),
  wholesaleBuyerId: objectIdSchema.optional(),
  wholesaleSignedOrderRef: z.string().trim().min(2).max(80).optional(),
  competentPersonName: z.string().trim().min(2).max(150).optional(),
  paymentMethod: paymentMethodEnum.default('CASH'),
  paidAmountPaise: paiseSchema.optional(),
  payments: z.array(saleTenderSchema).optional(),
  allowAdvance: z.boolean().default(false),
  cartDiscountPaise: paiseSchema.default(0),
  items: z.array(z.object({
    productId: objectIdSchema,
    batchId: objectIdSchema.optional(),
    quantity: z.number().int().min(1),
    unitPricePaise: paiseSchema.optional(),
    priceOverrideReason: z.string().trim().min(3).max(200).optional(),
    discountPaise: paiseSchema.default(0),
  })).min(1),
});

export const cancelSaleSchema = z.object({
  reason: z.string().trim().min(2).max(200),
  refundMethod: paymentMethodEnum.default('CASH'),
  refundAmountPaise: paiseSchema.optional(),
});

export const createSaleReturnSchema = z.object({
  reason: z.string().trim().min(2).max(200),
  refundMethod: paymentMethodEnum.default('CASH'),
  refundAmountPaise: paiseSchema.optional(),
  items: z.array(z.object({
    saleLineId: objectIdSchema.optional(),
    productId: objectIdSchema,
    batchId: objectIdSchema,
    quantity: z.number().int().min(1),
  })).min(1),
});

export const settleRefundLiabilitySchema = z.object({
  method: paymentMethodEnum,
  amountPaise: positivePaiseSchema,
  notes: z.string().trim().max(200).optional(),
});

export const collectCustomerPaymentSchema = z.object({
  method: paymentMethodEnum,
  amountPaise: positivePaiseSchema,
  allowAdvance: z.boolean().default(false),
  allocations: z.array(z.object({ saleId: objectIdSchema, amountPaise: positivePaiseSchema })).optional(),
});

export const paySupplierSchema = z.object({
  method: paymentMethodEnum,
  amountPaise: positivePaiseSchema,
  allowAdvance: z.boolean().default(false),
  allocations: z.array(z.object({ purchaseId: objectIdSchema, amountPaise: positivePaiseSchema })).optional(),
});

export const createGstRuleSchema = z.object({
  hsnSacPrefix: z.string().trim().max(20).optional(),
  taxTreatment: z.enum(['TAXABLE', 'EXEMPT', 'NIL_RATED', 'NON_GST']).optional(),
  supplyType: z.enum(['B2B', 'B2C', 'EXPORT', 'SEZ', 'STOCK_TRANSFER']).optional(),
  rateBps: z.number().int().min(0).max(2800),
  priority: z.number().int().min(0).max(1000).default(10),
  effectiveFrom: z.string().optional(),
  effectiveTo: z.string().optional(),
});

export const createRegulatoryRuleSchema = z.object({
  code: z.string().trim().toUpperCase().min(3).max(80),
  title: z.string().trim().min(3).max(180),
  description: z.string().trim().min(4).max(500),
  status: z.enum(['EFFECTIVE', 'FUTURE_DATED', 'DRAFT', 'SUPERSEDED']).default('EFFECTIVE'),
  gazetteNotificationRef: z.string().trim().min(2).max(120),
  gazetteDate: z.string().min(4),
  effectiveFrom: z.string().min(4),
  effectiveTo: z.string().optional(),
  matchIngredients: z.array(z.string().trim().min(1)).default([]),
  matchRuleCodes: z.array(z.string().trim().min(1)).default([]),
  classification: medicineClassificationEnum,
  scheduleFlags: z.array(legalScheduleFlagEnum).default([]),
  prescriptionRequired: z.boolean().default(false),
  separateH1RegisterRequired: z.boolean().default(false),
  scheduleXDuplicateRetentionRequired: z.boolean().default(false),
  ndpsControlled: z.boolean().default(false),
  qrTrackAndTraceRequired: z.boolean().default(false),
});

export const openRegisterSchema = z.object({
  registerId: z.string().trim().min(1).default('POS-01'),
  openingCashPaise: paiseSchema,
});

export const closeRegisterSchema = z.object({
  registerId: z.string().trim().min(1).default('POS-01'),
  closingCashPaise: paiseSchema,
  varianceReason: z.string().trim().max(300).optional(),
  notes: z.string().trim().max(300).optional(),
});

export const registerAdjustmentSchema = z.object({
  sessionId: objectIdSchema,
  direction: z.enum(['IN', 'OUT']),
  amountPaise: positivePaiseSchema,
  reason: z.string().trim().min(4).max(300),
});

export const createExpenseSchema = z.object({
  category: z.string().trim().min(2).max(60),
  description: z.string().trim().min(2).max(200),
  amountPaise: positivePaiseSchema,
  paymentMethod: z.enum(['CASH', 'UPI', 'CARD', 'BANK_TRANSFER']).default('CASH'),
});

export const createOnlineOrderSchema = z.object({
  branchId: objectIdSchema,
  customerName: z.string().trim().min(2).max(150),
  customerPhone: indianMobileSchema,
  fulfillmentType: z.enum(['BRANCH_PICKUP', 'HOME_DELIVERY']).default('BRANCH_PICKUP'),
  deliveryAddress: z.string().trim().max(300).optional(),
  notes: z.string().trim().max(300).optional(),
  items: z.array(z.object({
    productId: objectIdSchema,
    quantity: z.number().int().min(1).max(100),
  })).min(1),
});

export const requestOtpSchema = z.object({ phone: indianMobileSchema });
export const verifyOtpSchema = z.object({
  phone: indianMobileSchema,
  code: z.string().trim().regex(/^[0-9]{6}$/, '6-digit OTP code required'),
});
export const completeOnlineOrderSchema = z.object({
  paymentMethod: paymentMethodEnum.default('CASH'),
  physicalPrescription: physicalPrescriptionCheckSchema.optional(),
});

export const createBranchSchema = z.object({
  name: z.string().trim().min(2).max(120),
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{2,10}$/),
  stateCode: z.string().trim().regex(/^[0-9]{2}$/).default('19'),
  address: z.string().trim().max(300).optional(),
  phone: z.string().trim().max(25).optional(),
  gstin: indianGstinSchema.optional().or(z.literal('')),
  drugLicenseNos: z.array(z.string().trim().min(2)).default([]),
  wholesaleLicenseNos: z.array(z.string().trim().min(2)).default([]),
  hasScheduleXLicense: z.boolean().default(false),
  hasNdpsAuthorization: z.boolean().default(false),
  invoicePrefix: z.string().trim().toUpperCase().max(10).default('INV'),
});

export const createRoleSchema = z.object({
  name: z.string().trim().min(2).max(80),
  slug: z.string().trim().toLowerCase().regex(/^[a-z0-9-]+$/),
  permissions: z.array(z.string().min(3)).min(1),
});

export const createUserSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().toLowerCase(),
  phone: z.string().trim().max(20).optional(),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  roleIds: z.array(objectIdSchema).min(1),
  allowedBranchIds: z.array(objectIdSchema).default([]),
});

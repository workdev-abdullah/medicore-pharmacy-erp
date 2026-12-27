import mongoose, { type Types } from 'mongoose';
import type { Permission, PaymentMethod, PurchaseBasis } from '@medicore/shared-types';
import { allocateDiscountAcrossSlices, reverseGstTaxSnapshotCumulative } from '@medicore/shared-utils';
import { recordAuditLog } from '../../shared/auditLog.js';
import { AppError } from '../../shared/errors/AppError.js';
import { executeIdempotentTransaction } from '../../shared/idempotency.js';
import { allocateInvoiceNumber } from '../../shared/invoiceNumber.service.js';
import { enqueueOutboxEvent } from '../../shared/outbox.js';
import { findActiveProductForOrg } from '../catalog/catalog.queries.js';
import { verifyPhysicalPrescriptionAndWriteRegisters } from '../compliance/compliance.service.js';
import { adjustCustomerBalances, resolveOrCreateRetailCustomer } from '../customers/customer.queries.js';
import { createRefundLiability, recordPaymentAndAllocation } from '../finance/finance.service.js';
import { loadOrgGstEngine } from '../gst/gstRule.model.js';
import { allocateAndDeductForSale, restockFromPreHandoverCancellation, returnGoodsToQuarantine } from '../inventory/inventory.service.js';
import { getActiveOrgAndBranch } from '../org/org.queries.js';
import { evaluateProductRegulatoryRules } from '../regulatory/regulatory.service.js';
import { adjustWholesaleBuyerBalances, assertWholesaleBuyerLicenseValid, findWholesaleBuyerForOrg, resolveWholesalePrice } from '../wholesale/wholesale.service.js';
import { SaleModel, SaleReturnModel } from './sale.models.js';

const STANDARD_MAX_DISCOUNT_BPS = 2000;

export async function createSaleTransactional(params: {
  organizationId: string; branchId: string; userId: string; isOrgOwner: boolean;
  permissions: Permission[]; idempotencyKey?: string; body: any;
}) {
  return executeIdempotentTransaction({
    organizationId: params.organizationId, branchId: params.branchId, operation: 'SALE_CREATE',
    key: params.idempotencyKey, required: true, payload: params.body, statusCodeOnSuccess: 201,
    work: async (session) => {
      const [{ org, branch }, gstEngine] = await Promise.all([
        getActiveOrgAndBranch(params.organizationId, params.branchId, session),
        loadOrgGstEngine(params.organizationId, new Date(), session),
      ]);
      if (!org || !branch) throw AppError.notFound('Organization or Branch not found');

      const isWholesale = params.body.saleType === 'WHOLESALE';
      const now = new Date();

      if (isWholesale && params.body.physicalPrescription) {
        throw AppError.badRequest('Wholesale B2B billing must NOT include patient prescription data');
      }
      if (isWholesale && !params.isOrgOwner && !params.permissions.includes('wholesale.create')) {
        throw AppError.forbidden('Missing permission: wholesale.create');
      }

      let customer = null;
      let wholesaleBuyer = null;

      if (isWholesale) {
        if (!params.body.wholesaleBuyerId) throw AppError.badRequest('Wholesale billing requires wholesaleBuyerId');
        wholesaleBuyer = await findWholesaleBuyerForOrg(params.organizationId, params.body.wholesaleBuyerId, session);
        if (!wholesaleBuyer) throw AppError.notFound('Wholesale buyer not found');
      } else {
        if (!params.body.customerId && (!params.body.customerName?.trim() || !params.body.customerPhone?.trim())) {
          throw AppError.badRequest('Customer Name and Mobile Number are required for retail counter billing');
        }
        customer = await resolveOrCreateRetailCustomer({
          organizationId: params.organizationId, customerId: params.body.customerId,
          customerName: params.body.customerName, customerPhone: params.body.customerPhone,
          defaultStateCode: branch.stateCode, session,
        });
      }

      const placeOfSupply = isWholesale ? (wholesaleBuyer!.stateCode || branch.stateCode) : (customer?.stateCode || branch.stateCode);
      const supplyType = isWholesale && wholesaleBuyer?.gstin ? 'B2B' : 'B2C';
      const canOverrideDiscount = params.isOrgOwner || params.permissions.includes('sales.discount.override');
      const canOverridePrice = params.isOrgOwner || params.permissions.includes('sales.price.override');

      interface PreparedSlice {
        product: any; batch: any; quantity: number; originalUnitPricePaise: number; unitPricePaise: number;
        priceOverrideReason?: string; priceOverrideBy?: string; grossPaise: number; lineDiscountPaise: number; requiresH1Register: boolean;
      }

      const preparedSlices: PreparedSlice[] = [];
      let anyPrescriptionRequired = false;
      let anyRegulatedDrugInWholesale = false;
      let anyScheduleCPurchaserAddressRequired = false;

      for (const reqItem of params.body.items) {
        const product = await findActiveProductForOrg(params.organizationId, reqItem.productId, session);
        if (!product) throw AppError.notFound(`Product ${reqItem.productId} not found or inactive`);

        const reg = await evaluateProductRegulatoryRules(params.organizationId, product as any, now, session);
        if (reg.isBlocked) throw AppError.forbidden(`${product.name}: ${reg.blockReason}`);

        if (reg.ndpsControlled && !branch.hasNdpsAuthorization) {
          throw AppError.forbidden(`${product.name} is NDPS-controlled and blocked by default on branch ${branch.code}`);
        }
        if (reg.scheduleXDuplicateRetentionRequired && !branch.hasScheduleXLicense) {
          throw AppError.forbidden(`${product.name} is Schedule X and blocked by default until verified Form 20F licence is configured`);
        }
        if ((reg.scheduleXDuplicateRetentionRequired || reg.ndpsControlled) && !isWholesale) {
          throw AppError.forbidden(`${product.name} (${reg.mostRestrictiveClassification}) is blocked by default in Release 1`);
        }

        if (reg.prescriptionRequired) { anyPrescriptionRequired = true; anyRegulatedDrugInWholesale = true; }
        if (reg.scheduleCPurchaserAddressRequired) anyScheduleCPurchaserAddressRequired = true;

        let wholesaleListPrice: number | undefined;
        if (isWholesale && wholesaleBuyer) {
          const resolved = await resolveWholesalePrice({
            organizationId: params.organizationId, buyerId: wholesaleBuyer._id as Types.ObjectId,
            productId: product._id as Types.ObjectId, quantity: reqItem.quantity,
            fallbackBatchWholesalePricePaise: product.defaultWholesalePricePaise, session,
          });
          wholesaleListPrice = resolved.unitPricePaise;
        }

        const slices = await allocateAndDeductForSale({
          organizationId: params.organizationId, branchId: params.branchId, productId: String(product._id),
          batchId: reqItem.batchId, quantity: reqItem.quantity, saleType: params.body.saleType, userId: params.userId, session,
        });

        const sliceUnits = slices.map((s) => {
          const authoritativePricePaise = isWholesale ? (wholesaleListPrice ?? s.batch.wholesalePricePaise) : s.batch.retailPricePaise;
          let finalUnitPricePaise = authoritativePricePaise;
          let overrideReason: string | undefined;
          let overrideBy: string | undefined;

          if (reqItem.unitPricePaise !== undefined && reqItem.unitPricePaise !== authoritativePricePaise) {
            if (!canOverridePrice) throw AppError.forbidden(`Price tampering blocked for ${product.name}`);
            if (!reqItem.priceOverrideReason?.trim()) throw AppError.badRequest(`priceOverrideReason required for ${product.name}`);
            finalUnitPricePaise = reqItem.unitPricePaise;
            overrideReason = reqItem.priceOverrideReason.trim();
            overrideBy = params.userId;
          }
          return { slice: s, originalUnitPricePaise: authoritativePricePaise, unitPricePaise: finalUnitPricePaise, priceOverrideReason: overrideReason, priceOverrideBy: overrideBy, grossPaise: finalUnitPricePaise * s.quantity };
        });

        const distributedLineDiscounts = allocateDiscountAcrossSlices(sliceUnits.map((u) => u.grossPaise), reqItem.discountPaise ?? 0);
        for (let i = 0; i < sliceUnits.length; i++) {
          const u = sliceUnits[i]!;
          preparedSlices.push({
            product, batch: u.slice.batch, quantity: u.slice.quantity,
            originalUnitPricePaise: u.originalUnitPricePaise, unitPricePaise: u.unitPricePaise,
            priceOverrideReason: u.priceOverrideReason, priceOverrideBy: u.priceOverrideBy,
            grossPaise: u.grossPaise, lineDiscountPaise: distributedLineDiscounts[i]!, requiresH1Register: reg.separateH1RegisterRequired,
          });
        }
      }

      if (isWholesale && wholesaleBuyer) {
        assertWholesaleBuyerLicenseValid(wholesaleBuyer, anyRegulatedDrugInWholesale);
      }

      let purchaseBasis: PurchaseBasis;
      if (isWholesale) {
        purchaseBasis = 'WHOLESALE_B2B';
      } else if (anyPrescriptionRequired) {
        if (!params.body.physicalPrescription) {
          throw AppError.badRequest('Cart contains Schedule H/H1 medicine(s). Registered Pharmacist physical prescription verification and doctor details are required.');
        }
        purchaseBasis = 'PRESCRIPTION_PROVIDED';
      } else {
        purchaseBasis = params.body.physicalPrescription ? 'PRESCRIPTION_PROVIDED' : 'SELF_PURCHASE_NO_PRESCRIPTION';
      }

      if (!isWholesale && anyScheduleCPurchaserAddressRequired && purchaseBasis === 'SELF_PURCHASE_NO_PRESCRIPTION') {
        if (!params.body.statutoryPurchaserAddress?.trim() && !customer?.address) {
          throw AppError.badRequest('Purchaser address is required under Drugs Rules Rule 65(4) for Schedule C medicine');
        }
      }

      const cartDiscountPaise = params.body.cartDiscountPaise ?? 0;
      const distributedCartDiscounts = allocateDiscountAcrossSlices(preparedSlices.map((s) => s.grossPaise - s.lineDiscountPaise), cartDiscountPaise);
      const totalGrossPaise = preparedSlices.reduce((sum, s) => sum + s.grossPaise, 0);
      const totalDiscountPaise = preparedSlices.reduce((sum, s) => sum + s.lineDiscountPaise, 0) + cartDiscountPaise;

      if (totalGrossPaise > 0 && !canOverrideDiscount && Math.ceil((totalDiscountPaise * 10000) / totalGrossPaise) > STANDARD_MAX_DISCOUNT_BPS) {
        throw AppError.forbidden(`Discount exceeds ${STANDARD_MAX_DISCOUNT_BPS / 100}% cap; requires sales.discount.override`);
      }

      const saleItems = [];
      let subtotalPaise = 0, totalTaxPaise = 0, grandTotalPaise = 0;

      for (let i = 0; i < preparedSlices.length; i++) {
        const s = preparedSlices[i]!;
        const sliceTotalDiscount = s.lineDiscountPaise + distributedCartDiscounts[i]!;
        const taxSnapshot = gstEngine.calculateLine({
          unitPricePaise: s.unitPricePaise, quantity: s.quantity, discountPaise: sliceTotalDiscount,
          taxRateBps: s.product.taxRateBps, taxMode: params.body.taxMode, taxTreatment: s.product.taxTreatment,
          supplyType, branchStateCode: branch.stateCode, placeOfSupplyStateCode: placeOfSupply,
          branchGstin: branch.gstin, customerGstin: isWholesale ? wholesaleBuyer?.gstin : customer?.gstin,
          isBranchCompositionScheme: org.isCompositionScheme, hsnSacCode: s.product.hsnSacCode,
        });
        subtotalPaise += taxSnapshot.taxableValuePaise;
        totalTaxPaise += taxSnapshot.totalTaxPaise;
        grandTotalPaise += taxSnapshot.lineTotalPaise;

        saleItems.push({
          productId: s.product._id, productName: s.product.name, strengthFormulation: s.product.strengthFormulation,
          manufacturer: s.batch.manufacturerName || s.product.manufacturer || s.product.manufacturerId,
          batchId: s.batch._id, batchNumber: s.batch.batchNumber, expiryDate: s.batch.expiryDate,
          quantity: s.quantity, mrpPaise: s.batch.mrpPaise, originalUnitPricePaise: s.originalUnitPricePaise,
          unitPricePaise: s.unitPricePaise,
          ...(s.priceOverrideReason ? { priceOverrideReason: s.priceOverrideReason, priceOverrideBy: s.priceOverrideBy } : {}),
          discountPaise: sliceTotalDiscount, wacAtSalePaise: s.batch.wacPaise, taxSnapshot,
        });

        if (s.priceOverrideReason) {
          await recordAuditLog({ organizationId: params.organizationId, branchId: params.branchId, actorUserId: params.userId, action: 'SALE_PRICE_OVERRIDE', targetType: 'PRODUCT', targetId: String(s.product._id), metadata: { originalUnitPricePaise: s.originalUnitPricePaise, overriddenUnitPricePaise: s.unitPricePaise, reason: s.priceOverrideReason } }, session);
        }
      }

      const rawTenders: Array<{ method: PaymentMethod; amountPaise: number }> =
        params.body.payments && params.body.payments.length > 0
          ? params.body.payments
          : params.body.paidAmountPaise !== undefined
            ? params.body.paidAmountPaise > 0 ? [{ method: params.body.paymentMethod ?? 'CASH', amountPaise: params.body.paidAmountPaise }] : []
            : grandTotalPaise > 0 ? [{ method: params.body.paymentMethod ?? 'CASH', amountPaise: grandTotalPaise }] : [];

      const totalTenderedPaise = rawTenders.reduce((sum, t) => sum + t.amountPaise, 0);
      const overpaymentPaise = Math.max(0, totalTenderedPaise - grandTotalPaise);
      if (overpaymentPaise > 0) {
        if (!params.body.allowAdvance) throw AppError.badRequest(`Total payment (${totalTenderedPaise}) exceeds invoice total (${grandTotalPaise})`);
        if (!isWholesale && !customer) throw AppError.badRequest('Advance overpayment requires a registered customer');
      }

      const appliedToInvoicePaise = Math.min(totalTenderedPaise, grandTotalPaise);
      const dueAmountPaise = grandTotalPaise - appliedToInvoicePaise;

      if (isWholesale && wholesaleBuyer) {
        if (dueAmountPaise > 0 || overpaymentPaise > 0) {
          await adjustWholesaleBuyerBalances({ organizationId: params.organizationId, branchId: params.branchId, buyerId: wholesaleBuyer._id as Types.ObjectId, creditDeltaPaise: dueAmountPaise, advanceDeltaPaise: overpaymentPaise, enforceCreditLimit: true, session });
        }
      } else if (dueAmountPaise > 0) {
        if (!customer) throw AppError.badRequest('Credit sales require a registered customer');
        await adjustCustomerBalances({ organizationId: params.organizationId, branchId: params.branchId, customerId: customer._id as Types.ObjectId, creditDeltaPaise: dueAmountPaise, advanceDeltaPaise: overpaymentPaise, enforceCreditLimit: true, session });
      } else if (overpaymentPaise > 0 && customer) {
        await adjustCustomerBalances({ organizationId: params.organizationId, branchId: params.branchId, customerId: customer._id as Types.ObjectId, advanceDeltaPaise: overpaymentPaise, session });
      }

      const saleId = new mongoose.Types.ObjectId();
      const invoiceNumber = await allocateInvoiceNumber({ organizationId: org._id as any, branchId: branch._id as any, branchCode: branch.code, docType: isWholesale ? 'WHOLESALE' : 'RETAIL', session });

      let prescriptionSnapshot = undefined;
      if (!isWholesale && params.body.physicalPrescription) {
        prescriptionSnapshot = await verifyPhysicalPrescriptionAndWriteRegisters({
          organizationId: params.organizationId, branchId: params.branchId, branchCode: branch.code,
          userId: params.userId, isOrgOwner: params.isOrgOwner, permissions: params.permissions,
          saleId, invoiceNumber, customerName: customer?.name || params.body.customerName || 'Walk-in Customer',
          customerPhone: customer?.phoneNormalized || params.body.customerPhone,
          physicalPrescription: params.body.physicalPrescription,
          dispensedItems: preparedSlices.map((s) => ({
            productId: s.product._id, drugName: s.product.name, strengthFormulation: s.product.strengthFormulation,
            manufacturer: s.batch.manufacturerName || s.product.manufacturer || s.product.manufacturerId,
            batchNumber: s.batch.batchNumber, expiryDate: s.batch.expiryDate, quantity: s.quantity, requiresH1Register: s.requiresH1Register,
          })),
          session,
        });
      }

      const effectiveGstin = branch.gstin || org.gstin;
      const documentTitle: 'TAX INVOICE' | 'BILL OF SUPPLY' | 'CASH MEMO' = effectiveGstin && !org.isCompositionScheme ? 'TAX INVOICE' : org.isCompositionScheme ? 'BILL OF SUPPLY' : 'CASH MEMO';
      const handoverStatus = params.body.deliveryMode === 'COUNTER_PENDING_HANDOVER' ? 'PENDING_HANDOVER' : 'HANDED_OVER';

      const [sale] = await SaleModel.create([{
        _id: saleId, organizationId: org._id, branchId: branch._id, invoiceNumber, documentTitle,
        saleType: params.body.saleType, purchaseBasis, handoverStatus,
        ...(handoverStatus === 'HANDED_OVER' ? { handedOverAt: now, handedOverBy: params.userId } : {}),
        pharmacySnapshot: { legalName: org.legalName, branchName: branch.name, branchCode: branch.code, address: branch.address, phone: branch.phone, gstin: effectiveGstin, stateCode: branch.stateCode, drugLicenseNos: branch.drugLicenseNos ?? [], wholesaleLicenseNos: branch.wholesaleLicenseNos ?? [], isCompositionScheme: Boolean(org.isCompositionScheme) },
        customerId: customer?._id,
        customerSnapshot: isWholesale && wholesaleBuyer
          ? { customerCode: wholesaleBuyer.buyerCode, name: wholesaleBuyer.businessName, phone: wholesaleBuyer.phoneNormalized, gstin: wholesaleBuyer.gstin, stateCode: wholesaleBuyer.stateCode, statutoryAddress: wholesaleBuyer.address }
          : { customerCode: customer?.customerCode, name: customer?.name || params.body.customerName || 'Walk-in Customer', phone: customer?.phoneNormalized || params.body.customerPhone, gstin: customer?.gstin, stateCode: placeOfSupply, statutoryAddress: params.body.statutoryPurchaserAddress || (anyScheduleCPurchaserAddressRequired ? customer?.address : undefined) },
        ...(prescriptionSnapshot ? { prescriptionSnapshot } : {}),
        ...(isWholesale && wholesaleBuyer ? { wholesaleBuyerId: wholesaleBuyer._id, wholesaleSnapshot: { buyerCode: wholesaleBuyer.buyerCode, businessName: wholesaleBuyer.businessName, buyerType: wholesaleBuyer.buyerType, address: wholesaleBuyer.address, gstin: wholesaleBuyer.gstin, stateCode: wholesaleBuyer.stateCode, drugLicenses: wholesaleBuyer.drugLicenses, signedOrderRef: params.body.wholesaleSignedOrderRef, competentPersonName: params.body.competentPersonName } } : {}),
        items: saleItems, cartDiscountPaise, subtotalPaise, totalTaxPaise, roundingPaise: 0, grandTotalPaise,
        paymentTenders: rawTenders, paidAmountPaise: appliedToInvoicePaise, changeReturnedPaise: 0, dueAmountPaise,
        refundedAmountPaise: 0, refundLiabilityPaise: 0, createdBy: params.userId,
      }], { session });

      let invoiceRemainingToAllocate = appliedToInvoicePaise;
      for (const tender of rawTenders) {
        const forInvoice = Math.min(tender.amountPaise, invoiceRemainingToAllocate);
        const forAdvance = tender.amountPaise - forInvoice;
        if (forInvoice > 0) {
          await recordPaymentAndAllocation({ organizationId: params.organizationId, branchId: params.branchId, direction: 'IN', entryType: 'PAYMENT', method: tender.method, amountPaise: forInvoice, targetType: 'SALE', targetId: sale!._id as Types.ObjectId, customerId: customer?._id as Types.ObjectId | undefined, userId: params.userId, session });
          invoiceRemainingToAllocate -= forInvoice;
        }
        if (forAdvance > 0) {
          await recordPaymentAndAllocation({ organizationId: params.organizationId, branchId: params.branchId, direction: 'IN', entryType: 'ADVANCE', method: tender.method, amountPaise: forAdvance, customerId: customer?._id as Types.ObjectId | undefined, userId: params.userId, session });
        }
      }

      await enqueueOutboxEvent({ organizationId: org._id as any, branchId: branch._id as any, aggregateType: 'SALE', aggregateId: sale!._id as any, eventType: isWholesale ? 'WHOLESALE_SALE_COMPLETED' : 'SALE_COMPLETED', payload: { invoiceNumber, grandTotalPaise, saleType: params.body.saleType, purchaseBasis } }, session);
      return sale!;
    },
  });
}

export async function completeSaleHandoverTransactional(params: { organizationId: string; branchId: string; saleId: string; userId: string; idempotencyKey?: string; }) {
  return executeIdempotentTransaction({
    organizationId: params.organizationId, branchId: params.branchId, operation: `SALE_HANDOVER:${params.saleId}`,
    key: params.idempotencyKey, required: true, payload: { saleId: params.saleId }, statusCodeOnSuccess: 200,
    work: async (session) => {
      const sale = await SaleModel.findOne({ _id: params.saleId, organizationId: params.organizationId, branchId: params.branchId, status: 'COMPLETED' }).session(session);
      if (!sale) throw AppError.notFound('Completed sale not found');
      if (sale.handoverStatus === 'HANDED_OVER') throw AppError.conflict('Sale goods already handed over');
      sale.handoverStatus = 'HANDED_OVER'; sale.handedOverAt = new Date(); sale.handedOverBy = params.userId as any;
      await sale.save({ session });
      await enqueueOutboxEvent({ organizationId: params.organizationId, branchId: params.branchId, aggregateType: 'SALE', aggregateId: sale._id as Types.ObjectId, eventType: 'SALE_HANDED_OVER', payload: { invoiceNumber: sale.invoiceNumber } }, session);
      return sale;
    },
  });
}

export async function cancelSaleTransactional(params: { organizationId: string; branchId: string; saleId: string; userId: string; idempotencyKey?: string; body: { reason: string; refundMethod: PaymentMethod; refundAmountPaise?: number }; }) {
  return executeIdempotentTransaction({
    organizationId: params.organizationId, branchId: params.branchId, operation: `SALE_CANCEL:${params.saleId}`,
    key: params.idempotencyKey, required: true, payload: params.body, statusCodeOnSuccess: 200,
    work: async (session) => {
      const [sale, { branch }] = await Promise.all([
        SaleModel.findOne({ _id: params.saleId, organizationId: params.organizationId, branchId: params.branchId, status: 'COMPLETED' }).session(session),
        getActiveOrgAndBranch(params.organizationId, params.branchId, session),
      ]);
      if (!sale || !branch) throw AppError.notFound('Completed sale not found');
      if (sale.handoverStatus !== 'PENDING_HANDOVER') throw AppError.badRequest('Goods already handed over; use POST /sales/:saleId/returns so returned stock enters quarantine');
      if (await SaleReturnModel.countDocuments({ saleId: sale._id }).session(session) > 0) throw AppError.badRequest('Cannot cancel sale with existing returns');

      const maxRefundablePaise = Math.max(0, sale.paidAmountPaise - sale.refundedAmountPaise - sale.refundLiabilityPaise);
      const refundPaidNowPaise = params.body.refundAmountPaise ?? maxRefundablePaise;
      if (refundPaidNowPaise > maxRefundablePaise) throw AppError.badRequest('Refund exceeds refundable amount');
      const unpaidRefundLiabilityPaise = maxRefundablePaise - refundPaidNowPaise;

      for (const item of sale.items) {
        await restockFromPreHandoverCancellation({ organizationId: params.organizationId, branchId: params.branchId, productId: item.productId, batchId: item.batchId, quantity: item.quantity, saleId: sale._id as Types.ObjectId, reason: params.body.reason, userId: params.userId, session });
      }
      if (sale.dueAmountPaise > 0) {
        if (sale.wholesaleBuyerId) await adjustWholesaleBuyerBalances({ organizationId: params.organizationId, branchId: params.branchId, buyerId: sale.wholesaleBuyerId, creditDeltaPaise: -sale.dueAmountPaise, session });
        else if (sale.customerId) await adjustCustomerBalances({ organizationId: params.organizationId, branchId: params.branchId, customerId: sale.customerId, creditDeltaPaise: -sale.dueAmountPaise, session });
      }
      const creditNoteNumber = await allocateInvoiceNumber({ organizationId: params.organizationId, branchId: params.branchId, branchCode: branch.code, docType: 'CREDIT_NOTE', session });
      if (refundPaidNowPaise > 0) {
        await recordPaymentAndAllocation({ organizationId: params.organizationId, branchId: params.branchId, direction: 'OUT', entryType: 'REFUND', method: params.body.refundMethod, amountPaise: refundPaidNowPaise, targetType: 'SALE', targetId: sale._id as Types.ObjectId, allocatedPaise: -refundPaidNowPaise, customerId: sale.customerId as Types.ObjectId | undefined, userId: params.userId, session });
      }
      if (unpaidRefundLiabilityPaise > 0) {
        await createRefundLiability({ organizationId: params.organizationId, branchId: params.branchId, saleId: sale._id as Types.ObjectId, customerId: sale.customerId as Types.ObjectId | undefined, amountPaise: unpaidRefundLiabilityPaise, reason: `Unpaid refund balance from cancellation of ${sale.invoiceNumber}`, userId: params.userId, session });
      }
      sale.status = 'CANCELLED'; sale.dueAmountPaise = 0; sale.refundedAmountPaise += refundPaidNowPaise; sale.refundLiabilityPaise += unpaidRefundLiabilityPaise;
      sale.cancelledAt = new Date(); sale.cancellationReason = params.body.reason; sale.cancellationCreditNoteNumber = creditNoteNumber;
      await sale.save({ session });
      await enqueueOutboxEvent({ organizationId: params.organizationId, branchId: params.branchId, aggregateType: 'SALE', aggregateId: sale._id as Types.ObjectId, eventType: 'SALE_CANCELLED', payload: { invoiceNumber: sale.invoiceNumber, creditNoteNumber, refundPaidNowPaise } }, session);
      return sale;
    },
  });
}

export async function createSaleReturnTransactional(params: {
  organizationId: string; branchId: string; saleId: string; userId: string; idempotencyKey?: string;
  body: { reason: string; refundMethod: PaymentMethod; refundAmountPaise?: number; items: Array<{ saleLineId?: string; productId: string; batchId: string; quantity: number }>; };
}) {
  return executeIdempotentTransaction({
    organizationId: params.organizationId, branchId: params.branchId, operation: `SALE_RETURN:${params.saleId}`,
    key: params.idempotencyKey, required: true, payload: params.body, statusCodeOnSuccess: 201,
    work: async (session) => {
      const [sale, { branch }] = await Promise.all([
        SaleModel.findOne({ _id: params.saleId, organizationId: params.organizationId, branchId: params.branchId, status: 'COMPLETED' }).session(session),
        getActiveOrgAndBranch(params.organizationId, params.branchId, session),
      ]);
      if (!sale || !branch) throw AppError.notFound('Completed sale not found');
      const priorReturns = await SaleReturnModel.find({ saleId: sale._id, organizationId: params.organizationId, branchId: params.branchId }).session(session).lean();
      const prevByLine = new Map<string, number>();
      for (const pr of priorReturns) for (const i of pr.items) { const k = i.saleLineId ? String(i.saleLineId) : `${String(i.productId)}:${String(i.batchId)}`; prevByLine.set(k, (prevByLine.get(k) ?? 0) + i.quantityReturned); }
      const creditNoteNumber = await allocateInvoiceNumber({ organizationId: params.organizationId, branchId: params.branchId, branchCode: branch.code, docType: 'CREDIT_NOTE', session });

      const returnLines = []; let totalReturnPaise = 0; const seen = new Map<string, number>();
      for (const reqItem of params.body.items) {
        const candidates = reqItem.saleLineId ? sale.items.filter((i) => String(i._id) === reqItem.saleLineId) : sale.items.filter((i) => String(i.productId) === reqItem.productId && String(i.batchId) === reqItem.batchId);
        if (candidates.length === 0) throw AppError.badRequest('Item not found on original sale');
        let rem = reqItem.quantity;
        for (const origLine of candidates) {
          if (rem <= 0) break;
          const lk = String(origLine._id); const fk = `${String(origLine.productId)}:${String(origLine.batchId)}`;
          const priorQty = (prevByLine.get(lk) ?? prevByLine.get(fk) ?? 0) + (seen.get(lk) ?? 0);
          const avail = origLine.quantity - priorQty; if (avail <= 0) continue;
          const take = Math.min(avail, rem); seen.set(lk, (seen.get(lk) ?? 0) + take);
          const rev = reverseGstTaxSnapshotCumulative(origLine.taxSnapshot, origLine.quantity, priorQty, take);
          const amt = Math.abs(rev.lineTotalPaise); totalReturnPaise += amt;
          returnLines.push({ saleLineId: origLine._id, productId: origLine.productId, productName: origLine.productName, batchId: origLine.batchId, batchNumber: origLine.batchNumber, quantityReturned: take, reversedTaxSnapshot: rev, returnAmountPaise: amt });
          rem -= take;
        }
        if (rem > 0) throw AppError.badRequest('Return quantity exceeds remaining returnable quantity');
      }

      const creditReversedPaise = Math.min(sale.dueAmountPaise, totalReturnPaise);
      const maxRefundable = Math.min(totalReturnPaise - creditReversedPaise, Math.max(0, sale.paidAmountPaise - sale.refundedAmountPaise - sale.refundLiabilityPaise));
      const refundPaidPaise = params.body.refundAmountPaise ?? maxRefundable;
      if (refundPaidPaise > maxRefundable) throw AppError.badRequest('Refund exceeds maximum refundable amount');
      const refundLiabilityPaise = maxRefundable - refundPaidPaise;

      const [saleReturn] = await SaleReturnModel.create([{ organizationId: params.organizationId, branchId: params.branchId, saleId: sale._id, originalInvoiceNumber: sale.invoiceNumber, creditNoteNumber, customerId: sale.customerId, wholesaleBuyerId: sale.wholesaleBuyerId, items: returnLines, totalReturnPaise, creditReversedPaise, refundPaidPaise, refundLiabilityPaise, refundMethod: params.body.refundMethod, reason: params.body.reason, createdBy: params.userId }], { session });
      for (const rl of returnLines) await returnGoodsToQuarantine({ organizationId: params.organizationId, branchId: params.branchId, productId: rl.productId, batchId: rl.batchId, quantity: rl.quantityReturned, returnId: saleReturn!._id as Types.ObjectId, reason: params.body.reason, userId: params.userId, session });
      if (creditReversedPaise > 0) {
        sale.dueAmountPaise = Math.max(0, sale.dueAmountPaise - creditReversedPaise);
        if (sale.wholesaleBuyerId) await adjustWholesaleBuyerBalances({ organizationId: params.organizationId, branchId: params.branchId, buyerId: sale.wholesaleBuyerId, creditDeltaPaise: -creditReversedPaise, session });
        else if (sale.customerId) await adjustCustomerBalances({ organizationId: params.organizationId, branchId: params.branchId, customerId: sale.customerId, creditDeltaPaise: -creditReversedPaise, session });
      }
      if (refundPaidPaise > 0) {
        sale.refundedAmountPaise += refundPaidPaise;
        await recordPaymentAndAllocation({ organizationId: params.organizationId, branchId: params.branchId, direction: 'OUT', entryType: 'REFUND', method: params.body.refundMethod, amountPaise: refundPaidPaise, targetType: 'SALE', targetId: sale._id as Types.ObjectId, allocatedPaise: -refundPaidPaise, customerId: sale.customerId as Types.ObjectId | undefined, userId: params.userId, session });
      }
      if (refundLiabilityPaise > 0) {
        sale.refundLiabilityPaise += refundLiabilityPaise;
        await createRefundLiability({ organizationId: params.organizationId, branchId: params.branchId, saleId: sale._id as Types.ObjectId, saleReturnId: saleReturn!._id as Types.ObjectId, customerId: sale.customerId as Types.ObjectId | undefined, amountPaise: refundLiabilityPaise, reason: `Unpaid return refund ${creditNoteNumber}`, userId: params.userId, session });
      }
      await sale.save({ session });
      await enqueueOutboxEvent({ organizationId: params.organizationId, branchId: params.branchId, aggregateType: 'SALE_RETURN', aggregateId: saleReturn!._id as Types.ObjectId, eventType: 'SALE_RETURNED', payload: { originalInvoiceNumber: sale.invoiceNumber, creditNoteNumber, totalReturnPaise } }, session);
      return saleReturn!;
    },
  });
}

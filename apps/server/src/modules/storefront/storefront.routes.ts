import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import mongoose, { type Types } from 'mongoose';
import { Router, type Request } from 'express';
import { normalizePhoneNumber } from '@medicore/shared-utils';
import { completeOnlineOrderSchema, createOnlineOrderSchema, requestOtpSchema, verifyOtpSchema } from '@medicore/shared-validation';
import { getEnv } from '../../config/env.js';
import { authenticate, requireBranchAccess, requirePermission } from '../../middlewares/authenticate.js';
import { validateRequest } from '../../middlewares/validate.js';
import { AppError } from '../../shared/errors/AppError.js';
import { executeIdempotentTransaction } from '../../shared/idempotency.js';
import { enqueueOutboxEvent } from '../../shared/outbox.js';
import { dispatchCustomerOtp } from '../../shared/providers/otp.provider.js';
import { runInTransaction } from '../../shared/transaction.js';
import { ProductModel } from '../catalog/product.model.js';
import { resolveOrCreateRetailCustomer } from '../customers/customer.queries.js';
import { InventoryBatchModel } from '../inventory/batch.model.js';
import { cancelOrRejectReservation, createReservation } from '../inventory/inventory.service.js';
import { BranchModel } from '../org/branch.model.js';
import { evaluateProductRegulatoryRules } from '../regulatory/regulatory.service.js';
import { SaleModel } from '../sales/sale.models.js';
import { createSaleTransactional } from '../sales/sales.service.js';
import { CustomerOtpModel, OnlineOrderModel } from './order.model.js';

export const storefrontRouter = Router();
export const ordersAdminRouter = Router();

const hashSecret = (v: string) => crypto.createHash('sha256').update(v).digest('hex');

function getCustomerJwtPhone(req: Request): string | null {
  const h = req.headers.authorization;
  if (!h?.startsWith('Bearer ')) return null;
  try {
    const d = jwt.verify(h.slice(7).trim(), getEnv().JWT_ACCESS_SECRET) as { tokenType?: string; phone?: string };
    return d.tokenType === 'customer' && d.phone ? d.phone : null;
  } catch { return null; }
}

async function authorizeCustomerOrderAccess(req: Request, orderIdOrNumber: string) {
  const query = mongoose.Types.ObjectId.isValid(orderIdOrNumber) ? { _id: orderIdOrNumber } : { orderNumber: orderIdOrNumber };
  const order = await OnlineOrderModel.findOne(query).select('+accessTokenHash');
  if (!order) throw AppError.notFound('Order not found');
  const rawToken = (req.headers['x-order-token'] as string | undefined)?.trim();
  const jwtPhone = getCustomerJwtPhone(req);
  if (!(rawToken && hashSecret(rawToken) === order.accessTokenHash) && !(jwtPhone && jwtPhone === order.customerPhoneNormalized)) {
    throw AppError.forbidden('Unauthorized order access');
  }
  return order;
}

storefrontRouter.get('/branches', async (_req, res, next) => {
  try { res.json({ success: true, data: await BranchModel.find({ isActive: true }).select('_id organizationId name code address phone stateCode drugLicenseNos').sort({ name: 1 }).lean() }); } catch (err) { next(err); }
});

storefrontRouter.get('/catalog', async (req, res, next) => {
  try {
    const branchId = (req.query.branchId as string | undefined)?.trim();
    const search = (req.query.search as string | undefined)?.trim();
    const branch = branchId ? await BranchModel.findOne({ _id: branchId, isActive: true }).lean() : await BranchModel.findOne({ isActive: true }).sort({ code: 1 }).lean();
    if (!branch) throw AppError.notFound('No active pharmacy branch available');

    const prodFilter: Record<string, unknown> = {
      organizationId: branch.organizationId, isActive: true, regulatoryVerified: true,
      classification: { $nin: ['PROHIBITED_BANNED_WITHDRAWN', 'SCHEDULE_X', 'NDPS_CONTROLLED', 'UNKNOWN'] },
    };
    if (search) prodFilter.$or = [{ name: { $regex: search, $options: 'i' } }, { genericName: { $regex: search, $options: 'i' } }, { category: { $regex: search, $options: 'i' } }];
    const products = await ProductModel.find(prodFilter).sort({ name: 1 }).limit(100).lean();
    const now = new Date();
    const stockAgg = await InventoryBatchModel.aggregate([
      { $match: { organizationId: branch.organizationId, branchId: branch._id, expiryDate: { $gt: now } } },
      { $group: { _id: '$productId', availableQty: { $sum: { $max: [0, { $subtract: ['$qtyOnHand', '$qtyReserved'] }] } } } },
    ]);
    const availMap = new Map(stockAgg.map((s) => [String(s._id), s.availableQty as number]));

    const items = [];
    for (const p of products) {
      const reg = await evaluateProductRegulatoryRules(String(branch.organizationId), p as any, now);
      if (reg.isBlocked || reg.scheduleXDuplicateRetentionRequired || reg.ndpsControlled) continue;
      const availableQty = availMap.get(String(p._id)) ?? 0;
      items.push({
        id: String(p._id), name: p.name, genericName: p.genericName, strengthFormulation: p.strengthFormulation,
        manufacturer: p.manufacturer || p.manufacturerId, category: p.category,
        mrpPaise: p.mrpPaise, retailPricePaise: p.defaultRetailPricePaise, availableQty, inStock: availableQty > 0,
        prescriptionRequired: reg.prescriptionRequired, scheduleFlags: reg.scheduleFlags, physicalPrescriptionRequiredAtPickup: reg.prescriptionRequired,
      });
    }
    res.json({ success: true, data: { branch: { id: String(branch._id), name: branch.name, code: branch.code, address: branch.address, phone: branch.phone }, items } });
  } catch (err) { next(err); }
});

storefrontRouter.post('/auth/otp/request', validateRequest({ body: requestOtpSchema }), async (req, res, next) => {
  try {
    const phoneNormalized = normalizePhoneNumber(req.body.phone);
    const code = String(crypto.randomInt(100000, 999999));
    await CustomerOtpModel.deleteMany({ phoneNormalized });
    await CustomerOtpModel.create({ phoneNormalized, codeHash: hashSecret(code), expiresAt: new Date(Date.now() + 300_000) });
    const dispatch = await dispatchCustomerOtp(phoneNormalized, code);
    res.json({ success: true, data: { message: 'OTP dispatched', ...dispatch } });
  } catch (err) { next(err); }
});

storefrontRouter.post('/auth/otp/verify', validateRequest({ body: verifyOtpSchema }), async (req, res, next) => {
  try {
    const phoneNormalized = normalizePhoneNumber(req.body.phone);
    const otp = await CustomerOtpModel.findOne({ phoneNormalized, expiresAt: { $gt: new Date() } });
    if (!otp || otp.attempts >= 5) throw AppError.unauthorized('OTP expired or invalid');
    if (otp.codeHash !== hashSecret(req.body.code)) { otp.attempts += 1; await otp.save(); throw AppError.unauthorized('Invalid OTP code'); }
    await CustomerOtpModel.deleteOne({ _id: otp._id });
    const customerToken = jwt.sign({ phone: phoneNormalized, tokenType: 'customer' }, getEnv().JWT_ACCESS_SECRET, { expiresIn: '24h' });
    res.json({ success: true, data: { customerToken, phone: phoneNormalized } });
  } catch (err) { next(err); }
});

storefrontRouter.post('/orders', validateRequest({ body: createOnlineOrderSchema }), async (req, res, next) => {
  try {
    const branch = await BranchModel.findOne({ _id: req.body.branchId, isActive: true }).lean();
    if (!branch) throw AppError.notFound('Selected branch not found or inactive');
    const rawAccessToken = crypto.randomBytes(24).toString('hex');
    const env = getEnv();

    const out = await executeIdempotentTransaction({
      organizationId: String(branch.organizationId), branchId: String(branch._id), operation: 'ONLINE_ORDER_CREATE',
      key: (req.headers['idempotency-key'] as string | undefined) || crypto.randomUUID(), required: false, payload: req.body, statusCodeOnSuccess: 201,
      work: async (session) => {
        const customer = await resolveOrCreateRetailCustomer({
          organizationId: String(branch.organizationId), customerName: req.body.customerName,
          customerPhone: req.body.customerPhone, defaultStateCode: branch.stateCode, session,
        });
        const orderId = new mongoose.Types.ObjectId();
        const now = new Date();
        let containsRegulatedMedicines = false, estimatedTotalPaise = 0;
        const builtItems = [];

        for (const reqItem of req.body.items) {
          const prod = await ProductModel.findOne({ _id: reqItem.productId, organizationId: branch.organizationId, isActive: true }).session(session).lean();
          if (!prod) throw AppError.notFound(`Medicine ${reqItem.productId} unavailable`);
          const reg = await evaluateProductRegulatoryRules(String(branch.organizationId), prod as any, now, session);
          if (reg.isBlocked || reg.scheduleXDuplicateRetentionRequired || reg.ndpsControlled) throw AppError.forbidden(`${prod.name} cannot be ordered online`);
          if (reg.prescriptionRequired) containsRegulatedMedicines = true;

          const batches = await InventoryBatchModel.find({
            organizationId: branch.organizationId, branchId: branch._id, productId: prod._id, expiryDate: { $gt: now },
            $expr: { $gt: [{ $subtract: ['$qtyOnHand', '$qtyReserved'] }, 0] },
          }).sort({ expiryDate: 1 }).session(session);

          let remaining = reqItem.quantity;
          const reservationIds: Types.ObjectId[] = [];
          for (const b of batches) {
            if (remaining <= 0) break;
            const take = Math.min(b.qtyOnHand - b.qtyReserved, remaining);
            if (take <= 0) continue;
            const resv = await createReservation({
              organizationId: String(branch.organizationId), branchId: String(branch._id),
              productId: String(prod._id), batchId: String(b._id), quantity: take,
              referenceType: 'ONLINE_ORDER', referenceId: String(orderId),
              customerId: customer ? String(customer._id) : undefined, expiresInMinutes: 24 * 60,
              userId: String(branch.organizationId), session,
            });
            reservationIds.push(resv._id as Types.ObjectId);
            remaining -= take;
          }
          if (remaining > 0) throw AppError.badRequest(`Insufficient stock available for ${prod.name}`);
          estimatedTotalPaise += prod.defaultRetailPricePaise * reqItem.quantity;
          builtItems.push({ productId: prod._id, productName: prod.name, quantity: reqItem.quantity, unitPricePaise: prod.defaultRetailPricePaise, prescriptionRequired: reg.prescriptionRequired, reservationIds });
        }

        if (containsRegulatedMedicines && req.body.fulfillmentType === 'HOME_DELIVERY' && env.ENABLE_REGULATED_HOME_DELIVERY !== 'true') {
          throw AppError.badRequest('Home delivery of Schedule H/H1 regulated medicines is disabled. Select BRANCH_PICKUP and present the physical prescription to our Registered Pharmacist.');
        }

        const initialStatus = containsRegulatedMedicines ? 'PENDING_PHARMACIST_VERIFICATION' : 'PENDING_ACCEPTANCE';
        const [order] = await OnlineOrderModel.create([{
          _id: orderId, organizationId: branch.organizationId, branchId: branch._id, customerId: customer?._id,
          customerName: req.body.customerName.trim(), customerPhoneNormalized: normalizePhoneNumber(req.body.customerPhone),
          accessTokenHash: hashSecret(rawAccessToken), fulfillmentType: req.body.fulfillmentType,
          deliveryAddress: req.body.deliveryAddress, containsRegulatedMedicines, status: initialStatus,
          items: builtItems, estimatedTotalPaise, notes: req.body.notes,
        }], { session });

        await enqueueOutboxEvent({ organizationId: branch.organizationId, branchId: branch._id, aggregateType: 'ONLINE_ORDER', aggregateId: order!._id as Types.ObjectId, eventType: 'ONLINE_ORDER_CREATED', payload: { orderNumber: order!.orderNumber, status: initialStatus } }, session);
        return {
          order: { id: String(order!._id), orderNumber: order!.orderNumber, status: order!.status, containsRegulatedMedicines, fulfillmentType: order!.fulfillmentType, estimatedTotalPaise, items: order!.items, message: containsRegulatedMedicines ? 'Stock reserved. Bring your original physical prescription to the branch for Registered Pharmacist verification.' : 'Order received and stock reserved for branch pickup.' },
          orderAccessToken: rawAccessToken,
        };
      },
    });
    res.status(out.statusCode).json(out.body);
  } catch (err) { next(err); }
});

storefrontRouter.get('/orders', async (req, res, next) => {
  try {
    const phone = getCustomerJwtPhone(req);
    if (!phone) throw AppError.unauthorized('Verify mobile via OTP to view order history');
    res.json({ success: true, data: await OnlineOrderModel.find({ customerPhoneNormalized: phone }).sort({ createdAt: -1 }).limit(50).lean() });
  } catch (err) { next(err); }
});

storefrontRouter.get('/orders/:orderIdOrNumber', async (req, res, next) => {
  try {
    const order = await authorizeCustomerOrderAccess(req, String(req.params.orderIdOrNumber));
    const safeObj = order.toObject(); delete (safeObj as any).accessTokenHash;
    res.json({ success: true, data: safeObj });
  } catch (err) { next(err); }
});

storefrontRouter.post('/orders/:orderIdOrNumber/cancel', async (req, res, next) => {
  try {
    const order = await authorizeCustomerOrderAccess(req, String(req.params.orderIdOrNumber));
    if (['COMPLETED', 'CANCELLED', 'REJECTED'].includes(order.status)) throw AppError.badRequest(`Cannot cancel order in status ${order.status}`);
    const updated = await runInTransaction(async (session) => {
      const doc = await OnlineOrderModel.findById(order._id).session(session);
      if (!doc) throw AppError.notFound('Order not found');
      for (const item of doc.items) for (const rId of item.reservationIds) {
        await cancelOrRejectReservation({ organizationId: String(doc.organizationId), branchId: String(doc.branchId), reservationId: String(rId), status: 'CANCELLED', reason: 'Customer cancelled online order', userId: String(doc.organizationId), session }).catch(() => undefined);
      }
      doc.status = 'CANCELLED'; doc.cancellationReason = req.body?.reason || 'Cancelled by customer';
      await doc.save({ session });
      await enqueueOutboxEvent({ organizationId: doc.organizationId, branchId: doc.branchId, aggregateType: 'ONLINE_ORDER', aggregateId: doc._id as Types.ObjectId, eventType: 'ONLINE_ORDER_CANCELLED', payload: { orderNumber: doc.orderNumber } }, session);
      return doc;
    });
    res.json({ success: true, data: updated });
  } catch (err) { next(err); }
});

storefrontRouter.post('/orders/:orderIdOrNumber/reorder', async (req, res, next) => {
  try {
    const order = await authorizeCustomerOrderAccess(req, String(req.params.orderIdOrNumber));
    const now = new Date(); const validatedItems = [];
    for (const item of order.items) {
      const prod = await ProductModel.findOne({ _id: item.productId, isActive: true }).lean();
      if (!prod) { validatedItems.push({ productId: String(item.productId), productName: item.productName, available: false, reason: 'Discontinued' }); continue; }
      const batches = await InventoryBatchModel.find({ branchId: order.branchId, productId: prod._id, expiryDate: { $gt: now } }).lean();
      const availQty = batches.reduce((s, b) => s + Math.max(0, b.qtyOnHand - b.qtyReserved), 0);
      validatedItems.push({ productId: String(prod._id), productName: prod.name, requestedQty: item.quantity, availableQty: availQty, available: availQty >= item.quantity, freshUnitPricePaise: prod.defaultRetailPricePaise });
    }
    res.json({ success: true, data: { branchId: String(order.branchId), items: validatedItems } });
  } catch (err) { next(err); }
});

storefrontRouter.get('/orders/:orderIdOrNumber/invoice', async (req, res, next) => {
  try {
    const order = await authorizeCustomerOrderAccess(req, String(req.params.orderIdOrNumber));
    if (!order.saleId) throw AppError.badRequest('Invoice available only after branch sale completion');
    const sale = await SaleModel.findOne({ _id: order.saleId, organizationId: order.organizationId }).lean();
    if (!sale) throw AppError.notFound('Finalized invoice not found');
    res.json({ success: true, data: sale });
  } catch (err) { next(err); }
});

ordersAdminRouter.get('/', authenticate, requireBranchAccess, requirePermission('orders.manage'), async (req, res, next) => {
  try { res.json({ success: true, data: await OnlineOrderModel.find({ organizationId: req.auth!.organizationId, branchId: req.branchId }).sort({ createdAt: -1 }).limit(100).lean() }); } catch (err) { next(err); }
});

ordersAdminRouter.post('/:orderId/accept', authenticate, requireBranchAccess, requirePermission('orders.manage'), async (req, res, next) => {
  try {
    const order = await OnlineOrderModel.findOne({ _id: req.params.orderId, organizationId: req.auth!.organizationId, branchId: req.branchId });
    if (!order) throw AppError.notFound('Order not found');
    if (order.status !== 'PENDING_ACCEPTANCE') throw AppError.badRequest(`Order in status ${order.status} cannot be accepted directly`);
    order.status = 'CONFIRMED_READY_FOR_PICKUP';
    await order.save();
    res.json({ success: true, data: order });
  } catch (err) { next(err); }
});

ordersAdminRouter.post('/:orderId/reject', authenticate, requireBranchAccess, requirePermission('orders.manage'), async (req, res, next) => {
  try {
    const updated = await runInTransaction(async (session) => {
      const order = await OnlineOrderModel.findOne({ _id: req.params.orderId, organizationId: req.auth!.organizationId, branchId: req.branchId }).session(session);
      if (!order || order.status === 'COMPLETED') throw AppError.badRequest('Order not found or already completed');
      for (const item of order.items) for (const rId of item.reservationIds) {
        await cancelOrRejectReservation({ organizationId: req.auth!.organizationId, branchId: req.branchId!, reservationId: String(rId), status: 'REJECTED', reason: req.body?.reason || 'Rejected by branch', userId: req.auth!.userId, session }).catch(() => undefined);
      }
      order.status = 'REJECTED'; order.cancellationReason = req.body?.reason || 'Rejected by branch';
      await order.save({ session });
      return order;
    });
    res.json({ success: true, data: updated });
  } catch (err) { next(err); }
});

ordersAdminRouter.post('/:orderId/complete', authenticate, requireBranchAccess, requirePermission('orders.manage'), validateRequest({ body: completeOnlineOrderSchema }), async (req, res, next) => {
  try {
    const order = await OnlineOrderModel.findOne({ _id: req.params.orderId, organizationId: req.auth!.organizationId, branchId: req.branchId });
    if (!order) throw AppError.notFound('Order not found');
    if (['COMPLETED', 'CANCELLED', 'REJECTED'].includes(order.status)) throw AppError.badRequest(`Order already ${order.status}`);
    if (order.containsRegulatedMedicines && !req.body.physicalPrescription) {
      throw AppError.badRequest('Regulated online order requires physical prescription inspection and Registered Pharmacist verification before dispensing');
    }

    await runInTransaction(async (session) => {
      for (const item of order.items) for (const rId of item.reservationIds) {
        await cancelOrRejectReservation({ organizationId: req.auth!.organizationId, branchId: req.branchId!, reservationId: String(rId), status: 'CANCELLED', reason: 'Converting online order reservation to sale', userId: req.auth!.userId, session }).catch(() => undefined);
      }
    });

    const saleResult = await createSaleTransactional({
      organizationId: req.auth!.organizationId, branchId: req.branchId!, userId: req.auth!.userId,
      isOrgOwner: req.auth!.isOrgOwner, permissions: req.auth!.permissions,
      idempotencyKey: (req.headers['idempotency-key'] as string | undefined) || `online-complete-${String(order._id)}`,
      body: {
        saleType: 'RETAIL', taxMode: 'INCLUSIVE',
        customerId: order.customerId ? String(order.customerId) : undefined,
        customerName: order.customerName, customerPhone: order.customerPhoneNormalized,
        paymentMethod: req.body.paymentMethod, physicalPrescription: req.body.physicalPrescription,
        items: order.items.map((i) => ({ productId: String(i.productId), quantity: i.quantity })),
      },
    });
    const createdSale = (saleResult.body as any).data;
    order.status = 'COMPLETED'; order.saleId = createdSale._id; order.invoiceNumber = createdSale.invoiceNumber;
    await order.save();
    res.json({ success: true, data: { order, sale: createdSale } });
  } catch (err) { next(err); }
});

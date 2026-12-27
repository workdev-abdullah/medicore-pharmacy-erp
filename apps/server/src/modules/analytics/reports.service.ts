import mongoose from 'mongoose';
import { ProductModel } from '../catalog/product.model.js';
import { CustomerModel } from '../customers/customer.model.js';
import { ExpenseModel, PaymentModel } from '../finance/finance.models.js';
import { InventoryBatchModel } from '../inventory/batch.model.js';
import { PurchaseModel, PurchaseReturnModel, SupplierModel } from '../purchases/purchase.models.js';
import { SaleModel, SaleReturnModel } from '../sales/sale.models.js';
import { WholesaleBuyerModel } from '../wholesale/wholesale.models.js';

const buildDateFilter = (from?: Date, to?: Date) => {
  if (!from && !to) return undefined;
  const r: Record<string, Date> = {};
  if (from) r.$gte = from;
  if (to) r.$lte = to;
  return r;
};

export async function getSalesAndProfitReport(params: { organizationId: string; branchId: string; from?: Date; to?: Date; }) {
  const dateRange = buildDateFilter(params.from, params.to);
  const scope: Record<string, unknown> = { organizationId: new mongoose.Types.ObjectId(params.organizationId), branchId: new mongoose.Types.ObjectId(params.branchId) };
  const [sales, returns, expenses, payments] = await Promise.all([
    SaleModel.find({ ...scope, status: 'COMPLETED', ...(dateRange ? { createdAt: dateRange } : {}) }).lean(),
    SaleReturnModel.find({ ...scope, ...(dateRange ? { createdAt: dateRange } : {}) }).lean(),
    ExpenseModel.find({ ...scope, ...(dateRange ? { expenseDate: dateRange } : {}) }).lean(),
    PaymentModel.find({ ...scope, ...(dateRange ? { createdAt: dateRange } : {}) }).lean(),
  ]);

  let retailSalesPaise = 0, wholesaleSalesPaise = 0, retailCount = 0, wholesaleCount = 0;
  let subtotalPaise = 0, totalTaxPaise = 0, grandTotalPaise = 0, totalDiscountPaise = 0, cogsPaise = 0;
  const dailyMap = new Map<string, { date: string; retailPaise: number; wholesalePaise: number; invoices: number }>();

  for (const s of sales) {
    subtotalPaise += s.subtotalPaise; totalTaxPaise += s.totalTaxPaise; grandTotalPaise += s.grandTotalPaise;
    totalDiscountPaise += s.items.reduce((a, i) => a + (i.discountPaise ?? 0), 0);
    cogsPaise += s.items.reduce((a, i) => a + i.wacAtSalePaise * i.quantity, 0);
    if (s.saleType === 'WHOLESALE') { wholesaleSalesPaise += s.grandTotalPaise; wholesaleCount += 1; } else { retailSalesPaise += s.grandTotalPaise; retailCount += 1; }
    const day = new Date((s as any).createdAt ?? Date.now()).toISOString().slice(0, 10);
    const cur = dailyMap.get(day) ?? { date: day, retailPaise: 0, wholesalePaise: 0, invoices: 0 };
    if (s.saleType === 'WHOLESALE') cur.wholesalePaise += s.grandTotalPaise; else cur.retailPaise += s.grandTotalPaise;
    cur.invoices += 1; dailyMap.set(day, cur);
  }

  const totalReturnsPaise = returns.reduce((a, r) => a + r.totalReturnPaise, 0);
  const totalExpensesPaise = expenses.reduce((a, e) => a + e.amountPaise, 0);
  const grossProfitPaise = subtotalPaise - cogsPaise;
  const netOperationalProfitPaise = grossProfitPaise - totalExpensesPaise;

  const cashSummary = { inPaise: 0, outPaise: 0, byMethod: {} as Record<string, { inPaise: number; outPaise: number }> };
  for (const p of payments) {
    const slot = cashSummary.byMethod[p.method] ?? { inPaise: 0, outPaise: 0 };
    if (p.direction === 'IN') { cashSummary.inPaise += p.amountPaise; slot.inPaise += p.amountPaise; } else { cashSummary.outPaise += p.amountPaise; slot.outPaise += p.amountPaise; }
    cashSummary.byMethod[p.method] = slot;
  }

  return {
    basis: 'OPERATIONAL_ESTIMATE',
    totals: { invoiceCount: sales.length, retailCount, wholesaleCount, retailSalesPaise, wholesaleSalesPaise, subtotalPaise, totalDiscountPaise, totalTaxPaise, grandTotalPaise, totalReturnsPaise, cogsPaise, grossProfitPaise, totalExpensesPaise, netOperationalProfitPaise },
    cashSummary,
    dailyTrend: Array.from(dailyMap.values()).sort((a, b) => a.date.localeCompare(b.date)),
  };
}

export async function getInventoryAndProductReport(params: { organizationId: string; branchId: string }) {
  const now = new Date();
  const in30 = new Date(now.getTime() + 30 * 86400000);
  const in90 = new Date(now.getTime() + 90 * 86400000);
  const sixtyDaysAgo = new Date(now.getTime() - 60 * 86400000);
  const [products, batches, recentSales] = await Promise.all([
    ProductModel.find({ organizationId: params.organizationId, isActive: true }).lean(),
    InventoryBatchModel.find({ organizationId: params.organizationId, branchId: params.branchId }).populate('productId', 'name sku category reorderLevel').lean(),
    SaleModel.find({ organizationId: params.organizationId, branchId: params.branchId, status: 'COMPLETED', createdAt: { $gte: sixtyDaysAgo } }).lean(),
  ]);

  let totalCostValuationPaise = 0, totalMrpValuationPaise = 0;
  let nearExpiry30Count = 0, nearExpiry90Count = 0, expiredCount = 0;
  const stockByProduct = new Map<string, number>();

  for (const b of batches) {
    const pid = String((b.productId as any)?._id ?? b.productId);
    stockByProduct.set(pid, (stockByProduct.get(pid) ?? 0) + b.qtyOnHand);
    totalCostValuationPaise += b.qtyOnHand * b.wacPaise;
    totalMrpValuationPaise += b.qtyOnHand * b.mrpPaise;
    if (b.qtyExpired > 0 || (b.qtyOnHand > 0 && new Date(b.expiryDate) <= now)) expiredCount += 1;
    else if (b.qtyOnHand > 0 && new Date(b.expiryDate) <= in30) nearExpiry30Count += 1;
    else if (b.qtyOnHand > 0 && new Date(b.expiryDate) <= in90) nearExpiry90Count += 1;
  }

  const productSalesMap = new Map<string, { productId: string; name: string; qtySold: number; revenuePaise: number; cogsPaise: number }>();
  for (const s of recentSales) for (const i of s.items) {
    const pid = String(i.productId);
    const cur = productSalesMap.get(pid) ?? { productId: pid, name: i.productName, qtySold: 0, revenuePaise: 0, cogsPaise: 0 };
    cur.qtySold += i.quantity; cur.revenuePaise += i.taxSnapshot.lineTotalPaise; cur.cogsPaise += i.wacAtSalePaise * i.quantity;
    productSalesMap.set(pid, cur);
  }
  const perf = Array.from(productSalesMap.values()).sort((a, b) => b.revenuePaise - a.revenuePaise);
  const lowStock = products.map((p) => ({ productId: String(p._id), name: p.name, sku: p.sku, onHand: stockByProduct.get(String(p._id)) ?? 0, reorderLevel: p.reorderLevel })).filter((p) => p.onHand <= p.reorderLevel);
  const deadStock = products.filter((p) => (stockByProduct.get(String(p._id)) ?? 0) > 0 && !productSalesMap.has(String(p._id))).map((p) => ({ productId: String(p._id), name: p.name, sku: p.sku, onHand: stockByProduct.get(String(p._id)) ?? 0 }));

  return { valuation: { totalCostValuationPaise, totalMrpValuationPaise, totalBatches: batches.length }, lowStock, deadStock, nearExpiry30Count, nearExpiry90Count, expiredCount, topProducts: perf.slice(0, 20), slowProducts: [...perf].reverse().slice(0, 10) };
}

export async function getPartiesAndPurchaseReport(params: { organizationId: string; branchId: string }) {
  const [customers, wholesaleBuyers, suppliers, purchases, purchaseReturns, retailSales] = await Promise.all([
    CustomerModel.find({ organizationId: params.organizationId, isActive: true }).lean(),
    WholesaleBuyerModel.find({ organizationId: params.organizationId, isActive: true }).lean(),
    SupplierModel.find({ organizationId: params.organizationId, isActive: true }).lean(),
    PurchaseModel.find({ organizationId: params.organizationId, branchId: params.branchId }).lean(),
    PurchaseReturnModel.find({ organizationId: params.organizationId, branchId: params.branchId }).lean(),
    SaleModel.find({ organizationId: params.organizationId, branchId: params.branchId, saleType: 'RETAIL', status: 'COMPLETED' }).select('customerId').lean(),
  ]);
  const visits = new Map<string, number>();
  for (const s of retailSales) if (s.customerId) { const cid = String(s.customerId); visits.set(cid, (visits.get(cid) ?? 0) + 1); }
  const active = visits.size;
  const repeat = Array.from(visits.values()).filter((v) => v >= 2).length;
  return {
    customerRetention: { totalRegisteredCustomers: customers.length, activeRetailCustomers: active, repeatRetailCustomers: repeat, repeatRatePercent: active > 0 ? Math.round((repeat / active) * 10000) / 100 : 0 },
    retailCustomerOutstandingPaise: customers.reduce((s, c) => s + c.creditBalancePaise, 0),
    wholesaleBuyerOutstandingPaise: wholesaleBuyers.reduce((s, b) => s + b.creditBalancePaise, 0),
    wholesaleBuyersWithDues: wholesaleBuyers.filter((b) => b.creditBalancePaise > 0).map((b) => ({ id: String(b._id), businessName: b.businessName, buyerType: b.buyerType, creditBalancePaise: b.creditBalancePaise, creditLimitPaise: b.creditLimitPaise })),
    supplierSummary: { totalSuppliers: suppliers.length, totalSupplierOutstandingPaise: suppliers.reduce((s, sup) => s + sup.balancePaise, 0), totalPurchasesCount: purchases.length, totalPurchasesPaise: purchases.reduce((s, p) => s + p.totalAmountPaise, 0), totalPurchaseReturnsCount: purchaseReturns.length, totalPurchaseReturnsPaise: purchaseReturns.reduce((s, r) => s + r.totalReturnPaise, 0) },
  };
}

export async function getGstSummaryReport(params: { organizationId: string; branchId: string; from?: Date; to?: Date }) {
  const dateRange = buildDateFilter(params.from, params.to);
  const scope: Record<string, unknown> = { organizationId: params.organizationId, branchId: params.branchId, ...(dateRange ? { createdAt: dateRange } : {}) };
  const [sales, returns] = await Promise.all([SaleModel.find({ ...scope, status: 'COMPLETED' }).lean(), SaleReturnModel.find(scope).lean()]);
  const byRate = new Map<string, { ratePercent: number; supplyType: string; taxablePaise: number; cgstPaise: number; sgstPaise: number; igstPaise: number; totalTaxPaise: number }>();
  const acc = (snap: any) => {
    const k = `${snap.supplyType}:${snap.rateBps}`;
    const c = byRate.get(k) ?? { ratePercent: snap.rateBps / 100, supplyType: snap.supplyType, taxablePaise: 0, cgstPaise: 0, sgstPaise: 0, igstPaise: 0, totalTaxPaise: 0 };
    c.taxablePaise += snap.taxableValuePaise; c.cgstPaise += snap.cgstPaise; c.sgstPaise += snap.sgstPaise; c.igstPaise += snap.igstPaise; c.totalTaxPaise += snap.totalTaxPaise;
    byRate.set(k, c);
  };
  for (const s of sales) for (const i of s.items) acc(i.taxSnapshot);
  for (const r of returns) for (const i of r.items) acc(i.reversedTaxSnapshot);
  return { disclaimer: 'Operational GST summary for reconciliation only. Validate with a qualified Indian GST practitioner/CA before filing.', breakdown: Array.from(byRate.values()) };
}

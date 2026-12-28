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

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export async function getSalesAndProfitReport(params: {
  organizationId: string;
  branchId: string;
  from?: Date;
  to?: Date;
}) {
  const dateRange = buildDateFilter(params.from, params.to);
  const scope: Record<string, unknown> = {
    organizationId: new mongoose.Types.ObjectId(params.organizationId),
    branchId: new mongoose.Types.ObjectId(params.branchId),
  };

  const [sales, returns, expenses, payments] = await Promise.all([
    SaleModel.find({ ...scope, status: 'COMPLETED', ...(dateRange ? { createdAt: dateRange } : {}) }).lean(),
    SaleReturnModel.find({ ...scope, ...(dateRange ? { createdAt: dateRange } : {}) }).lean(),
    ExpenseModel.find({ ...scope, ...(dateRange ? { expenseDate: dateRange } : {}) }).lean(),
    PaymentModel.find({ ...scope, ...(dateRange ? { createdAt: dateRange } : {}) }).lean(),
  ]);

  let retailSalesPaise = 0;
  let wholesaleSalesPaise = 0;
  let retailCount = 0;
  let wholesaleCount = 0;
  let subtotalPaise = 0;
  let totalTaxPaise = 0;
  let grandTotalPaise = 0;
  let totalDiscountPaise = 0;
  let cogsPaise = 0;

  const dailyMap = new Map<
    string,
    { date: string; retailPaise: number; wholesalePaise: number; invoices: number; profitPaise: number }
  >();
  const weekdayMap = new Map<number, { day: string; invoices: number; salesPaise: number }>();
  const hourlyMap = new Map<number, { hour: number; invoices: number; salesPaise: number }>();

  for (const s of sales) {
    subtotalPaise += s.subtotalPaise;
    totalTaxPaise += s.totalTaxPaise;
    grandTotalPaise += s.grandTotalPaise;
    totalDiscountPaise += s.items.reduce((a, i) => a + (i.discountPaise ?? 0), 0);
    const saleCogs = s.items.reduce((a, i) => a + i.wacAtSalePaise * i.quantity, 0);
    cogsPaise += saleCogs;

    if (s.saleType === 'WHOLESALE') {
      wholesaleSalesPaise += s.grandTotalPaise;
      wholesaleCount += 1;
    } else {
      retailSalesPaise += s.grandTotalPaise;
      retailCount += 1;
    }

    const createdAt = new Date((s as any).createdAt ?? Date.now());
    const day = createdAt.toISOString().slice(0, 10);
    const cur = dailyMap.get(day) ?? {
      date: day,
      retailPaise: 0,
      wholesalePaise: 0,
      invoices: 0,
      profitPaise: 0,
    };
    if (s.saleType === 'WHOLESALE') cur.wholesalePaise += s.grandTotalPaise;
    else cur.retailPaise += s.grandTotalPaise;
    cur.invoices += 1;
    cur.profitPaise += s.subtotalPaise - saleCogs;
    dailyMap.set(day, cur);

    // IST (+5:30) peak-hour and weekday analysis
    const istDate = new Date(createdAt.getTime() + 330 * 60000);
    const wd = istDate.getUTCDay();
    const hr = istDate.getUTCHours();

   const wdCur = weekdayMap.get(wd) ?? { day: WEEKDAYS[wd] ?? 'Sun', invoices: 0, salesPaise: 0 };
    wdCur.invoices += 1;
    wdCur.salesPaise += s.grandTotalPaise;
    weekdayMap.set(wd, wdCur);

    const hrCur = hourlyMap.get(hr) ?? { hour: hr, invoices: 0, salesPaise: 0 };
    hrCur.invoices += 1;
    hrCur.salesPaise += s.grandTotalPaise;
    hourlyMap.set(hr, hrCur);
  }

  const totalReturnsPaise = returns.reduce((a, r) => a + r.totalReturnPaise, 0);
  const totalExpensesPaise = expenses.reduce((a, e) => a + e.amountPaise, 0);
  const grossProfitPaise = subtotalPaise - cogsPaise;
  const netOperationalProfitPaise = grossProfitPaise - totalExpensesPaise;
  const grossMarginPercent = subtotalPaise > 0 ? Math.round((grossProfitPaise / subtotalPaise) * 10000) / 100 : 0;
  const netMarginPercent =
    subtotalPaise > 0 ? Math.round((netOperationalProfitPaise / subtotalPaise) * 10000) / 100 : 0;
  const avgBillValuePaise = sales.length > 0 ? Math.round(grandTotalPaise / sales.length) : 0;

  const cashSummary = {
    inPaise: 0,
    outPaise: 0,
    byMethod: {} as Record<string, { inPaise: number; outPaise: number }>,
  };
  for (const p of payments) {
    const slot = cashSummary.byMethod[p.method] ?? { inPaise: 0, outPaise: 0 };
    if (p.direction === 'IN') {
      cashSummary.inPaise += p.amountPaise;
      slot.inPaise += p.amountPaise;
    } else {
      cashSummary.outPaise += p.amountPaise;
      slot.outPaise += p.amountPaise;
    }
    cashSummary.byMethod[p.method] = slot;
  }

  return {
    basis: 'OPERATIONAL_ESTIMATE',
    totals: {
      invoiceCount: sales.length,
      retailCount,
      wholesaleCount,
      retailSalesPaise,
      wholesaleSalesPaise,
      subtotalPaise,
      totalDiscountPaise,
      totalTaxPaise,
      grandTotalPaise,
      totalReturnsPaise,
      cogsPaise,
      grossProfitPaise,
      totalExpensesPaise,
      netOperationalProfitPaise,
      grossMarginPercent,
      netMarginPercent,
      avgBillValuePaise,
    },
    cashSummary,
    dailyTrend: Array.from(dailyMap.values()).sort((a, b) => a.date.localeCompare(b.date)),
    weekdaySummary: WEEKDAYS.map((day, idx) => weekdayMap.get(idx) ?? { day, invoices: 0, salesPaise: 0 }),
    peakHours: Array.from(hourlyMap.values()).sort((a, b) => a.hour - b.hour),
  };
}

export async function getInventoryAndProductReport(params: { organizationId: string; branchId: string }) {
  const now = new Date();
  const in30 = new Date(now.getTime() + 30 * 86400000);
  const in90 = new Date(now.getTime() + 90 * 86400000);
  const sixtyDaysAgo = new Date(now.getTime() - 60 * 86400000);

  const [products, batches, recentSales] = await Promise.all([
    ProductModel.find({ organizationId: params.organizationId, isActive: true }).lean(),
    InventoryBatchModel.find({ organizationId: params.organizationId, branchId: params.branchId })
      .populate('productId', 'name sku category reorderLevel')
      .lean(),
    SaleModel.find({
      organizationId: params.organizationId,
      branchId: params.branchId,
      status: 'COMPLETED',
      createdAt: { $gte: sixtyDaysAgo },
    }).lean(),
  ]);

  let totalCostValuationPaise = 0;
  let totalMrpValuationPaise = 0;
  let nearExpiry30Count = 0;
  let nearExpiry90Count = 0;
  let expiredCount = 0;
  let expiryRiskValuePaise = 0;

  const stockByProduct = new Map<string, number>();
  const expiringBatches: Array<{
    batchId: string;
    productId: string;
    productName: string;
    sku: string;
    batchNumber: string;
    expiryDate: Date;
    daysRemaining: number;
    status: 'EXPIRED' | 'EXPIRING_30D' | 'EXPIRING_90D';
    qtyOnHand: number;
    costValuePaise: number;
  }> = [];

  for (const b of batches) {
    const prod = b.productId as any;
    const pid = String(prod?._id ?? b.productId);
    stockByProduct.set(pid, (stockByProduct.get(pid) ?? 0) + b.qtyOnHand);
    totalCostValuationPaise += b.qtyOnHand * b.wacPaise;
    totalMrpValuationPaise += b.qtyOnHand * b.mrpPaise;

    const expDate = new Date(b.expiryDate);
    const daysRemaining = Math.ceil((expDate.getTime() - now.getTime()) / 86400000);
    const costValuePaise = b.qtyOnHand * b.wacPaise;

    if (b.qtyExpired > 0 || (b.qtyOnHand > 0 && expDate <= now)) {
      expiredCount += 1;
      expiryRiskValuePaise += costValuePaise;
      if (b.qtyOnHand > 0) {
        expiringBatches.push({
          batchId: String(b._id),
          productId: pid,
          productName: prod?.name ?? 'Unknown Medicine',
          sku: prod?.sku ?? '',
          batchNumber: (b as any).batchNumber ?? '-',
          expiryDate: expDate,
          daysRemaining,
          status: 'EXPIRED',
          qtyOnHand: b.qtyOnHand,
          costValuePaise,
        });
      }
    } else if (b.qtyOnHand > 0 && expDate <= in30) {
      nearExpiry30Count += 1;
      expiryRiskValuePaise += costValuePaise;
      expiringBatches.push({
        batchId: String(b._id),
        productId: pid,
        productName: prod?.name ?? 'Unknown Medicine',
        sku: prod?.sku ?? '',
        batchNumber: (b as any).batchNumber ?? '-',
        expiryDate: expDate,
        daysRemaining,
        status: 'EXPIRING_30D',
        qtyOnHand: b.qtyOnHand,
        costValuePaise,
      });
    } else if (b.qtyOnHand > 0 && expDate <= in90) {
      nearExpiry90Count += 1;
      expiryRiskValuePaise += costValuePaise;
      expiringBatches.push({
        batchId: String(b._id),
        productId: pid,
        productName: prod?.name ?? 'Unknown Medicine',
        sku: prod?.sku ?? '',
        batchNumber: (b as any).batchNumber ?? '-',
        expiryDate: expDate,
        daysRemaining,
        status: 'EXPIRING_90D',
        qtyOnHand: b.qtyOnHand,
        costValuePaise,
      });
    }
  }

  expiringBatches.sort((a, b) => a.daysRemaining - b.daysRemaining);

  const productSalesMap = new Map<
    string,
    { productId: string; name: string; qtySold: number; revenuePaise: number; taxablePaise: number; cogsPaise: number }
  >();
  for (const s of recentSales) {
    for (const i of s.items) {
      const pid = String(i.productId);
      const cur = productSalesMap.get(pid) ?? {
        productId: pid,
        name: i.productName,
        qtySold: 0,
        revenuePaise: 0,
        taxablePaise: 0,
        cogsPaise: 0,
      };
      cur.qtySold += i.quantity;
      cur.revenuePaise += i.taxSnapshot.lineTotalPaise;
      cur.taxablePaise += i.taxSnapshot.taxableValuePaise ?? i.taxSnapshot.lineTotalPaise;
      cur.cogsPaise += i.wacAtSalePaise * i.quantity;
      productSalesMap.set(pid, cur);
    }
  }

  const perf = Array.from(productSalesMap.values())
    .map((p) => {
      const profitPaise = p.taxablePaise - p.cogsPaise;
      const marginPercent = p.taxablePaise > 0 ? Math.round((profitPaise / p.taxablePaise) * 10000) / 100 : 0;
      return {
        productId: p.productId,
        name: p.name,
        qtySold: p.qtySold,
        revenuePaise: p.revenuePaise,
        cogsPaise: p.cogsPaise,
        profitPaise,
        marginPercent,
      };
    })
    .sort((a, b) => b.revenuePaise - a.revenuePaise);

  const lowStock = products
    .map((p) => ({
      productId: String(p._id),
      name: p.name,
      sku: p.sku,
      onHand: stockByProduct.get(String(p._id)) ?? 0,
      reorderLevel: p.reorderLevel,
    }))
    .filter((p) => p.onHand <= p.reorderLevel);

  const deadStock = products
    .filter((p) => (stockByProduct.get(String(p._id)) ?? 0) > 0 && !productSalesMap.has(String(p._id)))
    .map((p) => ({
      productId: String(p._id),
      name: p.name,
      sku: p.sku,
      onHand: stockByProduct.get(String(p._id)) ?? 0,
    }));

  return {
    valuation: {
      totalCostValuationPaise,
      totalMrpValuationPaise,
      totalBatches: batches.length,
      expiryRiskValuePaise,
    },
    lowStock,
    deadStock,
    nearExpiry30Count,
    nearExpiry90Count,
    expiredCount,
    expiringBatches: expiringBatches.slice(0, 50),
    topProducts: perf.slice(0, 20),
    slowProducts: [...perf].reverse().slice(0, 10),
  };
}

export async function getCustomerIntelligenceReport(params: {
  organizationId: string;
  branchId: string;
  from?: Date;
  to?: Date;
}) {
  const now = new Date();
  const dateRange = buildDateFilter(params.from, params.to);
  const [customers, retailSales] = await Promise.all([
    CustomerModel.find({ organizationId: params.organizationId, isActive: true }).lean(),
    SaleModel.find({
      organizationId: params.organizationId,
      branchId: params.branchId,
      saleType: 'RETAIL',
      status: 'COMPLETED',
      ...(dateRange ? { createdAt: dateRange } : {}),
    })
      .sort({ createdAt: -1 })
      .lean(),
  ]);

  const customerById = new Map<string, any>();
  for (const c of customers) customerById.set(String(c._id), c);

  const statsMap = new Map<
    string,
    {
      customerId: string;
      name: string;
      phone: string;
      visits: number;
      totalSpentPaise: number;
      totalDiscountPaise: number;
      dueBalancePaise: number;
      lastVisitAt: Date;
      firstVisitAt: Date;
      lastMedicines: string[];
      medicineFreq: Map<string, number>;
      hasScheduleRx: boolean;
    }
  >();

  for (const s of retailSales) {
    const snap = (s as any).customerSnapshot ?? {};
    const rawId = s.customerId ? String(s.customerId) : null;
    const phone = String(snap.phone ?? customerById.get(rawId ?? '')?.phone ?? '').trim();
    const key = rawId || (phone ? `phone:${phone}` : null);
    if (!key) continue;

    const custDoc = rawId ? customerById.get(rawId) : null;
    const saleDate = new Date((s as any).createdAt ?? now);
    const medNames = (s.items ?? []).map((i: any) => String(i.productName ?? '')).filter(Boolean);
    const hasRx = Boolean((s as any).prescriptionSnapshot) || (s as any).purchaseBasis === 'PRESCRIPTION_PROVIDED';
    const disc = (s.items ?? []).reduce((a: number, i: any) => a + (i.discountPaise ?? 0), 0);

    const cur = statsMap.get(key) ?? {
      customerId: rawId ?? key,
      name: String(custDoc?.name ?? snap.name ?? 'Walk-in Customer'),
      phone,
      visits: 0,
      totalSpentPaise: 0,
      totalDiscountPaise: 0,
      dueBalancePaise: Number(custDoc?.creditBalancePaise ?? 0),
      lastVisitAt: saleDate,
      firstVisitAt: saleDate,
      lastMedicines: medNames.slice(0, 5),
      medicineFreq: new Map<string, number>(),
      hasScheduleRx: false,
    };

    cur.visits += 1;
    cur.totalSpentPaise += s.grandTotalPaise ?? 0;
    cur.totalDiscountPaise += disc;
    if (hasRx) cur.hasScheduleRx = true;
    if (saleDate > cur.lastVisitAt) {
      cur.lastVisitAt = saleDate;
      cur.lastMedicines = medNames.slice(0, 5);
    }
    if (saleDate < cur.firstVisitAt) cur.firstVisitAt = saleDate;
    for (const m of medNames) cur.medicineFreq.set(m, (cur.medicineFreq.get(m) ?? 0) + 1);

    statsMap.set(key, cur);
  }

  let newCustomers = 0;
  let repeatCustomers = 0;
  let vipCustomers = 0;
  let atRiskCustomers = 0;

  const customerRows = Array.from(statsMap.values()).map((c) => {
    const daysSinceLastVisit = Math.max(0, Math.floor((now.getTime() - c.lastVisitAt.getTime()) / 86400000));
    const avgBillPaise = c.visits > 0 ? Math.round(c.totalSpentPaise / c.visits) : 0;

    let segment: 'VIP' | 'REPEAT' | 'NEW' = 'NEW';
    if (c.visits >= 5 || c.totalSpentPaise >= 500000) {
      segment = 'VIP';
      vipCustomers += 1;
    } else if (c.visits >= 2) {
      segment = 'REPEAT';
      repeatCustomers += 1;
    } else {
      newCustomers += 1;
    }

    if (c.visits >= 2 && daysSinceLastVisit >= 30) atRiskCustomers += 1;

    const topMedicines = Array.from(c.medicineFreq.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([name]) => name);

    return {
      customerId: c.customerId,
      name: c.name,
      phone: c.phone,
      segment,
      visits: c.visits,
      totalSpentPaise: c.totalSpentPaise,
      avgBillPaise,
      totalDiscountPaise: c.totalDiscountPaise,
      dueBalancePaise: c.dueBalancePaise,
      lastVisitAt: c.lastVisitAt,
      daysSinceLastVisit,
      hasScheduleRx: c.hasScheduleRx,
      lastMedicines: c.lastMedicines,
      topMedicines,
    };
  });

  const topCustomers = [...customerRows].sort((a, b) => b.totalSpentPaise - a.totalSpentPaise).slice(0, 25);

  // Refill candidates: patients with phone who visited 20-75 days ago (especially repeat or Rx patients)
  const refillCandidates = customerRows
    .filter((c) => Boolean(c.phone) && c.daysSinceLastVisit >= 20 && c.daysSinceLastVisit <= 75 && (c.visits >= 2 || c.hasScheduleRx))
    .sort((a, b) => a.daysSinceLastVisit - b.daysSinceLastVisit)
    .slice(0, 30);

  const retailCustomersWithDues = customers
    .filter((c) => (c.creditBalancePaise ?? 0) > 0)
    .map((c: any) => ({
      id: String(c._id),
      name: c.name ?? 'Customer',
      phone: c.phone ?? '',
      creditBalancePaise: c.creditBalancePaise ?? 0,
    }))
    .sort((a, b) => b.creditBalancePaise - a.creditBalancePaise);

  const activeCount = customerRows.length;
  const repeatTotal = repeatCustomers + vipCustomers;

  return {
    summary: {
      totalRegisteredCustomers: customers.length,
      activeCustomers: activeCount,
      newCustomers,
      repeatCustomers,
      vipCustomers,
      atRiskCustomers,
      repeatRatePercent: activeCount > 0 ? Math.round((repeatTotal / activeCount) * 10000) / 100 : 0,
      totalRetailOutstandingPaise: retailCustomersWithDues.reduce((s, c) => s + c.creditBalancePaise, 0),
    },
    topCustomers,
    refillCandidates,
    retailCustomersWithDues,
  };
}

export async function getPartiesAndPurchaseReport(params: { organizationId: string; branchId: string }) {
  const [customers, wholesaleBuyers, suppliers, purchases, purchaseReturns, retailSales] = await Promise.all([
    CustomerModel.find({ organizationId: params.organizationId, isActive: true }).lean(),
    WholesaleBuyerModel.find({ organizationId: params.organizationId, isActive: true }).lean(),
    SupplierModel.find({ organizationId: params.organizationId, isActive: true }).lean(),
    PurchaseModel.find({ organizationId: params.organizationId, branchId: params.branchId }).lean(),
    PurchaseReturnModel.find({ organizationId: params.organizationId, branchId: params.branchId }).lean(),
    SaleModel.find({
      organizationId: params.organizationId,
      branchId: params.branchId,
      saleType: 'RETAIL',
      status: 'COMPLETED',
    })
      .select('customerId')
      .lean(),
  ]);

  const visits = new Map<string, number>();
  for (const s of retailSales) {
    if (s.customerId) {
      const cid = String(s.customerId);
      visits.set(cid, (visits.get(cid) ?? 0) + 1);
    }
  }
  const active = visits.size;
  const repeat = Array.from(visits.values()).filter((v) => v >= 2).length;

  return {
    customerRetention: {
      totalRegisteredCustomers: customers.length,
      activeRetailCustomers: active,
      repeatRetailCustomers: repeat,
      repeatRatePercent: active > 0 ? Math.round((repeat / active) * 10000) / 100 : 0,
    },
    retailCustomerOutstandingPaise: customers.reduce((s, c) => s + c.creditBalancePaise, 0),
    retailCustomersWithDues: customers
      .filter((c) => c.creditBalancePaise > 0)
      .map((c: any) => ({
        id: String(c._id),
        name: c.name ?? 'Customer',
        phone: c.phone ?? '',
        creditBalancePaise: c.creditBalancePaise,
      }))
      .sort((a, b) => b.creditBalancePaise - a.creditBalancePaise),
    wholesaleBuyerOutstandingPaise: wholesaleBuyers.reduce((s, b) => s + b.creditBalancePaise, 0),
    wholesaleBuyersWithDues: wholesaleBuyers
      .filter((b) => b.creditBalancePaise > 0)
      .map((b) => ({
        id: String(b._id),
        businessName: b.businessName,
        buyerType: b.buyerType,
        creditBalancePaise: b.creditBalancePaise,
        creditLimitPaise: b.creditLimitPaise,
      })),
    supplierSummary: {
      totalSuppliers: suppliers.length,
      totalSupplierOutstandingPaise: suppliers.reduce((s, sup) => s + sup.balancePaise, 0),
      totalPurchasesCount: purchases.length,
      totalPurchasesPaise: purchases.reduce((s, p) => s + p.totalAmountPaise, 0),
      totalPurchaseReturnsCount: purchaseReturns.length,
      totalPurchaseReturnsPaise: purchaseReturns.reduce((s, r) => s + r.totalReturnPaise, 0),
    },
  };
}

export async function getGstSummaryReport(params: {
  organizationId: string;
  branchId: string;
  from?: Date;
  to?: Date;
}) {
  const dateRange = buildDateFilter(params.from, params.to);
  const scope: Record<string, unknown> = {
    organizationId: params.organizationId,
    branchId: params.branchId,
    ...(dateRange ? { createdAt: dateRange } : {}),
  };

  const [sales, returns] = await Promise.all([
    SaleModel.find({ ...scope, status: 'COMPLETED' }).lean(),
    SaleReturnModel.find(scope).lean(),
  ]);

  const byRate = new Map<
    string,
    {
      ratePercent: number;
      supplyType: string;
      taxablePaise: number;
      cgstPaise: number;
      sgstPaise: number;
      igstPaise: number;
      totalTaxPaise: number;
    }
  >();

  const byHsn = new Map<
    string,
    {
      hsnCode: string;
      ratePercent: number;
      totalQty: number;
      taxablePaise: number;
      cgstPaise: number;
      sgstPaise: number;
      igstPaise: number;
      totalTaxPaise: number;
    }
  >();

  const acc = (snap: any, qty = 0, isReturn = false) => {
    if (!snap) return;
    // Handle both negative and positive reversedTaxSnapshot conventions safely
    const sign = isReturn && (snap.taxableValuePaise ?? 0) > 0 ? -1 : 1;
    const ratePercent = (snap.rateBps ?? 0) / 100;
    const supplyType = snap.supplyType ?? 'INTRA_STATE';

    const k = `${supplyType}:${snap.rateBps ?? 0}`;
    const c = byRate.get(k) ?? {
      ratePercent,
      supplyType,
      taxablePaise: 0,
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: 0,
      totalTaxPaise: 0,
    };
    c.taxablePaise += sign * (snap.taxableValuePaise ?? 0);
    c.cgstPaise += sign * (snap.cgstPaise ?? 0);
    c.sgstPaise += sign * (snap.sgstPaise ?? 0);
    c.igstPaise += sign * (snap.igstPaise ?? 0);
    c.totalTaxPaise += sign * (snap.totalTaxPaise ?? 0);
    byRate.set(k, c);

    const hsnCode = String(snap.hsnSacCode || '3004');
    const hk = `${hsnCode}:${snap.rateBps ?? 0}`;
    const hc = byHsn.get(hk) ?? {
      hsnCode,
      ratePercent,
      totalQty: 0,
      taxablePaise: 0,
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: 0,
      totalTaxPaise: 0,
    };
    hc.totalQty += isReturn ? -Math.abs(qty) : qty;
    hc.taxablePaise += sign * (snap.taxableValuePaise ?? 0);
    hc.cgstPaise += sign * (snap.cgstPaise ?? 0);
    hc.sgstPaise += sign * (snap.sgstPaise ?? 0);
    hc.igstPaise += sign * (snap.igstPaise ?? 0);
    hc.totalTaxPaise += sign * (snap.totalTaxPaise ?? 0);
    byHsn.set(hk, hc);
  };

  for (const s of sales) {
    for (const i of s.items) acc(i.taxSnapshot, i.quantity ?? 0, false);
  }
  for (const r of returns) {
    for (const i of r.items) acc(i.reversedTaxSnapshot, (i as any).quantity ?? 0, true);
  }

  return {
    disclaimer:
      'Operational GST summary for reconciliation only. Validate with a qualified Indian GST practitioner/CA before filing.',
    breakdown: Array.from(byRate.values()),
    hsnBreakdown: Array.from(byHsn.values()).sort((a, b) => a.hsnCode.localeCompare(b.hsnCode)),
  };
}
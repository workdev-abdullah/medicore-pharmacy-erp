import { connectDatabase, disconnectDatabase } from '../config/database.js';
import { getEnv } from '../config/env.js';
import { SessionModel } from '../modules/auth/session.model.js';
import { ManufacturerModel, ProductModel } from '../modules/catalog/product.model.js';
import { PatientModel } from '../modules/compliance/patient.model.js';
import { PharmacistModel } from '../modules/compliance/pharmacist.model.js';
import { PhysicalPrescriptionRecordModel } from '../modules/compliance/physicalPrescription.model.js';
import { PrescriberModel } from '../modules/compliance/prescriber.model.js';
import {
  PrescriptionRegisterModel,
  RegisterCounterModel,
  ScheduleH1RegisterModel,
  ScheduleXRegisterModel,
} from '../modules/compliance/registers.model.js';
import { CustomerBranchBalanceModel, CustomerModel } from '../modules/customers/customer.model.js';
import {
  CashRegisterAdjustmentModel,
  CashRegisterModel,
  CashRegisterMovementModel,
  ExpenseModel,
  PaymentAllocationModel,
  PaymentModel,
  RefundLiabilityModel,
} from '../modules/finance/finance.models.js';
import { GstRuleModel } from '../modules/gst/gstRule.model.js';
import { InventoryBatchModel } from '../modules/inventory/batch.model.js';
import { StockDisposalModel } from '../modules/inventory/disposal.model.js';
import { InventoryMovementModel } from '../modules/inventory/movement.model.js';
import { InventoryReservationModel } from '../modules/inventory/reservation.model.js';
import { BranchModel } from '../modules/org/branch.model.js';
import { OrganizationModel } from '../modules/org/organization.model.js';
import {
  PurchaseModel,
  PurchaseReturnModel,
  SupplierBranchBalanceModel,
  SupplierModel,
} from '../modules/purchases/purchase.models.js';
import { RegulatoryRuleModel } from '../modules/regulatory/regulatoryRule.model.js';
import { SaleModel, SaleReturnModel } from '../modules/sales/sale.models.js';
import { CustomerOtpModel, OnlineOrderModel } from '../modules/storefront/order.model.js';
import { RoleModel } from '../modules/users/role.model.js';
import { UserModel } from '../modules/users/user.model.js';
import {
  WholesaleBuyerBranchBalanceModel,
  WholesaleBuyerModel,
  WholesalePriceListModel,
} from '../modules/wholesale/wholesale.models.js';
import { AuditLogModel } from '../shared/auditLog.js';
import { IdempotencyModel } from '../shared/idempotency.js';
import { InvoiceCounterModel } from '../shared/invoiceNumber.service.js';
import { OutboxEventModel } from '../shared/outbox.js';
import { JobLockModel } from '../shared/scheduled.worker.js';

const MODELS = [
  OrganizationModel, BranchModel, RoleModel, UserModel, SessionModel,
  ProductModel, ManufacturerModel,
  InventoryBatchModel, InventoryMovementModel, InventoryReservationModel, StockDisposalModel,
  SupplierModel, SupplierBranchBalanceModel, PurchaseModel, PurchaseReturnModel,
  CustomerModel, CustomerBranchBalanceModel,
  WholesaleBuyerModel, WholesaleBuyerBranchBalanceModel, WholesalePriceListModel,
  SaleModel, SaleReturnModel, OnlineOrderModel, CustomerOtpModel,
  PaymentModel, PaymentAllocationModel, RefundLiabilityModel,
  CashRegisterModel, CashRegisterMovementModel, CashRegisterAdjustmentModel, ExpenseModel,
  GstRuleModel, RegulatoryRuleModel,
  PatientModel, PrescriberModel, PharmacistModel, PhysicalPrescriptionRecordModel,
  RegisterCounterModel, PrescriptionRegisterModel, ScheduleH1RegisterModel, ScheduleXRegisterModel,
  InvoiceCounterModel, IdempotencyModel, OutboxEventModel, AuditLogModel, JobLockModel,
];

async function syncAllIndexes() {
  const env = getEnv();
  await connectDatabase(env.MONGODB_URI);

  try {
    for (const model of MODELS) {
      try {
        await model.createCollection().catch(() => undefined);
        await model.syncIndexes();
        console.log(`✓ Indexes synced: ${model.modelName}`);
      } catch (err) {
        console.error(`✗ Failed syncing indexes for ${model.modelName}:`, err);
        throw err;
      }
    }
    console.log(`All ${MODELS.length} model indexes synced successfully.`);
  } finally {
    await disconnectDatabase().catch(() => undefined);
  }
}

syncAllIndexes().catch((err) => {
  console.error('Index sync failed:', err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
import { logger } from '../config/logger.js';
import { AuditLogModel } from './auditLog.js';
import type { IOutboxEvent } from './outbox.js';
import type { OutboxWorker } from './outbox.worker.js';

async function handleAuditProjection(event: IOutboxEvent): Promise<void> {
  const existing = await AuditLogModel.findOne({
    organizationId: event.organizationId,
    action: `OUTBOX:${event.eventType}`,
    targetId: String(event._id),
  }).lean();
  if (existing) return;

  await AuditLogModel.create({
    organizationId: event.organizationId,
    branchId: event.branchId,
    action: `OUTBOX:${event.eventType}`,
    targetType: event.aggregateType,
    targetId: String(event._id),
    metadata: { aggregateId: String(event.aggregateId), payload: event.payload },
  });
  logger.info({ eventId: String(event._id), eventType: event.eventType }, 'Outbox event processed');
}

export function registerDefaultOutboxHandlers(worker: OutboxWorker): void {
  const types = [
    'SALE_COMPLETED', 'WHOLESALE_SALE_COMPLETED', 'SALE_HANDED_OVER', 'SALE_CANCELLED', 'SALE_RETURNED',
    'PURCHASE_RECEIVED', 'PURCHASE_RETURNED', 'STOCK_TRANSFERRED', 'STOCK_DISPOSED',
    'REFUND_LIABILITY_SETTLED', 'REGISTER_ADJUSTED',
    'ONLINE_ORDER_CREATED', 'ONLINE_ORDER_COMPLETED', 'ONLINE_ORDER_CANCELLED', 'EXPIRY_SWEEP_COMPLETED',
  ];
  for (const t of types) worker.registerHandler(t, handleAuditProjection);
}

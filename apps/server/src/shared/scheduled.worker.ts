import crypto from 'node:crypto';
import mongoose, { Schema } from 'mongoose';
import { logger } from '../config/logger.js';
import { listAllActiveBranchesForSystemJobs } from '../modules/org/org.queries.js';
import { sweepExpiredBatches } from '../modules/inventory/inventory.service.js';
import { runInTransaction } from './transaction.js';

const jobLockSchema = new Schema({
  jobName: { type: String, required: true, unique: true },
  lockedBy: { type: String, required: true },
  leaseExpiresAt: { type: Date, required: true },
}, { timestamps: true });

export const JobLockModel = mongoose.model('JobLock', jobLockSchema);

export class ScheduledComplianceWorker {
  private readonly workerId = `sched-${crypto.randomUUID().slice(0, 8)}`;
  private readonly intervalMs: number;
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private lastRunAt: Date | null = null;

  constructor(intervalMs = 15 * 60 * 1000) {
    this.intervalMs = intervalMs;
  }

  async runExpirySweepCycle(): Promise<{ branchesProcessed: number; totalSwept: number; totalExpiredReservations: number }> {
    const now = new Date();
    const leaseExpiresAt = new Date(now.getTime() + 5 * 60 * 1000);

    // Acquire distributed lease lock
    const lock = await JobLockModel.findOneAndUpdate(
      {
        jobName: 'EXPIRY_SWEEP_WORKER',
        $or: [{ leaseExpiresAt: { $lte: now } }, { lockedBy: this.workerId }],
      },
      { $set: { lockedBy: this.workerId, leaseExpiresAt } },
      { upsert: true, new: true }
    ).catch(() => null);

    if (!lock || lock.lockedBy !== this.workerId) {
      return { branchesProcessed: 0, totalSwept: 0, totalExpiredReservations: 0 };
    }

    const branches = await listAllActiveBranchesForSystemJobs();
    let totalSwept = 0;
    let totalExpiredReservations = 0;

    for (const b of branches) {
      try {
        const res = await runInTransaction((session) =>
          sweepExpiredBatches({
            organizationId: String(b.organizationId),
            branchId: String(b._id),
            userId: String(b.organizationId), // System worker actor ID
            session,
          })
        );
        totalSwept += res.sweptCount;
        totalExpiredReservations += res.expiredReservations;
      } catch (err) {
        logger.error({ err, branchId: String(b._id) }, 'Scheduled expiry sweep failed for branch');
      }
    }

    this.lastRunAt = new Date();
    return { branchesProcessed: branches.length, totalSwept, totalExpiredReservations };
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.timer = setInterval(() => {
      void this.runExpirySweepCycle();
    }, this.intervalMs);
  }

  stop(): void {
    this.running = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  getStatus() {
    return { workerId: this.workerId, running: this.running, lastRunAt: this.lastRunAt };
  }
}

export const defaultScheduledWorker = new ScheduledComplianceWorker();

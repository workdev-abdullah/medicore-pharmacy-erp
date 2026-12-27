import crypto from 'node:crypto';
import { logger } from '../config/logger.js';
import { type IOutboxEvent, OutboxEventModel } from './outbox.js';

export class PermanentOutboxError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PermanentOutboxError';
  }
}

export type OutboxEventHandler = (event: IOutboxEvent) => Promise<void>;

function sanitizeErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  return raw
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/(password|secret|token|apikey|key)\s*[:=]\s*\S+/gi, '$1=[REDACTED]')
    .slice(0, 500);
}

export class OutboxWorker {
  private readonly workerId: string;
  private readonly handlers = new Map<string, OutboxEventHandler>();
  private readonly pollIntervalMs: number;
  private readonly leaseMs: number;
  private readonly baseBackoffMs: number;
  private readonly maxBackoffMs: number;
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private inFlightPromise: Promise<void> | null = null;
  private processedCount = 0;
  private failedCount = 0;
  private lastPollAt: Date | null = null;

  constructor(opts?: {
    workerId?: string;
    pollIntervalMs?: number;
    leaseMs?: number;
    baseBackoffMs?: number;
    maxBackoffMs?: number;
  }) {
    this.workerId = opts?.workerId ?? `worker-${crypto.randomUUID().slice(0, 8)}`;
    this.pollIntervalMs = opts?.pollIntervalMs ?? 2000;
    this.leaseMs = opts?.leaseMs ?? 30_000;
    this.baseBackoffMs = opts?.baseBackoffMs ?? 1000;
    this.maxBackoffMs = opts?.maxBackoffMs ?? 60_000;
  }

  registerHandler(eventType: string, handler: OutboxEventHandler): void {
    this.handlers.set(eventType, handler);
  }

  hasHandler(eventType: string): boolean {
    return this.handlers.has(eventType);
  }

  async claimNextEvent(now: Date = new Date()): Promise<IOutboxEvent | null> {
    const leaseExpiresAt = new Date(now.getTime() + this.leaseMs);
    return OutboxEventModel.findOneAndUpdate(
      {
        $or: [
          { status: 'PENDING', nextAttemptAt: { $lte: now } },
          { status: 'PROCESSING', leaseExpiresAt: { $lte: now } },
        ],
      },
      {
        $set: { status: 'PROCESSING', lockedAt: now, lockedBy: this.workerId, leaseExpiresAt },
        $inc: { attempts: 1 },
      },
      { sort: { nextAttemptAt: 1, createdAt: 1 }, new: true }
    );
  }

  async processOne(now: Date = new Date()): Promise<boolean> {
    this.lastPollAt = now;
    const event = await this.claimNextEvent(now);
    if (!event) return false;

    const handler = this.handlers.get(event.eventType);
    try {
      // Part 7 #6: NEVER silently mark unhandled outbox events PROCESSED
      if (!handler) {
        throw new PermanentOutboxError(`No outbox handler registered for eventType=${event.eventType}`);
      }

      await handler(event);

      await OutboxEventModel.updateOne(
        { _id: event._id, lockedBy: this.workerId },
        {
          $set: { status: 'PROCESSED', processedAt: new Date() },
          $unset: { lockedAt: '', lockedBy: '', leaseExpiresAt: '', lastError: '' },
        }
      );
      this.processedCount += 1;
    } catch (err) {
      this.failedCount += 1;
      const safeError = sanitizeErrorMessage(err);
      const isPermanent = err instanceof PermanentOutboxError || event.attempts >= event.maxAttempts;

      if (isPermanent) {
        await OutboxEventModel.updateOne(
          { _id: event._id, lockedBy: this.workerId },
          {
            $set: { status: 'DEAD_LETTER', lastError: safeError },
            $unset: { lockedAt: '', lockedBy: '', leaseExpiresAt: '' },
          }
        );
      } else {
        const delayMs = Math.min(this.baseBackoffMs * Math.pow(2, Math.max(0, event.attempts - 1)), this.maxBackoffMs);
        await OutboxEventModel.updateOne(
          { _id: event._id, lockedBy: this.workerId },
          {
            $set: {
              status: 'PENDING',
              nextAttemptAt: new Date(Date.now() + delayMs),
              lastError: safeError,
            },
            $unset: { lockedAt: '', lockedBy: '', leaseExpiresAt: '' },
          }
        );
      }
    }
    return true;
  }

  async drainBatch(maxEvents = 20): Promise<number> {
    let count = 0;
    while (count < maxEvents) {
      const processed = await this.processOne();
      if (!processed) break;
      count += 1;
    }
    return count;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    const tick = async () => {
      if (!this.running) return;
      try {
        await this.drainBatch(20);
      } catch (err) {
        logger.error({ err, workerId: this.workerId }, 'Outbox worker poll error');
      }
      if (this.running) {
        this.timer = setTimeout(() => {
          this.inFlightPromise = tick();
        }, this.pollIntervalMs);
      }
    };
    this.inFlightPromise = tick();
  }

  async stop(): Promise<void> {
    this.running = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.inFlightPromise) {
      await this.inFlightPromise.catch(() => undefined);
    }
  }

  async getHealth() {
    const [pending, processing, deadLetter] = await Promise.all([
      OutboxEventModel.countDocuments({ status: 'PENDING' }),
      OutboxEventModel.countDocuments({ status: 'PROCESSING' }),
      OutboxEventModel.countDocuments({ status: 'DEAD_LETTER' }),
    ]);
    return {
      workerId: this.workerId,
      running: this.running,
      registeredEventTypes: Array.from(this.handlers.keys()),
      lastPollAt: this.lastPollAt,
      processedCount: this.processedCount,
      failedCount: this.failedCount,
      queue: { pending, processing, deadLetter },
    };
  }
}

export const defaultOutboxWorker = new OutboxWorker();

import type { Schema } from 'mongoose';

const BLOCKED_HOOKS = [
  'updateOne',
  'updateMany',
  'findOneAndUpdate',
  'replaceOne',
  'deleteOne',
  'deleteMany',
  'findOneAndDelete',
  'findOneAndRemove',
] as const;

/**
 * Enforces append-only immutability on financial, inventory movement, disposal,
 * and statutory register collections.
 */
export function enforceAppendOnlyImmutability(schema: Schema, modelLabel: string): void {
  for (const hook of BLOCKED_HOOKS) {
    schema.pre(hook as any, function (next: (err?: Error) => void) {
      next(new Error(`${modelLabel} is append-only and immutable; ${hook} is prohibited`));
    });
  }
}

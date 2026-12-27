import mongoose, { type ClientSession } from 'mongoose';

/**
 * Executes a callback inside a MongoDB ACID transaction on a Replica Set.
 * Automatically aborts on error and ends the session in finally.
 */
export async function runInTransaction<T>(fn: (session: ClientSession) => Promise<T>): Promise<T> {
  const session = await mongoose.startSession();
  try {
    let result!: T;
    await session.withTransaction(async () => {
      result = await fn(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
}

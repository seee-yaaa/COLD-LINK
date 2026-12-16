import mongoose from 'mongoose';

/**
 * Executes work inside a MongoDB ClientSession transaction when connected to a
 * replica set / Atlas cluster, or passes `null` session in standalone/mock mode.
 */
export async function runInTransaction(work, mongooseInstance = mongoose) {
  const isConnected = mongooseInstance?.connection?.readyState === 1;
  if (!isConnected || typeof mongooseInstance.startSession !== 'function') {
    return work(null);
  }

  const session = await mongooseInstance.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await work(session);
    });
    return result;
  } catch (err) {
    // Fallback if running against a standalone local mongod without replica set
    const msg = String(err?.message || '');
    if (msg.includes('Transaction numbers are only allowed on a replica set')) {
      return work(null);
    }
    throw err;
  } finally {
    await session.endSession();
  }
}

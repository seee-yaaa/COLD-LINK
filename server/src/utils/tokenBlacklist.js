import mongoose from 'mongoose';
import { RevokedToken } from '../models/RevokedToken.js';

export function createTokenBlacklist({
  RevokedTokenModel = null,
  fallbackToMemoryWhenDisconnected = false
} = {}) {
  const revoked = new Map(); // fallback jti -> expMs

  function pruneExpired(nowMs = Date.now()) {
    for (const [jti, expMs] of revoked.entries()) {
      if (expMs <= nowMs) {
        revoked.delete(jti);
      }
    }
  }

  function shouldUseModel() {
    if (!RevokedTokenModel) return false;
    if (!fallbackToMemoryWhenDisconnected) return true;
    return mongoose.connection?.readyState === 1;
  }

  return {
    async revoke(jti, expSeconds) {
      if (!jti) return;
      const expMs = expSeconds ? expSeconds * 1000 : Date.now() + 7 * 24 * 60 * 60 * 1000;
      const expiresAt = new Date(expMs);

      if (shouldUseModel()) {
        if (typeof RevokedTokenModel.updateOne === 'function') {
          await RevokedTokenModel.updateOne(
            { jti },
            { $setOnInsert: { jti, expiresAt } },
            { upsert: true }
          );
          return;
        }
        const existing = await RevokedTokenModel.findOne({ jti });
        if (!existing) {
          await RevokedTokenModel.create({ jti, expiresAt });
        }
        return;
      }

      pruneExpired();
      revoked.set(jti, expMs);
    },

    async isRevoked(jti) {
      if (!jti) return false;

      if (shouldUseModel()) {
        const hit = await RevokedTokenModel.findOne({
          jti,
          expiresAt: { $gt: new Date() }
        });
        return Boolean(hit);
      }

      const expMs = revoked.get(jti);
      if (!expMs) return false;
      if (expMs <= Date.now()) {
        revoked.delete(jti);
        return false;
      }
      return true;
    },

    async clear() {
      revoked.clear();
      if (shouldUseModel() && typeof RevokedTokenModel.deleteMany === 'function') {
        await RevokedTokenModel.deleteMany({});
      }
    },

    async size() {
      if (shouldUseModel() && typeof RevokedTokenModel.countDocuments === 'function') {
        return RevokedTokenModel.countDocuments({ expiresAt: { $gt: new Date() } });
      }
      pruneExpired();
      return revoked.size;
    }
  };
}

export const defaultTokenBlacklist = createTokenBlacklist({
  RevokedTokenModel: RevokedToken,
  fallbackToMemoryWhenDisconnected: true
});

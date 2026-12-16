export function createTokenBlacklist() {
  const revoked = new Map(); // jti -> expMs

  function pruneExpired(nowMs = Date.now()) {
    for (const [jti, expMs] of revoked.entries()) {
      if (expMs <= nowMs) {
        revoked.delete(jti);
      }
    }
  }

  return {
    revoke(jti, expSeconds) {
      if (!jti) return;
      pruneExpired();
      const expMs = expSeconds ? expSeconds * 1000 : Date.now() + 7 * 24 * 60 * 60 * 1000;
      revoked.set(jti, expMs);
    },
    isRevoked(jti) {
      if (!jti) return false;
      const expMs = revoked.get(jti);
      if (!expMs) return false;
      if (expMs <= Date.now()) {
        revoked.delete(jti);
        return false;
      }
      return true;
    },
    clear() {
      revoked.clear();
    },
    size() {
      pruneExpired();
      return revoked.size;
    }
  };
}

export const defaultTokenBlacklist = createTokenBlacklist();

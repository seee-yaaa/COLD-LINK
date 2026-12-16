import { verifyAccessToken } from '../utils/jwt.js';
import { ApiError } from '../utils/errors.js';
import { User } from '../models/User.js';
import { defaultTokenBlacklist } from '../utils/tokenBlacklist.js';

export function sanitizeUser(userDoc) {
  if (!userDoc) return null;
  const plain = typeof userDoc.toObject === 'function' ? userDoc.toObject() : { ...userDoc };
  return {
    _id: plain._id ? String(plain._id) : undefined,
    user_id: plain.user_id,
    name: plain.name,
    phone: plain.phone,
    ...(plain.email ? { email: plain.email } : {}),
    role: plain.role,
    district: plain.district,
    createdAt: plain.createdAt,
    updatedAt: plain.updatedAt
  };
}

export function createAuthMiddleware({
  UserModel = User,
  tokenStore = defaultTokenBlacklist,
  jwtSecret
} = {}) {
  async function requireAuth(req, res, next) {
    try {
      const authHeader = req.headers.authorization || '';
      if (!authHeader.startsWith('Bearer ')) {
        throw new ApiError(401, 'Authentication required.');
      }

      const token = authHeader.slice(7).trim();
      if (!token) {
        throw new ApiError(401, 'Authentication required.');
      }

      let payload;
      try {
        payload = verifyAccessToken(token, jwtSecret ? { secret: jwtSecret } : undefined);
      } catch (err) {
        if (err?.name === 'TokenExpiredError') {
          throw new ApiError(401, 'Session token has expired.');
        }
        throw new ApiError(401, 'Invalid session token.');
      }

      if (payload?.jti && (await tokenStore.isRevoked(payload.jti))) {
        throw new ApiError(401, 'Session has been logged out.');
      }

      const user = await UserModel.findOne({ user_id: payload.uid });
      if (!user) {
        throw new ApiError(401, 'User account no longer exists.');
      }

      // Always trust authoritative DB role rather than client claims
      req.user = sanitizeUser(user);
      req.auth = {
        token,
        jti: payload.jti,
        exp: payload.exp
      };
      next();
    } catch (err) {
      next(err);
    }
  }

  function requireRole(...allowedRoles) {
    return (req, res, next) => {
      if (!req.user) {
        return next(new ApiError(401, 'Authentication required.'));
      }
      if (!allowedRoles.includes(req.user.role)) {
        return next(new ApiError(403, 'You do not have permission for this action.'));
      }
      return next();
    };
  }

  async function optionalAuth(req, res, next) {
    if (!req.headers.authorization) {
      req.user = null;
      return next();
    }
    return requireAuth(req, res, next);
  }

  return { requireAuth, optionalAuth, requireRole };
}

import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { User, USER_ROLES } from '../models/User.js';
import { ApiError } from '../utils/errors.js';
import { hashPassword, verifyPassword } from '../utils/password.js';
import { signAccessToken } from '../utils/jwt.js';
import { sanitizeUser } from '../middleware/auth.js';
import { defaultTokenBlacklist } from '../utils/tokenBlacklist.js';

const USER_ID_RE = /^[A-Z0-9_-]{3,24}$/;
const PHONE_RE = /^\d{10,15}$/;

function constantTimeEquals(a, b) {
  const bufA = Buffer.from(String(a), 'utf8');
  const bufB = Buffer.from(String(b), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function validateOtpIfConfigured(suppliedOtp, expectedOtp) {
  if (!expectedOtp) return;
  const trimmed = String(suppliedOtp || '').trim();
  if (!trimmed || !constantTimeEquals(trimmed, expectedOtp)) {
    throw new ApiError(400, 'Invalid verification OTP.');
  }
}

async function findUserForLogin(UserModel, identifier) {
  const query = UserModel.findOne({
    $or: [
      { user_id: identifier.toUpperCase() },
      { phone: identifier }
    ]
  });
  if (query && typeof query.select === 'function') {
    return query.select('+password_hash');
  }
  return query;
}

export function createAuthController({
  UserModel = User,
  tokenStore = defaultTokenBlacklist,
  getOtpSecret = () => env.demoOtp,
  jwtOptions
} = {}) {
  async function register(req, res) {
    const body = req.body || {};
    const user_id = String(body.user_id || '').trim().toUpperCase();
    const name = String(body.name || '').trim();
    const phone = String(body.phone || '').trim();
    const district = String(body.district || '').trim();
    const role = String(body.role || '').trim();
    const password = typeof body.password === 'string' ? body.password : '';

    if (!user_id || !name || !phone || !district || !role || !password) {
      throw new ApiError(400, 'All registration fields are required.');
    }
    if (!USER_ID_RE.test(user_id)) {
      throw new ApiError(400, 'User ID must be 3-24 characters using letters, numbers, hyphens, or underscores.');
    }
    if (!PHONE_RE.test(phone)) {
      throw new ApiError(400, 'Phone number must contain 10 to 15 digits.');
    }
    if (!USER_ROLES.includes(role)) {
      throw new ApiError(400, 'Role must be Farmer, Owner, or Transporter.');
    }
    if (password.length < 8) {
      throw new ApiError(400, 'Password must be at least 8 characters long.');
    }

    validateOtpIfConfigured(body.otp, getOtpSecret());

    const existingById = await UserModel.findOne({ user_id });
    if (existingById) {
      throw new ApiError(409, `User ID "${user_id}" is already registered.`);
    }

    const existingByPhone = await UserModel.findOne({ phone });
    if (existingByPhone) {
      throw new ApiError(409, `Phone number "${phone}" is already registered.`);
    }

    const password_hash = await hashPassword(password);

    let created;
    try {
      created = await UserModel.create({
        user_id,
        name,
        phone,
        role,
        district,
        password_hash
      });
    } catch (err) {
      if (err?.code === 11000) {
        throw new ApiError(409, 'User ID or phone number is already registered.');
      }
      throw err;
    }

    const safeUser = sanitizeUser(created);
    const token = signAccessToken(safeUser, jwtOptions);
    res.status(201).json({ user: safeUser, token });
  }

  async function login(req, res) {
    const body = req.body || {};
    const identifier = String(body.identifier || '').trim();
    const password = typeof body.password === 'string' ? body.password : '';

    if (!identifier) {
      throw new ApiError(400, 'User ID or Phone is required.');
    }
    if (!password) {
      throw new ApiError(400, 'Password is required.');
    }

    validateOtpIfConfigured(body.otp, getOtpSecret());

    const user = await findUserForLogin(UserModel, identifier);
    if (!user || !(await verifyPassword(password, user.password_hash))) {
      throw new ApiError(401, 'Invalid User ID / Phone or Password.');
    }

    const safeUser = sanitizeUser(user);
    const token = signAccessToken(safeUser, jwtOptions);
    res.status(200).json({ user: safeUser, token });
  }

  async function me(req, res) {
    res.status(200).json({ user: req.user });
  }

  async function logout(req, res) {
    if (req.auth?.jti) {
      tokenStore.revoke(req.auth.jti, req.auth.exp);
    }
    res.status(200).json({ ok: true, message: 'Logged out successfully.' });
  }

  return { register, login, me, logout };
}

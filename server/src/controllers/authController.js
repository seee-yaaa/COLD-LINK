import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { User, USER_ROLES } from '../models/User.js';
import { PasswordResetToken } from '../models/PasswordResetToken.js';
import { ApiError } from '../utils/errors.js';
import { hashPassword, verifyPassword } from '../utils/password.js';
import { signAccessToken } from '../utils/jwt.js';
import { sanitizeUser } from '../middleware/auth.js';
import { defaultTokenBlacklist } from '../utils/tokenBlacklist.js';
import { buildResetUrl, defaultEmailService } from '../services/emailService.js';

const USER_ID_RE = /^[A-Z0-9_-]{3,24}$/;
const PHONE_RE = /^\d{10,15}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const LOCALHOST_DEV_ORIGIN_RE = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
const GENERIC_FORGOT_PASSWORD_MSG =
  'If an account with that email address exists, a password reset link has been sent.';

function hashResetToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken)).digest('hex');
}

function normalizeOptionalEmail(rawEmail) {
  const email = String(rawEmail || '').trim().toLowerCase();
  if (!email) return '';
  if (!EMAIL_RE.test(email)) {
    throw new ApiError(400, 'Please enter a valid email address.');
  }
  return email;
}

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
  const trimmed = String(identifier || '').trim();
  const orClauses = [
    { user_id: trimmed.toUpperCase() },
    { phone: trimmed }
  ];
  if (trimmed.includes('@')) {
    orClauses.push({ email: trimmed.toLowerCase() });
  }
  const query = UserModel.findOne({ $or: orClauses });
  if (query && typeof query.select === 'function') {
    return query.select('+password_hash');
  }
  return query;
}

export function createAuthController({
  UserModel = User,
  ResetTokenModel = PasswordResetToken,
  tokenStore = defaultTokenBlacklist,
  emailService = defaultEmailService,
  getOtpSecret = () => env.demoOtp,
  getClientUrl = () => env.clientUrl,
  getResetTtlMinutes = () => env.resetTokenTtlMinutes,
  getNodeEnv = () => env.nodeEnv,
  getAllowDemoReset = () => env.allowDemoReset,
  getEmailProvider = () => env.emailProvider,
  jwtOptions
} = {}) {
  async function register(req, res) {
    const body = req.body || {};
    const user_id = String(body.user_id || '').trim().toUpperCase();
    const name = String(body.name || '').trim();
    const phone = String(body.phone || '').trim();
    const email = normalizeOptionalEmail(body.email);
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

    if (email) {
      const existingByEmail = await UserModel.findOne({ email });
      if (existingByEmail) {
        throw new ApiError(409, `Email "${email}" is already registered.`);
      }
    }

    const password_hash = await hashPassword(password);

    let created;
    try {
      created = await UserModel.create({
        user_id,
        name,
        phone,
        ...(email ? { email } : {}),
        role,
        district,
        password_hash
      });
    } catch (err) {
      if (err?.code === 11000) {
        throw new ApiError(409, 'User ID, phone number, or email is already registered.');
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
      await tokenStore.revoke(req.auth.jti, req.auth.exp);
    }
    res.status(200).json({ ok: true, message: 'Logged out successfully.' });
  }

  async function updateEmail(req, res) {
    const body = req.body || {};
    const email = normalizeOptionalEmail(body.email);
    const currentPassword = typeof body.current_password === 'string' ? body.current_password : '';

    if (!email) {
      throw new ApiError(400, 'Email address is required.');
    }
    if (!currentPassword) {
      throw new ApiError(400, 'Current password is required to update recovery email.');
    }

    const query = UserModel.findOne({ user_id: req.user.user_id });
    const fullUser = query && typeof query.select === 'function' ? await query.select('+password_hash') : await query;
    if (!fullUser || !(await verifyPassword(currentPassword, fullUser.password_hash))) {
      throw new ApiError(401, 'Current password is incorrect.');
    }

    const existingByEmail = await UserModel.findOne({ email });
    if (existingByEmail && existingByEmail.user_id !== req.user.user_id) {
      throw new ApiError(409, 'This email address is already linked to another account.');
    }

    let updated;
    try {
      updated = await UserModel.findOneAndUpdate(
        { user_id: req.user.user_id },
        { $set: { email } },
        { returnDocument: 'after', runValidators: true }
      );
    } catch (err) {
      if (err?.code === 11000) {
        throw new ApiError(409, 'This email address is already linked to another account.');
      }
      throw err;
    }

    res.status(200).json({ ok: true, user: sanitizeUser(updated) });
  }

  async function forgotPassword(req, res) {
    const body = req.body || {};
    const email = normalizeOptionalEmail(body.email);
    if (!email) {
      throw new ApiError(400, 'Please enter a valid email address.');
    }

    const nodeEnv = String(getNodeEnv() || 'development').trim().toLowerCase();
    const allowDemoReset = nodeEnv === 'production' ? false : Boolean(getAllowDemoReset());
    const emailProvider = String(getEmailProvider() || 'disabled').trim().toLowerCase();

    let effectiveClientUrl = getClientUrl();
    if (nodeEnv === 'development') {
      const reqOrigin = String(req.headers?.origin || '').trim();
      if (LOCALHOST_DEV_ORIGIN_RE.test(reqOrigin)) {
        effectiveClientUrl = reqOrigin;
      }
    }

    let devResetUrl = '';
    let emailDelivered = emailProvider !== 'disabled';

    const user = await UserModel.findOne({ email });
    if (user) {
      const now = new Date();
      if (typeof ResetTokenModel.updateMany === 'function') {
        await ResetTokenModel.updateMany(
          { user: user._id, usedAt: null },
          { $set: { usedAt: now } }
        );
      }

      const rawToken = crypto.randomBytes(32).toString('hex');
      const token_hash = hashResetToken(rawToken);
      const ttlMinutes = Number(getResetTtlMinutes() || 30);
      const expiresAt = new Date(now.getTime() + ttlMinutes * 60_000);

      await ResetTokenModel.create({
        user: user._id,
        user_id: user.user_id,
        token_hash,
        expiresAt,
        usedAt: null
      });

      const resetUrl = buildResetUrl(rawToken, effectiveClientUrl);
      try {
        const result = await emailService.sendPasswordResetEmail({
          to: user.email,
          name: user.name,
          resetUrl,
          ttlMinutes
        });
        emailDelivered = Boolean(result?.delivered);
        if (!emailDelivered && nodeEnv === 'development' && allowDemoReset) {
          devResetUrl = resetUrl;
        }
      } catch (_err) {
        emailDelivered = false;
        // Never leak token/email delivery errors in response to prevent enumeration or secret leakage
        console.error('[auth] Password reset email dispatch failed.');
      }
    }

    const responsePayload = { ok: true, message: GENERIC_FORGOT_PASSWORD_MSG };
    if (nodeEnv === 'development' && emailProvider === 'disabled' && !emailDelivered) {
      responsePayload.email_delivery = 'disabled';
      responsePayload.demo_notice =
        'Outbound email delivery is disabled locally (EMAIL_PROVIDER=disabled), so no actual email was sent.';
      if (allowDemoReset && devResetUrl) {
        responsePayload.dev_reset_url = devResetUrl;
      }
    }

    res.status(200).json(responsePayload);
  }

  async function resetPassword(req, res) {
    const body = req.body || {};
    const rawToken = String(body.token || '').trim();
    const newPassword =
      typeof body.new_password === 'string'
        ? body.new_password
        : typeof body.password === 'string'
          ? body.password
          : '';

    if (!rawToken) {
      throw new ApiError(400, 'Password reset token is required.');
    }
    if (newPassword.length < 8) {
      throw new ApiError(400, 'Password must be at least 8 characters long.');
    }

    const now = new Date();
    const token_hash = hashResetToken(rawToken);
    const consumed = await ResetTokenModel.findOneAndUpdate(
      {
        token_hash,
        usedAt: null,
        expiresAt: { $gt: now }
      },
      { $set: { usedAt: now } },
      { returnDocument: 'after' }
    );

    if (!consumed) {
      throw new ApiError(400, 'Password reset link is invalid, expired, or has already been used.');
    }

    const password_hash = await hashPassword(newPassword);
    const updatedUser = await UserModel.findOneAndUpdate(
      { _id: consumed.user },
      { $set: { password_hash } },
      { returnDocument: 'after' }
    );

    if (!updatedUser) {
      throw new ApiError(404, 'User account not found.');
    }

    if (typeof ResetTokenModel.updateMany === 'function') {
      await ResetTokenModel.updateMany(
        { user: consumed.user, usedAt: null },
        { $set: { usedAt: now } }
      );
    }

    res.status(200).json({
      ok: true,
      message: 'Your password has been reset. You can now sign in with your new password.'
    });
  }

  return { register, login, me, logout, updateEmail, forgotPassword, resetPassword };
}

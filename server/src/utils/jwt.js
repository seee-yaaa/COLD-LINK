import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';

export function signAccessToken(user, options = {}) {
  const secret = options.secret || env.jwtSecret;
  const expiresIn = options.expiresIn || env.jwtExpiresIn;
  const jti = options.jti || crypto.randomUUID();

  return jwt.sign(
    {
      uid: user.user_id,
      role: user.role
    },
    secret,
    {
      subject: String(user._id || user.user_id),
      jwtid: jti,
      expiresIn
    }
  );
}

export function verifyAccessToken(token, options = {}) {
  const secret = options.secret || env.jwtSecret;
  return jwt.verify(token, secret);
}

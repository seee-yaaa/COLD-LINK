import { env } from '../config/env.js';

export function buildResetUrl(rawToken, clientUrl = env.clientUrl) {
  const base = String(clientUrl || 'http://localhost:5173').trim().replace(/\/+$/, '');
  return `${base}/reset-password?token=${encodeURIComponent(rawToken)}`;
}

function buildResetEmailContent({ name, resetUrl, ttlMinutes }) {
  const safeName = String(name || 'User').trim() || 'User';
  const subject = 'Reset your ColdLink password';
  const text = [
    `Hello ${safeName},`,
    '',
    'We received a request to reset your ColdLink account password.',
    `Use the link below within ${ttlMinutes} minutes (single use only):`,
    resetUrl,
    '',
    'If you did not request a password reset, you can safely ignore this email.'
  ].join('\n');

  const html = [
    `<p>Hello ${safeName.replace(/[<>&"]/g, '')},</p>`,
    '<p>We received a request to reset your ColdLink account password.</p>',
    `<p>Use the link below within ${ttlMinutes} minutes (single use only):</p>`,
    `<p><a href="${resetUrl}">${resetUrl}</a></p>`,
    '<p>If you did not request a password reset, you can safely ignore this email.</p>'
  ].join('\n');

  return { subject, text, html };
}

export function createEmailService({ getConfig = () => env, fetchImpl = globalThis.fetch } = {}) {
  async function sendPasswordResetEmail({ to, name, resetUrl, ttlMinutes = 30 }) {
    const cfg = getConfig();
    const provider = String(cfg.emailProvider || 'disabled').trim().toLowerCase();
    const { subject, text, html } = buildResetEmailContent({ name, resetUrl, ttlMinutes });

    if (provider === 'resend') {
      if (!cfg.resendApiKey) {
        throw new Error('RESEND_API_KEY is not configured for resend email provider.');
      }
      const res = await fetchImpl('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cfg.resendApiKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          from: cfg.emailFrom,
          to: [to],
          subject,
          text,
          html
        })
      });
      if (!res.ok) {
        throw new Error(`Email provider returned status ${res.status}`);
      }
      return { delivered: true, provider: 'resend' };
    }

    if (provider === 'webhook') {
      if (!cfg.emailWebhookUrl) {
        throw new Error('EMAIL_WEBHOOK_URL is not configured for webhook email provider.');
      }
      const res = await fetchImpl(cfg.emailWebhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: cfg.emailFrom,
          to,
          subject,
          text,
          html
        })
      });
      if (!res.ok) {
        throw new Error(`Email webhook returned status ${res.status}`);
      }
      return { delivered: true, provider: 'webhook' };
    }

    // Never log resetUrl or plaintext reset tokens when no outbound email provider is configured
    return { delivered: false, provider: 'disabled' };
  }

  return { sendPasswordResetEmail };
}

export const defaultEmailService = createEmailService();

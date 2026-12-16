import { useState } from 'react';
import { Link } from 'react-router-dom';
import { coldlinkApi } from '../api/client.js';
import { PublicNavbar } from '../components/PublicNavbar.jsx';
import { useToast } from '../context/ToastContext.jsx';

function toLocalSpaPath(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return rawUrl;
  }
}

export function ForgotPasswordPage() {
  const { showToast } = useToast();
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [devResetUrl, setDevResetUrl] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setConfirmation('');
    setDevResetUrl('');

    const normalized = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
      setError('Please enter a valid email address.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await coldlinkApi.forgotPassword({ email: normalized });
      const msg =
        res?.message ||
        'If an account with that email address exists, a password reset link has been sent.';
      setConfirmation(msg);
      if (res?.dev_reset_url) {
        setDevResetUrl(res.dev_reset_url);
      }
      showToast('Password reset request processed.');
    } catch (err) {
      const msg = err.message || 'Unable to process password reset request.';
      setError(msg);
      showToast(msg, true);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-page">
      <PublicNavbar />

      <main className="auth-container">
        <div className="auth-card">
          <div className="mb-3" style={{ textAlign: 'center' }}>
            <h1 style={{ fontSize: '1.6rem', fontWeight: 800, color: 'var(--bg-dark)' }}>
              Forgot Password
            </h1>
            <p className="text-sm text-muted">
              Enter your registered email address to receive a password reset link.
            </p>
          </div>

          {error ? <div className="alert alert-error mb-2" role="alert">{error}</div> : null}
          {confirmation ? (
            <div className="alert alert-success mb-2" role="status">
              {confirmation}
            </div>
          ) : null}

          {devResetUrl ? (
            <div className="mb-2">
              <Link to={toLocalSpaPath(devResetUrl)} className="btn btn-outline btn-sm w-full">
                Open Password Reset Page
              </Link>
            </div>
          ) : null}

          <form className="flex flex-col gap-2" onSubmit={handleSubmit}>
            <div className="form-group">
              <label className="form-label" htmlFor="forgot-email">Registered Email Address</label>
              <input
                id="forgot-email"
                type="email"
                className="form-control"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>

            <button type="submit" className="btn btn-primary btn-lg w-full" disabled={submitting}>
              {submitting ? 'Sending Reset Link...' : 'Send Password Reset Link'}
            </button>
          </form>

          <p className="text-sm text-muted mt-3" style={{ textAlign: 'center' }}>
            Remembered your password?{' '}
            <Link to="/login" className="fw-600 text-primary">
              Back to Sign In
            </Link>
          </p>
        </div>
      </main>
    </div>
  );
}

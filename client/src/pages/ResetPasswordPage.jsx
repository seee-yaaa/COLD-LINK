import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { coldlinkApi } from '../api/client.js';
import { PublicNavbar } from '../components/PublicNavbar.jsx';
import { useToast } from '../context/ToastContext.jsx';

export function ResetPasswordPage() {
  const { showToast } = useToast();
  const [searchParams] = useSearchParams();
  const token = (searchParams.get('token') || '').trim();

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!token) {
      setError('Reset link is missing a valid token. Please request a new reset email.');
      return;
    }
    if (newPassword.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await coldlinkApi.resetPassword({ token, new_password: newPassword });
      const msg = res?.message || 'Your password has been reset. You can now sign in.';
      setSuccessMsg(msg);
      showToast('Password updated successfully!');
    } catch (err) {
      const msg = err.message || 'Unable to reset password.';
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
              Reset Password
            </h1>
            <p className="text-sm text-muted">
              Choose a strong new password (at least 8 characters)
            </p>
          </div>

          {!token && !successMsg ? (
            <div className="alert alert-error mb-2" role="alert">
              Missing password reset token. Please{' '}
              <Link to="/forgot-password" className="fw-600 text-primary">
                request a fresh reset link
              </Link>.
            </div>
          ) : null}

          {error ? <div className="alert alert-error mb-2" role="alert">{error}</div> : null}

          {successMsg ? (
            <div className="flex flex-col gap-2">
              <div className="alert alert-success" role="status">{successMsg}</div>
              <Link to="/login" className="btn btn-primary btn-lg w-full" style={{ textAlign: 'center' }}>
                Go to Sign In
              </Link>
            </div>
          ) : (
            <form className="flex flex-col gap-2" onSubmit={handleSubmit}>
              <div className="form-group">
                <label className="form-label" htmlFor="reset-password">New Password</label>
                <input
                  id="reset-password"
                  type="password"
                  className="form-control"
                  minLength={8}
                  placeholder="Enter new password (8+ chars)"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                />
              </div>

              <div className="form-group">
                <label className="form-label" htmlFor="reset-confirm-password">Confirm New Password</label>
                <input
                  id="reset-confirm-password"
                  type="password"
                  className="form-control"
                  minLength={8}
                  placeholder="Re-enter new password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                />
              </div>

              <button type="submit" className="btn btn-primary btn-lg w-full" disabled={submitting || !token}>
                {submitting ? 'Updating Password...' : 'Reset Password'}
              </button>
            </form>
          )}

          <p className="text-sm text-muted mt-3" style={{ textAlign: 'center' }}>
            Need another link?{' '}
            <Link to="/forgot-password" className="fw-600 text-primary">
              Forgot Password
            </Link>
          </p>
        </div>
      </main>
    </div>
  );
}

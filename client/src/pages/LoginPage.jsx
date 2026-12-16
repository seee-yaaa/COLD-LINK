import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { PublicNavbar } from '../components/PublicNavbar.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { getDashboardPathForRole } from '../utils/formatters.js';

export function LoginPage() {
  const { user, isAuthenticated, login } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [otp, setOtp] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (isAuthenticated && user) {
    return <Navigate to={getDashboardPathForRole(user.role)} replace />;
  }

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (!identifier.trim() || !password) {
      setError('User ID / Phone and Password are required.');
      return;
    }

    setSubmitting(true);
    try {
      const signedInUser = await login({
        identifier: identifier.trim(),
        password,
        otp: otp.trim() || undefined
      });
      showToast(`Welcome back, ${signedInUser.name}!`);
      navigate(getDashboardPathForRole(signedInUser.role), { replace: true });
    } catch (err) {
      setError(err.message || 'Login failed.');
      showToast(err.message || 'Login failed.', true);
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
              Sign in to ColdLink
            </h1>
            <p className="text-sm text-muted">
              Access your Farmer, Cold Storage Owner, or Transporter dashboard
            </p>
          </div>

          {error ? <div className="alert alert-error mb-2" role="alert">{error}</div> : null}

          <form className="flex flex-col gap-2" onSubmit={handleSubmit}>
            <div className="form-group">
              <label className="form-label" htmlFor="login-userid">User ID, Phone Number, or Email</label>
              <input
                id="login-userid"
                type="text"
                className="form-control"
                placeholder="e.g. FARM01, 9845123001, or email"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                required
              />
            </div>

            <div className="form-group">
              <div className="flex" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                <label className="form-label" htmlFor="login-password">Password</label>
                <Link to="/forgot-password" className="text-xs fw-600 text-primary">
                  Forgot password?
                </Link>
              </div>
              <input
                id="login-password"
                type="password"
                className="form-control"
                placeholder="Enter password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="login-otp">
                Verification OTP <span className="text-xs text-muted">(Only needed if DEMO_OTP is enabled)</span>
              </label>
              <input
                id="login-otp"
                type="text"
                className="form-control"
                placeholder="Leave blank unless OTP is configured"
                value={otp}
                onChange={(e) => setOtp(e.target.value)}
              />
            </div>

            <button type="submit" className="btn btn-primary btn-lg w-full" disabled={submitting}>
              {submitting ? 'Signing In...' : 'Sign In'}
            </button>
          </form>

          <div className="demo-accounts-box">
            <div className="text-xs fw-700 mb-1" style={{ color: 'var(--bg-dark)', textTransform: 'uppercase' }}>
              Imported Seed Accounts Notice
            </div>
            <p className="text-xs text-muted">
              Seeded accounts imported into MongoDB without <code>SEED_RESET_PASSWORD</code> use random bcrypt password hashes (the legacy <code>password123</code> default is not active). To test right away,{' '}
              <Link to="/register" className="fw-600 text-primary">register a new account</Link> or ask an administrator to assign a dev password on existing users.
            </p>
          </div>

          <p className="text-sm text-muted mt-3" style={{ textAlign: 'center' }}>
            New to ColdLink?{' '}
            <Link to="/register" className="fw-600 text-primary">
              Create an account
            </Link>
          </p>
        </div>
      </main>
    </div>
  );
}

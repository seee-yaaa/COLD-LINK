import { useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { PublicNavbar } from '../components/PublicNavbar.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { DISTRICTS, getDashboardPathForRole } from '../utils/formatters.js';

const ROLES = [
  { value: 'Farmer', label: 'Farmer / FPO' },
  { value: 'Owner', label: 'Cold Storage Owner' },
  { value: 'Transporter', label: 'Transporter' }
];

export function RegisterPage() {
  const { user, isAuthenticated, register } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const initialRole = ROLES.some((r) => r.value === searchParams.get('role'))
    ? searchParams.get('role')
    : 'Farmer';

  const [userId, setUserId] = useState('');
  const [role, setRole] = useState(initialRole);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [district, setDistrict] = useState('Hubli');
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

    const normalizedId = userId.trim().toUpperCase();
    const trimmedPhone = phone.trim();
    const trimmedEmail = email.trim().toLowerCase();

    if (!/^[A-Z0-9_-]{3,24}$/.test(normalizedId)) {
      setError('User ID must be 3–24 characters using letters, numbers, hyphens, or underscores.');
      return;
    }
    if (!/^\d{10,15}$/.test(trimmedPhone)) {
      setError('Phone number must contain 10 to 15 digits.');
      return;
    }
    if (trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError('Please enter a valid recovery email address.');
      return;
    }
    if (password.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }

    setSubmitting(true);
    try {
      const createdUser = await register({
        user_id: normalizedId,
        name: name.trim(),
        phone: trimmedPhone,
        email: trimmedEmail || undefined,
        district,
        role,
        password,
        otp: otp.trim() || undefined
      });
      showToast('Registration successful! Redirecting to your dashboard...');
      navigate(getDashboardPathForRole(createdUser.role), { replace: true });
    } catch (err) {
      setError(err.message || 'Registration failed.');
      showToast(err.message || 'Registration failed.', true);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-page">
      <PublicNavbar />

      <main className="auth-container">
        <div className="auth-card wide">
          <div className="mb-3" style={{ textAlign: 'center' }}>
            <h1 style={{ fontSize: '1.6rem', fontWeight: 800, color: 'var(--bg-dark)' }}>
              Create ColdLink Account
            </h1>
            <p className="text-sm text-muted">
              Join as a Farmer/FPO, Cold Storage Owner, or Reefer Transporter
            </p>
          </div>

          {error ? <div className="alert alert-error mb-2" role="alert">{error}</div> : null}

          <form className="flex flex-col gap-2" onSubmit={handleSubmit}>
            <div className="form-grid-2">
              <div className="form-group">
                <label className="form-label" htmlFor="reg-userid">User ID</label>
                <input
                  id="reg-userid"
                  type="text"
                  className="form-control"
                  placeholder="e.g. FARM10"
                  value={userId}
                  onChange={(e) => setUserId(e.target.value)}
                  required
                />
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="reg-role">Role</label>
                <select id="reg-role" className="form-control" value={role} onChange={(e) => setRole(e.target.value)} required>
                  {ROLES.map((r) => (
                    <option key={r.value} value={r.value}>{r.label}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="form-grid-2">
              <div className="form-group">
                <label className="form-label" htmlFor="reg-name">Full Name / Organization</label>
                <input
                  id="reg-name"
                  type="text"
                  className="form-control"
                  placeholder="e.g. Kiran Patil"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="reg-phone">Phone Number</label>
                <input
                  id="reg-phone"
                  type="tel"
                  className="form-control"
                  placeholder="10-digit mobile number"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="form-grid-2">
              <div className="form-group">
                <label className="form-label" htmlFor="reg-district">District</label>
                <select id="reg-district" className="form-control" value={district} onChange={(e) => setDistrict(e.target.value)} required>
                  {DISTRICTS.map((d) => (
                    <option key={d} value={d}>{d}</option>
                  ))}
                </select>
              </div>
              <div className="form-group">
                <label className="form-label" htmlFor="reg-password">Password (min 8 chars)</label>
                <input
                  id="reg-password"
                  type="password"
                  className="form-control"
                  placeholder="Create password (8+ chars)"
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="reg-email">
                Recovery Email <span className="text-xs text-muted">(Recommended for account recovery)</span>
              </label>
              <input
                id="reg-email"
                type="email"
                className="form-control"
                placeholder="e.g. kiran.patil@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="reg-otp">
                Verification OTP <span className="text-xs text-muted">(Only needed if DEMO_OTP is enabled)</span>
              </label>
              <input
                id="reg-otp"
                type="text"
                className="form-control"
                placeholder="Leave blank unless OTP is configured"
                value={otp}
                onChange={(e) => setOtp(e.target.value)}
              />
            </div>

            <button type="submit" className="btn btn-primary btn-lg w-full" disabled={submitting}>
              {submitting ? 'Creating Account...' : 'Register & Continue'}
            </button>
          </form>

          <p className="text-sm text-muted mt-3" style={{ textAlign: 'center' }}>
            Already have an account?{' '}
            <Link to="/login" className="fw-600 text-primary">
              Sign in here
            </Link>
          </p>
        </div>
      </main>
    </div>
  );
}

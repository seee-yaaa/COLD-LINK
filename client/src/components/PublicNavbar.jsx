import { useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { getDashboardPathForRole } from '../utils/formatters.js';
import { MenuIcon, SnowflakeIcon } from './Icons.jsx';

export function PublicNavbar() {
  const { user, isAuthenticated, logout } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    setMobileOpen(false);
    navigate('/');
  };

  return (
    <header className="navbar">
      <div className="container navbar-inner">
        <Link to="/" className="brand-logo" onClick={() => setMobileOpen(false)}>
          <span className="brand-icon">
            <SnowflakeIcon />
          </span>
          <span>
            Cold<span className="logo-accent">Link</span>
          </span>
        </Link>

        <nav className={`nav-links ${mobileOpen ? 'mobile-open' : ''}`} aria-label="Primary navigation">
          <NavLink to="/" end className={({ isActive }) => (isActive ? 'active' : '')} onClick={() => setMobileOpen(false)}>
            Home
          </NavLink>
          <NavLink to="/search-storage" className={({ isActive }) => (isActive ? 'active' : '')} onClick={() => setMobileOpen(false)}>
            Find Storage
          </NavLink>
          <NavLink to="/trucks" className={({ isActive }) => (isActive ? 'active' : '')} onClick={() => setMobileOpen(false)}>
            Reefer Trucks
          </NavLink>
          <Link to="/#how-it-works" onClick={() => setMobileOpen(false)}>
            How It Works
          </Link>
        </nav>

        <div className="nav-actions">
          {isAuthenticated && user ? (
            <>
              <Link to={getDashboardPathForRole(user.role)} className="btn btn-primary btn-sm">
                Go to Dashboard
              </Link>
              <button type="button" className="btn btn-ghost btn-sm" onClick={handleLogout}>
                Logout
              </button>
            </>
          ) : (
            <>
              <Link to="/login" className="btn btn-outline btn-sm">
                Login
              </Link>
              <Link to="/register" className="btn btn-primary btn-sm">
                Register
              </Link>
            </>
          )}
        </div>

        <button
          type="button"
          className="mobile-menu-btn"
          aria-label="Toggle navigation menu"
          aria-expanded={mobileOpen}
          onClick={() => setMobileOpen((prev) => !prev)}
        >
          <MenuIcon />
        </button>
      </div>
    </header>
  );
}

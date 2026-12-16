import { useEffect, useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import {
  CalendarIcon,
  CreditCardIcon,
  DashboardIcon,
  HomeIcon,
  LogoutIcon,
  MenuIcon,
  SearchIcon,
  SnowflakeIcon,
  TruckIcon,
  WarehouseIcon
} from './Icons.jsx';

function getLinksForRole(role) {
  if (role === 'Farmer') {
    return [
      { to: '/farmer/dashboard', label: 'Farmer Dashboard', Icon: DashboardIcon },
      { to: '/search-storage', label: 'Search Cold Storage', Icon: SearchIcon },
      { to: '/farmer/bookings', label: 'My Bookings', Icon: CalendarIcon },
      { to: '/farmer/payments', label: 'Billing & Payments', Icon: CreditCardIcon },
      { to: '/trucks', label: 'Refrigerated Trucks', Icon: TruckIcon }
    ];
  }
  if (role === 'Owner') {
    return [
      { to: '/owner/dashboard', label: 'Owner Dashboard', Icon: DashboardIcon },
      { to: '/search-storage', label: 'Browse Marketplace', Icon: WarehouseIcon },
      { to: '/trucks', label: 'Refrigerated Trucks', Icon: TruckIcon }
    ];
  }
  if (role === 'Transporter') {
    return [
      { to: '/transporter/dashboard', label: 'Transporter Dashboard', Icon: DashboardIcon },
      { to: '/trucks', label: 'All Listed Trucks', Icon: TruckIcon },
      { to: '/search-storage', label: 'Cold Storage Hubs', Icon: WarehouseIcon }
    ];
  }
  return [
    { to: '/', label: 'Home', Icon: HomeIcon },
    { to: '/search-storage', label: 'Search Cold Storage', Icon: SearchIcon },
    { to: '/trucks', label: 'Refrigerated Trucks', Icon: TruckIcon },
    { to: '/login', label: 'Login', Icon: LogoutIcon }
  ];
}

export function DashboardLayout({ title, children }) {
  const { user, isAuthenticated, logout } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    if (!sidebarOpen) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setSidebarOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [sidebarOpen]);

  const role = isAuthenticated && user ? user.role : 'Guest';
  const links = getLinksForRole(role);
  const initials =
    user?.name
      ?.split(' ')
      .map((w) => w[0])
      .join('')
      .slice(0, 2)
      .toUpperCase() || 'G';

  const handleLogout = async () => {
    await logout();
    setSidebarOpen(false);
    navigate('/login');
  };

  return (
    <div className="app-shell">
      <aside className={`sidebar ${sidebarOpen ? 'open' : ''}`} aria-label="Workspace sidebar">
        <div className="sidebar-header">
          <Link to="/" className="brand-logo" onClick={() => setSidebarOpen(false)}>
            <span className="brand-icon">
              <SnowflakeIcon />
            </span>
            <span>
              Cold<span className="logo-accent">Link</span>
            </span>
          </Link>
          <button
            type="button"
            className="sidebar-close-btn"
            aria-label="Close menu"
            onClick={() => setSidebarOpen(false)}
          >
            ✕
          </button>
        </div>

        <nav className="sidebar-nav">
          <div className="sidebar-section-label">{role === 'Guest' ? 'Explore' : `${role} Workspace`}</div>
          {links.map(({ to, label, Icon }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
              onClick={() => setSidebarOpen(false)}
            >
              <Icon />
              <span>{label}</span>
            </NavLink>
          ))}

          <div className="sidebar-section-label">Public</div>
          <Link to="/" className="sidebar-link" onClick={() => setSidebarOpen(false)}>
            <HomeIcon />
            <span>Home Page</span>
          </Link>
        </nav>

        <div className="sidebar-footer">
          {isAuthenticated && user ? (
            <button
              type="button"
              className="btn btn-ghost btn-sm w-full"
              style={{ color: '#fecaca', borderColor: 'rgba(255,255,255,0.18)' }}
              onClick={handleLogout}
            >
              <LogoutIcon />
              <span>Logout</span>
            </button>
          ) : (
            <Link to="/login" className="btn btn-primary btn-sm w-full" onClick={() => setSidebarOpen(false)}>
              Sign In
            </Link>
          )}
        </div>
      </aside>

      <div
        className={`sidebar-backdrop ${sidebarOpen ? 'open' : ''}`}
        onClick={() => setSidebarOpen(false)}
        aria-hidden="true"
      />

      <div className="main-wrapper">
        <header className="topbar">
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="mobile-menu-btn"
              aria-label="Toggle menu"
              onClick={() => setSidebarOpen((prev) => !prev)}
            >
              <MenuIcon />
            </button>
            <div className="topbar-title">
              <h1>{title}</h1>
            </div>
          </div>

          <div className="user-chip">
            {isAuthenticated && user ? (
              <>
                <span className="badge badge-role">{user.role}</span>
                <div className="text-sm" style={{ textAlign: 'right', lineHeight: 1.25 }}>
                  <div className="fw-600">{user.name}</div>
                  <div className="text-xs text-muted">
                    {user.district} • {user.user_id}
                  </div>
                </div>
                <div className="user-avatar">{initials}</div>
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
        </header>

        <main className="main-content">{children}</main>
      </div>
    </div>
  );
}

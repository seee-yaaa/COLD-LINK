/**
 * ColdLink - Shared UI, Navigation Shell, Modals, Toasts & Formatters
 */

(function (window) {
  'use strict';

  const ICONS = {
    snowflake: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="2" y1="12" x2="22" y2="12"/><line x1="12" y1="2" x2="12" y2="22"/><path d="m20 16-4-4 4-4"/><path d="m4 8 4 4-4 4"/><path d="m16 4-4 4-4-4"/><path d="m8 20 4-4 4 4"/></svg>`,
    dashboard: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="7" height="9" x="3" y="3" rx="1"/><rect width="7" height="5" x="14" y="3" rx="1"/><rect width="7" height="9" x="14" y="12" rx="1"/><rect width="7" height="5" x="3" y="16" rx="1"/></svg>`,
    search: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>`,
    warehouse: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 8.35V20a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8.35A2 2 0 0 1 3.26 6.5l8-3.2a2 2 0 0 1 1.48 0l8 3.2A2 2 0 0 1 22 8.35Z"/><path d="M6 18h12"/><path d="M6 14h12"/><rect width="12" height="12" x="6" y="10"/></svg>`,
    calendar: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="18" x="3" y="4" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>`,
    truck: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/><path d="M15 18H9"/><path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14"/><circle cx="17" cy="18" r="2"/><circle cx="7" cy="18" r="2"/></svg>`,
    creditCard: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="20" height="14" x="2" y="5" rx="2"/><line x1="2" y1="10" x2="22" y2="10"/></svg>`,
    logout: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>`,
    home: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>`,
    mapPin: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>`,
    menu: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="6" x2="20" y2="6"/><line x1="4" y1="18" x2="20" y2="18"/></svg>`
  };

  function getDashboardUrlForRole(role) {
    if (role === 'Owner') return 'owner-dashboard.html';
    if (role === 'Transporter') return 'transporter-dashboard.html';
    return 'farmer-dashboard.html';
  }

  function getTodayIso() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function bindDateRangeInputs(startEl, endEl, { minDate = getTodayIso(), maxDate = '' } = {}) {
    if (!startEl || !endEl) return;
    if (minDate) {
      startEl.min = minDate;
      endEl.min = startEl.value && startEl.value > minDate ? startEl.value : minDate;
    }
    if (maxDate) {
      startEl.max = maxDate;
      endEl.max = maxDate;
    }

    startEl.onchange = () => {
      const effectiveMin = startEl.value && (!minDate || startEl.value > minDate) ? startEl.value : minDate;
      endEl.min = effectiveMin || '';
      if (startEl.value && endEl.value && endEl.value < startEl.value) {
        endEl.value = startEl.value;
        endEl.dispatchEvent(new Event('input', { bubbles: true }));
      }
    };

    endEl.onchange = () => {
      if (startEl.value && endEl.value && endEl.value < startEl.value) {
        endEl.value = startEl.value;
        endEl.dispatchEvent(new Event('input', { bubbles: true }));
      }
    };
  }

  function daysBetween(startDateStr, endDateStr) {
    if (!startDateStr || !endDateStr) return 1;
    const start = new Date(startDateStr);
    const end = new Date(endDateStr);
    const diff = Math.round((end - start) / (1000 * 60 * 60 * 24));
    return diff > 0 ? diff : 1;
  }

  function formatINR(amount) {
    const num = Number(amount) || 0;
    return '₹' + num.toLocaleString('en-IN');
  }

  function statusBadge(status) {
    const key = String(status || '').toLowerCase().replace(/[^a-z0-9_-]/g, '');
    return `<span class="badge badge-${key}">${escapeHtml(status)}</span>`;
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function toast(message, isError = false) {
    let container = document.getElementById('coldlink-toast-container');
    if (!container) {
      container = document.createElement('div');
      container.id = 'coldlink-toast-container';
      container.className = 'toast-container';
      document.body.appendChild(container);
    }
    const el = document.createElement('div');
    el.className = `toast ${isError ? 'toast-error' : ''}`;
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transform = 'translateX(20px)';
      el.style.transition = 'all 0.2s ease';
      setTimeout(() => el.remove(), 220);
    }, 3200);
  }

  function openModal(modalId) {
    const el = document.getElementById(modalId);
    if (el) el.classList.add('open');
  }

  function closeModal(modalId) {
    const el = document.getElementById(modalId);
    if (el) el.classList.remove('open');
  }

  function requireAuth(allowedRoles) {
    const user = window.ColdLinkDB.getCurrentUser();
    if (!user) {
      window.location.href = 'login.html';
      return null;
    }
    if (allowedRoles && !allowedRoles.includes(user.role)) {
      window.location.href = getDashboardUrlForRole(user.role);
      return null;
    }
    return user;
  }

  function renderSidebar(activePage, user) {
    const sidebar = document.getElementById('app-sidebar');
    if (!sidebar) return;

    const role = user ? user.role : 'Guest';
    let links = [];

    if (role === 'Farmer') {
      links = [
        { id: 'farmer-dashboard', label: 'Farmer Dashboard', href: 'farmer-dashboard.html', icon: ICONS.dashboard },
        { id: 'search-storage', label: 'Search Cold Storage', href: 'search-storage.html', icon: ICONS.search },
        { id: 'my-bookings', label: 'My Bookings', href: 'my-bookings.html', icon: ICONS.calendar },
        { id: 'payments', label: 'Billing & Payments', href: 'payments.html', icon: ICONS.creditCard },
        { id: 'trucks', label: 'Refrigerated Trucks', href: 'trucks.html', icon: ICONS.truck }
      ];
    } else if (role === 'Owner') {
      links = [
        { id: 'owner-dashboard', label: 'Owner Dashboard', href: 'owner-dashboard.html', icon: ICONS.dashboard },
        { id: 'search-storage', label: 'Browse Marketplace', href: 'search-storage.html', icon: ICONS.warehouse },
        { id: 'trucks', label: 'Refrigerated Trucks', href: 'trucks.html', icon: ICONS.truck }
      ];
    } else if (role === 'Transporter') {
      links = [
        { id: 'transporter-dashboard', label: 'Transporter Dashboard', href: 'transporter-dashboard.html', icon: ICONS.dashboard },
        { id: 'trucks', label: 'All Listed Trucks', href: 'trucks.html', icon: ICONS.truck },
        { id: 'search-storage', label: 'Cold Storage Hubs', href: 'search-storage.html', icon: ICONS.warehouse }
      ];
    } else {
      links = [
        { id: 'home', label: 'Home', href: 'index.html', icon: ICONS.home },
        { id: 'search-storage', label: 'Search Cold Storage', href: 'search-storage.html', icon: ICONS.search },
        { id: 'trucks', label: 'Refrigerated Trucks', href: 'trucks.html', icon: ICONS.truck },
        { id: 'login', label: 'Login', href: 'login.html', icon: ICONS.logout }
      ];
    }

    sidebar.innerHTML = `
      <div class="sidebar-header">
        <a href="index.html" class="brand-logo">
          <span class="brand-icon">${ICONS.snowflake}</span>
          <span>Cold<span class="logo-accent">Link</span></span>
        </a>
        <button id="sidebar-close-btn" class="sidebar-close-btn" type="button" aria-label="Close menu">✕</button>
      </div>
      <nav class="sidebar-nav">
        <div class="sidebar-section-label">${role === 'Guest' ? 'Explore' : role + ' Workspace'}</div>
        ${links.map(l => `
          <a href="${l.href}" class="sidebar-link ${activePage === l.id ? 'active' : ''}">
            ${l.icon}
            <span>${l.label}</span>
          </a>
        `).join('')}
        <div class="sidebar-section-label">Public</div>
        <a href="index.html" class="sidebar-link">
          ${ICONS.home}
          <span>Home Page</span>
        </a>
      </nav>
      <div class="sidebar-footer">
        ${user ? `
          <button id="sidebar-logout-btn" class="btn btn-ghost btn-sm" style="width:100%; color:#fecaca; border-color:rgba(255,255,255,0.18);">
            ${ICONS.logout}
            <span>Logout</span>
          </button>
        ` : `
          <a href="login.html" class="btn btn-primary btn-sm" style="width:100%;">Sign In</a>
        `}
      </div>
    `;

    let backdrop = document.getElementById('sidebar-backdrop');
    if (!backdrop) {
      backdrop = document.createElement('div');
      backdrop.id = 'sidebar-backdrop';
      backdrop.className = 'sidebar-backdrop';
      document.body.appendChild(backdrop);
    }

    const closeSidebar = () => {
      sidebar.classList.remove('open');
      backdrop.classList.remove('open');
    };

    const closeBtn = document.getElementById('sidebar-close-btn');
    if (closeBtn) closeBtn.addEventListener('click', closeSidebar);
    backdrop.onclick = closeSidebar;
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && sidebar.classList.contains('open')) closeSidebar();
    });

    const logoutBtn = document.getElementById('sidebar-logout-btn');
    if (logoutBtn) {
      logoutBtn.addEventListener('click', () => {
        window.ColdLinkDB.setCurrentUser(null);
        window.location.href = 'login.html';
      });
    }
  }

  function renderTopbar(pageTitle, user) {
    const topbar = document.getElementById('app-topbar');
    if (!topbar) return;

    const initials = user
      ? user.name.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase()
      : 'G';

    topbar.innerHTML = `
      <div class="flex items-center gap-2">
        <button id="sidebar-toggle-btn" class="mobile-menu-btn" aria-label="Toggle menu">
          ${ICONS.menu}
        </button>
        <div class="topbar-title">
          <h1>${escapeHtml(pageTitle)}</h1>
        </div>
      </div>
      <div class="user-chip">
        ${user ? `
          <span class="badge badge-role">${escapeHtml(user.role)}</span>
          <div class="text-sm" style="text-align:right; line-height:1.25;">
            <div class="fw-600">${escapeHtml(user.name)}</div>
            <div class="text-xs text-muted">${escapeHtml(user.district)} • ${escapeHtml(user.user_id)}</div>
          </div>
          <div class="user-avatar">${initials}</div>
        ` : `
          <a href="login.html" class="btn btn-outline btn-sm">Login</a>
          <a href="register.html" class="btn btn-primary btn-sm">Register</a>
        `}
      </div>
    `;

    const toggleBtn = document.getElementById('sidebar-toggle-btn');
    const sidebar = document.getElementById('app-sidebar');
    if (toggleBtn && sidebar) {
      toggleBtn.addEventListener('click', () => {
        const isOpen = sidebar.classList.toggle('open');
        const backdrop = document.getElementById('sidebar-backdrop');
        if (backdrop) backdrop.classList.toggle('open', isOpen);
      });
    }
  }

  function initDashboardShell(activePage, pageTitle, allowedRoles = null) {
    let user = window.ColdLinkDB.getCurrentUser();
    if (allowedRoles) {
      user = requireAuth(allowedRoles);
      if (!user) return null;
    }
    renderSidebar(activePage, user);
    renderTopbar(pageTitle, user);
    return user;
  }

  function initPublicNavbar(activePage) {
    const navEl = document.getElementById('public-navbar');
    if (!navEl) return;
    const user = window.ColdLinkDB.getCurrentUser();

    navEl.innerHTML = `
      <div class="container navbar-inner">
        <a href="index.html" class="brand-logo">
          <span class="brand-icon">${ICONS.snowflake}</span>
          <span>Cold<span class="logo-accent">Link</span></span>
        </a>
        <div class="nav-links" id="public-nav-links">
          <a href="index.html" class="${activePage === 'home' ? 'active' : ''}">Home</a>
          <a href="search-storage.html" class="${activePage === 'search-storage' ? 'active' : ''}">Find Storage</a>
          <a href="trucks.html" class="${activePage === 'trucks' ? 'active' : ''}">Reefer Trucks</a>
          <a href="index.html#how-it-works">How It Works</a>
        </div>
        <div class="nav-actions">
          ${user ? `
            <a href="${getDashboardUrlForRole(user.role)}" class="btn btn-primary btn-sm">Go to Dashboard</a>
            <button id="public-logout-btn" class="btn btn-ghost btn-sm">Logout</button>
          ` : `
            <a href="login.html" class="btn btn-outline btn-sm">Login</a>
            <a href="register.html" class="btn btn-primary btn-sm">Register</a>
          `}
        </div>
        <button class="mobile-menu-btn" id="public-mobile-toggle" aria-label="Menu">
          ${ICONS.menu}
        </button>
      </div>
    `;

    const toggle = document.getElementById('public-mobile-toggle');
    const links = document.getElementById('public-nav-links');
    if (toggle && links) {
      toggle.addEventListener('click', () => links.classList.toggle('mobile-open'));
    }

    const logoutBtn = document.getElementById('public-logout-btn');
    if (logoutBtn) {
      logoutBtn.addEventListener('click', () => {
        window.ColdLinkDB.setCurrentUser(null);
        window.location.reload();
      });
    }
  }

  window.ColdLinkUI = {
    ICONS,
    getDashboardUrlForRole,
    getTodayIso,
    bindDateRangeInputs,
    daysBetween,
    formatINR,
    statusBadge,
    escapeHtml,
    toast,
    openModal,
    closeModal,
    requireAuth,
    initDashboardShell,
    initPublicNavbar
  };
})(window);

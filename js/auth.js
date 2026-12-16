/**
 * ColdLink - Authentication (Login & Registration with Demo OTP 1234)
 */

(function () {
  'use strict';

  const DEMO_OTP = '1234';

  function initLogin() {
    const form = document.getElementById('login-form');
    if (!form) return;

    // Quick-fill demo account buttons
    document.querySelectorAll('[data-demo-user]').forEach(btn => {
      btn.addEventListener('click', () => {
        const uid = btn.getAttribute('data-demo-user');
        document.getElementById('login-userid').value = uid;
        document.getElementById('login-password').value = 'password123';
        document.getElementById('login-otp').value = DEMO_OTP;
        ColdLinkUI.toast(`Filled demo credentials for ${uid}. Click Sign In!`);
      });
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const identifier = document.getElementById('login-userid').value.trim();
      const password = document.getElementById('login-password').value;
      const otp = document.getElementById('login-otp').value.trim();

      try {
        const user = await ColdLinkAPI.login({ identifier, password, otp });
        ColdLinkUI.toast(`Welcome back, ${user.name}!`);
        setTimeout(() => {
          window.location.href = ColdLinkUI.getDashboardUrlForRole(user.role);
        }, 450);
      } catch (err) {
        ColdLinkUI.toast(err.message || 'Login failed.', true);
      }
    });
  }

  function initRegister() {
    const form = document.getElementById('register-form');
    if (!form) return;

    const params = new URLSearchParams(window.location.search);
    const preRole = params.get('role');
    if (preRole) {
      const roleSelect = document.getElementById('reg-role');
      if (roleSelect) roleSelect.value = preRole;
    }

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const user_id = document.getElementById('reg-userid').value.trim().toUpperCase();
      const name = document.getElementById('reg-name').value.trim();
      const phone = document.getElementById('reg-phone').value.trim();
      const district = document.getElementById('reg-district').value;
      const role = document.getElementById('reg-role').value;
      const password = document.getElementById('reg-password').value;
      const otp = document.getElementById('reg-otp').value.trim();

      try {
        await ColdLinkAPI.register({ user_id, name, phone, district, role, password, otp });
        ColdLinkUI.toast('Registration successful! Redirecting to your dashboard...');
        setTimeout(() => {
          window.location.href = ColdLinkUI.getDashboardUrlForRole(role);
        }, 500);
      } catch (err) {
        ColdLinkUI.toast(err.message || 'Registration failed.', true);
      }
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    ColdLinkUI.initPublicNavbar('auth');
    initLogin();
    initRegister();
  });
})();

/**
 * QuoteCraft Pro - B2B Team Portal Auth Controller
 * Manages B2B session, login gate modal, and permission state.
 */

(function (window) {
  'use strict';

  const B2BAuth = {
    currentUser: null,

    async init() {
      this.bindEvents();
      await this.checkSession();
    },

    bindEvents() {
      const loginForm = document.getElementById('b2b-login-form');
      if (loginForm) {
        loginForm.addEventListener('submit', (e) => this.handleLogin(e));
      }

      const logoutBtn = document.getElementById('b2b-logout-btn');
      if (logoutBtn) {
        logoutBtn.addEventListener('click', (e) => {
          e.preventDefault();
          this.handleLogout();
        });
      }

      // 3-Way Role Switcher Tabs on B2B Login Modal
      const tabB2b = document.getElementById('b2b-tab-exec');
      const tabSales = document.getElementById('b2b-tab-sales');
      const tabAdmin = document.getElementById('b2b-tab-admin');
      const roleHint = document.getElementById('b2b-role-hint-box');
      const submitBtn = document.getElementById('b2b-login-submit');

      this.activeRole = 'b2b';

      const setB2BRoleTab = (role) => {
        this.activeRole = role;
        [tabB2b, tabSales, tabAdmin].forEach(t => {
          if (t) {
            t.style.background = 'transparent';
            t.style.color = 'var(--text-muted, #6e6e73)';
            t.style.boxShadow = 'none';
          }
        });

        if (role === 'b2c') {
          if (tabSales) {
            tabSales.style.background = '#ffffff';
            tabSales.style.color = '#34c759';
            tabSales.style.boxShadow = '0 2px 8px rgba(0, 0, 0, 0.08), 0 1px 2px rgba(0, 0, 0, 0.04)';
          }
          if (roleHint) {
            roleHint.style.background = 'rgba(52, 199, 89, 0.08)';
            roleHint.style.borderColor = 'rgba(52, 199, 89, 0.25)';
            roleHint.style.color = '#1d1d1f';
            roleHint.innerHTML = '<strong>☀️ B2C Residential Portal:</strong> Residential rooftop solar quotations and subsidy proposals. Enter credentials to open B2C workspace.';
          }
          if (submitBtn) submitBtn.innerHTML = '<span>Log In</span>';
        } else if (role === 'admin') {
          if (tabAdmin) {
            tabAdmin.style.background = '#ffffff';
            tabAdmin.style.color = '#af52de';
            tabAdmin.style.boxShadow = '0 2px 8px rgba(0, 0, 0, 0.08), 0 1px 2px rgba(0, 0, 0, 0.04)';
          }
          if (roleHint) {
            roleHint.style.background = 'rgba(175, 82, 222, 0.08)';
            roleHint.style.borderColor = 'rgba(175, 82, 222, 0.25)';
            roleHint.style.color = '#1d1d1f';
            roleHint.innerHTML = '<strong>🛡️ Master Administrator:</strong> Full dual-portal executive access, user management, and unified dashboard.';
          }
          if (submitBtn) submitBtn.innerHTML = '<span>Log In</span>';
        } else {
          if (tabB2b) {
            tabB2b.style.background = '#ffffff';
            tabB2b.style.color = '#0071e3';
            tabB2b.style.boxShadow = '0 2px 8px rgba(0, 0, 0, 0.08), 0 1px 2px rgba(0, 0, 0, 0.04)';
          }
          if (roleHint) {
            roleHint.style.background = 'rgba(0, 113, 227, 0.08)';
            roleHint.style.borderColor = 'rgba(0, 113, 227, 0.25)';
            roleHint.style.color = '#1d1d1f';
            roleHint.innerHTML = '<strong>🏢 B2B Commercial Portal:</strong> Access commercial quotations, authorized dealer pricing, and Proforma Invoices (PI).';
          }
          if (submitBtn) submitBtn.innerHTML = '<span>Log In</span>';
        }
      };

      if (tabB2b) tabB2b.addEventListener('click', () => setB2BRoleTab('b2b'));
      if (tabSales) tabSales.addEventListener('click', () => setB2BRoleTab('b2c'));
      if (tabAdmin) tabAdmin.addEventListener('click', () => setB2BRoleTab('admin'));

      // Password visibility toggle
      const btnTogglePass = document.getElementById('btn-toggle-b2b-pass');
      if (btnTogglePass) {
        btnTogglePass.addEventListener('click', () => {
          const passInp = document.getElementById('b2b-inp-pass');
          if (passInp) {
            passInp.type = passInp.type === 'password' ? 'text' : 'password';
          }
        });
      }

      // Demo quick login buttons
      const btnDemoManager = document.getElementById('btn-demo-b2b-manager');
      if (btnDemoManager) {
        btnDemoManager.addEventListener('click', () => {
          setB2BRoleTab('b2b');
          document.getElementById('b2b-inp-user').value = 'b2bmanager';
          document.getElementById('b2b-inp-pass').value = 'b2bpass888';
          document.getElementById('b2b-login-form').requestSubmit();
        });
      }

      const btnDemoExec = document.getElementById('btn-demo-b2b-exec');
      if (btnDemoExec) {
        btnDemoExec.addEventListener('click', () => {
          setB2BRoleTab('b2b');
          document.getElementById('b2b-inp-user').value = 'b2bexec';
          document.getElementById('b2b-inp-pass').value = 'b2bpass888';
          document.getElementById('b2b-login-form').requestSubmit();
        });
      }

      const btnDemoSales = document.getElementById('btn-demo-b2c-sales');
      if (btnDemoSales) {
        btnDemoSales.addEventListener('click', () => {
          setB2BRoleTab('b2c');
          // Automatically redirect to B2C Residential Portal
          window.location.href = '../';
        });
      }

      const btnDemoAdmin = document.getElementById('btn-demo-b2b-admin');
      if (btnDemoAdmin) {
        btnDemoAdmin.addEventListener('click', () => {
          setB2BRoleTab('admin');
          document.getElementById('b2b-inp-user').value = 'ADMIN';
          document.getElementById('b2b-inp-pass').value = 'kehansri888';
          document.getElementById('b2b-login-form').requestSubmit();
        });
      }

      // Listen for custom auth events from API
      window.addEventListener('b2b:auth_required', () => {
        this.showLoginModal('Session expired. Please log in again.');
      });

      window.addEventListener('b2b:logout', () => {
        this.showLoginModal();
      });
    },

    async checkSession() {
      try {
        const res = await window.B2BApi.checkAuth();
        if (res && res.authenticated) {
          this.currentUser = res;
          this.hideLoginModal();
          this.updateUserUI(res);
          window.dispatchEvent(new CustomEvent('b2b:authenticated', { detail: res }));
          return true;
        } else {
          this.currentUser = null;
          this.showLoginModal();
          return false;
        }
      } catch (e) {
        this.showLoginModal();
        return false;
      }
    },

    async handleLogin(e) {
      if (e) e.preventDefault();
      const userEl = document.getElementById('b2b-inp-user');
      const passEl = document.getElementById('b2b-inp-pass');
      const errBox = document.getElementById('b2b-login-error');
      const submitBtn = document.getElementById('b2b-login-submit');

      const username = userEl ? userEl.value.trim() : '';
      const password = passEl ? passEl.value.trim() : '';

      if (!username || !password) {
        this.showError('Please enter both your work username/email and password.');
        return;
      }

      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.innerHTML = '<span>Verifying credentials...</span>';
      }
      if (errBox) errBox.style.display = 'none';

      try {
        if (this.activeRole === 'b2c' || username.toUpperCase() === 'SALES') {
          // Attempt B2C authentication
          try {
            const b2cRes = await fetch('/api/auth/login', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ username, password })
            });
            const b2cData = await b2cRes.json();
            if (b2cData && b2cData.success) {
              try {
                localStorage.setItem('quotecraft_auth_token', b2cData.token || 'sales_token');
                localStorage.setItem('quotecraft_auth_role', 'sales');
                localStorage.setItem('quotecraft_auth_user', b2cData.username || username);
                localStorage.setItem('quotecraft_auth_display', b2cData.displayName || username);
              } catch (_) {
                try {
                  sessionStorage.setItem('quotecraft_auth_token', b2cData.token || 'sales_token');
                  sessionStorage.setItem('quotecraft_auth_role', 'sales');
                  sessionStorage.setItem('quotecraft_auth_user', b2cData.username || username);
                  sessionStorage.setItem('quotecraft_auth_display', b2cData.displayName || username);
                } catch (__) {}
              }
              if (window.B2BApp) window.B2BApp.showToast('Redirecting to B2C Residential Portal...', 'info');
              setTimeout(() => { window.location.href = '../'; }, 400);
              return;
            }
          } catch (e) {
            // Offline fallback for SALES
            if (username.toUpperCase() === 'SALES' && password === 'sales888') {
              try {
                localStorage.setItem('quotecraft_auth_token', 'offline_sales_token');
                localStorage.setItem('quotecraft_auth_role', 'sales');
                localStorage.setItem('quotecraft_auth_user', 'SALES');
                localStorage.setItem('quotecraft_auth_display', 'Rahul Saw (Sales Lead)');
              } catch (_) {
                try {
                  sessionStorage.setItem('quotecraft_auth_token', 'offline_sales_token');
                  sessionStorage.setItem('quotecraft_auth_role', 'sales');
                  sessionStorage.setItem('quotecraft_auth_user', 'SALES');
                  sessionStorage.setItem('quotecraft_auth_display', 'Rahul Saw (Sales Lead)');
                } catch (__) {}
              }
              window.location.href = '../';
              return;
            }
          }
        }

        const res = await window.B2BApi.login(username, password);
        if (res && res.success) {
          this.currentUser = res;
          this.hideLoginModal();
          this.updateUserUI(res);
          window.dispatchEvent(new CustomEvent('b2b:authenticated', { detail: res }));
          
          if (window.B2BApp && typeof window.B2BApp.showToast === 'function') {
            window.B2BApp.showToast(`Welcome back, ${res.displayName || res.username}!`, 'success');
          }
        }
      } catch (err) {
        // If storage quota was exceeded, auto-purge bulky items and retry transparently
        if (err && (err.name === 'QuotaExceededError' || (err.message && err.message.toLowerCase().includes('quota')))) {
          try {
            ['quotecraft_cloud_quotes_cache', 'quotecraft_quotes_local_cache', 'quotecraft_users_cache', 'b2b_custom_signature', 'quotecraft_saved_quotes_backup', 'kehansri_b2b_quotes', 'kehansri_b2b_pis'].forEach(k => {
              try { localStorage.removeItem(k); } catch (_) {}
            });
            const retryRes = await window.B2BApi.login(username, password);
            if (retryRes && retryRes.success) {
              this.currentUser = retryRes;
              this.hideLoginModal();
              this.updateUserUI(retryRes);
              window.dispatchEvent(new CustomEvent('b2b:authenticated', { detail: retryRes }));
              return;
            }
          } catch (retryErr) {
            this.showError('Browser storage is full. Please clear temporary browser data or use incognito/private mode.');
            return;
          }
        }

        if (err.message && err.message.includes('B2C Residential Portal')) {
          this.showError('This account is assigned to B2C Residential. Click the "B2C Executive" tab or open the B2C portal.');
        } else {
          this.showError(err.message || 'Login failed. Please check your credentials.');
        }
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.innerHTML = '<span>Log In</span>';
        }
      }
    },

    handleLogout() {
      if (confirm('Are you sure you want to sign out of the B2B Commercial Portal?')) {
        window.B2BApi.logout();
        this.currentUser = null;
        this.showLoginModal('You have successfully signed out.');
      }
    },

    showLoginModal(msg = '') {
      const modal = document.getElementById('b2b-login-modal');
      const mainApp = document.getElementById('b2b-main-app');
      if (modal) modal.style.display = 'flex';
      if (mainApp) mainApp.style.display = 'none';

      if (msg) {
        const infoBox = document.getElementById('b2b-login-info');
        if (infoBox) {
          infoBox.textContent = msg;
          infoBox.style.display = 'block';
        }
      }
    },

    hideLoginModal() {
      const modal = document.getElementById('b2b-login-modal');
      const mainApp = document.getElementById('b2b-main-app');
      if (modal) modal.style.display = 'none';
      if (mainApp) mainApp.style.display = 'flex';
    },

    showError(msg) {
      const errBox = document.getElementById('b2b-login-error');
      if (errBox) {
        errBox.textContent = msg;
        errBox.style.display = 'block';
      }
    },

    updateUserUI(user) {
      const nameEl = document.getElementById('b2b-user-display-name');
      const roleEl = document.getElementById('b2b-user-role-badge');
      const avatarEl = document.getElementById('b2b-user-avatar');

      const displayName = user.displayName || user.username || 'B2B User';
      let roleLabel = 'Executive';
      let roleClass = 'role-badge-exec';

      if (user.role === 'admin') {
        roleLabel = 'Administrator';
        roleClass = 'role-badge-admin';
      } else if (user.role === 'b2b_manager') {
        roleLabel = 'B2B Manager';
        roleClass = 'role-badge-manager';
      }

      if (nameEl) nameEl.textContent = displayName;
      if (roleEl) {
        roleEl.textContent = roleLabel;
        roleEl.className = 'b2b-role-badge ' + roleClass;
      }
      if (avatarEl) {
        avatarEl.textContent = displayName.charAt(0).toUpperCase();
      }

      // Hide or show manager-only features
      const managerOnlyEls = document.querySelectorAll('.manager-only');
      managerOnlyEls.forEach(el => {
        el.style.display = user.isManager || user.isAdmin ? '' : 'none';
      });

      // Hide or show admin-only features
      const adminOnlyEls = document.querySelectorAll('.admin-only');
      adminOnlyEls.forEach(el => {
        if (user.isAdmin) {
          el.style.display = (el.tagName === 'A' || el.tagName === 'BUTTON') ? 'inline-flex' : '';
        } else {
          el.style.display = 'none';
        }
      });

      // SSO Synchronization to B2C Residential Portal
      if (user.isAdmin) {
        localStorage.setItem("quotecraft_auth_token", B2BApi.getToken());
        localStorage.setItem("quotecraft_auth_role", "admin");
        localStorage.setItem("quotecraft_auth_user", user.username || "ADMIN");
        localStorage.setItem("quotecraft_auth_display", user.displayName || "Administrator");
      }
    }
  };

  window.B2BAuth = B2BAuth;
})(window);

/**
 * QuoteCraft Pro - Authentication & Backend Portal Manager
 * 
 * Features:
 * - Full-Screen Auth Gate: First screen seen on visit / logged out state
 * - Salesperson Authentication: Username: SALES | Password: sales888
 * - Admin Authentication: Username: ADMIN | Password: kehansri888
 * - Role-Based Security: Bank details strictly locked for salespersons, editable for Admin
 * - Dual-Mode Support: Python Backend / SQLite DB + Standalone browser / GitHub Pages + Supabase
 * - Sales Workspace & Quotes Sync
 * - Admin Master Configuration & Analytics Hub
 * - Date Range & Salesperson Quotation Filtering
 * - Day-Wise Quotation Reporting & Printable Summaries
 * - Excel (.xlsx / .csv) Data Export Engine
 */

class AdminAuthManager {
  constructor() {
    this.token = sessionStorage.getItem("quotecraft_auth_token") ||
      localStorage.getItem("quotecraft_auth_token") ||
      sessionStorage.getItem("quotecraft_admin_token") || null;
    this.role = sessionStorage.getItem("quotecraft_auth_role") ||
      localStorage.getItem("quotecraft_auth_role") || null;
    this.username = sessionStorage.getItem("quotecraft_auth_user") ||
      localStorage.getItem("quotecraft_auth_user") || null;
    this.displayName = sessionStorage.getItem("quotecraft_auth_display") ||
      localStorage.getItem("quotecraft_auth_display") || null;

    this.companyConfig = null;
    this.quoteFilters = {
      preset: "all",
      startDate: "",
      endDate: "",
      salesRep: "all",
      search: ""
    };
    this.b2bFilters = {
      preset: "all",
      startDate: "",
      endDate: "",
      creator: "all",
      status: "all",
      search: ""
    };
    this.cachedQuotesList = [];
    this.cachedB2BQuotes = [];
    this.cachedB2BPIs = [];
    this.cachedB2BDealers = [];
    this.filteredB2BList = [];
    this.b2bSubView = "quotes";
    this.masterSalesRepsList = new Set(["ADMIN", "SALES"]);
    this._searchDebounce = null;

    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", () => this.init());
    } else {
      this.init();
    }
  }

  get isAdmin() {
    return this.role === "admin";
  }

  get isSales() {
    return this.role === "sales" || this.role === "admin";
  }

  get isAuthenticated() {
    return !!this.role;
  }

  getApiBase() {
    if (window.location.protocol === "file:" || !window.location.host) {
      return "http://localhost:8899";
    }
    return "";
  }

  async init() {
    await this.fetchCompanyConfig();
    if (this.token) {
      await this.verifySession();
    }
    this.applyLockStateToUI();
    this.bindEvents();
  }

  /**
   * Fetches official company & bank details from cloud DB, backend, or local cache
   */
  async fetchCompanyConfig() {
    if (window.cloudDb) {
      const res = await window.cloudDb.fetchCompanyConfig();
      if (res && res.success && res.config) {
        this.companyConfig = res.config;
        this.applyConfigToState(res.config);
        return res.config;
      }
    }

    try {
      const resp = await fetch(this.getApiBase() + "/api/config");
      if (resp.ok) {
        const data = await resp.json();
        if (data.success && data.config) {
          this.companyConfig = data.config;
          this.applyConfigToState(data.config);
          return data.config;
        }
      }
    } catch (e) { }

    // Default Master Config
    const fallbackConfig = {
      bank_label: "KehanSri Solar (Primary)",
      bank_name: "ICICI BANK",
      account_name: "KehanSri Solar",
      account_number: "38205006367",
      ifsc_code: "ICIC0000382",
      branch_address: "Banjara Hills, Road No 12, Hyderabad: 500034",
      bank2_label: "Kehansri Energy (2nd Company)",
      bank2_name: "ICICI BANK LIMITED",
      bank2_account_name: "Kehansri  Energy (OPC) Solutions",
      bank2_account_number: "038205006367",
      bank2_ifsc_code: "ICIC0000382",
      bank2_branch_address: "BANJARA  HILLS",
      company_name: "KehanSri Solar",
      company_email: "sales@kehansrisolar.com",
      company_phone: "+91 9493858086",
      company_address: "Street- 19, Sri Shyam Nagar, Telecom Nagar, Gachibowli, Hyderabad, Telangana: 500081",
      sales_username: "SALES"
    };
    this.applyConfigToState(fallbackConfig);
    return fallbackConfig;
  }

  /**
   * Applies official bank details into current quote state and locks fields
   */
  applyConfigToState(cfg) {
    if (!cfg) return;
    this.companyConfig = cfg;

    const bank1 = {
      label: cfg.bank_label || cfg.bankLabel || "KehanSri Solar (Primary)",
      bankName: cfg.bank_name || cfg.bankName || "ICICI BANK",
      accountName: cfg.account_name || cfg.accountName || "KehanSri Solar",
      accountNumber: cfg.account_number || cfg.accountNumber || "38205006367",
      routingOrIfsc: cfg.ifsc_code || cfg.routingOrIfsc || "ICIC0000382",
      notes: cfg.branch_address || cfg.notes || cfg.branchAddress || "Banjara Hills, Road No 12, Hyderabad: 500034"
    };

    const bank2 = {
      label: cfg.bank2_label || cfg.bank2Label || "Kehansri Energy (2nd Company)",
      bankName: cfg.bank2_name || cfg.bank2Name || "ICICI BANK LIMITED",
      accountName: cfg.bank2_account_name || cfg.bank2AccountName || "Kehansri  Energy (OPC) Solutions",
      accountNumber: cfg.bank2_account_number || cfg.bank2AccountNumber || "038205006367",
      routingOrIfsc: cfg.bank2_ifsc_code || cfg.bank2RoutingOrIfsc || cfg.bank2Ifsc || "ICIC0000382",
      notes: cfg.bank2_branch_address || cfg.bank2BranchAddress || cfg.bank2Notes || "BANJARA  HILLS"
    };

    if (typeof state !== "undefined") {
      const curPayment = state.getQuote().paymentDetails || {};
      const selectedBankChoice = curPayment.selectedBank === "bank2" ? "bank2" : "bank1";
      const activeBank = selectedBankChoice === "bank2" ? bank2 : bank1;

      state.updatePayment({
        selectedBank: selectedBankChoice,
        bankName: activeBank.bankName,
        accountName: activeBank.accountName,
        accountNumber: activeBank.accountNumber,
        routingOrIfsc: activeBank.routingOrIfsc,
        notes: activeBank.notes,
        bank1,
        bank2
      });

      const compAddr = cfg.company_address || cfg.companyAddress;
      const compName = cfg.company_name || cfg.companyName;
      const compEmail = cfg.company_email || cfg.companyEmail;
      const compPhone = cfg.company_phone || cfg.companyPhone;

      const bizUpdates = {};
      if (compAddr) bizUpdates.address = compAddr;
      if (compName) bizUpdates.name = compName;
      if (compEmail) bizUpdates.email = compEmail;
      if (compPhone) bizUpdates.phone = compPhone;

      if (Object.keys(bizUpdates).length > 0) {
        state.updateBusiness(bizUpdates);
      }

      // Keep SAMPLE_QUOTATION in sync so subsequent resets or clean quotations preserve master config
      if (typeof SAMPLE_QUOTATION !== "undefined" && SAMPLE_QUOTATION.business) {
        if (compAddr) SAMPLE_QUOTATION.business.address = compAddr;
        if (compName) SAMPLE_QUOTATION.business.name = compName;
        if (compEmail) SAMPLE_QUOTATION.business.email = compEmail;
        if (compPhone) SAMPLE_QUOTATION.business.phone = compPhone;
        SAMPLE_QUOTATION.paymentDetails = {
          bankName: activeBank.bankName,
          accountName: activeBank.accountName,
          accountNumber: activeBank.accountNumber,
          routingOrIfsc: activeBank.routingOrIfsc,
          notes: activeBank.notes,
          bank1,
          bank2,
          selectedBank: selectedBankChoice
        };
      }
    }

    this.updateBankChoiceLabels(bank1, bank2);

    // Refresh active form fields and live preview
    if (window.quoteApp) {
      if (typeof window.quoteApp.renderFormFromState === "function") {
        window.quoteApp.renderFormFromState();
      }
      if (typeof window.quoteApp.renderLivePreview === "function") {
        window.quoteApp.renderLivePreview();
      }
    }
  }

  updateBankChoiceLabels(bank1, bank2) {
    const l1Title = document.getElementById("lbl-bank1-title");
    const l1Sub = document.getElementById("lbl-bank1-subtitle");
    const l2Title = document.getElementById("lbl-bank2-title");
    const l2Sub = document.getElementById("lbl-bank2-subtitle");

    if (l1Title && bank1) l1Title.textContent = bank1.label || `Bank 1: ${bank1.accountName}`;
    if (l1Sub && bank1) l1Sub.textContent = `${bank1.bankName} • ${bank1.accountNumber}`;
    if (l2Title && bank2) l2Title.textContent = bank2.label || `Bank 2: ${bank2.accountName}`;
    if (l2Sub && bank2) l2Sub.textContent = `${bank2.bankName} • ${bank2.accountNumber}`;
  }

  /**
   * Verifies if stored token is an active session (Admin or Sales)
   */
  async verifySession() {
    if (!this.token) {
      // Check if Admin session exists from B2B portal
      const b2bToken = localStorage.getItem("kehansri_b2b_token");
      const b2bUser = localStorage.getItem("kehansri_b2b_user");
      if (b2bToken && b2bUser) {
        try {
          const u = JSON.parse(b2bUser);
          if (u.role === "admin" || u.isAdmin) {
            this.token = b2bToken;
            this.role = "admin";
            this.username = u.username || "ADMIN";
            this.displayName = u.displayName || "Administrator";
            this.applyLockStateToUI();
            return true;
          }
        } catch (e) { }
      }

      this.role = null;
      this.username = null;
      this.displayName = null;
      this.applyLockStateToUI();
      return false;
    }

    if (
      this.token.startsWith("local_admin_session") ||
      this.token.startsWith("master_admin_session") ||
      this.token.startsWith("sb_b2b_admin")
    ) {
      this.role = "admin";
      this.username = sessionStorage.getItem("quotecraft_auth_user") || localStorage.getItem("quotecraft_auth_user") || "ADMIN";
      this.displayName = sessionStorage.getItem("quotecraft_auth_display") || localStorage.getItem("quotecraft_auth_display") || "Administrator";
      try {
        localStorage.setItem("kehansri_b2b_token", this.token);
        localStorage.setItem("kehansri_b2b_user", JSON.stringify({
          role: "admin",
          username: this.username,
          displayName: this.displayName,
          isAdmin: true,
          isManager: true
        }));
      } catch (_) {}
      this.applyLockStateToUI();
      return true;
    }

    if (
      this.token.startsWith("local_sales_session") ||
      this.token.startsWith("master_sales_session") ||
      this.token.startsWith("cloud_session_") ||
      this.token.startsWith("local_session_")
    ) {
      const savedRole = sessionStorage.getItem("quotecraft_auth_role") || localStorage.getItem("quotecraft_auth_role") || "sales";
      this.role = savedRole;
      this.username = sessionStorage.getItem("quotecraft_auth_user") || localStorage.getItem("quotecraft_auth_user") || "SALES";
      this.displayName = sessionStorage.getItem("quotecraft_auth_display") || localStorage.getItem("quotecraft_auth_display") || "Sales Executive";
      if (this.role === "admin") {
        try {
          localStorage.setItem("kehansri_b2b_token", this.token);
          localStorage.setItem("kehansri_b2b_user", JSON.stringify({
            role: "admin",
            username: this.username,
            displayName: this.displayName,
            isAdmin: true,
            isManager: true
          }));
        } catch (_) {}
      }
      this.applyLockStateToUI();
      return true;
    }

    try {
      const resp = await fetch(this.getApiBase() + "/api/auth/check", {
        headers: { "Authorization": `Bearer ${this.token}` }
      });
      if (resp.ok) {
        const data = await resp.json();
        if (data.authenticated) {
          this.role = data.role;
          this.username = data.username;
          this.displayName = data.displayName || data.username;

          if (this.role === "admin") {
            localStorage.setItem("kehansri_b2b_token", this.token);
            localStorage.setItem("kehansri_b2b_user", JSON.stringify({
              role: "admin",
              username: this.username,
              displayName: this.displayName,
              isAdmin: true,
              isManager: true
            }));
          }

          this.applyLockStateToUI();
          return true;
        }
      }
    } catch (e) { }

    // Invalid session
    this.logout(false);
    return false;
  }

  /**
   * Safely persists auth session to sessionStorage and localStorage without quota failures
   */
  safeSaveAuthSession(token, role, username, displayName) {
    try {
      sessionStorage.setItem("quotecraft_auth_token", token);
      sessionStorage.setItem("quotecraft_auth_role", role);
      sessionStorage.setItem("quotecraft_auth_user", username);
      sessionStorage.setItem("quotecraft_auth_display", displayName);
    } catch (_) {}

    try {
      localStorage.setItem("quotecraft_auth_token", token);
      localStorage.setItem("quotecraft_auth_role", role);
      localStorage.setItem("quotecraft_auth_user", username);
      localStorage.setItem("quotecraft_auth_display", displayName);
    } catch (e) {
      // Auto-purge bulky non-essential caches if browser quota is reached
      try {
        const bulkyKeys = [
          'quotecraft_cloud_quotes_cache',
          'quotecraft_quotes_local_cache',
          'quotecraft_users_cache',
          'b2b_custom_signature',
          'quotecraft_saved_quotes_backup',
          'kehansri_b2b_quotes',
          'kehansri_b2b_pis'
        ];
        bulkyKeys.forEach(k => { try { localStorage.removeItem(k); } catch (_) {} });
        localStorage.setItem("quotecraft_auth_token", token);
        localStorage.setItem("quotecraft_auth_role", role);
        localStorage.setItem("quotecraft_auth_user", username);
        localStorage.setItem("quotecraft_auth_display", displayName);
      } catch (e2) {}
    }
  }

  /**
   * Logs in a user (Admin or Salesperson)
   */
  async login(username, password) {
    const rawUser = (username || "").trim();
    const rawPass = (password || "").trim();

    if (!rawUser || !rawPass) {
      return { success: false, message: "Please enter both username and password." };
    }

    // 1. Try Python Backend Server (if running on localhost)
    try {
      const resp = await fetch(this.getApiBase() + "/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: rawUser, password: rawPass })
      });

      const data = await resp.json();
      if (resp.ok && data.success) {
        this.token = data.token;
        this.role = data.role;
        this.username = data.username;
        this.displayName = data.displayName || data.username;

        this.safeSaveAuthSession(this.token, this.role, this.username, this.displayName);

        // Sync B2B token in localStorage so B2B portal is authenticated simultaneously!
        if (this.role === "admin") {
          try {
            localStorage.setItem("kehansri_b2b_token", this.token);
            localStorage.setItem("kehansri_b2b_user", JSON.stringify({
              role: "admin",
              username: this.username,
              displayName: this.displayName,
              isAdmin: true,
              isManager: true
            }));
          } catch (_) {
            try {
              sessionStorage.setItem("kehansri_b2b_token", this.token);
              sessionStorage.setItem("kehansri_b2b_user", JSON.stringify({
                role: "admin",
                username: this.username,
                displayName: this.displayName,
                isAdmin: true,
                isManager: true
              }));
            } catch (__) {}
          }
        }

        // Always fetch fresh company config and load user draft
        await this.fetchCompanyConfig();

        if (typeof state !== "undefined") {
          const draft = state.loadDraft();
          if (draft) {
            state.currentQuote = draft;
          } else {
            state.resetToNew();
          }
          if (this.companyConfig) {
            this.applyConfigToState(this.companyConfig);
          }
          state.updateBusiness({
            preparedByName: this.displayName || this.username,
            salesUsername: this.username
          });
          state.updateQuote({ sales_username: this.username });
          state.notify();
          if (window.quoteApp) {
            window.quoteApp.renderFormFromState();
            window.quoteApp.renderItemsTable();
            if (typeof window.quoteApp.renderPreview === "function") {
              window.quoteApp.renderPreview();
            }
          }
        }

        this.applyLockStateToUI();
        this.hideAuthGate();
        return { success: true, role: this.role, message: data.message || `Welcome, ${this.displayName}!` };
      }
    } catch (e) {
      // Backend not accessible (e.g. running statically on GitHub Pages)
    }

    // 2. Authenticate via Cloud Database (Supabase) / Local Storage (For GitHub Pages)
    if (window.cloudDb) {
      const cloudAuth = await window.cloudDb.authenticateUser(rawUser, rawPass);
      if (cloudAuth.success) {
        this.token = cloudAuth.token;
        this.role = cloudAuth.role;
        this.username = cloudAuth.username;
        this.displayName = cloudAuth.displayName || cloudAuth.username;

        this.safeSaveAuthSession(this.token, this.role, this.username, this.displayName);

        // Sync B2B Admin SSO session for static/cloud hosting too
        if (this.role === "admin") {
          try {
            localStorage.setItem("kehansri_b2b_token", this.token);
            localStorage.setItem("kehansri_b2b_user", JSON.stringify({
              role: "admin",
              username: this.username,
              displayName: this.displayName,
              isAdmin: true,
              isManager: true
            }));
          } catch (_) {}
        }

        // Always fetch fresh company config and load user draft
        await this.fetchCompanyConfig();

        if (typeof state !== "undefined") {
          const draft = state.loadDraft();
          if (draft) {
            state.currentQuote = draft;
          } else {
            state.resetToNew();
          }
          if (this.companyConfig) {
            this.applyConfigToState(this.companyConfig);
          }
          state.updateBusiness({
            preparedByName: this.displayName || this.username,
            salesUsername: this.username
          });
          state.updateQuote({ sales_username: this.username });
          state.notify();
          if (window.quoteApp) {
            window.quoteApp.renderFormFromState();
            window.quoteApp.renderItemsTable();
            if (typeof window.quoteApp.renderPreview === "function") {
              window.quoteApp.renderPreview();
            }
          }
        }

        this.applyLockStateToUI();
        this.hideAuthGate();
        return cloudAuth;
      } else if (cloudAuth.message && cloudAuth.message.includes("deactivated")) {
        return cloudAuth;
      }
    }

    // 3. Fallback Built-in Defaults (Always Available)
    if (rawUser.toUpperCase() === "ADMIN" && rawPass === "kehansri888") {
      this.token = "local_admin_session_" + Date.now();
      this.role = "admin";
      this.username = "ADMIN";
      this.displayName = "Administrator";

      this.safeSaveAuthSession(this.token, this.role, this.username, this.displayName);

      if (typeof state !== "undefined") {
        state.resetToNew();
      }

      this.applyLockStateToUI();
      this.hideAuthGate();
      return { success: true, role: "admin", message: "Admin Portal Unlocked!" };
    }

    if (rawUser.toUpperCase() === "SALES" && rawPass === "sales888") {
      this.token = "local_sales_session_" + Date.now();
      this.role = "sales";
      this.username = "SALES";
      this.displayName = "Sales Executive";

      this.safeSaveAuthSession(this.token, this.role, this.username, this.displayName);

      if (typeof state !== "undefined") {
        state.resetToNew();
      }

      this.applyLockStateToUI();
      this.hideAuthGate();
      return { success: true, role: "sales", message: "Welcome to Sales Portal!" };
    }

    const uClean = rawUser.toUpperCase().replace(/[\s_\-]/g, '');
    const isB2BExecUser = ['B2BEXEC', 'EXECUTIVE', 'EXEC', 'B2BEXECUTIVE', 'CHINMAY', 'CHINMAYD'].includes(uClean);
    const isB2BExecPass = ['b2bpass888', 'sales888', 'kehansri888', 'executive888', 'executive123', 'executive', 'b2b888', '123456'].includes(rawPass);

    if (isB2BExecUser && isB2BExecPass) {
      this.token = "local_b2b_exec_session_" + Date.now();
      this.role = "b2b_executive";
      this.username = "b2bexec";
      this.displayName = "B2B Sales Executive";

      this.safeSaveAuthSession(this.token, this.role, this.username, this.displayName);

      try {
        localStorage.setItem("kehansri_b2b_token", this.token);
        localStorage.setItem("kehansri_b2b_user", JSON.stringify({
          role: "b2b_executive",
          username: "b2bexec",
          displayName: "Chinmay Das (B2B Executive)",
          isAdmin: false,
          isManager: false
        }));
      } catch (_) {
        try {
          sessionStorage.setItem("kehansri_b2b_token", this.token);
          sessionStorage.setItem("kehansri_b2b_user", JSON.stringify({
            role: "b2b_executive",
            username: "b2bexec",
            displayName: "Chinmay Das (B2B Executive)",
            isAdmin: false,
            isManager: false
          }));
        } catch (__) {}
      }

      window.location.href = './b2b/';
      return { success: true, role: "b2b_executive", message: "Redirecting to B2B Commercial Portal..." };
    }

    return { success: false, message: "Invalid Username or Password. Please check and try again." };
  }

  logout(showToastMsg = true) {
    this.token = null;
    this.role = null;
    this.username = null;
    this.displayName = null;

    sessionStorage.removeItem("quotecraft_auth_token");
    sessionStorage.removeItem("quotecraft_auth_role");
    sessionStorage.removeItem("quotecraft_auth_user");
    sessionStorage.removeItem("quotecraft_auth_display");

    localStorage.removeItem("quotecraft_auth_token");
    localStorage.removeItem("quotecraft_auth_role");
    localStorage.removeItem("quotecraft_auth_user");
    localStorage.removeItem("quotecraft_auth_display");

    if (typeof state !== "undefined") {
      state.resetToNew();
      if (window.quoteApp) {
        window.quoteApp.renderFormFromState();
        window.quoteApp.renderItemsTable();
      }
    }

    this.applyLockStateToUI();
    this.showAuthGate();

    if (showToastMsg && window.quoteApp) {
      window.quoteApp.showToast("Signed out successfully. Session locked.", "info");
    }
  }

  showAuthGate() {
    const gate = document.getElementById("auth-login-gate") || document.getElementById("auth-gate-screen");
    const workspace = document.getElementById("app-main-workspace");
    if (gate) {
      gate.style.display = "flex";
      gate.classList.remove("gate-hidden");
    }
    if (workspace) workspace.style.display = "none";
  }

  hideAuthGate() {
    const gate = document.getElementById("auth-login-gate") || document.getElementById("auth-gate-screen");
    const workspace = document.getElementById("app-main-workspace");
    if (gate) {
      gate.style.display = "none";
      gate.classList.add("gate-hidden");
    }
    if (workspace) workspace.style.display = "block";
  }

  applyLockStateToUI() {
    const bankFields = [
      "inp-bank-name",
      "inp-acc-name",
      "inp-acc-number",
      "inp-bank-ifsc",
      "inp-payment-notes"
    ];

    const isLockedForCurrent = !this.isAdmin;

    bankFields.forEach(id => {
      const el = document.getElementById(id);
      if (el) {
        el.disabled = isLockedForCurrent;
        if (isLockedForCurrent) {
          el.classList.add("field-locked-readonly");
        } else {
          el.classList.remove("field-locked-readonly");
        }
      }
    });

    const badge = document.getElementById("bank-lock-badge");
    if (badge) {
      if (this.isAdmin) {
        badge.innerHTML = `<span style="color: #10b981;">🔓 Admin Mode (Editable)</span>`;
        badge.classList.remove("locked");
        badge.classList.add("unlocked");
      } else {
        badge.innerHTML = `<span style="color: #f87171;">🔒 Official Bank Details (Locked)</span>`;
        badge.classList.remove("unlocked");
        badge.classList.add("locked");
      }
    }

    const btnSaveBankQuick = document.getElementById("btn-save-bank-quick");
    const btnSaveAddrQuick = document.getElementById("btn-save-addr-quick");
    const btnAuthToggle = document.getElementById("btn-admin-auth-toggle");

    if (btnSaveBankQuick) {
      btnSaveBankQuick.style.display = this.isAdmin ? "inline-flex" : "none";
    }
    if (btnSaveAddrQuick) {
      btnSaveAddrQuick.style.display = this.isAdmin ? "inline-flex" : "none";
    }
    if (btnAuthToggle) {
      if (this.isAdmin) {
        btnAuthToggle.innerHTML = "<span>⚙️ Master Config</span>";
        btnAuthToggle.title = "Open Master Bank & Company Configuration";
      } else {
        btnAuthToggle.innerHTML = "<span>🔒 Unlock (Admin)</span>";
        btnAuthToggle.title = "Log in as Administrator to edit bank details";
      }
    }

    const headerAdminBtn = document.getElementById("btn-header-admin") || document.getElementById("btn-open-admin");
    if (headerAdminBtn) {
      if (this.isAdmin) {
        headerAdminBtn.innerHTML = `
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
          <span>🛡️ Admin Portal</span>
        `;
        headerAdminBtn.classList.add("admin-active");
      } else {
        headerAdminBtn.innerHTML = `
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
          <span>Admin Login</span>
        `;
        headerAdminBtn.classList.remove("admin-active");
      }
    }

    const headerUserStatus = document.getElementById("header-user-status");
    if (headerUserStatus) {
      if (this.isAuthenticated) {
        headerUserStatus.style.display = "inline-flex";
        headerUserStatus.innerHTML = `
          <span style="display:inline-block; width:8px; height:8px; border-radius:50%; background:${this.isAdmin ? '#10b981' : '#38bdf8'};"></span>
          <span style="font-weight:700;">${this.escape(this.displayName || this.username || "User")}</span>
        `;
      } else {
        headerUserStatus.style.display = "none";
      }
    }

    // Salesperson Account Binding & Admin Assign Selector
    const adminAssignWrapper = document.getElementById("admin-sales-assign-wrapper");
    const prepByInput = document.getElementById("inp-biz-rep");
    const activeUsernameLabel = document.getElementById("lbl-active-sales-username");
    const badgeAccountLink = document.getElementById("badge-sales-account-link");

    if (this.isAuthenticated) {
      if (this.isAdmin) {
        // Admin Mode: Can assign quotation to any registered salesperson
        if (adminAssignWrapper) adminAssignWrapper.style.display = "block";
        if (prepByInput) {
          prepByInput.readOnly = true;
          prepByInput.style.background = "rgba(56, 189, 248, 0.08)";
          prepByInput.style.cursor = "default";
        }
        if (badgeAccountLink) {
          badgeAccountLink.textContent = "👑 Admin Assignable";
          badgeAccountLink.style.color = "#38bdf8";
        }
        this.populateAdminSalesAssignDropdown();
      } else {
        // Sales Rep Mode: Strictly locked to authenticated user account
        if (adminAssignWrapper) adminAssignWrapper.style.display = "none";
        const currentDisplayName = this.displayName || this.username || "Sales Executive";
        const currentUsername = this.username || "SALES";
        if (prepByInput) {
          prepByInput.value = currentDisplayName;
          prepByInput.readOnly = true;
          prepByInput.style.background = "rgba(255, 255, 255, 0.04)";
          prepByInput.style.cursor = "not-allowed";
        }
        if (activeUsernameLabel) {
          activeUsernameLabel.textContent = currentUsername;
        }
        if (badgeAccountLink) {
          badgeAccountLink.textContent = `🔗 Locked to @${currentUsername}`;
          badgeAccountLink.style.color = "#10b981";
        }
        if (typeof state !== "undefined") {
          state.updateBusiness({
            preparedByName: currentDisplayName,
            salesUsername: currentUsername
          });
          state.updateQuote({ sales_username: currentUsername });
        }
      }
    }

    if (this.isAuthenticated) {
      this.hideAuthGate();
    } else {
      this.showAuthGate();
    }
  }

  async populateAdminSalesAssignDropdown() {
    const select = document.getElementById("sel-admin-assigned-rep");
    if (!select) return;

    let users = [];
    try {
      const resp = await fetch(this.getApiBase() + "/api/users/salespersons", {
        headers: this.token ? { "Authorization": `Bearer ${this.token}` } : {}
      });
      if (resp.ok) {
        const data = await resp.json();
        users = data.salespersons || [];
      }
    } catch (e) { }

    const currentQuote = (typeof state !== "undefined") ? state.getQuote() : null;
    const currentSalesUsername = currentQuote?.business?.salesUsername || currentQuote?.sales_username || this.username || "ADMIN";

    let html = `<option value="ADMIN" ${currentSalesUsername === "ADMIN" ? "selected" : ""}>👑 Administrator (Self / ADMIN)</option>`;

    users.forEach(u => {
      if (u.username.toUpperCase() !== "ADMIN") {
        const isSel = (currentSalesUsername.toLowerCase() === u.username.toLowerCase()) ? "selected" : "";
        const roleLabel = u.role ? `[${u.role.toUpperCase()}]` : "";
        html += `<option value="${this.escape(u.username)}" ${isSel}>👤 ${this.escape(u.display_name)} (@${this.escape(u.username)}) ${roleLabel}</option>`;
      }
    });

    select.innerHTML = html;

    select.onchange = (e) => {
      const chosenUsername = e.target.value;
      const targetUser = users.find(u => u.username.toLowerCase() === chosenUsername.toLowerCase());

      let assignedDisplayName = "Administrator";
      if (chosenUsername === "ADMIN") {
        assignedDisplayName = this.displayName || "Administrator";
      } else if (targetUser) {
        assignedDisplayName = targetUser.display_name || targetUser.username;
      } else {
        assignedDisplayName = chosenUsername;
      }

      if (typeof state !== "undefined") {
        state.updateBusiness({
          preparedByName: assignedDisplayName,
          salesUsername: chosenUsername
        });
        state.updateQuote({ sales_username: chosenUsername });
      }

      const prepInput = document.getElementById("inp-biz-rep");
      if (prepInput) prepInput.value = assignedDisplayName;

      const activeLbl = document.getElementById("lbl-active-sales-username");
      if (activeLbl) activeLbl.textContent = chosenUsername;

      if (window.quoteApp) {
        window.quoteApp.showToast(`👤 Proposal assigned to: ${assignedDisplayName} (@${chosenUsername})`, "info");
      }
    };
  }

  bindEvents() {
    // 1. Full-Screen Auth Gate Form
    const gateForm = document.getElementById("form-gate-login") || document.getElementById("form-gate-auth");
    if (gateForm) {
      gateForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const user = document.getElementById("inp-gate-user")?.value;
        const pass = document.getElementById("inp-gate-pass")?.value;
        const btn = document.getElementById("btn-submit-gate-login") || document.getElementById("btn-gate-submit");
        const errMsg = document.getElementById("gate-login-error") || document.getElementById("gate-auth-error");

        if (btn) {
          btn.disabled = true;
          btn.innerHTML = `<span>Logging in...</span>`;
        }
        if (errMsg) errMsg.style.display = "none";

        const res = await this.login(user, pass);
        if (btn) {
          btn.disabled = false;
          btn.innerHTML = `<span>Log In</span>`;
        }

        if (res.success) {
          if (this.role === "b2b_manager" || this.role === "b2b_executive" || this.activeGateRole === "b2b") {
            if (window.quoteApp) window.quoteApp.showToast("Authenticated as B2B Commercial Team! Redirecting...", "info");
            setTimeout(() => {
              window.location.href = "b2b/";
            }, 500);
            return;
          }

          if (window.quoteApp) {
            window.quoteApp.showToast(res.message || `Welcome, ${this.displayName}!`, "success");
          }
          if (this.isAdmin) {
            this.openAdminDashboard();
          }
        } else {
          if (errMsg) {
            errMsg.textContent = res.message || "Invalid credentials. Please try again.";
            errMsg.style.display = "block";
          }
        }
      });
    }

    // Password visibility toggle on Auth Gate
    const btnToggleGatePass = document.getElementById("btn-toggle-gate-pass");
    if (btnToggleGatePass) {
      btnToggleGatePass.addEventListener("click", () => {
        const inp = document.getElementById("inp-gate-pass");
        if (inp) {
          inp.type = (inp.type === "password") ? "text" : "password";
        }
      });
    }

    // Role switcher pills on Auth Gate (3-way)
    const tabSales = document.getElementById("gate-tab-sales");
    const tabB2b = document.getElementById("gate-tab-b2b");
    const tabAdmin = document.getElementById("gate-tab-admin");
    if (tabSales) tabSales.addEventListener("click", () => this.setGateRoleTab("sales"));
    if (tabB2b) tabB2b.addEventListener("click", () => this.setGateRoleTab("b2b"));
    if (tabAdmin) tabAdmin.addEventListener("click", () => this.setGateRoleTab("admin"));

    // Quick demo gate chips
    document.querySelectorAll(".btn-demo-gate-chip").forEach(chip => {
      chip.addEventListener("click", () => {
        const u = chip.dataset.user;
        const p = chip.dataset.pass;
        const r = chip.dataset.role;
        const uInp = document.getElementById("inp-gate-user");
        const pInp = document.getElementById("inp-gate-pass");
        if (uInp) uInp.value = u;
        if (pInp) pInp.value = p;
        if (r) this.setGateRoleTab(r);
      });
    });

    // Quick demo modal chips
    document.querySelectorAll(".btn-demo-modal-chip").forEach(chip => {
      chip.addEventListener("click", () => {
        const u = chip.dataset.user;
        const p = chip.dataset.pass;
        const r = chip.dataset.role;
        const uInp = document.getElementById("inp-admin-user");
        const pInp = document.getElementById("inp-admin-pass");
        if (uInp) uInp.value = u;
        if (pInp) pInp.value = p;
        if (r) this.setModalRoleTab(r);
      });
    });

    // Bank & Address Quick Save Buttons for Admin
    const btnSaveBankQuick = document.getElementById("btn-save-bank-quick");
    if (btnSaveBankQuick) {
      btnSaveBankQuick.addEventListener("click", () => this.saveCurrentBankAsMaster());
    }

    const btnSaveAddrQuick = document.getElementById("btn-save-addr-quick");
    if (btnSaveAddrQuick) {
      btnSaveAddrQuick.addEventListener("click", () => this.saveAddressAsMaster());
    }

    // Proposal Workspace Bank Unlock / Master Config Button
    const btnAuthToggle = document.getElementById("btn-admin-auth-toggle");
    if (btnAuthToggle) {
      btnAuthToggle.addEventListener("click", () => {
        if (this.isAdmin) {
          this.openAdminDashboard("config");
        } else {
          this.openLoginModal("admin");
        }
      });
    }

    // Header Admin/User Button
    const headerAdminBtn = document.getElementById("btn-header-admin") || document.getElementById("btn-open-admin");
    if (headerAdminBtn) {
      headerAdminBtn.addEventListener("click", (e) => {
        e.preventDefault();
        if (this.isAdmin) {
          this.openAdminDashboard();
        } else {
          this.openLoginModal("admin");
        }
      });
    }

    // Header Logout Button
    const headerLogoutBtn = document.getElementById("btn-header-logout");
    if (headerLogoutBtn) {
      headerLogoutBtn.addEventListener("click", (e) => {
        e.preventDefault();
        this.logout();
      });
    }

    // Modal Admin Login Form
    const formAdminLogin = document.getElementById("form-admin-login");
    if (formAdminLogin) {
      formAdminLogin.addEventListener("submit", async (e) => {
        e.preventDefault();
        const user = document.getElementById("inp-admin-user")?.value;
        const pass = document.getElementById("inp-admin-pass")?.value;
        const btn = document.getElementById("btn-submit-admin-login");
        const errMsg = document.getElementById("admin-login-error");

        if (btn) {
          btn.disabled = true;
          btn.innerHTML = `<span>⌛ Verifying...</span>`;
        }
        if (errMsg) errMsg.style.display = "none";

        const res = await this.login(user, pass);
        if (btn) {
          btn.disabled = false;
          btn.innerHTML = `<span>🔓 Sign In</span>`;
        }

        if (res.success) {
          this.closeLoginModal();

          if (this.role === "b2b_manager" || this.role === "b2b_executive" || this.activeModalRole === "b2b") {
            if (window.quoteApp) window.quoteApp.showToast("Authenticated as B2B Commercial Team! Redirecting...", "info");
            setTimeout(() => {
              window.location.href = "b2b/";
            }, 500);
            return;
          }

          if (window.quoteApp) {
            window.quoteApp.showToast(res.message || "Login Successful!", "success");
          }
          if (this.isAdmin) {
            this.openAdminDashboard();
          }
        } else {
          if (errMsg) {
            errMsg.textContent = res.message || "Invalid credentials. Please try again.";
            errMsg.style.display = "block";
          }
        }
      });
    }

    // Password visibility toggle in Modal Login
    const btnToggleModalPass = document.getElementById("btn-toggle-admin-pass-vis");
    if (btnToggleModalPass) {
      btnToggleModalPass.addEventListener("click", () => {
        const inp = document.getElementById("inp-admin-pass");
        if (inp) {
          inp.type = (inp.type === "password") ? "text" : "password";
        }
      });
    }

    // Modal Role Tabs (3-way)
    const modalTabSales = document.getElementById("tab-auth-sales");
    const modalTabB2b = document.getElementById("tab-auth-b2b");
    const modalTabAdmin = document.getElementById("tab-auth-admin");
    if (modalTabSales) modalTabSales.addEventListener("click", () => this.setModalRoleTab("sales"));
    if (modalTabB2b) modalTabB2b.addEventListener("click", () => this.setModalRoleTab("b2b"));
    if (modalTabAdmin) modalTabAdmin.addEventListener("click", () => this.setModalRoleTab("admin"));

    // Modal Close Buttons
    document.querySelectorAll(".modal-close-btn, .btn-modal-cancel").forEach(btn => {
      btn.addEventListener("click", () => {
        this.closeLoginModal();
        this.closeAdminDashboard();
      });
    });

    // Admin Dashboard Tabs
    document.querySelectorAll(".admin-tab-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        document.querySelectorAll(".admin-tab-btn").forEach(b => b.classList.remove("active"));
        document.querySelectorAll(".admin-tab-pane").forEach(p => p.classList.remove("active"));
        btn.classList.add("active");
        const target = document.getElementById(btn.dataset.target);
        if (target) target.classList.add("active");

        if (btn.dataset.target === "admin-tab-unified") {
          this.loadUnifiedExecutiveDashboard();
        } else if (btn.dataset.target === "admin-tab-quotes") {
          this.loadAdminQuotesTable();
        } else if (btn.dataset.target === "admin-tab-b2b") {
          this.loadB2BData();
        } else if (btn.dataset.target === "admin-tab-users") {
          this.loadUsersTable();
        } else if (btn.dataset.target === "admin-tab-stats") {
          this.loadAdminStats();
        } else if (btn.dataset.target === "admin-tab-cloud") {
          this.populateCloudConfigForm();
        }
      });
    });

    // Admin Master Config Save
    const formMasterConfig = document.getElementById("form-master-config");
    if (formMasterConfig) {
      formMasterConfig.addEventListener("submit", async (e) => {
        e.preventDefault();
        await this.saveMasterConfigFromForm();
      });
    }

    // Cloud DB Config Form
    const formCloudDb = document.getElementById("form-cloud-db-config");
    if (formCloudDb) {
      formCloudDb.addEventListener("submit", (e) => {
        e.preventDefault();
        const url = document.getElementById("inp-cloud-url")?.value;
        const key = document.getElementById("inp-cloud-key")?.value;
        if (window.cloudDb) {
          window.cloudDb.setCloudCredentials(url, key);
          this.updateCloudStatusBadge();
          if (window.quoteApp) {
            window.quoteApp.showToast(url ? "Cloud Database credentials saved!" : "Switched to Local Storage mode", "success");
          }
        }
      });
    }

    // Cloud DB Test Connection Button
    const btnTestCloud = document.getElementById("btn-test-cloud-db");
    if (btnTestCloud) {
      btnTestCloud.addEventListener("click", async () => {
        const urlInp = document.getElementById("inp-cloud-url");
        const keyInp = document.getElementById("inp-cloud-key");
        const rawUrl = urlInp?.value;
        const key = keyInp?.value;
        if (window.cloudDb) {
          window.cloudDb.setCloudCredentials(rawUrl, key);
          if (urlInp && window.cloudDb.cloudUrl) {
            urlInp.value = window.cloudDb.cloudUrl;
          }
          btnTestCloud.textContent = "⌛ Testing...";
          const res = await window.cloudDb.testConnection();
          btnTestCloud.textContent = "🔄 Test Connection";
          if (window.quoteApp) {
            window.quoteApp.showToast(res.message, res.success ? "success" : "error");
          }
          this.updateCloudStatusBadge();
        }
      });
    }

    // Copy Supabase SQL Button
    const btnCopySql = document.getElementById("btn-copy-supabase-sql");
    if (btnCopySql) {
      btnCopySql.addEventListener("click", () => {
        const sqlText = `-- Run this in Supabase SQL Editor:
create table if not exists quotes (
  id text primary key,
  quote_number text not null,
  client_name text not null,
  client_phone text,
  client_email text,
  client_address text,
  kw_capacity numeric not null,
  partner_brand text not null,
  structure_type text,
  total_cost numeric not null,
  subsidy numeric not null,
  net_cost numeric not null,
  sales_rep text,
  sales_username text default 'SALES',
  installer_brand text default 'kehansri',
  status text default 'Generated',
  quote_json jsonb not null,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null
);

alter table quotes add column if not exists sales_username text default 'SALES';
alter table quotes add column if not exists installer_brand text default 'kehansri';

create table if not exists company_config (
  id integer primary key default 1,
  bank_label text default 'KehanSri Solar (Primary)',
  bank_name text not null default 'ICICI BANK',
  account_name text not null default 'KehanSri Solar',
  account_number text not null default '38205006367',
  ifsc_code text not null default 'ICIC0000382',
  branch_address text not null default 'Banjara Hills, Road No 12, Hyderabad: 500034',

  bank2_label text default 'K Energy Solutions (2nd Company)',
  bank2_name text default 'HDFC BANK LTD',
  bank2_account_name text default 'K Energy Solutions',
  bank2_account_number text default '50200088991122',
  bank2_ifsc_code text default 'HDFC0000456',
  bank2_branch_address text default 'Gachibowli Main Branch, Hyderabad: 500032',

  company_name text not null default 'KehanSri Solar',
  company_email text default 'sales@kehansrisolar.com',
  company_phone text default '+91 9493858086',
  company_address text default 'Plot 42, Silicon Valley, Hyderabad, Telangana: 500081',
  sales_username text default 'SALES',
  updated_at timestamp with time zone default timezone('utc'::text, now()) not null
);

alter table company_config add column if not exists bank_label text default 'KehanSri Solar (Primary)';
alter table company_config add column if not exists bank2_label text default 'K Energy Solutions (2nd Company)';
alter table company_config add column if not exists bank2_name text default 'HDFC BANK LTD';
alter table company_config add column if not exists bank2_account_name text default 'K Energy Solutions';
alter table company_config add column if not exists bank2_account_number text default '50200088991122';
alter table company_config add column if not exists bank2_ifsc_code text default 'HDFC0000456';
alter table company_config add column if not exists bank2_branch_address text default 'Gachibowli Main Branch, Hyderabad: 500032';

create table if not exists users (
  id text primary key,
  username text unique not null,
  display_name text not null,
  password_hash text not null,
  role text default 'sales',
  phone text,
  email text,
  is_active integer default 1,
  created_at timestamp with time zone default timezone('utc'::text, now()) not null,
  updated_at timestamp with time zone default timezone('utc'::text, now())
);

alter table quotes enable row level security;
alter table company_config enable row level security;
alter table users enable row level security;

create policy "Allow all access to quotes" on quotes for all using (true) with check (true);
create policy "Allow all access to config" on company_config for all using (true) with check (true);
create policy "Allow all access to users" on users for all using (true) with check (true);`;
        navigator.clipboard.writeText(sqlText);
        btnCopySql.textContent = "✅ Copied!";
        setTimeout(() => { btnCopySql.textContent = "Copy SQL"; }, 2500);
      });
    }

    // Admin Logout Button in Admin Portal
    const btnLogout = document.getElementById("btn-admin-logout");
    if (btnLogout) {
      btnLogout.addEventListener("click", () => {
        this.closeAdminDashboard();
        this.logout();
      });
    }

    // Create User Form in Admin Portal
    const formCreateUser = document.getElementById("form-create-user");
    if (formCreateUser) {
      formCreateUser.addEventListener("submit", (e) => {
        e.preventDefault();
        this.handleCreateUserForm(formCreateUser);
      });
    }
  }

  setGateRoleTab(role) {
    this.activeGateRole = role;
    const tabSales = document.getElementById("gate-tab-sales");
    const tabB2b = document.getElementById("gate-tab-b2b");
    const tabAdmin = document.getElementById("gate-tab-admin");
    const hintBox = document.getElementById("gate-hint-box");
    const userInp = document.getElementById("inp-gate-user");
    const submitBtn = document.getElementById("btn-submit-gate-login");

    const tabs = [tabSales, tabB2b, tabAdmin];
    tabs.forEach(t => {
      if (t) {
        t.classList.remove("active");
        t.style.background = "transparent";
        t.style.color = "#94a3b8";
      }
    });

    if (role === "sales") {
      if (tabSales) {
        tabSales.classList.add("active");
        tabSales.style.background = "#10b981";
        tabSales.style.color = "white";
      }
      if (hintBox) {
        hintBox.innerHTML = `
          <div><strong>☀️ B2C Residential Sales Sign In:</strong></div>
          <div style="margin-top: 2px;">Enter your sales representative credentials to open the rooftop solar quotation workspace.</div>
        `;
      }
      if (submitBtn) submitBtn.innerHTML = `<span>Log In</span>`;
    } else if (role === "b2b") {
      if (tabB2b) {
        tabB2b.classList.add("active");
        tabB2b.style.background = "#2563eb";
        tabB2b.style.color = "white";
      }
      if (hintBox) {
        hintBox.innerHTML = `
          <div><strong>🏢 B2B Commercial Sign In:</strong></div>
          <div style="margin-top: 2px;">Enter commercial partner credentials. Successful sign-in opens the dedicated B2B Commercial CRM.</div>
        `;
      }
      if (submitBtn) submitBtn.innerHTML = `<span>Log In</span>`;
    } else {
      if (tabAdmin) {
        tabAdmin.classList.add("active");
        tabAdmin.style.background = "#a855f7";
        tabAdmin.style.color = "white";
      }
      if (hintBox) {
        hintBox.innerHTML = `
          <div><strong>🛡️ Master Administrator Sign In:</strong></div>
          <div style="margin-top: 2px;">Enter administrator credentials for full dual-portal executive oversight &amp; settings.</div>
        `;
      }
      if (submitBtn) submitBtn.innerHTML = `<span>Log In</span>`;
    }
    if (userInp) userInp.focus();
  }

  setModalRoleTab(role) {
    this.activeModalRole = role;
    const tabSales = document.getElementById("tab-auth-sales");
    const tabB2b = document.getElementById("tab-auth-b2b");
    const tabAdmin = document.getElementById("tab-auth-admin");
    const hintBox = document.getElementById("auth-hint-box");
    const submitBtn = document.getElementById("btn-submit-admin-login");
    const userInp = document.getElementById("inp-admin-user");

    const tabs = [tabSales, tabB2b, tabAdmin];
    tabs.forEach(t => {
      if (t) {
        t.style.background = "transparent";
        t.style.color = "var(--text-secondary)";
      }
    });

    if (role === "sales") {
      if (tabSales) {
        tabSales.style.background = "#10b981";
        tabSales.style.color = "white";
      }
      if (hintBox) {
        hintBox.innerHTML = `
          <div><strong>☀️ B2C Sales Representative Sign In:</strong></div>
          <div style="margin-top: 2px;">Residential rooftop solar quotations and proposal builder.</div>
        `;
      }
      if (submitBtn) submitBtn.innerHTML = `<span>Log In</span>`;
    } else if (role === "b2b") {
      if (tabB2b) {
        tabB2b.style.background = "#2563eb";
        tabB2b.style.color = "white";
      }
      if (hintBox) {
        hintBox.innerHTML = `
          <div><strong>🏢 B2B Commercial Sign In:</strong></div>
          <div style="margin-top: 2px;">Commercial dealer pricing, distributor quotes, and Proforma Invoices (PI).</div>
        `;
      }
      if (submitBtn) submitBtn.innerHTML = `<span>Log In</span>`;
    } else {
      if (tabAdmin) {
        tabAdmin.style.background = "#a855f7";
        tabAdmin.style.color = "white";
      }
      if (hintBox) {
        hintBox.innerHTML = `
          <div><strong>🛡️ Master Administrator Sign In:</strong></div>
          <div style="margin-top: 2px;">Dual access across both B2C &amp; B2B divisions, plus full user management.</div>
        `;
      }
      if (submitBtn) submitBtn.innerHTML = `<span>Log In</span>`;
    }
    if (userInp) userInp.focus();
  }

  openLoginModal(defaultRole = "admin") {
    const modal = document.getElementById("modal-admin-login");
    if (modal) {
      modal.classList.add("active");
      const errMsg = document.getElementById("admin-login-error");
      if (errMsg) errMsg.style.display = "none";

      this.setModalRoleTab(defaultRole);
      const userInp = document.getElementById("inp-admin-user");
      const passInp = document.getElementById("inp-admin-pass");
      if (userInp) {
        userInp.value = "";
        userInp.focus();
      }
      if (passInp) {
        passInp.value = "";
      }
    }
  }

  closeLoginModal() {
    const modal = document.getElementById("modal-admin-login");
    if (modal) modal.classList.remove("active");
  }

  async openAdminDashboard(targetTab = null) {
    const modal = document.getElementById("modal-admin-dashboard");
    if (!modal) return;
    modal.classList.add("active");

    const effectiveTab = targetTab || "admin-tab-unified";
    const tabTargetId = effectiveTab.startsWith("admin-tab-") ? effectiveTab : `admin-tab-${effectiveTab}`;
    document.querySelectorAll(".admin-tab-btn").forEach(b => {
      if (b.dataset.target === tabTargetId) {
        b.classList.add("active");
      } else {
        b.classList.remove("active");
      }
    });
    document.querySelectorAll(".admin-tab-pane").forEach(p => {
      if (p.id === tabTargetId) {
        p.classList.add("active");
      } else {
        p.classList.remove("active");
      }
    });

    try {
      this.populateMasterConfigForm();
      this.populateCloudConfigForm();
      this.updateCloudStatusBadge();
    } catch (e) {
      console.warn("Config form populate error:", e);
    }

    try {
      if (window.cloudDb) {
        await window.cloudDb.syncAllLocalQuotesToCloud();
      }
    } catch (e) { }

    try {
      await this.fetchMasterSalesReps();
    } catch (e) {
      console.warn("fetchMasterSalesReps error:", e);
    }

    // Load Unified Executive Hub data (both B2C and B2B in one place)
    try {
      await this.loadUnifiedExecutiveDashboard();
    } catch (e) {
      console.warn("loadUnifiedExecutiveDashboard error:", e);
    }

    try {
      await this.loadAdminQuotesTable();
    } catch (e) {
      console.warn("loadAdminQuotesTable error:", e);
    }

    try {
      await this.loadB2BData();
    } catch (e) {
      console.warn("loadB2BData error:", e);
    }

    try {
      await this.loadUsersTable();
    } catch (e) {
      console.warn("loadUsersTable error:", e);
    }

    try {
      await this.loadAdminStats();
    } catch (e) {
      console.warn("loadAdminStats error:", e);
    }
  }

  async syncLocalQuotesToCloud() {
    const btn = document.getElementById("btn-admin-sync-cloud");
    const origHtml = btn ? btn.innerHTML : "";
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = "<span>⏳ Syncing to Cloud...</span>";
    }
    try {
      if (window.cloudDb) {
        const res = await window.cloudDb.syncAllLocalQuotesToCloud();
        if (typeof app !== "undefined" && typeof app.showToast === "function") {
          app.showToast(`☁️ Cloud Sync: Successfully synced ${res.count || 0} quote(s) to Supabase!`, "success");
        }
        await this.loadAdminQuotesTable();
        await this.loadAdminStats();
      }
    } catch (e) {
      console.error("Cloud sync error:", e);
      if (typeof app !== "undefined" && typeof app.showToast === "function") {
        app.showToast("Cloud sync failed. Check internet connection.", "error");
      }
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = origHtml;
      }
    }
  }

  closeAdminDashboard() {
    const modal = document.getElementById("modal-admin-dashboard");
    if (modal) modal.classList.remove("active");
  }

  populateMasterConfigForm() {
    const cfg = this.companyConfig || {};
    const q = state.getQuote();
    const p = q.paymentDetails || {};
    const b = q.business || {};

    const set = (id, val) => {
      const el = document.getElementById(id);
      if (el && val !== undefined) el.value = val;
    };

    // Bank 1
    set("adm-bank-label", cfg.bank_label || cfg.bankLabel || p.bank1?.label || "KehanSri Solar (Primary)");
    set("adm-bank-name", cfg.bank_name || cfg.bankName || p.bank1?.bankName || p.bankName || "ICICI BANK");
    set("adm-acc-name", cfg.account_name || cfg.accountName || p.bank1?.accountName || p.accountName || "KehanSri Solar");
    set("adm-acc-number", cfg.account_number || cfg.accountNumber || p.bank1?.accountNumber || p.accountNumber || "38205006367");
    set("adm-ifsc", cfg.ifsc_code || cfg.routingOrIfsc || p.bank1?.routingOrIfsc || p.routingOrIfsc || "ICIC0000382");
    set("adm-branch-addr", cfg.branch_address || cfg.notes || p.bank1?.notes || p.notes || "Banjara Hills, Road No 12, Hyderabad: 500034");

    // Bank 2
    set("adm-bank2-label", cfg.bank2_label || cfg.bank2Label || p.bank2?.label || "K Energy Solutions (2nd Company)");
    set("adm-bank2-name", cfg.bank2_name || cfg.bank2Name || p.bank2?.bankName || "HDFC BANK LTD");
    set("adm-bank2-acc-name", cfg.bank2_account_name || cfg.bank2AccountName || p.bank2?.accountName || "K Energy Solutions");
    set("adm-bank2-acc-number", cfg.bank2_account_number || cfg.bank2AccountNumber || p.bank2?.accountNumber || "50200088991122");
    set("adm-bank2-ifsc", cfg.bank2_ifsc_code || cfg.bank2RoutingOrIfsc || p.bank2?.routingOrIfsc || "HDFC0000456");
    set("adm-bank2-branch-addr", cfg.bank2_branch_address || cfg.bank2Notes || p.bank2?.notes || "Gachibowli Main Branch, Hyderabad: 500032");

    // Company Legal Details
    set("adm-company-name", cfg.company_name || cfg.companyName || b.name || "KehanSri Solar");
    set("adm-company-email", cfg.company_email || cfg.companyEmail || b.email || "sales@kehansrisolar.com");
    set("adm-company-phone", cfg.company_phone || cfg.companyPhone || b.phone || "+91 9493858086");
    set("adm-company-addr", cfg.company_address || cfg.companyAddress || b.address || "Plot 42, Silicon Valley, Hyderabad, Telangana: 500081");

    // Company Template Logo
    if (cfg.company_logo) {
      this.customTemplateLogo = cfg.company_logo;
      const preview = document.getElementById("b2c-adm-logo-preview");
      if (preview) preview.src = cfg.company_logo;
      const badge = document.getElementById("b2c-logo-badge");
      if (badge) {
        badge.textContent = "Custom Logo Active";
        badge.style.color = "#a78bfa";
        badge.style.background = "rgba(168, 85, 247, 0.2)";
      }
    }

    // Additional Dynamic Bank Accounts
    if (Array.isArray(cfg.bank_accounts) && cfg.bank_accounts.length > 2) {
      this.extraBankAccounts = JSON.parse(JSON.stringify(cfg.bank_accounts.slice(2)));
      this.renderExtraBankAccounts();
    }
  }

  selectTemplateBrand(brandKey) {
    this.selectedTemplateBrand = brandKey;
    const preview = document.getElementById("b2c-adm-logo-preview");
    const badge = document.getElementById("b2c-logo-badge");
    if (brandKey === 'kenergy') {
      if (preview) preview.src = "assets/kehansri-logo.png";
      if (badge) {
        badge.textContent = "⚡ K Energy Logo Active";
        badge.style.color = "#f59e0b";
        badge.style.background = "rgba(245, 158, 11, 0.2)";
      }
      this.customTemplateLogo = "assets/kehansri-logo.png";
    } else if (brandKey === 'custom') {
      if (badge) {
        badge.textContent = "🖼️ Custom Logo Active";
        badge.style.color = "#a78bfa";
        badge.style.background = "rgba(168, 85, 247, 0.2)";
      }
    } else {
      if (preview) preview.src = "assets/kehansri-solar-logo.png";
      if (badge) {
        badge.textContent = "☀️ KehanSri Solar Active";
        badge.style.color = "#93c5fd";
        badge.style.background = "rgba(59, 130, 246, 0.2)";
      }
      this.customTemplateLogo = null;
    }
    if (window.quoteApp) window.quoteApp.showToast(`Template logo switched to: ${brandKey}`, 'info');
  }

  handleLogoUpload(file) {
    if (!file || !file.type.startsWith("image/")) {
      if (window.quoteApp) window.quoteApp.showToast("Please choose a valid image file (PNG, JPG, SVG)", "warning");
      return;
    }
    const reader = new FileReader();
    reader.onload = (e) => {
      this.customTemplateLogo = e.target.result;
      this.selectedTemplateBrand = 'custom';
      const preview = document.getElementById("b2c-adm-logo-preview");
      if (preview) preview.src = this.customTemplateLogo;
      const badge = document.getElementById("b2c-logo-badge");
      if (badge) {
        badge.textContent = "🖼️ Custom Logo Uploaded";
        badge.style.color = "#a78bfa";
        badge.style.background = "rgba(168, 85, 247, 0.2)";
      }
      if (window.quoteApp) window.quoteApp.showToast("Logo uploaded! Click 'Save All Bank Accounts & Company Configuration' to apply.", "success");
    };
    reader.readAsDataURL(file);
  }

  resetLogoToDefault() {
    this.customTemplateLogo = null;
    this.selectTemplateBrand('kehansri');
    if (window.quoteApp) window.quoteApp.showToast("Reset to KehanSri Solar standard logo.", "info");
  }

  addExtraBankAccount(initialData = {}) {
    if (!this.extraBankAccounts) this.extraBankAccounts = [];
    const newIdx = this.extraBankAccounts.length + 3;
    this.extraBankAccounts.push({
      id: initialData.id || `bank_${newIdx}`,
      label: initialData.label || `Bank Account #${newIdx}`,
      bank_name: initialData.bank_name || '',
      account_name: initialData.account_name || 'KehanSri Solar',
      account_number: initialData.account_number || '',
      ifsc_code: initialData.ifsc_code || '',
      branch_address: initialData.branch_address || ''
    });
    this.renderExtraBankAccounts();
    if (window.quoteApp) window.quoteApp.showToast(`➕ Added Bank Account #${newIdx}`, 'info');
  }

  removeExtraBankAccount(idx) {
    if (!this.extraBankAccounts) return;
    this.extraBankAccounts.splice(idx, 1);
    this.renderExtraBankAccounts();
    if (window.quoteApp) window.quoteApp.showToast('Bank account removed. Remember to save changes.', 'info');
  }

  renderExtraBankAccounts() {
    const container = document.getElementById("b2c-extra-bank-accounts");
    if (!container) return;
    if (!this.extraBankAccounts || this.extraBankAccounts.length === 0) {
      container.innerHTML = "";
      return;
    }

    container.innerHTML = this.extraBankAccounts.map((acc, idx) => {
      const bankNum = idx + 3;
      return `
        <div class="b2c-extra-bank-card" data-idx="${idx}" style="background: var(--bg-tertiary); border: 1px solid rgba(168, 85, 247, 0.35); border-radius: var(--radius-lg); padding: 1.15rem; margin-bottom: 0.75rem;">
          <div style="font-size: 0.92rem; font-weight: 800; color: #c084fc; margin-bottom: 0.75rem; display: flex; align-items: center; justify-content: space-between;">
            <span>🏦 Bank Account ${bankNum} (Additional Account)</span>
            <button type="button" class="btn btn-secondary btn-sm" onclick="window.adminAuth.removeExtraBankAccount(${idx})" style="color: #f87171; border-color: rgba(239, 68, 68, 0.3); padding: 2px 8px; font-size: 0.72rem;">
              🗑️ Remove
            </button>
          </div>

          <div class="form-group" style="margin-bottom: 0.75rem;">
            <label class="form-label">Bank ${bankNum} Display Label / Nickname *</label>
            <input type="text" class="form-control inp-extra-label" value="${acc.label || ''}" placeholder="e.g. Bank Account #${bankNum}" required>
          </div>

          <div class="grid-2">
            <div class="form-group">
              <label class="form-label">Bank Name *</label>
              <input type="text" class="form-control inp-extra-bank-name" value="${acc.bank_name || ''}" placeholder="e.g. STATE BANK OF INDIA" required>
            </div>
            <div class="form-group">
              <label class="form-label">Account Holder Name *</label>
              <input type="text" class="form-control inp-extra-acc-name" value="${acc.account_name || ''}" placeholder="e.g. KehanSri Solar" required>
            </div>
          </div>

          <div class="grid-2" style="margin-top: 0.5rem;">
            <div class="form-group">
              <label class="form-label" style="color: #38bdf8; font-weight: 700;">Bank Account Number * (Editable)</label>
              <input type="text" class="form-control inp-extra-acc-num" value="${acc.account_number || ''}" placeholder="e.g. 620011223344" required style="font-family: monospace; font-weight: 700; letter-spacing: 0.5px;">
            </div>
            <div class="form-group">
              <label class="form-label">IFSC Code *</label>
              <input type="text" class="form-control inp-extra-ifsc" value="${acc.ifsc_code || ''}" placeholder="e.g. SBIN0001234" required>
            </div>
          </div>

          <div class="form-group" style="margin-top: 0.5rem; margin-bottom: 0;">
            <label class="form-label">Branch Address *</label>
            <input type="text" class="form-control inp-extra-branch" value="${acc.branch_address || ''}" placeholder="e.g. Financial District Branch, Hyderabad" required>
          </div>
        </div>
      `;
    }).join('');
  }

  populateCloudConfigForm() {
    if (window.cloudDb) {
      const urlInp = document.getElementById("inp-cloud-url");
      const keyInp = document.getElementById("inp-cloud-key");
      if (urlInp) urlInp.value = window.cloudDb.cloudUrl || "";
      if (keyInp) keyInp.value = window.cloudDb.cloudKey || "";
    }
  }

  updateCloudStatusBadge() {
    const badge = document.getElementById("cloud-db-status-badge");
    if (!badge) return;
    if (window.cloudDb && window.cloudDb.isCloudConfigured()) {
      badge.textContent = "🟢 Supabase Cloud Active";
      badge.style.background = "rgba(16, 185, 129, 0.2)";
      badge.style.color = "#10b981";
    } else {
      badge.textContent = "💾 Local & Hybrid Active";
      badge.style.background = "rgba(56, 189, 248, 0.15)";
      badge.style.color = "#38bdf8";
    }
  }

  async saveMasterConfigFromForm() {
    const get = (id) => (document.getElementById(id)?.value || "").trim();
    const payload = {
      bankLabel: get("adm-bank-label"),
      bankName: get("adm-bank-name"),
      accountName: get("adm-acc-name"),
      accountNumber: get("adm-acc-number"),
      routingOrIfsc: get("adm-ifsc"),
      branchAddress: get("adm-branch-addr"),

      bank2Label: get("adm-bank2-label"),
      bank2Name: get("adm-bank2-name"),
      bank2AccountName: get("adm-bank2-acc-name"),
      bank2AccountNumber: get("adm-bank2-acc-number"),
      bank2RoutingOrIfsc: get("adm-bank2-ifsc"),
      bank2BranchAddress: get("adm-bank2-branch-addr"),

      companyName: get("adm-company-name"),
      companyEmail: get("adm-company-email"),
      companyPhone: get("adm-company-phone"),
      companyAddress: get("adm-company-addr")
    };

    // Gather extra dynamic bank accounts
    const extraCards = document.querySelectorAll(".b2c-extra-bank-card");
    const extraList = [];
    extraCards.forEach((card, idx) => {
      const getVal = (cls) => card.querySelector("." + cls)?.value?.trim() || "";
      extraList.push({
        id: `bank_${idx + 3}`,
        label: getVal("inp-extra-label") || `Bank Account #${idx + 3}`,
        bank_name: getVal("inp-extra-bank-name"),
        account_name: getVal("inp-extra-acc-name"),
        account_number: getVal("inp-extra-acc-num"),
        ifsc_code: getVal("inp-extra-ifsc"),
        branch_address: getVal("inp-extra-branch")
      });
    });

    const b1 = {
      id: "bank_1",
      label: payload.bankLabel,
      bank_name: payload.bankName,
      account_name: payload.accountName,
      account_number: payload.accountNumber,
      ifsc_code: payload.routingOrIfsc,
      branch_address: payload.branchAddress
    };
    const b2 = {
      id: "bank_2",
      label: payload.bank2Label,
      bank_name: payload.bank2Name,
      account_name: payload.bank2AccountName,
      account_number: payload.bank2AccountNumber,
      ifsc_code: payload.bank2RoutingOrIfsc,
      branch_address: payload.bank2BranchAddress
    };

    payload.bank_accounts = [b1, b2, ...extraList];
    if (this.customTemplateLogo !== undefined) {
      payload.company_logo = this.customTemplateLogo;
    }

    const newAdminPass = get("adm-new-pass");
    const newSalesPass = get("adm-new-sales-pass");
    if (newAdminPass) payload.newAdminPassword = newAdminPass;
    if (newSalesPass) payload.newSalesPassword = newSalesPass;

    const btn = document.getElementById("btn-save-master-config");
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = `<span>⏳ Saving Configuration...</span>`;
    }

    try {
      if (window.cloudDb) {
        const res = await window.cloudDb.saveCompanyConfig(payload, this.token);
        this.companyConfig = res.config || payload;
        this.applyConfigToState(this.companyConfig);
        this.populateMasterConfigForm();
        if (window.quoteApp) {
          window.quoteApp.renderFormFromState();
          window.quoteApp.showToast(res.message || "Master Bank & Company Configuration Saved!", "success");
        }
      }
    } catch (e) {
      console.error(e);
      if (window.quoteApp) window.quoteApp.showToast("Error saving bank configuration", "error");
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = `<span>💾 Save All Bank Accounts &amp; Company Configuration</span>`;
      }
    }
  }

  async saveAddressAsMaster() {
    if (!this.isAdmin) {
      this.openLoginModal("admin");
      return;
    }
    const addr = (document.getElementById("inp-biz-address")?.value || "").trim();
    if (!addr) {
      if (window.quoteApp) window.quoteApp.showToast("Address cannot be empty", "warning");
      return;
    }
    const currentCfg = this.companyConfig || {};
    const payload = {
      ...currentCfg,
      companyAddress: addr,
      company_address: addr
    };
    const btn = document.getElementById("btn-save-addr-quick");
    if (btn) btn.innerHTML = "⏳ Saving...";
    try {
      if (window.cloudDb) {
        const res = await window.cloudDb.saveCompanyConfig(payload, this.token);
        this.companyConfig = res.config || payload;
        this.applyConfigToState(this.companyConfig);
        if (window.quoteApp) window.quoteApp.showToast("Office Address saved permanently to Backend & Cloud Database!", "success");
      }
    } catch (e) {
      console.error(e);
      if (window.quoteApp) window.quoteApp.showToast("Failed to save address to backend", "error");
    } finally {
      if (btn) btn.innerHTML = "💾 Save as Master Address";
    }
  }

  async saveCurrentBankAsMaster() {
    if (!this.isAdmin) {
      this.openLoginModal("admin");
      return;
    }
    const bankName = (document.getElementById("inp-bank-name")?.value || "").trim();
    const accName = (document.getElementById("inp-acc-name")?.value || "").trim();
    const accNumber = (document.getElementById("inp-acc-number")?.value || "").trim();
    const ifsc = (document.getElementById("inp-bank-ifsc")?.value || "").trim();
    const branchAddr = (document.getElementById("inp-payment-notes")?.value || "").trim();

    const currentCfg = this.companyConfig || {};
    const curPayment = (typeof state !== "undefined" ? state.getQuote().paymentDetails : {}) || {};
    const isBank2 = curPayment.selectedBank === "bank2";

    const payload = { ...currentCfg };
    if (isBank2) {
      payload.bank2Name = bankName;
      payload.bank2AccountName = accName;
      payload.bank2AccountNumber = accNumber;
      payload.bank2RoutingOrIfsc = ifsc;
      payload.bank2BranchAddress = branchAddr;
    } else {
      payload.bankName = bankName;
      payload.accountName = accName;
      payload.accountNumber = accNumber;
      payload.routingOrIfsc = ifsc;
      payload.branchAddress = branchAddr;
    }

    const btn = document.getElementById("btn-save-bank-quick");
    if (btn) btn.innerHTML = "<span>⏳ Saving...</span>";
    try {
      if (window.cloudDb) {
        const res = await window.cloudDb.saveCompanyConfig(payload, this.token);
        this.companyConfig = res.config || payload;
        this.applyConfigToState(this.companyConfig);
        if (window.quoteApp) window.quoteApp.showToast("Bank details saved permanently to Backend & Cloud Database!", "success");
      }
    } catch (e) {
      console.error(e);
      if (window.quoteApp) window.quoteApp.showToast("Failed to save bank details to backend", "error");
    } finally {
      if (btn) btn.innerHTML = "<span>💾 Save to Master</span>";
    }
  }

  // =========================================================================
  // MASTER SALES REPS TRACKING & DROPDOWN MANAGEMENT (ACCOUNT-BASED)
  // =========================================================================

  async fetchMasterSalesReps() {
    this.registeredUsersList = [];
    try {
      const resp = await fetch(this.getApiBase() + "/api/users/salespersons", {
        headers: this.token ? { "Authorization": `Bearer ${this.token}` } : {}
      });
      if (resp.ok) {
        const data = await resp.json();
        this.registeredUsersList = data.salespersons || [];
      }
    } catch (e) {
      console.warn("fetchMasterSalesReps error:", e);
    }
    this.renderSalesRepDropdown();
  }

  renderSalesRepDropdown() {
    const select = document.getElementById("sel-filter-sales-rep");
    if (!select) return;

    const currentSelected = (this.quoteFilters.salesRep || "all").toLowerCase();
    const users = this.registeredUsersList || [];

    let html = `<option value="all" ${currentSelected === "all" ? "selected" : ""}>👥 All Sales Accounts (${users.length})</option>`;

    users.forEach(u => {
      const username = u.username || "";
      const displayName = u.display_name || username;
      const isSel = (currentSelected === username.toLowerCase() || currentSelected === displayName.toLowerCase()) ? "selected" : "";
      html += `<option value="${this.escape(username)}" ${isSel}>👤 ${this.escape(displayName)} (@${this.escape(username)})</option>`;
    });

    select.innerHTML = html;
  }

  // =========================================================================
  // DATE FILTERING & PRESETS
  // =========================================================================

  setDatePreset(preset) {
    this.quoteFilters.preset = preset;

    // Update preset buttons visual active state
    document.querySelectorAll("#admin-date-preset-buttons .btn-preset").forEach(btn => {
      btn.classList.toggle("active", btn.dataset.preset === preset);
    });

    const now = new Date();
    const toYmd = (d) => {
      const year = d.getFullYear();
      const month = String(d.getMonth() + 1).padStart(2, "0");
      const day = String(d.getDate()).padStart(2, "0");
      return `${year}-${month}-${day}`;
    };

    const fromInput = document.getElementById("inp-filter-date-from");
    const toInput = document.getElementById("inp-filter-date-to");

    if (preset === "all") {
      this.quoteFilters.startDate = "";
      this.quoteFilters.endDate = "";
      if (fromInput) fromInput.value = "";
      if (toInput) toInput.value = "";
    } else if (preset === "today") {
      const todayStr = toYmd(now);
      this.quoteFilters.startDate = todayStr;
      this.quoteFilters.endDate = todayStr;
      if (fromInput) fromInput.value = todayStr;
      if (toInput) toInput.value = todayStr;
    } else if (preset === "yesterday") {
      const yest = new Date(now);
      yest.setDate(yest.getDate() - 1);
      const yestStr = toYmd(yest);
      this.quoteFilters.startDate = yestStr;
      this.quoteFilters.endDate = yestStr;
      if (fromInput) fromInput.value = yestStr;
      if (toInput) toInput.value = yestStr;
    } else if (preset === "last7") {
      const past7 = new Date(now);
      past7.setDate(past7.getDate() - 6);
      this.quoteFilters.startDate = toYmd(past7);
      this.quoteFilters.endDate = toYmd(now);
      if (fromInput) fromInput.value = this.quoteFilters.startDate;
      if (toInput) toInput.value = this.quoteFilters.endDate;
    } else if (preset === "thisMonth") {
      const firstOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
      this.quoteFilters.startDate = toYmd(firstOfMonth);
      this.quoteFilters.endDate = toYmd(now);
      if (fromInput) fromInput.value = this.quoteFilters.startDate;
      if (toInput) toInput.value = this.quoteFilters.endDate;
    } else if (preset === "custom") {
      if (fromInput) this.quoteFilters.startDate = fromInput.value || "";
      if (toInput) this.quoteFilters.endDate = toInput.value || "";
    }

    this.loadAdminQuotesTable();
  }

  handleCustomDateChange() {
    const fromInput = document.getElementById("inp-filter-date-from");
    const toInput = document.getElementById("inp-filter-date-to");

    this.quoteFilters.startDate = fromInput ? fromInput.value : "";
    this.quoteFilters.endDate = toInput ? toInput.value : "";
    this.quoteFilters.preset = "custom";

    document.querySelectorAll("#admin-date-preset-buttons .btn-preset").forEach(btn => {
      btn.classList.toggle("active", btn.dataset.preset === "custom");
    });

    this.loadAdminQuotesTable();
  }

  handleSalesRepChange(val) {
    this.quoteFilters.salesRep = val || "all";
    this.loadAdminQuotesTable();
  }

  handleSearchInput(val) {
    this.quoteFilters.search = val || "";
    if (this._searchDebounce) clearTimeout(this._searchDebounce);
    this._searchDebounce = setTimeout(() => {
      this.loadAdminQuotesTable();
    }, 200);
  }

  resetFilters() {
    this.quoteFilters = {
      preset: "all",
      startDate: "",
      endDate: "",
      salesRep: "all",
      search: ""
    };

    const fromInput = document.getElementById("inp-filter-date-from");
    const toInput = document.getElementById("inp-filter-date-to");
    const searchInput = document.getElementById("inp-search-admin-quotes");
    const repSelect = document.getElementById("sel-filter-sales-rep");

    if (fromInput) fromInput.value = "";
    if (toInput) toInput.value = "";
    if (searchInput) searchInput.value = "";
    if (repSelect) repSelect.value = "all";

    document.querySelectorAll("#admin-date-preset-buttons .btn-preset").forEach(btn => {
      btn.classList.toggle("active", btn.dataset.preset === "all");
    });

    this.loadAdminQuotesTable();
  }

  parseDateTime(dateStr) {
    if (!dateStr) return null;
    const str = String(dateStr).trim();
    if (!str || str === "undefined" || str === "null") return null;

    // 1. Direct YYYY-MM-DD HH:MM:SS format
    const match = str.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/);
    if (match) {
      const year = parseInt(match[1], 10);
      const month = parseInt(match[2], 10) - 1;
      const day = parseInt(match[3], 10);
      const hour = match[4] ? parseInt(match[4], 10) : 0;
      const min = match[5] ? parseInt(match[5], 10) : 0;
      const sec = match[6] ? parseInt(match[6], 10) : 0;
      return new Date(year, month, day, hour, min, sec);
    }

    // 2. ISO or standard Date fallback
    const d = new Date(str);
    return isNaN(d.getTime()) ? null : d;
  }

  formatDateDisplay(dateStr) {
    const d = this.parseDateTime(dateStr);
    if (!d) return String(dateStr || "—").split("T")[0].split(" ")[0] || "—";
    return d.toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric"
    });
  }

  formatTimeDisplay(dateStr) {
    const d = this.parseDateTime(dateStr);
    if (!d) return "";
    return d.toLocaleTimeString("en-IN", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: true
    });
  }

  formatDateKey(dateStr) {
    const d = this.parseDateTime(dateStr);
    if (!d) {
      const raw = String(dateStr || "").split("T")[0].split(" ")[0];
      return raw || "Undated";
    }
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd}`;
  }

  // =========================================================================
  // LOAD & RENDER QUOTATIONS TABLE WITH DAY-WISE GROUPING
  // =========================================================================

  async loadAdminQuotesTable() {
    const tableBody = document.getElementById("admin-quotes-table-body");
    const countBadge = document.getElementById("admin-quotes-count");
    if (!tableBody) return;

    tableBody.innerHTML = `<tr><td colspan="8" style="text-align:center; padding: 25px; color: var(--text-muted);">⌛ Loading quotations...</td></tr>`;

    let quotes = [];
    try {
      if (window.cloudDb) {
        const res = await window.cloudDb.fetchQuotes(this.quoteFilters, this.token);
        if (res && res.success && res.quotes) {
          quotes = res.quotes;
        } else if (res && Array.isArray(res)) {
          quotes = res;
        }
      }
    } catch (e) {
      console.warn("Failed fetching from server/cloud, using local cache:", e);
    }

    if (!quotes || quotes.length === 0) {
      if (window.cloudDb) {
        quotes = window.cloudDb.getLocalQuotes();
        // Client-side fallback filtering
        if (this.quoteFilters.search) {
          const q = this.quoteFilters.search.toLowerCase();
          quotes = quotes.filter(item =>
            (item.client_name && item.client_name.toLowerCase().includes(q)) ||
            (item.quote_number && item.quote_number.toLowerCase().includes(q)) ||
            (item.client_phone && item.client_phone.toLowerCase().includes(q)) ||
            (item.sales_rep && item.sales_rep.toLowerCase().includes(q))
          );
        }
        if (this.quoteFilters.salesRep && this.quoteFilters.salesRep !== "all") {
          const repLower = this.quoteFilters.salesRep.toLowerCase();
          quotes = quotes.filter(item => item.sales_rep && item.sales_rep.toLowerCase() === repLower);
        }
        if (this.quoteFilters.startDate) {
          quotes = quotes.filter(item => {
            const raw = item.created_at || item.createdAt || "";
            const d = raw ? raw.split("T")[0].split(" ")[0] : "";
            return d ? d >= this.quoteFilters.startDate : true;
          });
        }
        if (this.quoteFilters.endDate) {
          quotes = quotes.filter(item => {
            const raw = item.created_at || item.createdAt || "";
            const d = raw ? raw.split("T")[0].split(" ")[0] : "";
            return d ? d <= this.quoteFilters.endDate : true;
          });
        }
      }
    }

    this.cachedQuotesList = quotes || [];

    // Register any new sales reps found in quotes
    this.cachedQuotesList.forEach(q => {
      if (q.sales_rep && q.sales_rep.trim()) {
        this.masterSalesRepsList.add(q.sales_rep.trim());
      }
    });
    this.renderSalesRepDropdown();

    // Group by Day and calculate metrics
    let totalKw = 0;
    let totalRevenue = 0;
    const dayGroups = {};

    this.cachedQuotesList.forEach(q => {
      const isJson = typeof q.quote_json === "string";
      let parsed = null;
      try { parsed = isJson ? JSON.parse(q.quote_json) : q.quote_json; } catch (e) { }

      const kw = Number(q.kw_capacity || parsed?.solar?.kwCapacity || 0);
      const cost = Number(q.total_cost || parsed?.solar?.customSystemCost || 0);

      totalKw += kw;
      totalRevenue += cost;

      const rawDate = q.created_at || q.createdAt || parsed?.createdAt || "";
      const dateKey = this.formatDateKey(rawDate);

      if (!dayGroups[dateKey]) {
        dayGroups[dateKey] = {
          dateKey,
          displayDate: this.formatDateDisplay(dateKey),
          count: 0,
          totalKw: 0,
          totalCost: 0,
          items: []
        };
      }
      dayGroups[dateKey].count += 1;
      dayGroups[dateKey].totalKw += kw;
      dayGroups[dateKey].totalCost += cost;
      dayGroups[dateKey].items.push(q);
    });

    // Update Summary Header & Metric Cards
    if (countBadge) {
      countBadge.textContent = `${this.cachedQuotesList.length} Quotes`;
    }
    const statQuotesEl = document.getElementById("admin-stat-filtered-quotes");
    if (statQuotesEl) statQuotesEl.textContent = this.cachedQuotesList.length;

    const statKwEl = document.getElementById("admin-stat-filtered-kw");
    if (statKwEl) statKwEl.textContent = `${Math.round(totalKw * 10) / 10} kW`;

    const statRevEl = document.getElementById("admin-stat-filtered-revenue");
    if (statRevEl) statRevEl.textContent = `₹${Math.round(totalRevenue).toLocaleString("en-IN")}`;

    // Render Day-Wise Breakdown Chips
    const chipsContainer = document.getElementById("admin-daywise-chips");
    if (chipsContainer) {
      const sortedDays = Object.values(dayGroups).sort((a, b) => b.dateKey.localeCompare(a.dateKey));
      if (sortedDays.length > 0 && sortedDays[0].dateKey !== "Undated") {
        chipsContainer.innerHTML = `
          <span style="font-size: 0.72rem; font-weight: 700; color: var(--text-secondary); align-self: center;">Day-Wise Saved:</span>
          ${sortedDays.map(d => `
            <span class="daywise-chip" title="${d.count} quotations saved on ${d.displayDate}">
              📅 ${d.displayDate}: <strong>${d.count}</strong> quotes (${Math.round(d.totalKw * 10) / 10} kW)
            </span>
          `).join("")}
        `;
      } else {
        chipsContainer.innerHTML = "";
      }
    }

    if (!this.cachedQuotesList || this.cachedQuotesList.length === 0) {
      tableBody.innerHTML = `<tr><td colspan="8" style="text-align:center; padding: 30px; color: var(--text-muted);">No quotations found matching the selected date range and filters.</td></tr>`;
      return;
    }

    // Sort days descending
    const sortedDayKeys = Object.keys(dayGroups).sort((a, b) => b.localeCompare(a));
    let rowsHtml = "";

    sortedDayKeys.forEach(dayKey => {
      const group = dayGroups[dayKey];
      // Day Section Divider Header
      rowsHtml += `
        <tr class="table-day-group-header">
          <td colspan="8">
            <div style="display: flex; justify-content: space-between; align-items: center;">
              <span>📅 ${group.displayDate} &mdash; <strong>${group.count} Quotation(s)</strong></span>
              <span style="font-size: 0.75rem; color: #10b981; font-weight: 700;">
                Subtotal: ${Math.round(group.totalKw * 10) / 10} kW &bull; ₹${Math.round(group.totalCost).toLocaleString("en-IN")}
              </span>
            </div>
          </td>
        </tr>
      `;

      group.items.forEach(q => {
        const isJson = typeof q.quote_json === "string";
        let parsed = null;
        try { parsed = isJson ? JSON.parse(q.quote_json) : q.quote_json; } catch (e) { }

        const clientName = q.client_name || parsed?.client?.name || "Customer";
        const quoteNum = q.quote_number || q.id;
        const kw = q.kw_capacity || parsed?.solar?.kwCapacity || 0;
        const brand = q.partner_brand || parsed?.solar?.partnerBrand || "Adani";
        const totalCost = q.total_cost || parsed?.solar?.customSystemCost || 0;
        const salesRep = q.sales_rep || parsed?.business?.preparedByName || "Sales";

        const rawTimestamp = q.created_at || q.createdAt || parsed?.createdAt || "";
        const dateFormatted = this.formatDateDisplay(rawTimestamp);
        const timeFormatted = this.formatTimeDisplay(rawTimestamp);

        rowsHtml += `
          <tr>
            <td>
              <div style="font-weight: 700; color: var(--text-main); font-size: 0.78rem;">${this.escape(dateFormatted)}</div>
              ${timeFormatted ? `<div style="font-size: 0.7rem; color: #38bdf8; font-weight: 600;">⏰ ${this.escape(timeFormatted)}</div>` : ""}
            </td>
            <td><strong style="font-family: monospace; color: #10b981;">${this.escape(quoteNum)}</strong></td>
            <td>
              <div style="font-weight: 600; color: var(--text-main);">${this.escape(clientName)}</div>
              <div style="font-size: 0.72rem; color: var(--text-muted);">${this.escape(q.client_phone || "")}</div>
            </td>
            <td><strong>${kw} kW</strong></td>
            <td><span class="badge" style="background: rgba(16, 185, 129, 0.15); color: #10b981; font-size: 0.75rem; text-transform: capitalize;">${this.escape(brand)}</span></td>
            <td><strong>₹${Number(totalCost).toLocaleString("en-IN")}</strong></td>
            <td><span style="font-size: 0.78rem; color: var(--text-secondary);">👤 ${this.escape(salesRep)}</span></td>
            <td style="text-align: right;">
              <div style="display:flex; gap:6px; justify-content: flex-end;">
                <button type="button" class="btn btn-secondary btn-sm" style="font-size: 0.75rem; padding: 4px 8px;" onclick="window.adminAuth.loadQuoteIntoWorkspace('${q.id}')">
                  📂 Open
                </button>
                <button type="button" class="btn btn-secondary btn-sm" style="font-size: 0.75rem; padding: 4px 8px; color: #ef4444; border-color: rgba(239, 68, 68, 0.3);" onclick="window.adminAuth.deleteQuote('${q.id}')">
                  🗑️
                </button>
              </div>
            </td>
          </tr>
        `;
      });
    });

    tableBody.innerHTML = rowsHtml;
  }

  // =========================================================================
  // EXCEL / CSV DATA EXPORT ENGINE (CLIENT-SIDE MULTI-SHEET EXCEL & CSV)
  // =========================================================================

  async downloadDaily3SheetExcel() {
    const btn = document.getElementById("btn-admin-daily-excel");
    const origHtml = btn ? btn.innerHTML : "";
    if (btn) {
      btn.disabled = true;
      btn.innerHTML = "<span>⏳ Generating 3-Sheet Excel...</span>";
    }

    try {
      let quotes = this.cachedQuotesList;
      if (!quotes || quotes.length === 0) {
        if (window.cloudDb) {
          const res = await window.cloudDb.fetchQuotes(this.quoteFilters, this.token);
          quotes = (res && res.quotes) ? res.quotes : window.cloudDb.getLocalQuotes();
        }
      }

      if (!quotes || quotes.length === 0) {
        if (typeof app !== "undefined" && typeof app.showToast === "function") {
          app.showToast("No quotations found for current date/filters to generate Excel report!", "warning");
        } else {
          alert("No quotations found to export.");
        }
        return;
      }

      // 1. If SheetJS (XLSX) is available in browser
      if (typeof XLSX !== "undefined") {
        const wb = XLSX.utils.book_new();

        // -------------------------------------------------------------
        // SHEET 1: EXECUTIVE KPI DASHBOARD
        // -------------------------------------------------------------
        const totalQuotes = quotes.length;
        const totalKw = quotes.reduce((acc, q) => acc + (parseFloat(q.kw_capacity || q.kwCapacity || 0) || 0), 0);
        const totalGross = quotes.reduce((acc, q) => acc + (parseFloat(q.total_cost || q.totalCost || 0) || 0), 0);
        const totalSubsidy = quotes.reduce((acc, q) => acc + (parseFloat(q.subsidy || 0) || 0), 0);
        const totalNet = quotes.reduce((acc, q) => acc + (parseFloat(q.net_cost || q.netCost || 0) || Math.max(0, (q.total_cost || 0) - (q.subsidy || 0))), 0);
        const avgKw = totalQuotes > 0 ? (totalKw / totalQuotes) : 0;

        let resCount = 0, resKw = 0, resVal = 0;
        let cniCount = 0, cniKw = 0, cniVal = 0;
        const brandMap = {};
        const sysMap = {};

        quotes.forEach(q => {
          let parsed = null;
          try { parsed = typeof q.quote_json === 'string' ? JSON.parse(q.quote_json) : q.quote_json; } catch (e) { }
          const cType = q.customer_type || parsed?.solar?.customerType || 'residential';
          const kw = parseFloat(q.kw_capacity || parsed?.solar?.kwCapacity || 0) || 0;
          const cost = parseFloat(q.total_cost || parsed?.solar?.customSystemCost || 0) || 0;
          if (cType.toLowerCase() === 'cni' || cType.toLowerCase() === 'commercial') {
            cniCount++; cniKw += kw; cniVal += cost;
          } else {
            resCount++; resKw += kw; resVal += cost;
          }

          let br = q.partner_brand || parsed?.solar?.partnerBrand || 'Adani';
          br = br.charAt(0).toUpperCase() + br.slice(1);
          brandMap[br] = (brandMap[br] || 0) + 1;

          let st = q.system_type || parsed?.solar?.systemType || 'On-Grid';
          st = st.charAt(0).toUpperCase() + st.slice(1);
          sysMap[st] = (sysMap[st] || 0) + 1;
        });

        const dashboardData = [
          ["QuoteCraft Pro - Executive Solar Quotation & Operations Report"],
          ["Generated Date & Time:", new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }) + " (IST)"],
          ["Filtered Range:", (this.quoteFilters.startDate || "All Time") + " to " + (this.quoteFilters.endDate || "Present")],
          [],
          ["📊 EXECUTIVE PORTFOLIO SUMMARY"],
          ["Metric", "Value", "Notes / Unit"],
          ["Total Proposals Generated", totalQuotes, "Proposals"],
          ["Total Solar Capacity", Math.round(totalKw * 10) / 10, "kW"],
          ["Gross Project Pipeline Value", totalGross, "INR (₹)"],
          ["Total Subsidies (PM Surya Ghar)", totalSubsidy, "INR (₹)"],
          ["Net Customer Payable Value", totalNet, "INR (₹)"],
          ["Average Project Capacity", Math.round(avgKw * 10) / 10, "kW / Proposal"],
          [],
          ["🏡 SECTOR BREAKDOWN (Residential vs Commercial & Industrial)"],
          ["Sector", "Count", "Total Capacity (kW)", "Gross Value (INR ₹)"],
          ["Residential Solar (PM Surya Ghar)", resCount, Math.round(resKw * 10) / 10, resVal],
          ["Commercial & Industrial (C&I Tax Shield)", cniCount, Math.round(cniKw * 10) / 10, cniVal],
          [],
          ["⚡ SYSTEM TYPE DISTRIBUTION"],
          ["System Architecture", "Proposal Count"],
          ...Object.entries(sysMap).map(([type, count]) => [type, count]),
          [],
          ["🏭 OEM PARTNER BRAND DISTRIBUTION"],
          ["Solar PV Brand", "Proposal Count"],
          ...Object.entries(brandMap).map(([brand, count]) => [brand, count])
        ];

        const wsDashboard = XLSX.utils.aoa_to_sheet(dashboardData);
        wsDashboard["!cols"] = [{ wch: 38 }, { wch: 24 }, { wch: 28 }, { wch: 22 }];
        XLSX.utils.book_append_sheet(wb, wsDashboard, "Executive Dashboard");

        // -------------------------------------------------------------
        // SHEET 2: COMPREHENSIVE QUOTATION LEDGER
        // -------------------------------------------------------------
        const ledgerHeaders = [
          "Date (IST)", "Time (IST)", "Quote #", "Customer Name", "Phone", "Email",
          "Project / Billing Address", "Sector", "System Type", "Capacity (kW)",
          "OEM Panel Brand", "Structure Type", "Gross Value (INR ₹)",
          "Govt Subsidy (INR ₹)", "Net Payable (INR ₹)", "Sales Representative",
          "Sales Username", "Installer Brand", "Status"
        ];

        const ledgerRows = [ledgerHeaders];
        quotes.forEach(q => {
          let parsed = null;
          try { parsed = typeof q.quote_json === 'string' ? JSON.parse(q.quote_json) : q.quote_json; } catch (e) { }
          const rawTimestamp = q.created_at || q.createdAt || parsed?.createdAt || "";
          const dateVal = this.formatDateDisplay(rawTimestamp);
          const timeVal = this.formatTimeDisplay(rawTimestamp);

          const quoteNum = q.quote_number || q.id || "";
          const clientName = q.client_name || parsed?.client?.name || "";
          const clientPhone = q.client_phone || parsed?.client?.phone || "";
          const clientEmail = q.client_email || parsed?.client?.email || "";
          const clientAddress = q.client_address || parsed?.client?.billingAddress || "";
          const sector = (q.customer_type || parsed?.solar?.customerType || "residential").toUpperCase();
          const sysType = (q.system_type || parsed?.solar?.systemType || "on-grid").toUpperCase();
          const kw = parseFloat(q.kw_capacity || parsed?.solar?.kwCapacity || 0) || 0;
          const brand = q.partner_brand || parsed?.solar?.partnerBrand || "Adani";
          const structure = q.structure_type || parsed?.solar?.structureType || "Elevated";
          const totalCost = Number(q.total_cost || parsed?.solar?.customSystemCost || (kw * 55000));
          const subsidy = Number(q.subsidy || parsed?.solar?.customSubsidy || 0);
          const netCost = Number(q.net_cost || Math.max(0, totalCost - subsidy));
          const salesRep = q.sales_rep || parsed?.business?.preparedByName || "Sales Rep";
          const salesUser = q.sales_username || parsed?.business?.salesUsername || "SALES";
          const instBrand = (q.installer_brand === "kenergy" ? "K Energy Solutions" : "KehanSri Solar");
          const status = q.status || "Generated";

          ledgerRows.push([
            dateVal, timeVal, quoteNum, clientName, clientPhone, clientEmail,
            clientAddress, sector, sysType, kw, brand, structure, totalCost,
            subsidy, netCost, salesRep, salesUser, instBrand, status
          ]);
        });

        const wsLedger = XLSX.utils.aoa_to_sheet(ledgerRows);
        wsLedger["!cols"] = [
          { wch: 14 }, { wch: 12 }, { wch: 16 }, { wch: 24 }, { wch: 16 }, { wch: 24 },
          { wch: 32 }, { wch: 14 }, { wch: 14 }, { wch: 14 }, { wch: 16 }, { wch: 20 },
          { wch: 18 }, { wch: 18 }, { wch: 18 }, { wch: 20 }, { wch: 14 }, { wch: 20 }, { wch: 12 }
        ];
        XLSX.utils.book_append_sheet(wb, wsLedger, "Quotations Ledger");

        // -------------------------------------------------------------
        // SHEET 3: SALES STAFF LEADERBOARD
        // -------------------------------------------------------------
        const repsData = {};
        quotes.forEach(q => {
          let parsed = null;
          try { parsed = typeof q.quote_json === 'string' ? JSON.parse(q.quote_json) : q.quote_json; } catch (e) { }
          const repName = q.sales_rep || parsed?.business?.preparedByName || "Direct / Admin";
          const repUser = q.sales_username || parsed?.business?.salesUsername || "SALES";
          const kw = parseFloat(q.kw_capacity || parsed?.solar?.kwCapacity || 0) || 0;
          const cost = parseFloat(q.total_cost || parsed?.solar?.customSystemCost || 0) || 0;
          const net = parseFloat(q.net_cost || Math.max(0, cost - (q.subsidy || 0))) || 0;

          if (!repsData[repName]) {
            repsData[repName] = { name: repName, username: repUser, count: 0, kw: 0, gross: 0, net: 0 };
          }
          repsData[repName].count += 1;
          repsData[repName].kw += kw;
          repsData[repName].gross += cost;
          repsData[repName].net += net;
        });

        const leaderboardSorted = Object.values(repsData).sort((a, b) => b.kw - a.kw);
        const leaderboardRows = [
          ["QuoteCraft Pro - Sales Staff Performance Leaderboard"],
          ["Rank", "Sales Representative", "Username", "Proposals Generated", "Total Solar kW", "Gross Pipeline (INR ₹)", "Net Realized (INR ₹)", "Avg Deal Size (kW)"]
        ];

        leaderboardSorted.forEach((r, idx) => {
          leaderboardRows.push([
            idx + 1,
            r.name,
            r.username,
            r.count,
            Math.round(r.kw * 10) / 10,
            r.gross,
            r.net,
            Math.round((r.kw / r.count) * 10) / 10
          ]);
        });

        const wsLeaderboard = XLSX.utils.aoa_to_sheet(leaderboardRows);
        wsLeaderboard["!cols"] = [
          { wch: 8 }, { wch: 24 }, { wch: 14 }, { wch: 20 }, { wch: 16 }, { wch: 22 }, { wch: 22 }, { wch: 18 }
        ];
        XLSX.utils.book_append_sheet(wb, wsLeaderboard, "Sales Leaderboard");

        // Write and download .xlsx file
        const todayStr = new Date().toISOString().split("T")[0];
        const filename = `QuoteCraft_Daily_Solar_Report_${todayStr}.xlsx`;
        XLSX.writeFile(wb, filename);

        if (typeof app !== "undefined" && typeof app.showToast === "function") {
          app.showToast(`📊 Successfully downloaded 3-Sheet Excel Workbook (${totalQuotes} quotes)!`, "success");
        }
      } else {
        await this.exportQuotesToExcel();
      }
    } catch (err) {
      console.error("Excel download error:", err);
      await this.exportQuotesToExcel();
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = origHtml;
      }
    }
  }

  async exportQuotesToExcel() {
    let quotes = this.cachedQuotesList;
    if (!quotes || quotes.length === 0) {
      if (window.cloudDb) {
        const res = await window.cloudDb.fetchQuotes(this.quoteFilters, this.token);
        quotes = (res && res.quotes) ? res.quotes : window.cloudDb.getLocalQuotes();
      }
    }

    if (!quotes || quotes.length === 0) {
      if (window.quoteApp) window.quoteApp.showToast("No quotations to export for current filter!", "warning");
      else alert("No quotations found to export.");
      return;
    }

    const headers = [
      "Date",
      "Time",
      "Quote Number",
      "Customer Name",
      "Customer Phone",
      "Customer Email",
      "Customer Address",
      "Installer Brand",
      "Solar Capacity (kW)",
      "Panel Brand",
      "Structure Type",
      "Salesperson Name",
      "Total Project Cost (INR)",
      "Subsidy Amount (INR)",
      "Net Payable Cost (INR)",
      "Status"
    ];

    const escapeCsv = (str) => {
      if (str === null || str === undefined) return '""';
      const val = String(str).replace(/"/g, '""');
      return `"${val}"`;
    };

    const csvRows = [];
    csvRows.push(headers.join(","));

    quotes.forEach(q => {
      const isJson = typeof q.quote_json === "string";
      let parsed = null;
      try { parsed = isJson ? JSON.parse(q.quote_json) : q.quote_json; } catch (e) { }

      const rawTimestamp = q.created_at || q.createdAt || parsed?.createdAt || "";
      const dateVal = this.formatDateDisplay(rawTimestamp);
      const timeVal = this.formatTimeDisplay(rawTimestamp);

      const quoteNum = q.quote_number || q.id || "";
      const clientName = q.client_name || parsed?.client?.name || "";
      const clientPhone = q.client_phone || parsed?.client?.phone || "";
      const clientEmail = q.client_email || parsed?.client?.email || "";
      const clientAddress = q.client_address || parsed?.client?.billingAddress || "";

      // Resolve Installer Brand Name
      let installerBrand = "KehanSri Solar";
      const rawInst = q.installer_brand || parsed?.solar?.installerBrand || parsed?.business?.brandPreset || "";
      if (rawInst === "kehansri") {
        installerBrand = "KehanSri Solar";
      } else if (rawInst === "kenergy") {
        installerBrand = "K Energy Solutions";
      } else if (rawInst === "custom") {
        installerBrand = parsed?.business?.name || "Custom Installer";
      } else if (parsed?.business?.name) {
        installerBrand = parsed.business.name;
      }

      const kw = q.kw_capacity || parsed?.solar?.kwCapacity || 0;

      // Resolve Partner Brand Name
      let brand = q.partner_brand || parsed?.solar?.partnerBrand || "Adani";
      if (brand.toLowerCase() === "tata") brand = "TATA Power Solar";
      else if (brand.toLowerCase() === "waaree") brand = "Waaree Solar";
      else if (brand.toLowerCase() === "adani") brand = "Adani Solar";

      const structure = q.structure_type || parsed?.solar?.structureType || "Elevated";
      const salesRep = q.sales_rep || parsed?.business?.preparedByName || "Sales";

      const totalCost = Number(q.total_cost || parsed?.solar?.customSystemCost || 0);
      const rawSub = (q.subsidy !== null && q.subsidy !== undefined && String(q.subsidy) !== "") ? q.subsidy : parsed?.solar?.customSubsidy;
      const subsidy = (rawSub !== null && rawSub !== undefined && String(rawSub).trim() !== "") ? Number(rawSub) : 0;
      const netCost = (q.net_cost !== null && q.net_cost !== undefined) ? Number(q.net_cost) : Math.max(0, totalCost - subsidy);
      const status = q.status || "Saved";

      const row = [
        escapeCsv(dateVal),
        escapeCsv(timeVal),
        escapeCsv(quoteNum),
        escapeCsv(clientName),
        escapeCsv(clientPhone),
        escapeCsv(clientEmail),
        escapeCsv(clientAddress),
        escapeCsv(installerBrand),
        escapeCsv(kw),
        escapeCsv(brand),
        escapeCsv(structure),
        escapeCsv(salesRep),
        escapeCsv(totalCost),
        escapeCsv(subsidy),
        escapeCsv(netCost),
        escapeCsv(status)
      ];

      csvRows.push(row.join(","));
    });

    // Add UTF-8 BOM (\uFEFF)
    const csvContent = "\uFEFF" + csvRows.join("\r\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);

    const fromDate = this.quoteFilters.startDate || "All";
    const toDate = this.quoteFilters.endDate || "All";
    const filename = `Quotations_Report_${fromDate}_to_${toDate}.csv`;

    const downloadLink = document.createElement("a");
    downloadLink.href = url;
    downloadLink.setAttribute("download", filename);
    document.body.appendChild(downloadLink);
    downloadLink.click();
    document.body.removeChild(downloadLink);
    setTimeout(() => URL.revokeObjectURL(url), 1000);

    if (window.quoteApp) {
      window.quoteApp.showToast(`✅ Exported ${quotes.length} quotations to Excel successfully!`, "success");
    }
  }

  // =========================================================================
  // DAY-WISE PRINTABLE REPORT
  // =========================================================================

  printDayWiseReport() {
    const quotes = this.cachedQuotesList || [];
    if (quotes.length === 0) {
      if (window.quoteApp) window.quoteApp.showToast("No quotations to print for current filter!", "warning");
      else alert("No quotations found to print.");
      return;
    }

    const companyName = this.companyConfig?.company_name || "KehanSri Solar";
    const companyPhone = this.companyConfig?.company_phone || "+91 9493858086";
    const companyEmail = this.companyConfig?.company_email || "sales@kehansrisolar.com";

    const filterRangeText = (this.quoteFilters.startDate || this.quoteFilters.endDate)
      ? `${this.quoteFilters.startDate || 'Start'} to ${this.quoteFilters.endDate || 'Today'}`
      : "All Time";

    const dayGroups = {};
    let grandKw = 0;
    let grandTotal = 0;
    let grandNet = 0;

    quotes.forEach(q => {
      const isJson = typeof q.quote_json === "string";
      let parsed = null;
      try { parsed = isJson ? JSON.parse(q.quote_json) : q.quote_json; } catch (e) { }

      const kw = Number(q.kw_capacity || parsed?.solar?.kwCapacity || 0);
      const cost = Number(q.total_cost || parsed?.solar?.customSystemCost || 0);
      const sub = Number(q.subsidy || parsed?.solar?.customSubsidy || 0);
      const net = Number(q.net_cost || (cost - sub) || 0);

      grandKw += kw;
      grandTotal += cost;
      grandNet += net;

      const rawDate = q.created_at || q.createdAt || parsed?.createdAt || "";
      const dateKey = this.formatDateKey(rawDate);

      if (!dayGroups[dateKey]) {
        dayGroups[dateKey] = {
          dateKey,
          displayDate: this.formatDateDisplay(dateKey),
          count: 0,
          totalKw: 0,
          totalCost: 0,
          totalNet: 0,
          items: []
        };
      }
      dayGroups[dateKey].count += 1;
      dayGroups[dateKey].totalKw += kw;
      dayGroups[dateKey].totalCost += cost;
      dayGroups[dateKey].totalNet += net;
      dayGroups[dateKey].items.push({
        quoteNum: q.quote_number || q.id,
        clientName: q.client_name || parsed?.client?.name || "Customer",
        clientPhone: q.client_phone || parsed?.client?.phone || "",
        kw,
        brand: q.partner_brand || parsed?.solar?.partnerBrand || "Adani",
        salesRep: q.sales_rep || parsed?.business?.preparedByName || "Sales",
        cost,
        net,
        time: this.formatTimeDisplay(rawDate)
      });
    });

    const sortedDayKeys = Object.keys(dayGroups).sort((a, b) => b.localeCompare(a));

    const printHtml = `
      <!DOCTYPE html>
      <html>
      <head>
        <title>Day-Wise Quotation Report - ${this.escape(companyName)}</title>
        <style>
          body {
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
            margin: 0;
            padding: 20px;
            color: #0f172a;
            background: #ffffff;
            font-size: 12px;
          }
          .header-box {
            border-bottom: 2px solid #10b981;
            padding-bottom: 12px;
            margin-bottom: 16px;
            display: flex;
            justify-content: space-between;
            align-items: flex-end;
          }
          .comp-title {
            font-size: 20px;
            font-weight: 800;
            color: #008852;
          }
          .report-title {
            font-size: 16px;
            font-weight: 700;
            color: #0f172a;
            margin-top: 4px;
          }
          .summary-cards {
            display: flex;
            gap: 12px;
            margin-bottom: 16px;
            background: #f8fafc;
            border: 1px solid #e2e8f0;
            border-radius: 8px;
            padding: 10px 14px;
          }
          .summary-card {
            flex: 1;
          }
          .card-lbl {
            font-size: 10px;
            font-weight: 700;
            color: #64748b;
            text-transform: uppercase;
          }
          .card-val {
            font-size: 15px;
            font-weight: 800;
            color: #0f172a;
            margin-top: 2px;
          }
          .day-group {
            margin-bottom: 20px;
            page-break-inside: avoid;
          }
          .day-header {
            background: #ecfdf5;
            border-left: 4px solid #10b981;
            padding: 8px 12px;
            font-weight: 800;
            font-size: 13px;
            color: #065f46;
            display: flex;
            justify-content: space-between;
            margin-bottom: 6px;
          }
          table {
            width: 100%;
            border-collapse: collapse;
            font-size: 11px;
          }
          th {
            background: #f1f5f9;
            padding: 6px 8px;
            border: 1px solid #cbd5e1;
            text-align: left;
            font-weight: 700;
            color: #334155;
          }
          td {
            padding: 6px 8px;
            border: 1px solid #cbd5e1;
            vertical-align: middle;
          }
          tr:nth-child(even) td {
            background: #f8fafc;
          }
          .text-right { text-align: right; }
          .text-center { text-align: center; }
          .print-footer {
            margin-top: 30px;
            border-top: 1px solid #cbd5e1;
            padding-top: 10px;
            font-size: 10px;
            color: #64748b;
            display: flex;
            justify-content: space-between;
          }
          @media print {
            body { padding: 0; }
            .no-print { display: none; }
          }
        </style>
      </head>
      <body>
        <div class="no-print" style="margin-bottom: 16px; display: flex; justify-content: space-between; align-items: center; background: #e0f2fe; padding: 10px 16px; border-radius: 6px;">
          <span><strong>🖨️ Ready to Print / Save PDF:</strong> Click Print button below or press Ctrl+P / Cmd+P</span>
          <button onclick="window.print()" style="background: #0284c7; color: #fff; border: none; padding: 6px 14px; border-radius: 4px; font-weight: bold; cursor: pointer;">
            Print Report
          </button>
        </div>

        <div class="header-box">
          <div>
            <div class="comp-title">${this.escape(companyName)}</div>
            <div style="color: #64748b; font-size: 11px; margin-top: 2px;">
              Phone: ${this.escape(companyPhone)} | Email: ${this.escape(companyEmail)}
            </div>
            <div class="report-title">Day-Wise Quotation Summary Report</div>
          </div>
          <div style="text-align: right; font-size: 11px; color: #475569;">
            <div>Filter Range: <strong>${this.escape(filterRangeText)}</strong></div>
            <div>Generated On: <strong>${new Date().toLocaleString("en-IN")}</strong></div>
          </div>
        </div>

        <div class="summary-cards">
          <div class="summary-card">
            <div class="card-lbl">Total Quotations</div>
            <div class="card-val">${quotes.length} Quotes</div>
          </div>
          <div class="summary-card">
            <div class="card-lbl">Total Solar Capacity</div>
            <div class="card-val" style="color: #0284c7;">${Math.round(grandKw * 10) / 10} kW</div>
          </div>
          <div class="summary-card">
            <div class="card-lbl">Total Project Value</div>
            <div class="card-val" style="color: #008852;">₹${Math.round(grandTotal).toLocaleString("en-IN")}</div>
          </div>
          <div class="summary-card">
            <div class="card-lbl">Total Net Revenue</div>
            <div class="card-val" style="color: #059669;">₹${Math.round(grandNet).toLocaleString("en-IN")}</div>
          </div>
        </div>

        ${sortedDayKeys.map(dayKey => {
      const group = dayGroups[dayKey];
      return `
            <div class="day-group">
              <div class="day-header">
                <span>📅 ${group.displayDate} &mdash; ${group.count} Quotation(s)</span>
                <span>Day Subtotal: ${Math.round(group.totalKw * 10) / 10} kW | ₹${Math.round(group.totalCost).toLocaleString("en-IN")}</span>
              </div>
              <table>
                <thead>
                  <tr>
                    <th style="width: 12%;">Time</th>
                    <th style="width: 16%;">Quote #</th>
                    <th style="width: 24%;">Customer</th>
                    <th style="width: 10%;" class="text-center">Capacity</th>
                    <th style="width: 10%;" class="text-center">Brand</th>
                    <th style="width: 14%;">Salesperson</th>
                    <th style="width: 14%;" class="text-right">Project Value</th>
                  </tr>
                </thead>
                <tbody>
                  ${group.items.map(item => `
                    <tr>
                      <td>${this.escape(item.time || "—")}</td>
                      <td><strong>${this.escape(item.quoteNum)}</strong></td>
                      <td>
                        <strong>${this.escape(item.clientName)}</strong>
                        ${item.clientPhone ? `<br><span style="color: #64748b; font-size: 10px;">${this.escape(item.clientPhone)}</span>` : ""}
                      </td>
                      <td class="text-center"><strong>${item.kw} kW</strong></td>
                      <td class="text-center">${this.escape(item.brand)}</td>
                      <td>${this.escape(item.salesRep)}</td>
                      <td class="text-right"><strong>₹${Math.round(item.cost).toLocaleString("en-IN")}</strong></td>
                    </tr>
                  `).join("")}
                </tbody>
              </table>
            </div>
          `;
    }).join("")}

        <div class="print-footer">
          <span>QuoteCraft Pro &copy; ${new Date().getFullYear()} ${this.escape(companyName)}</span>
          <span>Confidential & Internal Business Report</span>
        </div>

        <script>
          window.onload = function() {
            setTimeout(function() { window.print(); }, 400);
          };
        </script>
      </body>
      </html>
    `;

    const printWin = window.open("", "_blank");
    if (printWin) {
      printWin.document.open();
      printWin.document.write(printHtml);
      printWin.document.close();
    } else {
      window.print();
    }
  }

  // =========================================================================
  // SALES USER MANAGEMENT (Admin Dashboard)
  // =========================================================================

  async loadUsersTable() {
    const tableBody = document.getElementById("admin-users-table-body");
    const countBadge = document.getElementById("admin-users-count");
    if (!tableBody) return;

    tableBody.innerHTML = `<tr><td colspan="6" style="text-align:center; padding: 20px; color: var(--text-muted);">⌛ Loading accounts...</td></tr>`;

    let users = [];
    if (window.cloudDb) {
      const res = await window.cloudDb.fetchUsers(this.token);
      if (res && res.success && res.users) {
        users = res.users;
      }
    }

    this.cachedUsersList = users;

    if (countBadge) {
      const salesCount = users.filter(u => (u.role || "").toLowerCase() === "sales").length;
      countBadge.textContent = `${users.length} Account(s) (${salesCount} Sales Staff)`;
    }

    if (users.length === 0) {
      tableBody.innerHTML = `<tr><td colspan="6" style="text-align:center; padding: 25px; color: var(--text-muted);">No user accounts found. Create your first sales staff member above!</td></tr>`;
      return;
    }

    tableBody.innerHTML = users.map(u => {
      const isMasterAdmin = (u.username && u.username.toUpperCase() === "ADMIN") || u.role === "admin";
      let roleBadge = `<span class="badge" style="background: rgba(56, 189, 248, 0.15); color: #38bdf8; font-weight:700;">☀️ B2C Sales Rep</span>`;
      if (isMasterAdmin) {
        roleBadge = `<span class="badge" style="background: rgba(168, 85, 247, 0.2); color: #c084fc; font-weight:700;">👑 Administrator (Dual)</span>`;
      } else if (u.role === "b2b_manager") {
        roleBadge = `<span class="badge" style="background: rgba(59, 130, 246, 0.2); color: #60a5fa; font-weight:700;">🏢 B2B Manager</span>`;
      } else if (u.role === "b2b_executive") {
        roleBadge = `<span class="badge" style="background: rgba(52, 211, 153, 0.2); color: #34d399; font-weight:700;">💼 B2B Sales Exec</span>`;
      }

      const createdStr = u.created_at ? new Date(u.created_at).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "Active";
      const phoneDisplay = u.phone || "—";
      const emailDisplay = u.email || "—";

      const actionsHtml = isMasterAdmin
        ? `
          <div style="display:flex; gap:6px; justify-content:flex-end;">
            <button type="button" class="btn btn-secondary btn-sm" style="font-size:0.75rem; padding: 4px 10px; color: #38bdf8; border-color: rgba(56, 189, 248, 0.4);" onclick="window.adminAuth.openEditUserModal('${u.id}')">
              ✏️ Edit Admin
            </button>
          </div>
        `
        : `
          <div style="display:flex; gap:6px; justify-content:flex-end;">
            <button type="button" class="btn btn-secondary btn-sm" style="font-size:0.75rem; padding: 4px 10px; color: #38bdf8; border-color: rgba(56, 189, 248, 0.4);" onclick="window.adminAuth.openEditUserModal('${u.id}')">
              ✏️ Edit
            </button>
            <button type="button" class="btn btn-secondary btn-sm" style="font-size:0.75rem; padding: 4px 10px; color: #ef4444; border-color: rgba(239, 68, 68, 0.3);" onclick="window.adminAuth.handleDeleteUser('${u.id}', '${this.escape(u.username)}')">
              🗑️ Delete
            </button>
          </div>
        `;

      return `
        <tr>
          <td>
            <div style="font-weight: 700; color: var(--text-main); font-family: monospace; font-size: 0.85rem;">${this.escape(u.username)}</div>
            <div style="font-size: 0.72rem; color: var(--text-muted);">${this.escape(emailDisplay)}</div>
          </td>
          <td>
            <div style="font-weight: 600; color: var(--text-main);">${this.escape(u.display_name || u.username)}</div>
            <div style="font-size: 0.72rem; color: #10b981;">📞 ${this.escape(phoneDisplay)}</div>
          </td>
          <td>${roleBadge}</td>
          <td><span style="color:#10b981; font-weight:700; font-size:0.75rem;">● Active</span></td>
          <td style="font-size:0.75rem; color:var(--text-muted);">${createdStr}</td>
          <td style="text-align: right;">${actionsHtml}</td>
        </tr>
      `;
    }).join("");
  }

  openEditUserModal(userId) {
    const users = this.cachedUsersList || [];
    const user = users.find(u => String(u.id) === String(userId)) || (userId === "ADMIN" ? { id: "usr_admin_master", username: "ADMIN", display_name: "Administrator", role: "admin" } : null);
    if (!user) {
      if (window.quoteApp) window.quoteApp.showToast("User record not found", "error");
      return;
    }

    const modal = document.getElementById("modal-edit-user");
    if (!modal) return;

    const set = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.value = val || "";
    };

    set("edit-user-id", user.id);
    set("edit-user-username", user.username);
    set("edit-user-fullname", user.display_name || user.username);
    set("edit-user-role", user.role || "sales");
    set("edit-user-phone", user.phone || "");
    set("edit-user-email", user.email || "");
    set("edit-user-password", "");
    set("edit-user-confirm-password", "");

    const errMsg = document.getElementById("edit-user-error");
    if (errMsg) errMsg.style.display = "none";

    const subTitle = document.getElementById("lbl-edit-user-subtitle");
    if (subTitle) subTitle.textContent = `Editing credentials for @${user.username} (${user.display_name || user.username})`;

    modal.classList.add("active");
  }

  closeEditUserModal() {
    const modal = document.getElementById("modal-edit-user");
    if (modal) modal.classList.remove("active");
  }

  async handleSaveEditUser(formEl) {
    const get = (id) => (document.getElementById(id)?.value || "").trim();
    const id = get("edit-user-id");
    const username = get("edit-user-username");
    const displayName = get("edit-user-fullname");
    const role = get("edit-user-role");
    const phone = get("edit-user-phone");
    const email = get("edit-user-email");
    const password = get("edit-user-password");
    const confirmPass = get("edit-user-confirm-password");
    const errMsg = document.getElementById("edit-user-error");
    const btn = document.getElementById("btn-save-edit-user");

    const showError = (msg) => {
      if (errMsg) {
        errMsg.textContent = msg;
        errMsg.style.display = "block";
      } else if (window.quoteApp) {
        window.quoteApp.showToast(msg, "error");
      }
    };

    if (errMsg) errMsg.style.display = "none";

    if (!username || username.length < 3) {
      showError("Username must be at least 3 characters long.");
      return;
    }
    if (!displayName) {
      showError("Display name is required.");
      return;
    }
    if (password && password.length < 4) {
      showError("New password must be at least 4 characters long.");
      return;
    }
    if (password && password !== confirmPass) {
      showError("Passwords do not match. Please re-enter.");
      return;
    }

    if (btn) {
      btn.disabled = true;
      btn.innerHTML = `<span>⏳ Saving Changes...</span>`;
    }

    try {
      const payload = {
        id,
        username,
        displayName,
        role,
        phone,
        email
      };
      if (password) payload.password = password;

      const res = await window.cloudDb.updateUser(payload, this.token);
      if (res && (res.success || !res.error)) {
        this.closeEditUserModal();
        if (window.quoteApp) {
          window.quoteApp.showToast(res.message || `Account '@${username}' updated successfully!`, "success");
        }
        await this.loadUsersTable();
        await this.fetchMasterSalesReps();

        // If the current admin user updated their own username
        if (this.username && (this.username.toUpperCase() === username.toUpperCase() || id === "usr_admin_master")) {
          this.username = username;
          this.displayName = displayName;
          sessionStorage.setItem("quotecraft_auth_user", username);
          sessionStorage.setItem("quotecraft_auth_display", displayName);
        }
      } else {
        showError(res?.error || "Failed to update user account.");
      }
    } catch (err) {
      console.error(err);
      showError("Server error while updating account.");
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = `<span>💾 Save User Changes</span>`;
      }
    }
  }

  async handleCreateUserForm(formEl) {
    const userInp = document.getElementById("new-user-username");
    const nameInp = document.getElementById("new-user-fullname");
    const passInp = document.getElementById("new-user-password");
    const phoneInp = document.getElementById("new-user-phone");
    const emailInp = document.getElementById("new-user-email");
    const btn = document.getElementById("btn-submit-create-user");

    const username = (userInp?.value || "").trim();
    const displayName = (nameInp?.value || "").trim();
    const password = (passInp?.value || "").trim();
    const phone = (phoneInp?.value || "").trim();
    const email = (emailInp?.value || "").trim();

    const roleInp = document.getElementById("new-user-role");
    const role = (roleInp?.value || "sales").trim().toLowerCase();

    if (!username || username.length < 3) {
      if (window.quoteApp) window.quoteApp.showToast("Username must be at least 3 characters long.", "error");
      return;
    }
    if (!password || password.length < 4) {
      if (window.quoteApp) window.quoteApp.showToast("Password must be at least 4 characters long.", "error");
      return;
    }

    if (btn) {
      btn.disabled = true;
      btn.innerHTML = `<span>⏳ Creating Account...</span>`;
    }

    try {
      const res = await window.cloudDb.createUser({
        username,
        displayName: displayName || username,
        password,
        phone,
        email,
        role: role || "sales"
      }, this.token);

      if (res.success) {
        if (window.quoteApp) {
          window.quoteApp.showToast(res.message || `Account '${username}' created successfully!`, "success");
        }
        if (formEl) formEl.reset();
        await this.fetchMasterSalesReps();
        await this.loadUsersTable();
      } else {
        if (window.quoteApp) {
          window.quoteApp.showToast(res.error || "Failed to create sales account.", "error");
        }
      }
    } catch (err) {
      console.error(err);
      if (window.quoteApp) window.quoteApp.showToast("Error creating sales account.", "error");
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = `<span>➕ Create Sales Account</span>`;
      }
    }
  }

  async handleDeleteUser(userId, username) {
    if (!confirm(`Are you sure you want to permanently delete sales account "${username}"? This user will no longer be able to log in.`)) {
      return;
    }

    try {
      const res = await window.cloudDb.deleteUser(userId, this.token);
      if (res.success) {
        if (window.quoteApp) window.quoteApp.showToast(`Sales account "${username}" deleted successfully.`, "info");
        await this.fetchMasterSalesReps();
        await this.loadUsersTable();
      } else {
        if (window.quoteApp) window.quoteApp.showToast(res.error || "Failed to delete user.", "error");
      }
    } catch (err) {
      console.error(err);
    }
  }

  async handleResetUserPassword(userId, username) {
    this.openEditUserModal(userId);
  }

  async loadAdminStats() {
    let stats = null;
    if (window.cloudDb) {
      const res = await window.cloudDb.fetchStats(this.token);
      if (res && res.success && res.stats) stats = res.stats;
    }

    if (!stats) {
      const localQuotes = window.cloudDb ? window.cloudDb.getLocalQuotes() : [];
      const totalCost = localQuotes.reduce((acc, q) => acc + Number(q.total_cost || 0), 0);
      const totalNet = localQuotes.reduce((acc, q) => acc + Number(q.net_cost || q.total_cost || 0), 0);
      const totalKw = localQuotes.reduce((acc, q) => acc + Number(q.kw_capacity || 0), 0);
      stats = {
        totalQuotes: localQuotes.length,
        totalKw: Math.round(totalKw * 10) / 10,
        totalRevenue: totalCost,
        totalNetRevenue: totalNet,
        salesReps: [],
        brands: [],
        dailyStats: []
      };
    }

    const setVal = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = val;
    };

    // 1. KPI Cards (Supports both ID formats)
    const formattedRev = "₹" + Math.round(Number(stats.totalRevenue || 0)).toLocaleString("en-IN");
    const formattedNet = "₹" + Math.round(Number(stats.totalNetRevenue || stats.totalRevenue || 0)).toLocaleString("en-IN");
    const formattedKw = (stats.totalKw || 0) + " kW";

    setVal("adm-stat-total-quotes", stats.totalQuotes || 0);
    setVal("stat-total-quotes", stats.totalQuotes || 0);

    setVal("adm-stat-total-kw", formattedKw);
    setVal("stat-total-kw", formattedKw);

    setVal("adm-stat-total-rev", formattedRev);
    setVal("stat-total-revenue", formattedRev);

    setVal("adm-stat-net-rev", formattedNet);

    // 2. Sales Team Performance Leaderboard
    const repsList = document.getElementById("stat-sales-reps-list");
    if (repsList) {
      if (!stats.salesReps || stats.salesReps.length === 0) {
        repsList.innerHTML = `<div style="font-size:0.75rem; color:var(--text-muted); padding: 8px 0;">No sales rep data recorded yet.</div>`;
      } else {
        repsList.innerHTML = stats.salesReps.map((r, idx) => `
          <div style="display:flex; justify-content:space-between; align-items:center; padding: 7px 10px; background: rgba(0,0,0,0.18); border-radius: 6px; font-size: 0.8rem;">
            <div style="display: flex; align-items: center; gap: 8px;">
              <span style="font-weight: 800; font-size: 0.75rem; color: #10b981;">#${idx + 1}</span>
              <span style="font-weight: 600; color: var(--text-main);">👤 ${this.escape(r.sales_rep || "Direct")}</span>
            </div>
            <div style="display: flex; gap: 10px; align-items: center;">
              <span style="font-size: 0.72rem; color: #38bdf8; font-weight: 700;">${r.total_kw} kW</span>
              <span style="color: #10b981; font-weight: 700; font-size: 0.75rem;">${r.quote_count} quotes</span>
            </div>
          </div>
        `).join("");
      }
    }

    // 3. Solar Brands Market Share
    const brandsList = document.getElementById("stat-brands-list");
    if (brandsList) {
      if (!stats.brands || stats.brands.length === 0) {
        brandsList.innerHTML = `<div style="font-size:0.75rem; color:var(--text-muted); padding: 8px 0;">No brand distribution recorded yet.</div>`;
      } else {
        brandsList.innerHTML = stats.brands.map(b => `
          <div style="display:flex; justify-content:space-between; align-items:center; padding: 7px 10px; background: rgba(0,0,0,0.18); border-radius: 6px; font-size: 0.8rem;">
            <span style="font-weight: 700; color: #38bdf8; text-transform: uppercase; font-size: 0.78rem;">☀️ ${this.escape(b.partner_brand || "Solar")}</span>
            <div style="display: flex; gap: 10px; align-items: center;">
              <span style="font-size: 0.72rem; color: var(--text-secondary);">${b.kw || 0} kW</span>
              <span class="badge" style="background: rgba(16, 185, 129, 0.15); color: #10b981; font-weight: 700; font-size: 0.72rem;">${b.cnt} proposals</span>
            </div>
          </div>
        `).join("");
      }
    }

    // 4. Day-Wise Quotation History Breakdown
    const dailyList = document.getElementById("stat-daily-breakdown-list");
    if (dailyList) {
      if (!stats.dailyStats || stats.dailyStats.length === 0) {
        dailyList.innerHTML = `<div style="font-size:0.75rem; color:var(--text-muted); padding: 8px 0;">No daily activity recorded yet.</div>`;
      } else {
        dailyList.innerHTML = stats.dailyStats.map(d => `
          <div style="display:flex; justify-content:space-between; align-items:center; padding: 8px 12px; background: rgba(0,0,0,0.18); border-radius: 6px; font-size: 0.8rem; border-left: 3px solid #10b981;">
            <div style="font-weight: 700; color: var(--text-main);">📅 ${this.formatDateDisplay(d.quote_date)}</div>
            <div style="display: flex; gap: 12px; align-items: center;">
              <span style="color: #38bdf8; font-weight: 700; font-size: 0.75rem;">${d.total_kw} kW</span>
              <span style="color: #10b981; font-weight: 700; font-size: 0.75rem;">${d.count} quotes</span>
              <span style="color: var(--text-main); font-weight: 800; font-size: 0.75rem;">₹${Math.round(Number(d.total_revenue || 0)).toLocaleString("en-IN")}</span>
            </div>
          </div>
        `).join("");
      }
    }
  }

  async loadQuoteIntoWorkspace(id) {
    if (window.cloudDb) {
      const quotesRes = await window.cloudDb.fetchQuotes("", this.token);
      const found = (quotesRes.quotes || []).find(q => q.id === id);
      if (!found) return;

      try {
        const parsed = (typeof found.quote_json === "string") ? JSON.parse(found.quote_json) : found.quote_json;
        state.currentQuote = parsed;
        state.notify();
        if (window.quoteApp) {
          window.quoteApp.renderFormFromState();
          window.quoteApp.showToast(`Loaded Quote ${found.quote_number}`, "success");
        }
        this.closeAdminDashboard();
      } catch (e) {
        console.error(e);
      }
    }
  }

  async deleteQuote(id) {
    if (!this.isAdmin) {
      if (window.quoteApp) window.quoteApp.showToast("⛔ Only Administrators have permission to delete quotations.", "error");
      else alert("Only Administrators have permission to delete quotations.");
      return;
    }

    if (!confirm("⚠️ Are you sure you want to permanently delete this quotation? This action cannot be undone.")) return;

    if (window.cloudDb) {
      const res = await window.cloudDb.deleteQuote(id, this.token);
      if (res && res.error) {
        if (window.quoteApp) window.quoteApp.showToast(`❌ ${res.error}`, "error");
        return;
      }
      if (window.quoteApp) window.quoteApp.showToast("🗑️ Quotation permanently deleted.", "info");
      await this.loadAdminQuotesTable();
      await this.loadAdminStats();
    }
  }

  async syncQuoteToBackend(quote) {
    if (!quote) return;
    try {
      const headers = { "Content-Type": "application/json" };
      if (this.token) {
        headers["Authorization"] = `Bearer ${this.token}`;
      }
      const resp = await fetch("/api/quotes", {
        method: "POST",
        headers,
        body: JSON.stringify({ quote })
      });
      if (resp.ok) {
        const data = await resp.json();
        if (this.isLoggedIn()) {
          this.loadAdminQuotesTable();
          this.loadAdminStats();
        }
        return data;
      }
    } catch (e) {
      console.warn("syncQuoteToBackend error:", e);
    }
  }

  switchToTab(tabId) {
    const targetId = tabId.startsWith("admin-tab-") ? tabId : `admin-tab-${tabId}`;
    const btn = document.querySelector(`.admin-tab-btn[data-target="${targetId}"]`);
    if (btn) btn.click();
  }

  // =========================================================================
  // UNIFIED EXECUTIVE HUB (B2C & B2B AT ONE PLACE)
  // =========================================================================

  isLocalServerHost() {
    const h = window.location.hostname;
    return h === "localhost" || h === "127.0.0.1";
  }

  async fetchB2BCollectionsFromSupabase() {
    if (!window.cloudDb || !window.cloudDb.isCloudConfigured()) return null;
    const baseUrl = window.cloudDb.cloudUrl;
    const headers = window.cloudDb.getSupabaseHeaders();

    const safeGet = async (query) => {
      try {
        const resp = await fetch(`${baseUrl}/rest/v1/${query}`, { headers });
        if (!resp.ok) return [];
        const data = await resp.json();
        return Array.isArray(data) ? data : [];
      } catch (_) {
        return [];
      }
    };

    const [quotesRaw, pisRaw, dealersRaw] = await Promise.all([
      safeGet("b2b_quotations?select=*&order=created_at.desc&limit=500"),
      safeGet("b2b_proforma_invoices?select=*&order=created_at.desc&limit=500"),
      safeGet("b2b_dealers?is_active=eq.1&order=company_name.asc")
    ]);

    const quotes = quotesRaw.filter(r => !r.is_deleted);
    const pis = pisRaw.filter(r => !r.is_deleted);
    const dealers = dealersRaw;

    const totalPipelineValue = quotes.reduce((s, q) => s + Number(q.total_amount || 0), 0);
    const totalPIValue = pis.reduce((s, p) => s + Number(p.total_amount || 0), 0);

    return {
      quotes,
      pis,
      dealers,
      stats: {
        totalQuotes: quotes.length,
        totalPipelineValue: Math.round(totalPipelineValue * 100) / 100,
        totalPIs: pis.length,
        totalPIValue: Math.round(totalPIValue * 100) / 100,
        activeDealers: dealers.length
      }
    };
  }

  async loadUnifiedExecutiveDashboard() {
    let data = null;
    if (this.isLocalServerHost()) {
      try {
        const resp = await fetch(this.getApiBase() + "/api/admin/unified-stats", {
          headers: this.token ? { "Authorization": `Bearer ${this.token}` } : {}
        });
        if (resp.ok) {
          const json = await resp.json();
          if (json.success) data = json;
        }
      } catch (e) {
        console.warn("Unified stats fetch error:", e);
      }
    }

    if (!data) {
      // Cloud Supabase Unified Stats (Vercel / Netlify / GitHub Pages)
      let b2cQuotes = [];
      if (window.cloudDb) {
        try {
          const b2cRes = await window.cloudDb.fetchAllQuotes("", this.token);
          b2cQuotes = (b2cRes && b2cRes.quotes) || window.cloudDb.getLocalQuotes() || [];
        } catch (_) {
          b2cQuotes = window.cloudDb.getLocalQuotes() || [];
        }
      }

      const b2bData = await this.fetchB2BCollectionsFromSupabase();
      const b2bQuotes = (b2bData && b2bData.quotes) || [];
      const b2bPIs = (b2bData && b2bData.pis) || [];
      const b2bStats = (b2bData && b2bData.stats) || {
        totalQuotes: 0,
        totalPipelineValue: 0,
        totalPIs: 0,
        totalPIValue: 0,
        activeDealers: 0
      };

      const b2cRev = b2cQuotes.reduce((a, q) => a + Number(q.total_cost || 0), 0);
      const b2cNet = b2cQuotes.reduce((a, q) => a + Number(q.net_cost || q.total_cost || 0), 0);
      const b2cKw = b2cQuotes.reduce((a, q) => a + Number(q.kw_capacity || 0), 0);
      const b2bRev = Number(b2bStats.totalPipelineValue || 0);
      const totalRev = b2cRev + b2bRev;

      const timeline = [
        ...b2cQuotes.slice(0, 10).map(q => ({
          id: q.id,
          number: q.quote_number,
          title: q.client_name,
          subtitle: `${q.kw_capacity || 0} kW Solar — ${q.client_address || 'Residential'}`,
          amount: Number(q.total_cost || 0),
          type: "b2c",
          badge: "☀️ B2C Residential",
          creator: q.sales_rep || "Direct",
          date: q.created_at,
          status: "Generated"
        })),
        ...b2bQuotes.slice(0, 10).map(q => ({
          id: q.id,
          number: q.quote_number,
          title: q.dealer_name,
          subtitle: `Commercial Quote (${q.state || 'Telangana'})`,
          amount: Number(q.total_amount || 0),
          type: "b2b_quote",
          badge: "🏢 B2B Commercial",
          creator: q.created_by || "B2B Team",
          date: q.created_at,
          status: q.status || "Draft"
        })),
        ...b2bPIs.slice(0, 10).map(p => ({
          id: p.id,
          number: p.pi_number,
          title: p.dealer_name,
          subtitle: `Proforma Invoice — ${p.bank_name || 'Bank'}`,
          amount: Number(p.total_amount || 0),
          type: "b2b_pi",
          badge: "📑 Proforma Invoice",
          creator: p.created_by || "B2B Team",
          date: p.created_at,
          status: p.status || "Issued"
        }))
      ].sort((a, b) => String(b.date || "").localeCompare(String(a.date || ""))).slice(0, 20);

      data = {
        unified: {
          totalRevenue: Math.round(totalRev * 100) / 100,
          totalQuotes: b2cQuotes.length + b2bQuotes.length,
          b2cRevenue: Math.round(b2cRev * 100) / 100,
          b2bRevenue: Math.round(b2bRev * 100) / 100,
          b2cShare: totalRev > 0 ? Math.round((b2cRev / totalRev) * 1000) / 10 : (b2cQuotes.length ? 100 : 0),
          b2bShare: totalRev > 0 ? Math.round((b2bRev / totalRev) * 1000) / 10 : 0,
          b2bPiValue: b2bStats.totalPIValue || 0,
          totalDealers: b2bStats.activeDealers || 0
        },
        b2c: {
          totalQuotes: b2cQuotes.length,
          totalKw: Math.round(b2cKw * 10) / 10,
          totalRevenue: Math.round(b2cRev * 100) / 100,
          totalNetRevenue: Math.round(b2cNet * 100) / 100,
          totalSubsidy: Math.round(Math.max(0, b2cRev - b2cNet) * 100) / 100,
          avgKw: b2cQuotes.length ? (b2cKw / b2cQuotes.length).toFixed(1) : 0,
          salesReps: []
        },
        b2b: b2bStats,
        timeline
      };
    }

    this.cachedUnifiedData = data;
    this.cachedUnifiedTimeline = data.timeline || [];

    // 1. Fill Executive KPI Cards
    const u = data.unified || {};
    const b2c = data.b2c || {};
    const b2b = data.b2b || {};

    const formatInr = (n) => "₹" + Math.round(Number(n || 0)).toLocaleString("en-IN");

    const setEl = (id, text) => {
      const el = document.getElementById(id);
      if (el) el.textContent = text;
    };

    setEl("unified-stat-total-rev", formatInr(u.totalRevenue));
    setEl("unified-stat-b2c-split", `☀️ B2C: ${formatInr(u.b2cRevenue)} (${u.b2cShare || 0}%)`);
    setEl("unified-stat-b2b-split", `🏢 B2B: ${formatInr(u.b2bRevenue)} (${u.b2bShare || 0}%)`);

    setEl("unified-stat-total-quotes", `${u.totalQuotes || 0} Quotes`);
    setEl("unified-stat-b2c-count", `☀️ ${b2c.totalQuotes || 0} Residential`);
    setEl("unified-stat-b2b-count", `🏢 ${b2b.totalQuotes || 0} Commercial`);

    setEl("unified-stat-b2c-kw", `${b2c.totalKw || 0} kW`);
    setEl("unified-stat-b2c-subsidy", `${formatInr(b2c.totalSubsidy)} Subsidies`);
    setEl("unified-stat-b2c-avg", `Avg ${b2c.avgKw || 0} kW/site`);

    setEl("unified-stat-b2b-pi-val", formatInr(u.b2bPiValue || b2b.totalPIValue));
    setEl("unified-stat-b2b-pis", `${b2b.totalPIs || 0} Proforma Invoices`);
    setEl("unified-stat-b2b-dealers", `${b2b.activeDealers || 0} Dealers`);

    // 2. Proportional Bar
    const meterB2c = document.getElementById("unified-meter-b2c");
    const meterB2b = document.getElementById("unified-meter-b2b");
    const labelB2c = document.getElementById("unified-meter-label-b2c");
    const labelB2b = document.getElementById("unified-meter-label-b2b");

    const b2cShare = u.b2cShare !== undefined ? u.b2cShare : 50;
    const b2bShare = u.b2bShare !== undefined ? u.b2bShare : 50;

    if (meterB2c) meterB2c.style.width = `${Math.max(5, Math.min(95, b2cShare))}%`;
    if (meterB2b) meterB2b.style.width = `${Math.max(5, Math.min(95, b2bShare))}%`;

    if (labelB2c) labelB2c.textContent = `${formatInr(u.b2cRevenue)} (${b2cShare}%) • ${b2c.totalQuotes || 0} Proposals • ${b2c.totalKw || 0} kW`;
    if (labelB2b) labelB2b.textContent = `${formatInr(u.b2bRevenue)} (${b2bShare}%) • ${b2b.totalPIs || 0} PIs Issued • ${b2b.activeDealers || 0} Dealers`;

    // 3. Render Timeline Table
    this.renderUnifiedTimeline(this.cachedUnifiedTimeline);
  }

  filterUnifiedTimeline(filterType) {
    document.querySelectorAll("#unified-filter-pills .btn-preset").forEach(btn => {
      if (btn.dataset.unifiedFilter === filterType) btn.classList.add("active");
      else btn.classList.remove("active");
    });

    const all = this.cachedUnifiedTimeline || [];
    if (filterType === "all") {
      this.renderUnifiedTimeline(all);
    } else {
      const filtered = all.filter(item => {
        if (filterType === "b2c") return item.type === "b2c";
        if (filterType === "b2b_quote") return item.type === "b2b_quote";
        if (filterType === "b2b_pi") return item.type === "b2b_pi";
        return true;
      });
      this.renderUnifiedTimeline(filtered);
    }
  }

  renderUnifiedTimeline(items) {
    const tbody = document.getElementById("unified-timeline-table-body");
    if (!tbody) return;

    if (!items || items.length === 0) {
      tbody.innerHTML = `<tr><td colspan="9" style="text-align:center; padding: 25px; color: var(--text-muted);">No activity records found matching this filter.</td></tr>`;
      return;
    }

    tbody.innerHTML = items.map(item => {
      let badgeClass = "badge-b2c";
      let icon = "☀️";
      let badgeLabel = "B2C Residential";
      let actionBtn = "";

      if (item.type === "b2b_pi") {
        badgeClass = "badge-pi";
        icon = "📑";
        badgeLabel = "Proforma Invoice";
        actionBtn = `
          <a href="b2b/#pi-list" target="_blank" class="btn btn-secondary btn-sm" style="font-size:0.75rem; padding: 3px 8px; color: #c084fc; border-color: rgba(168,85,247,0.4);" title="View PI in B2B CRM">
            👁️ Open PI
          </a>
        `;
      } else if (item.type === "b2b_quote") {
        badgeClass = "badge-b2b";
        icon = "🏢";
        badgeLabel = "B2B Commercial";
        actionBtn = `
          <a href="b2b/#quotes-list" target="_blank" class="btn btn-secondary btn-sm" style="font-size:0.75rem; padding: 3px 8px; color: #60a5fa; border-color: rgba(59,130,246,0.4);" title="View in B2B CRM">
            👁️ Open Quote
          </a>
        `;
      } else {
        actionBtn = `
          <button type="button" class="btn btn-secondary btn-sm" style="font-size:0.75rem; padding: 3px 8px; color: #10b981; border-color: rgba(16,185,129,0.4);" onclick="window.adminAuth.loadQuoteIntoWorkspace('${item.id}')" title="Load into Proposal Workspace">
            ✏️ Load Quote
          </button>
        `;
      }

      const formattedAmt = "₹" + Math.round(Number(item.amount || 0)).toLocaleString("en-IN");
      const dateStr = item.date ? this.formatDateDisplay(item.date) : "—";

      return `
        <tr>
          <td><span class="${badgeClass}">${icon} ${badgeLabel}</span></td>
          <td><strong style="font-family: monospace; color: var(--text-main); font-size: 0.8rem;">${this.escape(item.number || item.id)}</strong></td>
          <td><div style="font-weight: 700; color: var(--text-primary);">${this.escape(item.title || "Direct Customer")}</div></td>
          <td><div style="font-size: 0.74rem; color: var(--text-secondary); max-width: 280px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${this.escape(item.subtitle || "—")}</div></td>
          <td><span style="font-weight: 800; color: #10b981; font-size: 0.85rem;">${formattedAmt}</span></td>
          <td><span style="font-size: 0.75rem; color: var(--text-main); font-weight: 600;">${this.escape(item.creator || "Direct")}</span></td>
          <td style="font-size: 0.75rem; color: var(--text-muted);">${dateStr}</td>
          <td><span class="badge" style="background: rgba(255,255,255,0.06); color: var(--text-main); font-size: 0.72rem; font-weight: 700;">${this.escape(item.status || "Active")}</span></td>
          <td style="text-align: right;">${actionBtn}</td>
        </tr>
      `;
    }).join("");
  }

  // =========================================================================
  // B2B COMMERCIAL DASHBOARD MODULE
  // =========================================================================

  async loadB2BData() {
    this.b2bSubView = this.b2bSubView || "quotes";
    this.cachedB2BQuotes = [];
    this.cachedB2BPIs = [];
    this.cachedB2BDealers = [];

    const formatInr = (n) => "₹" + Math.round(Number(n || 0)).toLocaleString("en-IN");
    const setEl = (id, text) => {
      const el = document.getElementById(id);
      if (el) el.textContent = text;
    };

    const token = this.token;
    const headers = token ? { "Authorization": `Bearer ${token}` } : {};
    let loadedFromServer = false;

    if (this.isLocalServerHost()) {
      try {
        const statResp = await fetch(this.getApiBase() + "/api/b2b/stats", { headers });
        if (statResp.ok) {
          const json = await statResp.json();
          if (json.success && json.stats) {
            const s = json.stats;
            setEl("b2b-admin-stat-pipeline", formatInr(s.totalPipelineValue));
            setEl("b2b-admin-stat-quotes-cnt", `${s.totalQuotes || 0} Quotes Active`);
            setEl("b2b-admin-stat-pi-val", formatInr(s.totalPIValue));
            setEl("b2b-admin-stat-pi-cnt", `${s.totalPIs || 0} PIs Generated`);
            setEl("b2b-admin-stat-dealers", `${s.activeDealers || 0} Dealers`);
            loadedFromServer = true;
          }
        }
      } catch (e) {
        console.warn("B2B stats fetch error:", e);
      }

      if (loadedFromServer) {
        try {
          const qResp = await fetch(this.getApiBase() + "/api/b2b/quotes", { headers });
          if (qResp.ok) {
            const json = await qResp.json();
            if (json.success && json.quotes) this.cachedB2BQuotes = json.quotes;
          }
        } catch (e) {
          console.warn("B2B quotes fetch error:", e);
        }

        try {
          const piResp = await fetch(this.getApiBase() + "/api/b2b/proforma", { headers });
          if (piResp.ok) {
            const json = await piResp.json();
            if (json.success && json.invoices) this.cachedB2BPIs = json.invoices;
          }
        } catch (e) {
          console.warn("B2B proforma fetch error:", e);
        }

        try {
          const dlrResp = await fetch(this.getApiBase() + "/api/b2b/dealers", { headers });
          if (dlrResp.ok) {
            const json = await dlrResp.json();
            if (json.success && json.dealers) this.cachedB2BDealers = json.dealers;
          }
        } catch (e) {
          console.warn("B2B dealers fetch error:", e);
        }
      }
    }

    if (!loadedFromServer) {
      const sbData = await this.fetchB2BCollectionsFromSupabase();
      if (sbData) {
        this.cachedB2BQuotes = sbData.quotes;
        this.cachedB2BPIs = sbData.pis;
        this.cachedB2BDealers = sbData.dealers;
        const s = sbData.stats;
        setEl("b2b-admin-stat-pipeline", formatInr(s.totalPipelineValue));
        setEl("b2b-admin-stat-quotes-cnt", `${s.totalQuotes || 0} Quotes Active`);
        setEl("b2b-admin-stat-pi-val", formatInr(s.totalPIValue));
        setEl("b2b-admin-stat-pi-cnt", `${s.totalPIs || 0} PIs Generated`);
        setEl("b2b-admin-stat-dealers", `${s.activeDealers || 0} Dealers`);
      }
    }

    this.renderB2BTable();
  }

  setB2BSubView(view) {
    this.b2bSubView = view;
    document.querySelectorAll("#b2b-admin-subtab-group .btn-preset").forEach(btn => {
      if (btn.dataset.b2bView === view) btn.classList.add("active");
      else btn.classList.remove("active");
    });
    this.renderB2BTable();
  }

  setB2BDatePreset(preset) {
    this.b2bFilters.preset = preset;
    document.querySelectorAll("#b2b-date-preset-buttons .btn-preset").forEach(btn => {
      btn.classList.toggle("active", btn.dataset.preset === preset);
    });

    const now = new Date();
    const toYmd = (d) => {
      const year = d.getFullYear();
      const month = String(d.getMonth() + 1).padStart(2, "0");
      const day = String(d.getDate()).padStart(2, "0");
      return `${year}-${month}-${day}`;
    };

    const fromInput = document.getElementById("inp-b2b-filter-date-from");
    const toInput = document.getElementById("inp-b2b-filter-date-to");

    if (preset === "all") {
      this.b2bFilters.startDate = "";
      this.b2bFilters.endDate = "";
      if (fromInput) fromInput.value = "";
      if (toInput) toInput.value = "";
    } else if (preset === "today") {
      const todayStr = toYmd(now);
      this.b2bFilters.startDate = todayStr;
      this.b2bFilters.endDate = todayStr;
      if (fromInput) fromInput.value = todayStr;
      if (toInput) toInput.value = todayStr;
    } else if (preset === "yesterday") {
      const yest = new Date(now);
      yest.setDate(yest.getDate() - 1);
      const yestStr = toYmd(yest);
      this.b2bFilters.startDate = yestStr;
      this.b2bFilters.endDate = yestStr;
      if (fromInput) fromInput.value = yestStr;
      if (toInput) toInput.value = yestStr;
    } else if (preset === "last7") {
      const past7 = new Date(now);
      past7.setDate(past7.getDate() - 6);
      this.b2bFilters.startDate = toYmd(past7);
      this.b2bFilters.endDate = toYmd(now);
      if (fromInput) fromInput.value = this.b2bFilters.startDate;
      if (toInput) toInput.value = this.b2bFilters.endDate;
    } else if (preset === "thisMonth") {
      const firstOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
      this.b2bFilters.startDate = toYmd(firstOfMonth);
      this.b2bFilters.endDate = toYmd(now);
      if (fromInput) fromInput.value = this.b2bFilters.startDate;
      if (toInput) toInput.value = this.b2bFilters.endDate;
    } else if (preset === "custom") {
      if (fromInput) this.b2bFilters.startDate = fromInput.value || "";
      if (toInput) this.b2bFilters.endDate = toInput.value || "";
    }

    this.renderB2BTable();
  }

  handleB2BCustomDateChange() {
    const fromInput = document.getElementById("inp-b2b-filter-date-from");
    const toInput = document.getElementById("inp-b2b-filter-date-to");

    this.b2bFilters.startDate = fromInput ? fromInput.value : "";
    this.b2bFilters.endDate = toInput ? toInput.value : "";
    this.b2bFilters.preset = "custom";

    document.querySelectorAll("#b2b-date-preset-buttons .btn-preset").forEach(btn => {
      btn.classList.toggle("active", btn.dataset.preset === "custom");
    });

    this.renderB2BTable();
  }

  handleB2BCreatorFilter(creator) {
    this.b2bFilters.creator = creator || "all";
    this.renderB2BTable();
  }

  handleB2BSearch(query) {
    this.b2bFilters.search = (query || "").toLowerCase();
    this.renderB2BTable();
  }

  handleB2BStatusFilter(status) {
    this.b2bFilters.status = status || "all";
    this.renderB2BTable();
  }

  resetB2BFilters() {
    this.b2bFilters = {
      preset: "all",
      startDate: "",
      endDate: "",
      creator: "all",
      status: "all",
      search: ""
    };
    const sInput = document.getElementById("inp-search-b2b");
    const fInput = document.getElementById("inp-b2b-filter-date-from");
    const tInput = document.getElementById("inp-b2b-filter-date-to");
    const stSelect = document.getElementById("sel-filter-b2b-status");
    const crSelect = document.getElementById("sel-filter-b2b-creator");

    if (sInput) sInput.value = "";
    if (fInput) fInput.value = "";
    if (tInput) tInput.value = "";
    if (stSelect) stSelect.value = "all";
    if (crSelect) crSelect.value = "all";

    document.querySelectorAll("#b2b-date-preset-buttons .btn-preset").forEach(btn => {
      btn.classList.toggle("active", btn.dataset.preset === "all");
    });

    this.renderB2BTable();
    if (window.quoteApp) window.quoteApp.showToast("B2B filters reset to default.", "info");
  }

  renderB2BTable() {
    const thead = document.getElementById("b2b-admin-table-head");
    const tbody = document.getElementById("b2b-admin-table-body");
    if (!tbody || !thead) return;

    const subview = this.b2bSubView || "quotes";
    const search = this.b2bFilters.search || "";
    const statusFilter = this.b2bFilters.status || "all";
    const creatorFilter = this.b2bFilters.creator || "all";
    const startDate = this.b2bFilters.startDate || "";
    const endDate = this.b2bFilters.endDate || "";

    // Populate Creator / Sales Rep Select with unique active creators
    const creatorSelect = document.getElementById("sel-filter-b2b-creator");
    if (creatorSelect) {
      const allCreators = new Set();
      (this.cachedB2BQuotes || []).forEach(q => { if (q.created_by) allCreators.add(q.created_by); });
      (this.cachedB2BPIs || []).forEach(pi => { if (pi.created_by) allCreators.add(pi.created_by); });
      const currentSelected = creatorSelect.value || "all";
      let opts = '<option value="all">👥 All Team Members</option>';
      Array.from(allCreators).sort().forEach(c => {
        opts += `<option value="${this.escape(c)}" ${c === currentSelected ? 'selected' : ''}>👤 ${this.escape(c)}</option>`;
      });
      creatorSelect.innerHTML = opts;
    }

    if (subview === "quotes") {
      thead.innerHTML = `
        <tr>
          <th>Quote #</th>
          <th>Dealer / Partner</th>
          <th>Contact &amp; Location</th>
          <th>GSTIN</th>
          <th>Subtotal</th>
          <th>Total (Incl. Tax)</th>
          <th>Status</th>
          <th>Date</th>
          <th style="text-align: right;">Actions</th>
        </tr>
      `;

      let list = this.cachedB2BQuotes || [];

      // Filter by Search
      if (search) {
        list = list.filter(q =>
          (q.quote_number && q.quote_number.toLowerCase().includes(search)) ||
          (q.dealer_name && q.dealer_name.toLowerCase().includes(search)) ||
          (q.gstin && q.gstin.toLowerCase().includes(search)) ||
          (q.contact_person && q.contact_person.toLowerCase().includes(search))
        );
      }

      // Filter by Status
      if (statusFilter && statusFilter !== "all") {
        list = list.filter(q => q.status === statusFilter);
      }

      // Filter by Creator
      if (creatorFilter && creatorFilter !== "all") {
        list = list.filter(q => (q.created_by || "").toLowerCase() === creatorFilter.toLowerCase());
      }

      // Filter by Date Range
      if (startDate) {
        list = list.filter(q => {
          const d = (q.created_at || "").slice(0, 10);
          return d ? d >= startDate : true;
        });
      }
      if (endDate) {
        list = list.filter(q => {
          const d = (q.created_at || "").slice(0, 10);
          return d ? d <= endDate : true;
        });
      }

      this.filteredB2BList = list;

      // Update Mini Metrics Bar
      const countEl = document.getElementById("b2b-stat-filtered-quotes");
      const taxableEl = document.getElementById("b2b-stat-filtered-taxable");
      const totalEl = document.getElementById("b2b-stat-filtered-revenue");
      const sumTaxable = list.reduce((acc, q) => acc + Number(q.taxable_amount || q.subtotal || 0), 0);
      const sumTotal = list.reduce((acc, q) => acc + Number(q.total_amount || 0), 0);
      if (countEl) countEl.textContent = `${list.length} Quotes`;
      if (taxableEl) taxableEl.textContent = "₹" + Math.round(sumTaxable).toLocaleString("en-IN");
      if (totalEl) totalEl.textContent = "₹" + Math.round(sumTotal).toLocaleString("en-IN");

      if (list.length === 0) {
        tbody.innerHTML = `<tr><td colspan="9" style="text-align:center; padding: 25px; color: var(--text-muted);">No B2B commercial quotations match the criteria.</td></tr>`;
        return;
      }

      tbody.innerHTML = list.map(q => {
        const subtotalStr = "₹" + Math.round(Number(q.subtotal || 0)).toLocaleString("en-IN");
        const totalStr = "₹" + Math.round(Number(q.total_amount || 0)).toLocaleString("en-IN");
        const dateStr = q.created_at ? this.formatDateDisplay(q.created_at) : "—";
        let statusBadge = `<span class="badge" style="background: rgba(59,130,246,0.15); color: #60a5fa; font-weight:700;">${this.escape(q.status || "Draft")}</span>`;
        if (q.status === "Approved" || q.status === "PI Generated") {
          statusBadge = `<span class="badge" style="background: rgba(16,185,129,0.15); color: #10b981; font-weight:700;">● ${this.escape(q.status)}</span>`;
        }

        return `
          <tr>
            <td><strong style="color: #60a5fa; font-family: monospace; font-size: 0.8rem;">${this.escape(q.quote_number)}</strong></td>
            <td><div style="font-weight: 700; color: var(--text-main);">${this.escape(q.dealer_name)}</div></td>
            <td>
              <div style="font-size: 0.74rem; color: var(--text-secondary);">${this.escape(q.contact_person || "—")}</div>
              <div style="font-size: 0.72rem; color: var(--text-muted);">${this.escape(q.state || "Telangana")}</div>
            </td>
            <td><span style="font-family: monospace; font-size: 0.72rem; color: #a78bfa;">${this.escape(q.gstin || "N/A")}</span></td>
            <td style="font-size: 0.78rem; color: var(--text-secondary);">${subtotalStr}</td>
            <td><strong style="color: #10b981; font-size: 0.82rem;">${totalStr}</strong></td>
            <td>${statusBadge}</td>
            <td style="font-size: 0.74rem; color: var(--text-muted);">${dateStr}</td>
            <td style="text-align: right;">
              <div style="display:flex; gap:6px; justify-content:flex-end;">
                <a href="b2b/#quotes-list" target="_blank" class="btn btn-secondary btn-sm" style="font-size:0.75rem; padding: 3px 8px; color: #60a5fa; border-color: rgba(59,130,246,0.4);" title="Open in B2B CRM">
                  👁️ Open
                </a>
                <button type="button" class="btn btn-secondary btn-sm" style="font-size:0.75rem; padding: 3px 8px; color: #ef4444; border-color: rgba(239,68,68,0.3);" onclick="window.adminAuth.deleteB2BQuote('${q.id}', '${this.escape(q.quote_number)}')">
                  🗑️
                </button>
              </div>
            </td>
          </tr>
        `;
      }).join("");

    } else if (subview === "pi") {
      thead.innerHTML = `
        <tr>
          <th>PI #</th>
          <th>Quote Ref</th>
          <th>Dealer / Beneficiary</th>
          <th>GSTIN</th>
          <th>Designated Bank</th>
          <th>Total Value</th>
          <th>Status</th>
          <th>Issued Date</th>
          <th style="text-align: right;">Actions</th>
        </tr>
      `;

      let list = this.cachedB2BPIs || [];

      // Filter by Search
      if (search) {
        list = list.filter(pi =>
          (pi.pi_number && pi.pi_number.toLowerCase().includes(search)) ||
          (pi.dealer_name && pi.dealer_name.toLowerCase().includes(search)) ||
          (pi.quote_number && pi.quote_number.toLowerCase().includes(search)) ||
          (pi.gstin && pi.gstin.toLowerCase().includes(search))
        );
      }

      // Filter by Status
      if (statusFilter && statusFilter !== "all") {
        list = list.filter(pi => pi.status === statusFilter);
      }

      // Filter by Creator
      if (creatorFilter && creatorFilter !== "all") {
        list = list.filter(pi => (pi.created_by || "").toLowerCase() === creatorFilter.toLowerCase());
      }

      // Filter by Date Range
      if (startDate) {
        list = list.filter(pi => {
          const d = (pi.created_at || "").slice(0, 10);
          return d ? d >= startDate : true;
        });
      }
      if (endDate) {
        list = list.filter(pi => {
          const d = (pi.created_at || "").slice(0, 10);
          return d ? d <= endDate : true;
        });
      }

      this.filteredB2BList = list;

      // Update Mini Metrics Bar
      const countEl = document.getElementById("b2b-stat-filtered-quotes");
      const taxableEl = document.getElementById("b2b-stat-filtered-taxable");
      const totalEl = document.getElementById("b2b-stat-filtered-revenue");
      const sumTaxable = list.reduce((acc, pi) => acc + Number(pi.taxable_amount || 0), 0);
      const sumTotal = list.reduce((acc, pi) => acc + Number(pi.total_amount || 0), 0);
      if (countEl) countEl.textContent = `${list.length} PIs`;
      if (taxableEl) taxableEl.textContent = "₹" + Math.round(sumTaxable).toLocaleString("en-IN");
      if (totalEl) totalEl.textContent = "₹" + Math.round(sumTotal).toLocaleString("en-IN");

      if (list.length === 0) {
        tbody.innerHTML = `<tr><td colspan="9" style="text-align:center; padding: 25px; color: var(--text-muted);">No Proforma Invoices (PI) match the criteria.</td></tr>`;
        return;
      }

      tbody.innerHTML = list.map(pi => {
        const totalStr = "₹" + Math.round(Number(pi.total_amount || 0)).toLocaleString("en-IN");
        const dateStr = pi.created_at ? this.formatDateDisplay(pi.created_at) : "—";
        const bankName = pi.bank_name || "ICICI Bank";

        return `
          <tr>
            <td><strong style="color: #c084fc; font-family: monospace; font-size: 0.8rem;">${this.escape(pi.pi_number)}</strong></td>
            <td><span style="font-family: monospace; font-size: 0.72rem; color: var(--text-secondary);">${this.escape(pi.quote_number || "Direct PI")}</span></td>
            <td><div style="font-weight: 700; color: var(--text-main);">${this.escape(pi.dealer_name)}</div></td>
            <td><span style="font-family: monospace; font-size: 0.72rem; color: #a78bfa;">${this.escape(pi.gstin || "N/A")}</span></td>
            <td><div style="font-size: 0.74rem; color: var(--text-secondary); max-width: 140px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">🏦 ${this.escape(bankName)}</div></td>
            <td><strong style="color: #10b981; font-size: 0.85rem;">${totalStr}</strong></td>
            <td><span class="badge" style="background: rgba(16,185,129,0.15); color: #10b981; font-weight:700;">● Confirmed</span></td>
            <td style="font-size: 0.74rem; color: var(--text-muted);">${dateStr}</td>
            <td style="text-align: right;">
              <div style="display:flex; gap:6px; justify-content:flex-end;">
                <a href="b2b/#pi-list" target="_blank" class="btn btn-secondary btn-sm" style="font-size:0.75rem; padding: 3px 8px; color: #c084fc; border-color: rgba(168,85,247,0.4);" title="Open PI in B2B CRM">
                  👁️ Open PI
                </a>
                <button type="button" class="btn btn-secondary btn-sm" style="font-size:0.75rem; padding: 3px 8px; color: #ef4444; border-color: rgba(239,68,68,0.3);" onclick="window.adminAuth.deleteB2BPI('${pi.id}', '${this.escape(pi.pi_number)}')">
                  🗑️
                </button>
              </div>
            </td>
          </tr>
        `;
      }).join("");

    } else if (subview === "dealers") {
      thead.innerHTML = `
        <tr>
          <th>Dealer / Company Name</th>
          <th>Contact Person</th>
          <th>Phone / Mobile</th>
          <th>Email Address</th>
          <th>GSTIN &amp; State</th>
          <th>Partner Tier</th>
          <th>Status</th>
          <th style="text-align: right;">Portal Action</th>
        </tr>
      `;

      let list = this.cachedB2BDealers || [];
      if (search) {
        list = list.filter(d =>
          (d.company_name && d.company_name.toLowerCase().includes(search)) ||
          (d.contact_person && d.contact_person.toLowerCase().includes(search)) ||
          (d.gstin && d.gstin.toLowerCase().includes(search)) ||
          (d.phone && d.phone.toLowerCase().includes(search))
        );
      }

      this.filteredB2BList = list;

      const countEl = document.getElementById("b2b-stat-filtered-quotes");
      const taxableEl = document.getElementById("b2b-stat-filtered-taxable");
      const totalEl = document.getElementById("b2b-stat-filtered-revenue");
      if (countEl) countEl.textContent = `${list.length} Dealers`;
      if (taxableEl) taxableEl.textContent = "—";
      if (totalEl) totalEl.textContent = "—";

      if (list.length === 0) {
        tbody.innerHTML = `<tr><td colspan="8" style="text-align:center; padding: 25px; color: var(--text-muted);">No dealer partner records found.</td></tr>`;
        return;
      }

      tbody.innerHTML = list.map(d => {
        const tier = d.tier || "Gold";
        return `
          <tr>
            <td><strong style="color: var(--text-main); font-size: 0.82rem;">${this.escape(d.company_name)}</strong></td>
            <td><span style="font-size: 0.78rem; color: var(--text-secondary);">${this.escape(d.contact_person || "—")}</span></td>
            <td><span style="font-size: 0.78rem; color: #10b981;">📞 ${this.escape(d.phone || "—")}</span></td>
            <td><span style="font-size: 0.75rem; color: var(--text-muted);">${this.escape(d.email || "—")}</span></td>
            <td><span style="font-family: monospace; font-size: 0.72rem; color: #a78bfa;">${this.escape(d.gstin || "N/A")}</span> <span style="font-size:0.72rem; color:var(--text-muted);">(${this.escape(d.state || "Telangana")})</span></td>
            <td><span class="badge" style="background: rgba(245,158,11,0.15); color: #f59e0b; font-weight:700;">⭐ ${this.escape(tier)}</span></td>
            <td><span style="color: #10b981; font-weight:700; font-size: 0.75rem;">● Active</span></td>
            <td style="text-align: right;">
              <a href="b2b/#dealers" target="_blank" class="btn btn-secondary btn-sm" style="font-size:0.75rem; padding: 3px 8px; color: #60a5fa; border-color: rgba(59,130,246,0.4);">
                🏢 View Directory
              </a>
            </td>
          </tr>
        `;
      }).join("");
    }
  }

  // =========================================================================
  // B2B EXCEL & CSV EXPORT ENGINE
  // =========================================================================

  exportB2BToExcel() {
    const subview = this.b2bSubView || "quotes";
    const items = this.filteredB2BList || (subview === "pi" ? this.cachedB2BPIs : this.cachedB2BQuotes) || [];

    if (!items || items.length === 0) {
      if (window.quoteApp) window.quoteApp.showToast("No B2B records found to export for current filter!", "warning");
      else alert("No records found to export.");
      return;
    }

    const escapeCsv = (str) => {
      if (str === null || str === undefined) return '""';
      const val = String(str).replace(/"/g, '""');
      return `"${val}"`;
    };

    let headers = [];
    const csvRows = [];

    if (subview === "quotes") {
      headers = [
        "Quote Number", "Date", "Time", "Dealer Name", "Contact Person",
        "Phone", "Email", "State", "GSTIN", "Equipment Quoted",
        "Subtotal (INR)", "Discount (INR)", "Taxable Amount (INR)",
        "CGST (INR)", "SGST (INR)", "IGST (INR)", "Total Value (INR)", "Status", "Created By"
      ];
      csvRows.push(headers.join(","));

      items.forEach(q => {
        const dateVal = q.created_at ? this.formatDateDisplay(q.created_at) : "";
        const timeVal = q.created_at ? this.formatTimeDisplay(q.created_at) : "";
        let itemSummary = "";
        try {
          const parsed = typeof q.items_json === "string" ? JSON.parse(q.items_json) : (q.items_json || []);
          itemSummary = parsed.map(it => `${it.name || 'Item'} (x${it.qty || 1})`).join("; ");
        } catch (_) {}

        csvRows.push([
          escapeCsv(q.quote_number),
          escapeCsv(dateVal),
          escapeCsv(timeVal),
          escapeCsv(q.dealer_name),
          escapeCsv(q.contact_person),
          escapeCsv(q.phone),
          escapeCsv(q.email),
          escapeCsv(q.state),
          escapeCsv(q.gstin),
          escapeCsv(itemSummary),
          escapeCsv(Number(q.subtotal || 0)),
          escapeCsv(Number(q.discount_total || 0)),
          escapeCsv(Number(q.taxable_amount || 0)),
          escapeCsv(Number(q.cgst_amount || 0)),
          escapeCsv(Number(q.sgst_amount || 0)),
          escapeCsv(Number(q.igst_amount || 0)),
          escapeCsv(Number(q.total_amount || 0)),
          escapeCsv(q.status || "Draft"),
          escapeCsv(q.created_by || "B2B Team")
        ].join(","));
      });

    } else if (subview === "pi") {
      headers = [
        "PI Number", "Quote Ref", "Date", "Time", "Dealer / Company Name",
        "Contact Person", "Phone", "Email", "State", "GSTIN",
        "Taxable Base (INR)", "CGST (INR)", "SGST (INR)", "IGST (INR)", "Total Value (INR)",
        "Designated Bank", "Payment Terms", "Status", "Issued By"
      ];
      csvRows.push(headers.join(","));

      items.forEach(pi => {
        const dateVal = pi.created_at ? this.formatDateDisplay(pi.created_at) : "";
        const timeVal = pi.created_at ? this.formatTimeDisplay(pi.created_at) : "";

        csvRows.push([
          escapeCsv(pi.pi_number),
          escapeCsv(pi.quote_number || "Direct PI"),
          escapeCsv(dateVal),
          escapeCsv(timeVal),
          escapeCsv(pi.dealer_name),
          escapeCsv(pi.contact_person),
          escapeCsv(pi.phone),
          escapeCsv(pi.email),
          escapeCsv(pi.state),
          escapeCsv(pi.gstin),
          escapeCsv(Number(pi.taxable_amount || 0)),
          escapeCsv(Number(pi.cgst_amount || 0)),
          escapeCsv(Number(pi.sgst_amount || 0)),
          escapeCsv(Number(pi.igst_amount || 0)),
          escapeCsv(Number(pi.total_amount || 0)),
          escapeCsv(pi.bank_name || "ICICI Bank"),
          escapeCsv(pi.payment_terms || "Standard"),
          escapeCsv(pi.status || "Issued"),
          escapeCsv(pi.created_by || "Manager")
        ].join(","));
      });

    } else {
      headers = ["Company Name", "Contact Person", "Phone", "Email", "State", "GSTIN", "Tier", "Status"];
      csvRows.push(headers.join(","));

      items.forEach(d => {
        csvRows.push([
          escapeCsv(d.company_name),
          escapeCsv(d.contact_person),
          escapeCsv(d.phone),
          escapeCsv(d.email),
          escapeCsv(d.state),
          escapeCsv(d.gstin),
          escapeCsv(d.tier || "Gold"),
          escapeCsv("Active")
        ].join(","));
      });
    }

    // Add UTF-8 BOM (\uFEFF) so Excel opens it with full currency symbol & character support
    const csvContent = "\uFEFF" + csvRows.join("\r\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);

    const fromDate = this.b2bFilters.startDate || "All";
    const toDate = this.b2bFilters.endDate || "All";
    const filename = `B2B_Report_${subview.toUpperCase()}_${fromDate}_to_${toDate}.csv`;

    const downloadLink = document.createElement("a");
    downloadLink.href = url;
    downloadLink.setAttribute("download", filename);
    document.body.appendChild(downloadLink);
    downloadLink.click();
    document.body.removeChild(downloadLink);
    setTimeout(() => URL.revokeObjectURL(url), 1000);

    if (window.quoteApp) {
      window.quoteApp.showToast(`✅ Exported ${items.length} B2B ${subview} records to Excel successfully!`, "success");
    }
  }

  // =========================================================================
  // B2B PRINTABLE REPORT ENGINE
  // =========================================================================

  printB2BReport() {
    const subview = this.b2bSubView || "quotes";
    const items = this.filteredB2BList || (subview === "pi" ? this.cachedB2BPIs : this.cachedB2BQuotes) || [];

    if (!items || items.length === 0) {
      if (window.quoteApp) window.quoteApp.showToast("No B2B records to print for current filter!", "warning");
      else alert("No records found to print.");
      return;
    }

    const companyName = this.companyConfig?.company_name || "KehanSri Solar & K Energy Solutions";
    const companyPhone = this.companyConfig?.company_phone || "+91 9493858086";
    const companyEmail = this.companyConfig?.company_email || "sales@kehansrisolar.com";

    const filterRangeText = (this.b2bFilters.startDate || this.b2bFilters.endDate)
      ? `${this.b2bFilters.startDate || 'Start'} to ${this.b2bFilters.endDate || 'Today'}`
      : "All Time";

    const subviewTitle = subview === "pi" ? "Proforma Invoices (PI) Commercial Report" : (subview === "dealers" ? "Authorized Dealer Partner Directory" : "Commercial Quotations Registry Report");

    let totalTaxable = 0;
    let totalTax = 0;
    let grandTotal = 0;

    items.forEach(it => {
      totalTaxable += Number(it.taxable_amount || it.subtotal || 0);
      totalTax += (Number(it.cgst_amount || 0) + Number(it.sgst_amount || 0) + Number(it.igst_amount || 0));
      grandTotal += Number(it.total_amount || 0);
    });

    let tableHeadersHtml = "";
    let tableRowsHtml = "";

    if (subview === "pi") {
      tableHeadersHtml = `
        <th>PI Number</th>
        <th>Linked Quote</th>
        <th>Date</th>
        <th>Dealer / Customer</th>
        <th>GSTIN</th>
        <th>Designated Bank</th>
        <th style="text-align: right;">Taxable Base</th>
        <th style="text-align: right;">GST (INR)</th>
        <th style="text-align: right;">Total Amount</th>
        <th>Status</th>
      `;
      tableRowsHtml = items.map((pi, idx) => `
        <tr style="background: ${idx % 2 === 0 ? '#ffffff' : '#f8fafc'};">
          <td style="font-weight: 700; color: #1e3a8a;">${this.escape(pi.pi_number)}</td>
          <td style="color: #64748b;">${this.escape(pi.quote_number || 'Direct PI')}</td>
          <td>${pi.created_at ? this.formatDateDisplay(pi.created_at) : '—'}</td>
          <td><strong>${this.escape(pi.dealer_name)}</strong></td>
          <td style="font-family: monospace; font-size: 11px;">${this.escape(pi.gstin || 'N/A')}</td>
          <td>${this.escape(pi.bank_name || 'ICICI Bank')}</td>
          <td style="text-align: right;">₹${Math.round(Number(pi.taxable_amount || 0)).toLocaleString('en-IN')}</td>
          <td style="text-align: right; color: #64748b;">₹${Math.round(Number(pi.cgst_amount || 0) + Number(pi.sgst_amount || 0) + Number(pi.igst_amount || 0)).toLocaleString('en-IN')}</td>
          <td style="text-align: right; font-weight: 800; color: #059669;">₹${Math.round(Number(pi.total_amount || 0)).toLocaleString('en-IN')}</td>
          <td><span style="background: #d1fae5; color: #065f46; padding: 2px 6px; border-radius: 4px; font-weight: 700; font-size: 10px;">Confirmed</span></td>
        </tr>
      `).join("");

    } else if (subview === "quotes") {
      tableHeadersHtml = `
        <th>Quote #</th>
        <th>Date</th>
        <th>Dealer / Partner</th>
        <th>Contact &amp; Location</th>
        <th>GSTIN</th>
        <th style="text-align: right;">Subtotal</th>
        <th style="text-align: right;">Taxable Amount</th>
        <th style="text-align: right;">GST Outflow</th>
        <th style="text-align: right;">Gross Total</th>
        <th>Status</th>
      `;
      tableRowsHtml = items.map((q, idx) => `
        <tr style="background: ${idx % 2 === 0 ? '#ffffff' : '#f8fafc'};">
          <td style="font-weight: 700; color: #1e3a8a;">${this.escape(q.quote_number)}</td>
          <td>${q.created_at ? this.formatDateDisplay(q.created_at) : '—'}</td>
          <td><strong>${this.escape(q.dealer_name)}</strong></td>
          <td>${this.escape(q.contact_person || '—')} (${this.escape(q.state || 'Telangana')})</td>
          <td style="font-family: monospace; font-size: 11px;">${this.escape(q.gstin || 'N/A')}</td>
          <td style="text-align: right;">₹${Math.round(Number(q.subtotal || 0)).toLocaleString('en-IN')}</td>
          <td style="text-align: right;">₹${Math.round(Number(q.taxable_amount || 0)).toLocaleString('en-IN')}</td>
          <td style="text-align: right; color: #64748b;">₹${Math.round(Number(q.cgst_amount || 0) + Number(q.sgst_amount || 0) + Number(q.igst_amount || 0)).toLocaleString('en-IN')}</td>
          <td style="text-align: right; font-weight: 800; color: #059669;">₹${Math.round(Number(q.total_amount || 0)).toLocaleString('en-IN')}</td>
          <td><span style="background: #e0e7ff; color: #3730a3; padding: 2px 6px; border-radius: 4px; font-weight: 700; font-size: 10px;">${this.escape(q.status || 'Draft')}</span></td>
        </tr>
      `).join("");

    } else {
      tableHeadersHtml = `
        <th>Dealer / Company Name</th>
        <th>Contact Person</th>
        <th>Phone</th>
        <th>Email</th>
        <th>State</th>
        <th>GSTIN</th>
        <th>Tier</th>
        <th>Status</th>
      `;
      tableRowsHtml = items.map((d, idx) => `
        <tr style="background: ${idx % 2 === 0 ? '#ffffff' : '#f8fafc'};">
          <td><strong>${this.escape(d.company_name)}</strong></td>
          <td>${this.escape(d.contact_person || '—')}</td>
          <td>${this.escape(d.phone || '—')}</td>
          <td>${this.escape(d.email || '—')}</td>
          <td>${this.escape(d.state || 'Telangana')}</td>
          <td style="font-family: monospace;">${this.escape(d.gstin || 'N/A')}</td>
          <td>⭐ ${this.escape(d.tier || 'Gold')}</td>
          <td><span style="color: #059669; font-weight: 700;">● Active</span></td>
        </tr>
      `).join("");
    }

    const printHtml = `
      <!DOCTYPE html>
      <html>
      <head>
        <title>B2B Report - ${this.escape(companyName)}</title>
        <style>
          body {
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
            margin: 0;
            padding: 20px;
            color: #0f172a;
            background: #ffffff;
            font-size: 11.5px;
          }
          .header-box {
            border-bottom: 2px solid #2563eb;
            padding-bottom: 12px;
            margin-bottom: 16px;
            display: flex;
            justify-content: space-between;
            align-items: flex-end;
          }
          .comp-title {
            font-size: 20px;
            font-weight: 800;
            color: #1e3a8a;
          }
          .report-title {
            font-size: 15px;
            font-weight: 700;
            color: #0f172a;
            margin-top: 4px;
          }
          .summary-cards {
            display: flex;
            gap: 12px;
            margin-bottom: 16px;
            background: #f8fafc;
            border: 1px solid #e2e8f0;
            border-radius: 8px;
            padding: 10px 14px;
          }
          .summary-card {
            flex: 1;
          }
          .card-lbl {
            font-size: 9.5px;
            font-weight: 700;
            color: #64748b;
            text-transform: uppercase;
          }
          .card-val {
            font-size: 14px;
            font-weight: 800;
            color: #0f172a;
            margin-top: 2px;
          }
          table {
            width: 100%;
            border-collapse: collapse;
            margin-bottom: 20px;
          }
          th {
            background: #1e293b;
            color: #ffffff;
            font-weight: 700;
            text-align: left;
            padding: 7px 9px;
            font-size: 10.5px;
          }
          td {
            padding: 7px 9px;
            border-bottom: 1px solid #e2e8f0;
            font-size: 11px;
          }
          .total-row td {
            font-weight: 800;
            background: #eff6ff;
            border-top: 2px solid #2563eb;
            border-bottom: 2px solid #2563eb;
          }
          @media print {
            .no-print { display: none !important; }
            body { padding: 0; }
          }
        </style>
      </head>
      <body>
        <div class="no-print" style="margin-bottom: 16px; display: flex; justify-content: space-between; align-items: center; background: #eff6ff; padding: 10px 16px; border-radius: 6px;">
          <div><strong>🖨️ Print Preview Mode</strong> &bull; Click Print or press Ctrl+P / Cmd+P</div>
          <button onclick="window.print()" style="background: #2563eb; color: #fff; border: none; padding: 6px 14px; border-radius: 4px; font-weight: bold; cursor: pointer;">
            Print / Save PDF
          </button>
        </div>

        <div class="header-box">
          <div>
            <div class="comp-title">🏢 ${this.escape(companyName)}</div>
            <div class="report-title">${this.escape(subviewTitle)}</div>
            <div style="color: #64748b; font-size: 11px; margin-top: 2px;">
              Filter Range: <strong>${this.escape(filterRangeText)}</strong> &bull; Status: <strong>${this.escape(this.b2bFilters.status || 'All')}</strong>
            </div>
          </div>
          <div style="text-align: right; color: #64748b; font-size: 11px;">
            <div>Phone: ${this.escape(companyPhone)}</div>
            <div>Email: ${this.escape(companyEmail)}</div>
            <div>Generated: ${new Date().toLocaleString('en-IN')}</div>
          </div>
        </div>

        <div class="summary-cards">
          <div class="summary-card">
            <div class="card-lbl">Total Records</div>
            <div class="card-val">${items.length}</div>
          </div>
          <div class="summary-card">
            <div class="card-lbl">Taxable Base</div>
            <div class="card-val" style="color: #2563eb;">₹${Math.round(totalTaxable).toLocaleString('en-IN')}</div>
          </div>
          <div class="summary-card">
            <div class="card-lbl">Total GST Base</div>
            <div class="card-val" style="color: #7c3aed;">₹${Math.round(totalTax).toLocaleString('en-IN')}</div>
          </div>
          <div class="summary-card">
            <div class="card-lbl">Gross Commercial Total</div>
            <div class="card-val" style="color: #059669;">₹${Math.round(grandTotal).toLocaleString('en-IN')}</div>
          </div>
        </div>

        <table>
          <thead>
            <tr>${tableHeadersHtml}</tr>
          </thead>
          <tbody>
            ${tableRowsHtml}
            ${subview !== "dealers" ? `
            <tr class="total-row">
              <td colspan="${subview === 'pi' ? 6 : 5}">TOTAL SUMMARY (${items.length} Records)</td>
              <td style="text-align: right;">₹${Math.round(totalTaxable).toLocaleString('en-IN')}</td>
              <td style="text-align: right;">₹${Math.round(totalTax).toLocaleString('en-IN')}</td>
              <td style="text-align: right; color: #059669;">₹${Math.round(grandTotal).toLocaleString('en-IN')}</td>
              <td></td>
            </tr>
            ` : ''}
          </tbody>
        </table>

        <div style="text-align: center; color: #94a3b8; font-size: 10px; margin-top: 24px; border-top: 1px solid #e2e8f0; padding-top: 10px;">
          Generated automatically by QuoteCraft Pro &bull; Official B2B Commercial Registry
        </div>

        <script>
          setTimeout(function() { window.print(); }, 400);
        </script>
      </body>
      </html>
    `;

    const printWin = window.open("", "_blank");
    if (printWin) {
      printWin.document.open();
      printWin.document.write(printHtml);
      printWin.document.close();
    } else {
      window.print();
    }
  }

  async deleteB2BRecordFromSupabase(table, id) {
    if (!window.cloudDb || !window.cloudDb.isCloudConfigured()) return false;
    const baseUrl = window.cloudDb.cloudUrl;
    const headers = window.cloudDb.getSupabaseHeaders();
    try {
      const resp = await fetch(`${baseUrl}/rest/v1/${table}?id=eq.${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers,
        body: JSON.stringify({
          is_deleted: 1,
          deleted_by: this.username || "ADMIN",
          deleted_at: new Date().toISOString()
        })
      });
      if (resp.ok) return true;
      if (resp.status === 400) {
        const delResp = await fetch(`${baseUrl}/rest/v1/${table}?id=eq.${encodeURIComponent(id)}`, {
          method: "DELETE",
          headers
        });
        return delResp.ok;
      }
    } catch (_) {}
    return false;
  }

  async deleteB2BQuote(id, quoteNum) {
    if (!this.isAdmin) {
      if (window.quoteApp) window.quoteApp.showToast("⛔ Only Administrators can delete commercial quotes.", "error");
      return;
    }
    if (!confirm(`⚠️ Permanently delete B2B commercial quotation ${quoteNum || id}?`)) return;

    try {
      let deleted = false;
      if (this.isLocalServerHost()) {
        try {
          const resp = await fetch(this.getApiBase() + `/api/b2b/quotes/${encodeURIComponent(id)}`, {
            method: "DELETE",
            headers: this.token ? { "Authorization": `Bearer ${this.token}` } : {}
          });
          if (resp.ok) {
            const data = await resp.json();
            if (data.success) {
              deleted = true;
              this.deleteB2BRecordFromSupabase("b2b_quotations", id).catch(() => {});
            } else {
              if (window.quoteApp) window.quoteApp.showToast(data.error || "Failed to delete quote", "error");
              return;
            }
          }
        } catch (_) {}
      }

      if (!deleted) {
        deleted = await this.deleteB2BRecordFromSupabase("b2b_quotations", id);
      }

      if (deleted) {
        if (window.quoteApp) window.quoteApp.showToast(`🗑️ Commercial quote ${quoteNum} deleted.`, "info");
        await this.loadB2BData();
        await this.loadUnifiedExecutiveDashboard();
      } else {
        if (window.quoteApp) window.quoteApp.showToast("Failed to delete quote", "error");
      }
    } catch (e) {
      console.error(e);
    }
  }

  async deleteB2BPI(id, piNum) {
    if (!this.isAdmin) {
      if (window.quoteApp) window.quoteApp.showToast("⛔ Only Administrators can delete proforma invoices.", "error");
      return;
    }
    if (!confirm(`⚠️ Permanently delete Proforma Invoice ${piNum || id}?`)) return;

    try {
      let deleted = false;
      if (this.isLocalServerHost()) {
        try {
          const resp = await fetch(this.getApiBase() + `/api/b2b/proforma/${encodeURIComponent(id)}`, {
            method: "DELETE",
            headers: this.token ? { "Authorization": `Bearer ${this.token}` } : {}
          });
          if (resp.ok) {
            const data = await resp.json();
            if (data.success) {
              deleted = true;
              this.deleteB2BRecordFromSupabase("b2b_proforma_invoices", id).catch(() => {});
            } else {
              if (window.quoteApp) window.quoteApp.showToast(data.error || "Failed to delete PI", "error");
              return;
            }
          }
        } catch (_) {}
      }

      if (!deleted) {
        deleted = await this.deleteB2BRecordFromSupabase("b2b_proforma_invoices", id);
      }

      if (deleted) {
        if (window.quoteApp) window.quoteApp.showToast(`🗑️ Proforma Invoice ${piNum} deleted.`, "info");
        await this.loadB2BData();
        await this.loadUnifiedExecutiveDashboard();
      } else {
        if (window.quoteApp) window.quoteApp.showToast("Failed to delete PI", "error");
      }
    } catch (e) {
      console.error(e);
    }
  }

  escape(str) {
    if (str === null || str === undefined) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }
}

// Instantiate Global Admin Auth Manager
window.adminAuth = new AdminAuthManager();

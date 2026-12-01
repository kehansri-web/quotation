/**
 * QuoteCraft Pro - B2B Team Portal Main Application Controller
 * Handles view switching, quotation creation, dealer selection,
 * dynamic line items, PI generation, and live calculations.
 */

(function (window) {
  'use strict';

  const B2BApp = {
    dealers: [],
    products: [],
    bankAccounts: [],
    companies: null,
    companyLogo: null,
    companySignature: null,
    signaturePad: null,
    signatureContext: 'modal',
    currentView: 'dashboard',
    activePI: null,
    activeCategoryFilter: 'all',
    currentBrand: localStorage.getItem('kehansri_b2b_brand') || 'kenergy',
    companyConfig: null,
    parsedBulkProducts: [],
    dashFilters: {
      preset: 'all',
      startDate: '',
      endDate: '',
      type: 'pi',
      search: ''
    },
    cachedDashQuotes: [],
    cachedDashPIs: [],
    filteredDashRecords: [],

    async init() {
      // 1. Initialize Auth
      await window.B2BAuth.init();

      // 2. Load master config, reference dealers and products
      await this.loadCompanyConfig();
      await this.loadDealers();
      await this.loadProducts();

      // 3. Bind UI Events
      this.bindEvents();

      // 4. Initialize company brand selection
      this.setCompanyBrand(this.currentBrand);

      // 5. Listen for auth success
      window.addEventListener('b2b:authenticated', () => {
        this.switchView('dashboard');
        this.refreshDashboard();
      });

      // 6. Initialize line items for creator
      this.initQuotationEditor();

      // 7. Check URL hash for routing
      const hash = window.location.hash.replace('#', '');
      if (['dashboard', 'create-quote', 'quotes-list', 'pi-list', 'approvals', 'dealers', 'products', 'admin-console', 'team', 'executive-hub'].includes(hash)) {
        this.switchView(hash);
      } else {
        this.switchView('dashboard');
      }

      this.refreshDashboard();
      this.checkPendingApprovals();

      // Poll for pending approval requests and notifications every 20 seconds
      setInterval(() => {
        this.checkPendingApprovals();
      }, 20000);
    },

    bindEvents() {
      // Navigation tabs
      document.querySelectorAll('.b2b-nav-item').forEach(item => {
        item.addEventListener('click', (e) => {
          e.preventDefault();
          const target = item.getAttribute('data-view');
          if (target) {
            this.switchView(target);
          }
        });
      });

      // Dealer select in quotation editor
      const dealerSelect = document.getElementById('b2b-select-dealer');
      if (dealerSelect) {
        dealerSelect.addEventListener('change', () => this.handleDealerChange());
      }

      // GSTIN live validator
      const gstinInput = document.getElementById('b2b-inp-gstin');
      if (gstinInput) {
        gstinInput.addEventListener('input', () => this.validateGSTIN(gstinInput.value));
      }

      // Add item button
      const btnAddItem = document.getElementById('b2b-btn-add-item');
      if (btnAddItem) {
        btnAddItem.addEventListener('click', () => this.addItemRow());
      }

      // Category filters in quotation builder
      document.querySelectorAll('.btn-cat-filter').forEach(btn => {
        btn.addEventListener('click', () => {
          document.querySelectorAll('.btn-cat-filter').forEach(b => b.classList.remove('active'));
          btn.classList.add('active');
          this.activeCategoryFilter = btn.getAttribute('data-cat');
          this.updateProductDropdowns();
        });
      });

      // Freight change
      const freightInp = document.getElementById('b2b-inp-freight');
      if (freightInp) {
        freightInp.addEventListener('input', () => this.recalculateTotals());
      }

      // Save Quotation button
      const btnSaveQuote = document.getElementById('b2b-btn-save-quote');
      if (btnSaveQuote) {
        btnSaveQuote.addEventListener('click', () => this.saveQuotation('Draft'));
      }

      // Generate PI button from creator
      const btnGeneratePI = document.getElementById('b2b-btn-generate-pi');
      if (btnGeneratePI) {
        btnGeneratePI.addEventListener('click', () => this.generatePIFromCurrentQuote());
      }

      // Brand Switcher Buttons (Topbar & Creator)
      document.querySelectorAll('.btn-quick-brand-toggle').forEach(btn => {
        btn.addEventListener('click', () => {
          const brand = btn.getAttribute('data-brand');
          if (brand) this.setCompanyBrand(brand);
        });
      });

      document.querySelectorAll('.btn-quote-brand').forEach(btn => {
        btn.addEventListener('click', () => {
          const brand = btn.getAttribute('data-quote-brand');
          if (brand) this.setCompanyBrand(brand);
        });
      });

      // Quote Bank Selector in Creator
      const quoteBankSelect = document.getElementById('b2b-quote-select-bank');
      if (quoteBankSelect) {
        quoteBankSelect.addEventListener('change', (e) => {
          window.B2BPdf.selectedBankKey = e.target.value;
        });
      }

      // PI Preview Modal Toolbar Buttons
      const selectModalBrand = document.getElementById('select-pi-modal-brand');
      if (selectModalBrand) {
        selectModalBrand.addEventListener('change', (e) => {
          this.setCompanyBrand(e.target.value);
        });
      }

      const selectBank = document.getElementById('select-pi-modal-bank');
      if (selectBank) {
        selectBank.addEventListener('change', (e) => {
          const target = document.getElementById('pi-modal-render-container');
          window.B2BPdf.setBankChoice(e.target.value, target);
        });
      }

      // Partner Brand Switcher on Toolbar
      const selectPartnerBrand = document.getElementById('select-pi-partner-brand');
      const inpPartnerLogo = document.getElementById('inp-modal-change-partner-logo');

      if (selectPartnerBrand) {
        selectPartnerBrand.addEventListener('change', (e) => {
          const val = e.target.value;
          const target = document.getElementById('pi-modal-render-container');
          if (val === 'custom') {
            if (inpPartnerLogo) inpPartnerLogo.click();
          } else {
            window.B2BPdf.setPartnerBrand(val, null, target);
            if (this.activePI) this.activePI.partner_brand = val;
          }
        });
      }

      if (inpPartnerLogo) {
        inpPartnerLogo.addEventListener('change', (e) => {
          const file = e.target.files && e.target.files[0];
          if (file) {
            const reader = new FileReader();
            reader.onload = (evt) => {
              const dataUrl = evt.target.result;
              const target = document.getElementById('pi-modal-render-container');
              window.B2BPdf.setPartnerBrand('custom', dataUrl, target);
              if (this.activePI) {
                this.activePI.partner_brand = 'custom';
                this.activePI.custom_partner_logo = dataUrl;
              }
              this.showToast('Custom partner brand logo applied to template!', 'success');
            };
            reader.readAsDataURL(file);
          }
        });
      }

      // Explicit Save Proforma Invoice Button
      const btnSavePI = document.getElementById('btn-save-pi-modal');
      if (btnSavePI) {
        btnSavePI.addEventListener('click', () => this.saveCurrentPI({ showToast: true }));
      }

      const btnWhatsAppPI = document.getElementById('btn-whatsapp-pi-modal');
      if (btnWhatsAppPI) {
        btnWhatsAppPI.addEventListener('click', () => {
          window.B2BPdf.shareViaWhatsApp(this.activePI);
        });
      }

      const btnDownloadPI = document.getElementById('btn-download-pi-modal');
      if (btnDownloadPI) {
        btnDownloadPI.addEventListener('click', () => {
          window.B2BPdf.downloadHTML(this.activePI ? this.activePI.pi_number : 'Proforma_Invoice');
        });
      }

      const btnExportPDF = document.getElementById('btn-export-pdf-pi-modal');
      if (btnExportPDF) {
        btnExportPDF.addEventListener('click', async () => {
          // Auto-save before downloading PDF
          await this.saveCurrentPI({ showToast: false });
          window.B2BPdf.downloadPDF(this.activePI ? this.activePI.pi_number : 'Proforma_Invoice');
        });
      }

      const btnPrintPI = document.getElementById('btn-print-pi-modal');
      if (btnPrintPI) {
        btnPrintPI.addEventListener('click', async () => {
          // Requirement: Whenever anyone prints, first save then print
          const origHtml = btnPrintPI.innerHTML;
          btnPrintPI.disabled = true;
          btnPrintPI.innerHTML = '<span>💾 Saving &amp; Preparing Print...</span>';
          try {
            await this.saveCurrentPI({ showToast: false });
          } catch (e) {
            console.warn('Auto-save before print warning', e);
          } finally {
            btnPrintPI.disabled = false;
            btnPrintPI.innerHTML = origHtml;
            // Dismiss any active toast immediately so it never appears in the print preview
            const toastEl = document.getElementById('b2b-toast');
            if (toastEl) {
              toastEl.style.display = 'none';
            }
            window.B2BPdf.printCurrentPI();
          }
        });
      }

      const btnClosePI = document.getElementById('btn-close-pi-modal');
      if (btnClosePI) {
        btnClosePI.addEventListener('click', () => this.closePIModal());
      }

      // Admin Dual / Dynamic Banks Form submit & Add Account
      const formDualBanks = document.getElementById('form-admin-dual-banks');
      if (formDualBanks) {
        formDualBanks.addEventListener('submit', (e) => this.handleSaveDualBanks(e));
      }

      const btnAddBank = document.getElementById('btn-admin-add-bank');
      if (btnAddBank) {
        btnAddBank.addEventListener('click', () => this.addBankAccount());
      }

      const btnAddBankBtm = document.getElementById('btn-admin-add-bank-bottom');
      if (btnAddBankBtm) {
        btnAddBankBtm.addEventListener('click', () => this.addBankAccount());
      }

      // Request Edit Form Submit
      const formReqEdit = document.getElementById('b2b-form-request-edit');
      if (formReqEdit) {
        formReqEdit.addEventListener('submit', (e) => this.handleRequestEditSubmit(e));
      }

      // Cancel Document Form Submit
      const formCancelDoc = document.getElementById('b2b-form-cancel-doc');
      if (formCancelDoc) {
        formCancelDoc.addEventListener('submit', (e) => this.handleCancelDocSubmit(e));
      }

      // Logo File Picker in Admin Console
      const fileInpLogo = document.getElementById('adm-custom-logo-file');
      if (fileInpLogo) {
        fileInpLogo.addEventListener('change', (e) => {
          const file = e.target.files && e.target.files[0];
          if (file) this.handleLogoFileUpload(file);
        });
      }

      // Logo URL Input Apply in Admin Console
      const btnApplyLogoUrl = document.getElementById('btn-adm-apply-logo-url');
      if (btnApplyLogoUrl) {
        btnApplyLogoUrl.addEventListener('click', () => this.handleApplyLogoUrl());
      }

      // Logo Reset in Admin Console
      const btnResetLogo = document.getElementById('btn-adm-reset-logo');
      if (btnResetLogo) {
        btnResetLogo.addEventListener('click', () => this.handleResetLogo());
      }

      // Logo Change Button inside Proforma Invoice Preview Modal
      const modalLogoInput = document.getElementById('inp-modal-change-logo');
      if (modalLogoInput) {
        modalLogoInput.addEventListener('change', (e) => {
          const file = e.target.files && e.target.files[0];
          if (file) this.handleModalLogoUpload(file);
        });
      }

      // Signature Change Button inside Proforma Invoice Preview Modal
      const modalSigInput = document.getElementById('inp-modal-change-signature');
      if (modalSigInput) {
        modalSigInput.addEventListener('change', (e) => {
          const file = e.target.files && e.target.files[0];
          if (file) this.handleModalSignatureUpload(file);
        });
      }

      // Admin Console Signature Upload Button
      const admSigInput = document.getElementById('adm-custom-sig-file');
      if (admSigInput) {
        admSigInput.addEventListener('change', (e) => {
          const file = e.target.files && e.target.files[0];
          if (file) this.handleAdminSignatureUpload(file);
        });
      }

      // Admin Console Signature Reset Button
      const btnAdmResetSig = document.getElementById('btn-adm-reset-sig');
      if (btnAdmResetSig) {
        btnAdmResetSig.addEventListener('click', () => this.handleResetSignature(true));
      }

      // Signature Pad Modal Events
      const tabDraw = document.getElementById('tab-sig-draw');
      const tabUpload = document.getElementById('tab-sig-upload');
      const panelDraw = document.getElementById('panel-sig-draw');
      const panelUpload = document.getElementById('panel-sig-upload');

      if (tabDraw && tabUpload) {
        tabDraw.addEventListener('click', () => {
          tabDraw.classList.add('active');
          tabUpload.classList.remove('active');
          if (panelDraw) panelDraw.style.display = 'block';
          if (panelUpload) panelUpload.style.display = 'none';
          if (this.signaturePad) this.signaturePad.resizeCanvas();
        });
        tabUpload.addEventListener('click', () => {
          tabUpload.classList.add('active');
          tabDraw.classList.remove('active');
          if (panelUpload) panelUpload.style.display = 'block';
          if (panelDraw) panelDraw.style.display = 'none';
        });
      }

      const btnClearSig = document.getElementById('btn-b2b-clear-sig');
      if (btnClearSig) {
        btnClearSig.addEventListener('click', () => {
          if (this.signaturePad) this.signaturePad.clear();
        });
      }

      const btnApplyDrawn = document.getElementById('btn-b2b-apply-drawn-sig');
      if (btnApplyDrawn) {
        btnApplyDrawn.addEventListener('click', () => this.handleApplyDrawnSignature());
      }

      const inpModalSigFile = document.getElementById('inp-b2b-modal-sig-file');
      if (inpModalSigFile) {
        inpModalSigFile.addEventListener('change', (e) => {
          const file = e.target.files && e.target.files[0];
          if (file) {
            const reader = new FileReader();
            reader.onload = (evt) => {
              const previewBox = document.getElementById('b2b-sig-upload-preview-box');
              const previewImg = document.getElementById('img-b2b-sig-upload-preview');
              const txtFilename = document.getElementById('txt-b2b-sig-filename');
              if (previewImg) previewImg.src = evt.target.result;
              if (txtFilename) txtFilename.textContent = file.name;
              if (previewBox) previewBox.style.display = 'flex';
              this._pendingUploadedSig = evt.target.result;
            };
            reader.readAsDataURL(file);
          }
        });
      }

      const btnApplyUploaded = document.getElementById('btn-b2b-apply-uploaded-sig');
      if (btnApplyUploaded) {
        btnApplyUploaded.addEventListener('click', () => {
          if (this._pendingUploadedSig) {
            if (this.signatureContext === 'admin') {
              this.companySignature = this._pendingUploadedSig;
              window.B2BPdf.customSignatureUrl = this._pendingUploadedSig;
              this.updateCustomSignatureUI(this._pendingUploadedSig);
              this.showToast('Company signature set! Click "Save Company Profiles" to save permanently.', 'success');
            } else {
              window.B2BPdf.setCustomSignature(this._pendingUploadedSig, document.getElementById('pi-modal-render-container'));
              this.companySignature = this._pendingUploadedSig;
              this.showToast('Signature applied to template!', 'success');
            }
            this.closeSignatureModal();
          }
        });
      }

      // Bulk Catalog Upload Events
      const btnOpenBulk = document.getElementById('btn-open-bulk-upload');
      if (btnOpenBulk) {
        btnOpenBulk.addEventListener('click', () => this.openBulkUploadModal());
      }

      const btnSampleCSV = document.getElementById('btn-download-csv-sample');
      if (btnSampleCSV) {
        btnSampleCSV.addEventListener('click', () => this.downloadCSVSample());
      }

      const btnParseCSV = document.getElementById('btn-parse-csv-preview');
      if (btnParseCSV) {
        btnParseCSV.addEventListener('click', () => this.parseCSVText());
      }

      const btnSubmitBulk = document.getElementById('btn-submit-bulk-upload');
      if (btnSubmitBulk) {
        btnSubmitBulk.addEventListener('click', () => this.submitBulkUpload());
      }

      const fileInpCSV = document.getElementById('inp-csv-file');
      if (fileInpCSV) {
        fileInpCSV.addEventListener('change', (e) => {
          const file = e.target.files && e.target.files[0];
          if (file) {
            const reader = new FileReader();
            reader.onload = (evt) => {
              const txtEl = document.getElementById('txt-csv-paste');
              if (txtEl) {
                txtEl.value = evt.target.result;
                this.parseCSVText();
              }
            };
            reader.readAsText(file);
          }
        });
      }

      // Single Product Modal Events
      const btnOpenAddProd = document.getElementById('btn-open-add-product');
      if (btnOpenAddProd) {
        btnOpenAddProd.addEventListener('click', () => this.openSingleProductModal());
      }

      const formSingleProd = document.getElementById('form-single-product');
      if (formSingleProd) {
        formSingleProd.addEventListener('submit', (e) => this.handleSaveSingleProduct(e));
      }

      // Add / Edit Dealer Form submit
      const addDealerForm = document.getElementById('form-add-dealer');
      if (addDealerForm) {
        addDealerForm.addEventListener('submit', (e) => this.handleSaveDealer(e));
      }

      const btnCancelDealerEdit = document.getElementById('btn-cancel-dealer-edit');
      if (btnCancelDealerEdit) {
        btnCancelDealerEdit.addEventListener('click', () => this.resetDealerForm());
      }

      // Search Inputs
      const quoteSearch = document.getElementById('b2b-filter-quote-search');
      if (quoteSearch) {
        quoteSearch.addEventListener('input', (e) => this.filterQuotesTable(e.target.value));
      }

      const piSearch = document.getElementById('b2b-filter-pi-search');
      if (piSearch) {
        piSearch.addEventListener('input', (e) => this.filterPITable(e.target.value));
      }

      const dealerSearch = document.getElementById('b2b-filter-dealers-search');
      if (dealerSearch) {
        dealerSearch.addEventListener('input', (e) => this.filterDealersCards(e.target.value));
      }

      const prodSearch = document.getElementById('b2b-filter-prod-search');
      if (prodSearch) {
        prodSearch.addEventListener('input', (e) => this.filterProductsCards(e.target.value));
      }

      // Executive Hub Refresh Button
      const btnRefreshExec = document.getElementById('btn-refresh-exec-hub');
      if (btnRefreshExec) {
        btnRefreshExec.addEventListener('click', () => this.loadExecutiveHub());
      }

      // Executive Hub Timeline Filter Pills
      document.querySelectorAll('.b2b-timeline-pill').forEach(pill => {
        pill.addEventListener('click', () => {
          document.querySelectorAll('.b2b-timeline-pill').forEach(p => p.classList.remove('active'));
          pill.classList.add('active');
          const filter = pill.getAttribute('data-filter') || 'all';
          this.renderExecutiveTimeline(filter);
        });
      });

      // Reset quote items button in Creator
      const btnResetQuote = document.getElementById('b2b-btn-reset-quote');
      if (btnResetQuote) {
        btnResetQuote.addEventListener('click', () => {
          if (confirm('Reset quotation line items back to the standard equipment package?')) {
            this.initQuotationEditor();
            this.showToast('Quotation items reset to standard package', 'info');
          }
        });
      }

      // Team & User Management Events
      const btnToggleAddUser = document.getElementById('b2b-btn-toggle-add-user');
      const addCard = document.getElementById('b2b-add-user-card');
      if (btnToggleAddUser && addCard) {
        btnToggleAddUser.addEventListener('click', () => {
          const isHidden = addCard.style.display === 'none' || !addCard.style.display;
          addCard.style.display = isHidden ? 'block' : 'none';
          if (isHidden) {
            const uInp = document.getElementById('new-b2b-user-username');
            if (uInp) uInp.focus();
          }
        });
      }

      const btnCloseAddUser = document.getElementById('b2b-btn-close-add-user');
      if (btnCloseAddUser && addCard) {
        btnCloseAddUser.addEventListener('click', () => {
          addCard.style.display = 'none';
        });
      }

      const formCreateUser = document.getElementById('b2b-form-create-user');
      if (formCreateUser) {
        formCreateUser.addEventListener('submit', (e) => this.handleCreateUser(e));
      }

      const btnRefreshUsers = document.getElementById('b2b-btn-refresh-users');
      if (btnRefreshUsers) {
        btnRefreshUsers.addEventListener('click', () => this.loadTeamUsers());
      }

      const searchUsers = document.getElementById('inp-search-team-users');
      if (searchUsers) {
        searchUsers.addEventListener('input', (e) => this.filterTeamUsers(e.target.value));
      }

      const formEditUser = document.getElementById('b2b-form-edit-user');
      if (formEditUser) {
        formEditUser.addEventListener('submit', (e) => this.handleSaveEditUser(e));
      }

      const btnCloseEditUser = document.getElementById('btn-close-b2b-edit-user');
      const btnCancelEditUser = document.getElementById('btn-cancel-b2b-edit-user');
      if (btnCloseEditUser) btnCloseEditUser.addEventListener('click', () => this.closeEditUserModal());
      if (btnCancelEditUser) btnCancelEditUser.addEventListener('click', () => this.closeEditUserModal());
    },

    validateGSTIN(gstin) {
      const statusEl = document.getElementById('b2b-gstin-status');
      if (!statusEl) return;

      const cleaned = (gstin || '').trim().toUpperCase();
      const gstinRegex = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

      if (!cleaned) {
        statusEl.textContent = 'GSTIN optional for un-registered dealers';
        statusEl.style.color = '#94a3b8';
      } else if (gstinRegex.test(cleaned)) {
        const stateCode = cleaned.substring(0, 2);
        const isTG = stateCode === '36';
        statusEl.textContent = `✔ Valid 15-digit GSTIN (${isTG ? 'Telangana - Intra-State CGST+SGST' : 'State ' + stateCode + ' - Inter-State IGST'})`;
        statusEl.style.color = '#10b981';
      } else {
        statusEl.textContent = '⚠️ Invalid GSTIN format (Standard format: 36AAMCK6275A1ZG)';
        statusEl.style.color = '#f59e0b';
      }

      // Notifications Flyout Toggle
      const notifBtn = document.getElementById('btn-b2b-notifications');
      const notifFlyout = document.getElementById('b2b-notif-flyout');
      if (notifBtn && notifFlyout) {
        notifBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          const isShowing = notifFlyout.style.display === 'block';
          notifFlyout.style.display = isShowing ? 'none' : 'block';
          if (!isShowing) {
            this.checkPendingApprovals();
          }
        });

        document.addEventListener('click', (e) => {
          if (!notifFlyout.contains(e.target) && e.target !== notifBtn) {
            notifFlyout.style.display = 'none';
          }
        });
      }

      const btnRefreshNotif = document.getElementById('btn-refresh-approvals');
      if (btnRefreshNotif) {
        btnRefreshNotif.addEventListener('click', (e) => {
          e.stopPropagation();
          this.checkPendingApprovals(true);
        });
      }
    },

    // -------------------------------------------------------------
    // View Router
    // -------------------------------------------------------------
    switchView(viewName) {
      this.currentView = viewName;
      window.location.hash = viewName;

      // Update sidebar nav items
      document.querySelectorAll('.b2b-nav-item').forEach(item => {
        if (item.getAttribute('data-view') === viewName) {
          item.classList.add('active');
        } else {
          item.classList.remove('active');
        }
      });

      // Update visible view container
      document.querySelectorAll('.b2b-view').forEach(view => {
        if (view.id === `view-${viewName}`) {
          view.classList.add('active-view');
        } else {
          view.classList.remove('active-view');
        }
      });

      // Reset scroll position to top so new view content is fully visible and not hidden behind topbar
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
      const mainWrapper = document.querySelector('.b2b-main-wrapper');
      if (mainWrapper) mainWrapper.scrollTop = 0;

      // Update Page Title
      const titleMap = {
        'dashboard': { title: 'B2B Commercial Dashboard', desc: 'Real-time overview of dealer quotations and proforma invoices' },
        'create-quote': { title: 'Create Commercial Quotation / PI', desc: 'Generate multi-item dealer quotes with dynamic GST calculation' },
        'quotes-list': { title: 'B2B Quotations Registry', desc: 'Manage commercial quotations, statuses, and convert to PI' },
        'pi-list': { title: 'Proforma Invoices (PI)', desc: 'Official estimation invoices ready for bank transfers & dispatch' },
        'approvals': { title: 'Approvals & Edit Permission Requests', desc: 'Review, approve, or reject proforma invoice & quote edit requests from sales executives' },
        'dealers': { title: 'Dealer & Partner Directory', desc: 'Authorized solar dealers, tiers, and credit limits' },
        'products': { title: 'Commercial Product Catalog', desc: 'Standard distributor pricing, HSN codes, and tax rates' },
        'admin-console': { title: 'B2B Admin Console', desc: 'Manage dual bank accounts, letterhead branding & commercial catalog' },
        'team': { title: 'Team & User Accounts Console', desc: 'Manage executive accounts, role permissions, and change passwords' },
        'executive-hub': { title: 'Executive Unified Hub (B2C & B2B)', desc: 'Single-pane executive control across Residential Solar and Commercial B2B operations' }
      };

      const meta = titleMap[viewName] || { title: 'B2B Team Portal', desc: '' };
      const titleEl = document.getElementById('b2b-active-title');
      const descEl = document.getElementById('b2b-active-desc');
      if (titleEl) titleEl.textContent = meta.title;
      if (descEl) descEl.textContent = meta.desc;

      // Trigger view data refreshes
      if (viewName === 'dashboard') this.refreshDashboard();
      if (viewName === 'quotes-list') this.loadQuotesList();
      if (viewName === 'pi-list') this.loadPIList();
      if (viewName === 'approvals') this.loadApprovalsView();
      if (viewName === 'dealers') this.renderDealersList();
      if (viewName === 'products') this.renderProductsList();
      if (viewName === 'admin-console') this.populateAdminBankForm();
      if (viewName === 'team') this.loadTeamUsers();
      if (viewName === 'executive-hub') this.loadExecutiveHub();
    },

    // -------------------------------------------------------------
    // Data Loading & State
    // -------------------------------------------------------------
    async loadDealers() {
      try {
        const res = await window.B2BApi.getDealers();
        if (res && res.dealers) {
          this.dealers = res.dealers;
          this.populateDealerDropdown();
        }
      } catch (e) {
        console.error('Failed to load dealers', e);
      }
    },

    async loadProducts() {
      try {
        const res = await window.B2BApi.getProducts();
        if (res && res.products) {
          this.products = res.products;
        }
      } catch (e) {
        console.error('Failed to load products', e);
      }
    },

    populateDealerDropdown() {
      const select = document.getElementById('b2b-select-dealer');
      if (!select) return;

      select.innerHTML = '<option value="">-- Select Registered Dealer / Partner --</option>';
      this.dealers.forEach(d => {
        const opt = document.createElement('option');
        opt.value = d.id;
        opt.textContent = `${d.company_name} (${d.city || d.state}) - GST: ${d.gstin || 'N/A'}`;
        select.appendChild(opt);
      });
    },

    handleDealerChange() {
      const select = document.getElementById('b2b-select-dealer');
      const dealerId = select ? select.value : '';
      const dealer = this.dealers.find(d => d.id === dealerId);

      if (!dealer) return;

      const gstinEl = document.getElementById('b2b-inp-gstin');
      const billEl = document.getElementById('b2b-inp-billing-addr');
      const shipEl = document.getElementById('b2b-inp-shipping-addr');
      const phoneEl = document.getElementById('b2b-inp-dealer-phone');
      const emailEl = document.getElementById('b2b-inp-dealer-email');
      const stateEl = document.getElementById('b2b-select-dealer-state');

      if (gstinEl) gstinEl.value = dealer.gstin || '';
      if (billEl) billEl.value = dealer.billing_address || '';
      if (shipEl) shipEl.value = dealer.shipping_address || dealer.billing_address || '';
      if (phoneEl) phoneEl.value = dealer.phone || '';
      if (emailEl) emailEl.value = dealer.email || '';
      if (stateEl) stateEl.value = dealer.state || 'Telangana';

      this.validateGSTIN(dealer.gstin);
      this.recalculateTotals();
    },

    // -------------------------------------------------------------
    // Dynamic Quotation Line Items
    // -------------------------------------------------------------
    initQuotationEditor() {
      this.editingDocType = null;
      this.editingDocId = null;
      const saveBtn = document.getElementById('b2b-btn-save-quote');
      if (saveBtn) saveBtn.innerHTML = '<span>💾 Save as Quotation Draft</span>';

      const container = document.getElementById('b2b-line-items-container');
      if (!container) return;

      container.innerHTML = '';
      // Seed with 2 default items matching user's template
      this.addItemRow({
        name: 'ADANI TOPCON DCR 3KW 1PH 615WP 1 KIT WITH 5 PANELS',
        unitPrice: 103619.00,
        qty: 3,
        gstPercent: 5.0
      });

      this.addItemRow({
        name: 'Polycab dc Cable Block',
        unitPrice: 55.00,
        qty: 500,
        gstPercent: 18.0
      });

      this.recalculateTotals();
    },

    updateProductDropdowns() {
      const selects = document.querySelectorAll('.item-product-select');
      const filtered = this.activeCategoryFilter === 'all'
        ? this.products
        : this.products.filter(p => p.category === this.activeCategoryFilter);

      selects.forEach(sel => {
        const currVal = sel.value;
        let opts = '<option value="">-- Select Product from Catalog --</option>';
        filtered.forEach(p => {
          opts += `<option value="${p.id}" ${p.id === currVal ? 'selected' : ''}>${p.name} (GST ${p.gst_rate}%)</option>`;
        });
        sel.innerHTML = opts;
      });
    },

    updateRowNumbers() {
      const rows = document.querySelectorAll('#b2b-line-items-container .item-row');
      rows.forEach((r, idx) => {
        const num = r.querySelector('.item-row-num');
        if (num) num.textContent = idx + 1;
      });
    },

    addItemRow(defaultVals = null) {
      const container = document.getElementById('b2b-line-items-container');
      if (!container) return;

      const rowId = 'item_row_' + Date.now() + '_' + Math.floor(Math.random() * 1000);
      const row = document.createElement('tr');
      row.className = 'item-row';
      row.id = rowId;

      const filtered = this.activeCategoryFilter === 'all'
        ? this.products
        : this.products.filter(p => p.category === this.activeCategoryFilter);

      let productOpts = '<option value="">-- Select Product from Catalog --</option>';
      filtered.forEach(p => {
        productOpts += `<option value="${p.id}">${p.name} (GST ${p.gst_rate}%)</option>`;
      });

      const initQty = defaultVals && defaultVals.qty !== undefined ? parseFloat(defaultVals.qty) : 1;
      const initPrice = defaultVals && (defaultVals.unitPrice !== undefined ? defaultVals.unitPrice : defaultVals.unit_price) !== undefined
        ? parseFloat(defaultVals.unitPrice !== undefined ? defaultVals.unitPrice : defaultVals.unit_price)
        : 0;
      const initGst = defaultVals && (defaultVals.gstPercent !== undefined ? defaultVals.gstPercent : defaultVals.gst_rate) !== undefined
        ? parseFloat(defaultVals.gstPercent !== undefined ? defaultVals.gstPercent : defaultVals.gst_rate)
        : 18;
      const initName = defaultVals ? (defaultVals.name || defaultVals.description || '') : '';

      const fullSinglePrice = initPrice * (1 + initGst / 100);
      const singleGstAmt = initPrice * (initGst / 100);

      const standardGsts = [0, 5, 12, 18, 28];
      const isCustomGst = !standardGsts.includes(initGst);

      row.innerHTML = `
        <td class="col-num" style="text-align: center; vertical-align: top; padding-top: 18px;">
          <span class="item-row-num">1</span>
        </td>
        <td class="col-product" style="vertical-align: top;">
          <select class="form-control item-product-select" style="margin-bottom: 6px; width: 100%; height: 38px;">
            ${productOpts}
          </select>
          <input type="text" class="form-control item-desc-input" placeholder="Product Description / Kit Details" value="${initName}" style="width: 100%; height: 38px;">
        </td>
        <td class="col-qty" style="vertical-align: top;">
          <input type="number" class="form-control item-qty-input text-right tabular-nums" placeholder="Qty" value="${initQty}" min="1" step="1" style="width: 100%; height: 38px;">
          <div style="font-size: 0.68rem; color: #64748b; text-align: right; margin-top: 4px;">Units</div>
        </td>
        <td class="col-price" style="vertical-align: top;">
          <input type="number" class="form-control item-price-input text-right tabular-nums" placeholder="0.00" value="${initPrice}" step="0.01" style="width: 100%; height: 38px;">
          <div style="font-size: 0.68rem; color: #94a3b8; text-align: right; margin-top: 4px;">Excl. GST</div>
        </td>
        <td class="col-gst" style="vertical-align: top;">
          <select class="form-control item-gst-preset" style="width: 100%; font-weight: 700; height: 38px;">
            <option value="0" ${initGst === 0 ? 'selected' : ''}>0%</option>
            <option value="5" ${initGst === 5 ? 'selected' : ''}>5%</option>
            <option value="12" ${initGst === 12 ? 'selected' : ''}>12%</option>
            <option value="18" ${initGst === 18 ? 'selected' : ''}>18%</option>
            <option value="28" ${initGst === 28 ? 'selected' : ''}>28%</option>
            <option value="custom" ${isCustomGst ? 'selected' : ''}>Custom %</option>
          </select>
          <input type="number" class="form-control item-gst-input text-right tabular-nums" min="0" max="100" step="0.1" placeholder="GST %" value="${initGst}" style="${isCustomGst ? 'display: block; margin-top: 6px; width: 100%; height: 34px;' : 'display: none; width: 100%; height: 34px;'}">
        </td>
        <td class="col-single-incl-gst" style="vertical-align: top; background: rgba(16, 185, 129, 0.06); border-left: 1px solid rgba(16, 185, 129, 0.25); border-right: 1px solid rgba(16, 185, 129, 0.25);">
          <input type="number" class="form-control item-unit-incl-gst text-right tabular-nums" placeholder="Full Price (₹)" value="${fullSinglePrice > 0 ? fullSinglePrice.toFixed(2) : '0.00'}" step="0.01" style="width: 100%; height: 38px; font-weight: 800; color: #34d399; background: rgba(16, 185, 129, 0.12); border: 1px solid rgba(16, 185, 129, 0.45);">
          <div class="item-unit-breakdown" style="font-size: 0.68rem; color: #a7f3d0; margin-top: 4px; text-align: right; font-weight: 600;">Base ₹${window.B2BCalc.formatINR(initPrice)} + GST ₹${window.B2BCalc.formatINR(singleGstAmt)}</div>
        </td>
        <td class="col-taxable" style="vertical-align: top;">
          <input type="text" class="form-control item-taxable-amt text-right tabular-nums" readonly value="₹0.00" style="width: 100%; height: 38px; background: rgba(255,255,255,0.03); color: #cbd5e1;">
          <div style="font-size: 0.68rem; color: #64748b; text-align: right; margin-top: 4px;">Qty × Base</div>
        </td>
        <td class="col-gst-amt" style="vertical-align: top;">
          <input type="text" class="form-control item-gst-amt text-right tabular-nums" readonly value="₹0.00" style="width: 100%; height: 38px; background: rgba(255,255,255,0.03); color: #94a3b8;">
          <div style="font-size: 0.68rem; color: #64748b; text-align: right; margin-top: 4px;">CGST + SGST</div>
        </td>
        <td class="col-total" style="vertical-align: top;">
          <input type="text" class="form-control item-total-amt text-right tabular-nums" readonly value="₹0.00" style="width: 100%; height: 38px; font-weight: 800; color: #60a5fa; background: rgba(59, 130, 246, 0.08); border: 1px solid rgba(59, 130, 246, 0.3);">
          <div style="font-size: 0.68rem; color: #93c5fd; text-align: right; margin-top: 4px; font-weight: 600;">Incl. All GST</div>
        </td>
        <td class="col-action" style="vertical-align: top; text-align: center; padding-top: 10px;">
          <button type="button" class="btn-remove-row" title="Delete Row" style="background: transparent; border: none; color: #ef4444; cursor: pointer; font-size: 1.1rem; height: 34px; width: 34px; border-radius: 6px; margin: 0 auto; display: flex; align-items: center; justify-content: center;">✕</button>
        </td>
      `;

      // Event listeners for recalculation
      const prodSelect = row.querySelector('.item-product-select');
      const descInput = row.querySelector('.item-desc-input');
      const priceInput = row.querySelector('.item-price-input');
      const qtyInput = row.querySelector('.item-qty-input');
      const gstInput = row.querySelector('.item-gst-input');
      const gstPreset = row.querySelector('.item-gst-preset');
      const singleInclInput = row.querySelector('.item-unit-incl-gst');
      const singleBreakdown = row.querySelector('.item-unit-breakdown');
      const removeBtn = row.querySelector('.btn-remove-row');

      const updateSingleIncl = () => {
        const rate = parseFloat(priceInput.value) || 0;
        const gst = parseFloat(gstInput.value) || 0;
        const fullPrice = rate * (1 + gst / 100);
        const gstVal = rate * (gst / 100);
        singleInclInput.value = fullPrice.toFixed(2);
        singleBreakdown.textContent = `Base ₹${window.B2BCalc.formatINR(rate)} + GST ₹${window.B2BCalc.formatINR(gstVal)}`;
      };

      prodSelect.addEventListener('change', () => {
        const p = this.products.find(x => x.id === prodSelect.value);
        if (p) {
          descInput.value = p.name;
          priceInput.value = p.unit_price;
          const pGst = parseFloat(p.gst_rate) || 0;
          gstInput.value = pGst;
          if (standardGsts.includes(pGst)) {
            gstPreset.value = String(pGst);
            gstInput.style.display = 'none';
          } else {
            gstPreset.value = 'custom';
            gstInput.style.display = 'block';
          }
          updateSingleIncl();
          this.recalculateTotals();
        }
      });

      gstPreset.addEventListener('change', () => {
        if (gstPreset.value === 'custom') {
          gstInput.style.display = 'block';
          gstInput.focus();
        } else {
          gstInput.style.display = 'none';
          gstInput.value = gstPreset.value;
        }
        updateSingleIncl();
        this.recalculateTotals();
      });

      gstInput.addEventListener('input', () => {
        let val = parseFloat(gstInput.value) || 0;
        if (val < 0) gstInput.value = 0;
        if (val > 100) gstInput.value = 100;
        updateSingleIncl();
        this.recalculateTotals();
      });

      priceInput.addEventListener('input', () => {
        updateSingleIncl();
        this.recalculateTotals();
      });

      singleInclInput.addEventListener('input', () => {
        const fullPrice = parseFloat(singleInclInput.value) || 0;
        const gst = parseFloat(gstInput.value) || 0;
        const baseRate = gst > 0 ? (fullPrice / (1 + gst / 100)) : fullPrice;
        priceInput.value = baseRate.toFixed(2);
        const gstVal = fullPrice - baseRate;
        singleBreakdown.textContent = `Base ₹${window.B2BCalc.formatINR(baseRate)} + GST ₹${window.B2BCalc.formatINR(gstVal)}`;
        this.recalculateTotals();
      });

      qtyInput.addEventListener('input', () => this.recalculateTotals());

      removeBtn.addEventListener('click', () => {
        row.remove();
        this.updateRowNumbers();
        this.recalculateTotals();
      });

      container.appendChild(row);
      this.updateRowNumbers();
      this.recalculateTotals();
    },

    getCurrentEditorItems() {
      const rows = document.querySelectorAll('#b2b-line-items-container .item-row');
      const items = [];

      rows.forEach((row, idx) => {
        const descEl = row.querySelector('.item-desc-input');
        const priceEl = row.querySelector('.item-price-input');
        const qtyEl = row.querySelector('.item-qty-input');
        const gstEl = row.querySelector('.item-gst-input');

        const name = descEl ? descEl.value.trim() : '';
        const unitPrice = parseFloat(priceEl ? priceEl.value : 0) || 0;
        const qty = parseFloat(qtyEl ? qtyEl.value : 0) || 0;
        const gstPercent = parseFloat(gstEl ? gstEl.value : 18) || 0;

        if (name && qty > 0) {
          const calc = window.B2BCalc.calculateItem({ unitPrice, qty, gstPercent });
          items.push({
            s_no: idx + 1,
            name,
            unitPrice,
            qty,
            gstPercent,
            taxable: calc.taxable,
            gstAmt: calc.gstAmt,
            total: calc.total,
            productTotal: calc.total
          });
        }
      });

      return items;
    },

    recalculateTotals() {
      const items = this.getCurrentEditorItems();
      const stateEl = document.getElementById('b2b-select-dealer-state');
      const freightEl = document.getElementById('b2b-inp-freight');

      const dealerState = stateEl ? stateEl.value : 'Telangana';
      const freight = freightEl ? parseFloat(freightEl.value) || 0 : 0;

      const calc = window.B2BCalc.calculateInvoice(items, dealerState, freight);

      // Update per-row calculated fields
      const rows = document.querySelectorAll('#b2b-line-items-container .item-row');
      rows.forEach((row, idx) => {
        const itemCalc = calc.items[idx];
        if (itemCalc) {
          const taxableInput = row.querySelector('.item-taxable-amt');
          const gstAmtInput = row.querySelector('.item-gst-amt');
          const totalAmtInput = row.querySelector('.item-total-amt');
          const singleInclInput = row.querySelector('.item-unit-incl-gst');
          const singleBreakdown = row.querySelector('.item-unit-breakdown');

          if (taxableInput) taxableInput.value = window.B2BCalc.formatINR(itemCalc.taxable);
          if (gstAmtInput) gstAmtInput.value = window.B2BCalc.formatINR(itemCalc.gstAmt);
          if (totalAmtInput) totalAmtInput.value = window.B2BCalc.formatINR(itemCalc.total);

          const unitPrice = parseFloat(row.querySelector('.item-price-input')?.value || 0);
          const gstInput = row.querySelector('.item-gst-input');
          const gstPercent = parseFloat(gstInput ? gstInput.value : 18) || 0;
          const singleFullPrice = unitPrice * (1 + gstPercent / 100);
          const singleGst = unitPrice * (gstPercent / 100);

          if (singleInclInput && document.activeElement !== singleInclInput) {
            singleInclInput.value = singleFullPrice.toFixed(2);
          }
          if (singleBreakdown) {
            singleBreakdown.textContent = `Base ₹${window.B2BCalc.formatINR(unitPrice)} + GST ₹${window.B2BCalc.formatINR(singleGst)}`;
          }
        }
      });

      // Update summary box
      const subtotalEl = document.getElementById('b2b-sum-taxable');
      const cgstEl = document.getElementById('b2b-sum-cgst');
      const sgstEl = document.getElementById('b2b-sum-sgst');
      const igstEl = document.getElementById('b2b-sum-igst');
      const freightSummaryEl = document.getElementById('b2b-sum-freight');
      const grandTotalEl = document.getElementById('b2b-sum-grand-total');
      const wordsEl = document.getElementById('b2b-sum-words');

      if (subtotalEl) subtotalEl.textContent = window.B2BCalc.formatINR(calc.taxableAmount - freight);
      if (cgstEl) cgstEl.textContent = window.B2BCalc.formatINR(calc.cgstAmount);
      if (sgstEl) sgstEl.textContent = window.B2BCalc.formatINR(calc.sgstAmount);
      if (igstEl) igstEl.textContent = window.B2BCalc.formatINR(calc.igstAmount);
      if (freightSummaryEl) freightSummaryEl.textContent = window.B2BCalc.formatINR(freight);
      if (grandTotalEl) grandTotalEl.textContent = window.B2BCalc.formatINR(calc.grandTotal);
      if (wordsEl) wordsEl.textContent = calc.amountInWords;

      // Show/hide CGST+SGST vs IGST rows based on state
      const rowCgst = document.getElementById('row-sum-cgst');
      const rowSgst = document.getElementById('row-sum-sgst');
      const rowIgst = document.getElementById('row-sum-igst');

      if (rowCgst && rowSgst && rowIgst) {
        if (calc.isIntraState) {
          rowCgst.style.display = 'flex';
          rowSgst.style.display = 'flex';
          rowIgst.style.display = 'none';
        } else {
          rowCgst.style.display = 'none';
          rowSgst.style.display = 'none';
          rowIgst.style.display = 'flex';
        }
      }

      return calc;
    },

    // -------------------------------------------------------------
    // Save Quotation / Generate PI
    // -------------------------------------------------------------
    getQuoteFormData() {
      const select = document.getElementById('b2b-select-dealer');
      const dealerId = select ? select.value : '';
      const dealer = this.dealers.find(d => d.id === dealerId);

      const items = this.getCurrentEditorItems();
      if (items.length === 0) {
        this.showToast('Please add at least one line item with valid quantity and price.', 'error');
        return null;
      }

      const stateEl = document.getElementById('b2b-select-dealer-state');
      const freightEl = document.getElementById('b2b-inp-freight');
      const gstinEl = document.getElementById('b2b-inp-gstin');
      const billEl = document.getElementById('b2b-inp-billing-addr');
      const shipEl = document.getElementById('b2b-inp-shipping-addr');
      const phoneEl = document.getElementById('b2b-inp-dealer-phone');
      const emailEl = document.getElementById('b2b-inp-dealer-email');
      const termsEl = document.getElementById('b2b-inp-payment-terms');
      const validityEl = document.getElementById('b2b-inp-validity');

      const dealerState = stateEl ? stateEl.value : 'Telangana';
      const freight = freightEl ? parseFloat(freightEl.value) || 0 : 0;
      const calc = window.B2BCalc.calculateInvoice(items, dealerState, freight);

      const dealerName = dealer ? dealer.company_name : 'SURYODHAYA ENTERPRISE';

      const bankSelect = document.getElementById('b2b-quote-select-bank');
      const selectedBankKey = bankSelect ? bankSelect.value : (window.B2BPdf.selectedBankKey || 'bank2');
      const selectedBrandKey = this.currentBrand || 'kenergy';

      return {
        dealer_id: dealerId || 'dlr_custom',
        dealer_name: dealerName,
        contact_person: dealer ? dealer.contact_person : 'Dealer Representative',
        phone: phoneEl ? phoneEl.value : '6301496054',
        email: emailEl ? emailEl.value : '',
        gstin: gstinEl ? gstinEl.value : '36BBNPP4464J1Z2',
        billing_address: billEl ? billEl.value : '',
        shipping_address: shipEl ? shipEl.value : (billEl ? billEl.value : ''),
        state: dealerState,
        subtotal: calc.subtotal,
        discount_total: calc.discountTotal,
        taxable_amount: calc.taxableAmount,
        cgst_amount: calc.cgstAmount,
        sgst_amount: calc.sgstAmount,
        igst_amount: calc.igstAmount,
        transport_charges: freight,
        total_amount: calc.grandTotal,
        payment_terms: termsEl ? termsEl.value : '100% Advance against PI',
        valid_until: validityEl ? validityEl.value : '17-Oct-26',
        brand_choice: selectedBrandKey,
        bank_choice: selectedBankKey,
        items: calc.items
      };
    },

    async saveQuotation(status = 'Draft') {
      const data = this.getQuoteFormData();
      if (!data) return;

      data.status = status;

      if (this.editingDocType === 'quote' && this.editingDocId) {
        data.id = this.editingDocId;
      }

      if (this.editingDocType === 'proforma' && this.editingDocId) {
        data.id = this.editingDocId;
        try {
          const res = await window.B2BApi.saveProformaInvoice(data);
          if (res && res.success) {
            this.showToast(`Proforma Invoice ${res.pi_number || ''} updated successfully!`, 'success');
            this.editingDocType = null;
            this.editingDocId = null;
            this.switchView('pi-list');
          }
        } catch (err) {
          this.showToast(err.message || 'Failed to update Proforma Invoice', 'error');
        }
        return;
      }

      try {
        const res = await window.B2BApi.saveQuote(data);
        if (res && res.success) {
          this.showToast(`Quotation ${res.quote_number || ''} saved successfully!`, 'success');
          this.editingDocType = null;
          this.editingDocId = null;
          this.switchView('quotes-list');
        }
      } catch (err) {
        this.showToast(err.message || 'Failed to save quotation', 'error');
      }
    },

    async generatePIFromCurrentQuote() {
      const quoteData = this.getQuoteFormData();
      if (!quoteData) return;

      const calc = window.B2BCalc.calculateInvoice(quoteData.items, quoteData.state, quoteData.transport_charges);

      const bankChoice = quoteData.bank_choice || 'bank2';
      const brandChoice = quoteData.brand_choice || this.currentBrand || 'kenergy';
      window.B2BPdf.selectedBankKey = bankChoice;
      window.B2BPdf.selectedBrandKey = brandChoice;
      const bank = window.B2BPdf.getBankDetails();

      const isKEnergy = brandChoice === 'kenergy';
      const companyName = isKEnergy ? 'KehanSri Energy (OPC) Private Limited' : 'KehanSri Solar';

      const piPayload = {
        dealer_id: quoteData.dealer_id,
        dealer_name: quoteData.dealer_name,
        gstin: quoteData.gstin,
        contact_person: quoteData.contact_person,
        phone: quoteData.phone,
        email: quoteData.email,
        billing_address: quoteData.billing_address,
        shipping_address: quoteData.shipping_address,
        state: quoteData.state,
        subtotal: calc.subtotal,
        taxable_amount: calc.taxableAmount,
        cgst_amount: calc.cgstAmount,
        sgst_amount: calc.sgstAmount,
        igst_amount: calc.igstAmount,
        transport_charges: calc.transportCharges,
        total_amount: calc.grandTotal,
        amount_in_words: calc.amountInWords,
        payment_terms: quoteData.payment_terms,
        delivery_terms: 'Ex-Warehouse Hyderabad, Dispatch within 3-4 working days',
        bank_name: bank.name,
        account_number: bank.accountNumber,
        ifsc_code: bank.ifsc,
        branch_address: bank.branch,
        company_name: companyName,
        company_gstin: '36AAMCK6275A1ZG',
        company_phone: '+91-9515914141',
        company_email: 'Kenergysales02@gmail.com',
        sales_contact: '9247561969',
        pi_date: '15-Oct-26',
        brand_choice: brandChoice,
        bank_choice: bankChoice,
        custom_logo_url: brandChoice === 'custom' ? (this.companyLogo || (this.companyConfig && this.companyConfig.company_logo) || null) : null,
        signature_url: this.companySignature || window.B2BPdf.customSignatureUrl || (typeof localStorage !== 'undefined' ? localStorage.getItem('b2b_custom_signature') : null),
        status: 'Issued',
        items: calc.items
      };

      try {
        const res = await window.B2BApi.saveProformaInvoice(piPayload);
        if (res && res.success) {
          piPayload.pi_number = res.pi_number || 'KE-26-27/CD/009';
          this.showToast(`Proforma Invoice ${piPayload.pi_number} Generated!`, 'success');
          this.openPIModal(piPayload);
        }
      } catch (err) {
        this.showToast(err.message || 'Failed to generate Proforma Invoice', 'error');
      }
    },

    // -------------------------------------------------------------
    // Exact PI Preview Modal
    // -------------------------------------------------------------
    openPIModal(piData) {
      this.activePI = piData;
      const modal = document.getElementById('b2b-pi-modal');
      const target = document.getElementById('pi-modal-render-container');
      const numLabel = document.getElementById('pi-modal-number-title');

      if (numLabel) numLabel.textContent = piData.pi_number || 'KE-26-27/CD/009';

      if (piData.custom_logo_url) {
        window.B2BPdf.customLogoUrl = piData.custom_logo_url;
        const optCustom = document.getElementById('opt-modal-brand-custom');
        if (optCustom) optCustom.style.display = '';
      }

      const brandKey = piData.brand_choice || (piData.custom_logo_url && piData.brand_choice === 'custom' ? 'custom' : (this.currentBrand || 'kenergy'));
      window.B2BPdf.selectedBrandKey = brandKey;
      const brandSelect = document.getElementById('select-pi-modal-brand');
      if (brandSelect) {
        brandSelect.value = brandKey;
      }

      const bankSelect = document.getElementById('select-pi-modal-bank');
      if (bankSelect) {
        bankSelect.value = piData.bank_choice || window.B2BPdf.selectedBankKey || 'bank2';
        window.B2BPdf.selectedBankKey = bankSelect.value;
      }

      if (piData.signature_url || this.companySignature) {
        window.B2BPdf.customSignatureUrl = piData.signature_url || this.companySignature;
      }
      const btnResetSig = document.getElementById('btn-modal-reset-signature');
      if (btnResetSig) {
        btnResetSig.style.display = (window.B2BPdf.customSignatureUrl || piData.signature_url) ? 'inline-flex' : 'none';
      }

      // Partner Brand Selection (Adani, Tata, Waaree, Rayzon, Polycab, Custom)
      const partnerBrandKey = piData.partner_brand || window.B2BPdf.selectedPartnerBrand || 'adani';
      window.B2BPdf.selectedPartnerBrand = partnerBrandKey;
      if (piData.custom_partner_logo) {
        window.B2BPdf.customPartnerLogoUrl = piData.custom_partner_logo;
      }
      const partnerSelect = document.getElementById('select-pi-partner-brand');
      if (partnerSelect) {
        partnerSelect.value = partnerBrandKey;
      }

      if (modal) modal.style.display = 'flex';
      if (target) window.B2BPdf.renderExactTemplate(piData, target);
    },

    async saveCurrentPI(options = { showToast: true }) {
      if (!this.activePI) return { success: false, error: 'No active Proforma Invoice' };

      const piData = { ...this.activePI };

      // Collect latest selections from modal toolbar
      const brandSelect = document.getElementById('select-pi-modal-brand');
      if (brandSelect) piData.brand_choice = brandSelect.value;

      const bankSelect = document.getElementById('select-pi-modal-bank');
      if (bankSelect) piData.bank_choice = bankSelect.value;

      const partnerSelect = document.getElementById('select-pi-partner-brand');
      if (partnerSelect) piData.partner_brand = partnerSelect.value;

      if (window.B2BPdf.customPartnerLogoUrl) {
        piData.custom_partner_logo = window.B2BPdf.customPartnerLogoUrl;
      }
      if (window.B2BPdf.customSignatureUrl) {
        piData.signature_url = window.B2BPdf.customSignatureUrl;
      }
      if (window.B2BPdf.customLogoUrl) {
        piData.custom_logo_url = window.B2BPdf.customLogoUrl;
      }

      // Mandatory updated specifications: 30-Year Warranty & ALMM Removed
      piData.warranty_years = '30';
      piData.remove_almm = true;

      const btnSave = document.getElementById('btn-save-pi-modal');
      if (btnSave) {
        btnSave.disabled = true;
        btnSave.innerHTML = '<span>⏳ Saving...</span>';
      }

      try {
        const res = await window.B2BApi.saveProformaInvoice(piData);
        if (res && res.success) {
          if (res.id) piData.id = res.id;
          if (res.pi_number) piData.pi_number = res.pi_number;
          this.activePI = piData;
          if (window.B2BPdf.currentPI) window.B2BPdf.currentPI = piData;

          if (options.showToast) {
            this.showToast(`Proforma Invoice ${piData.pi_number} successfully saved!`, 'success');
          }
          if (this.currentView === 'pi-list') {
            this.loadPIList();
          }
          return { success: true, pi: piData };
        } else {
          throw new Error((res && res.error) || 'Failed to save Proforma Invoice');
        }
      } catch (err) {
        console.error('Save PI failed', err);
        if (options.showToast) {
          this.showToast(err.message || 'Failed to save Proforma Invoice', 'error');
        }
        return { success: false, error: err.message };
      } finally {
        if (btnSave) {
          btnSave.disabled = false;
          btnSave.innerHTML = '<span>💾 Save</span>';
        }
      }
    },

    closePIModal() {
      const modal = document.getElementById('b2b-pi-modal');
      if (modal) modal.style.display = 'none';
      this.activePI = null;
    },

    // -------------------------------------------------------------
    // Dashboard & Lists View Rendering
    // -------------------------------------------------------------
    async refreshDashboard() {
      try {
        const res = await window.B2BApi.getStats();
        if (res && res.stats) {
          const s = res.stats;
          const totalValEl = document.getElementById('stat-total-val');
          const totalQuotesEl = document.getElementById('stat-total-quotes');
          const totalPiEl = document.getElementById('stat-total-pi');
          const totalDealersEl = document.getElementById('stat-total-dealers');

          if (totalValEl) totalValEl.textContent = window.B2BCalc.formatINR(s.total_value);
          if (totalQuotesEl) totalQuotesEl.textContent = s.total_quotes || 0;
          if (totalPiEl) totalPiEl.textContent = s.total_pi || 0;
          if (totalDealersEl) totalDealersEl.textContent = s.active_dealers || this.dealers.length || 2;
        }

        // Cache PIs & Quotes for dashboard filtering and export
        const pisRes = await window.B2BApi.getProformaInvoices();
        this.cachedDashPIs = (pisRes && pisRes.invoices) || [];

        const quotesRes = await window.B2BApi.getQuotes();
        this.cachedDashQuotes = (quotesRes && quotesRes.quotes) || [];

        // Apply filters & render dashboard table
        this.applyDashboardFilters();

        // Check and render pending approvals on dashboard
        await this.checkPendingApprovals();
      } catch (e) {
        console.error('Failed to refresh dashboard stats', e);
      }
    },

    setDashboardDatePreset(preset) {
      this.dashFilters.preset = preset;
      document.querySelectorAll('#b2b-portal-date-presets .btn-b2b-preset').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.preset === preset);
      });

      const now = new Date();
      const toYmd = (d) => {
        const year = d.getFullYear();
        const month = String(d.getMonth() + 1).padStart(2, '0');
        const day = String(d.getDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
      };

      const fromInput = document.getElementById('b2b-dash-from-date');
      const toInput = document.getElementById('b2b-dash-to-date');

      if (preset === 'all') {
        this.dashFilters.startDate = '';
        this.dashFilters.endDate = '';
        if (fromInput) fromInput.value = '';
        if (toInput) toInput.value = '';
      } else if (preset === 'today') {
        const todayStr = toYmd(now);
        this.dashFilters.startDate = todayStr;
        this.dashFilters.endDate = todayStr;
        if (fromInput) fromInput.value = todayStr;
        if (toInput) toInput.value = todayStr;
      } else if (preset === 'yesterday') {
        const yest = new Date(now);
        yest.setDate(yest.getDate() - 1);
        const yestStr = toYmd(yest);
        this.dashFilters.startDate = yestStr;
        this.dashFilters.endDate = yestStr;
        if (fromInput) fromInput.value = yestStr;
        if (toInput) toInput.value = yestStr;
      } else if (preset === 'last7') {
        const past7 = new Date(now);
        past7.setDate(past7.getDate() - 6);
        this.dashFilters.startDate = toYmd(past7);
        this.dashFilters.endDate = toYmd(now);
        if (fromInput) fromInput.value = this.dashFilters.startDate;
        if (toInput) toInput.value = this.dashFilters.endDate;
      } else if (preset === 'thisMonth') {
        const firstOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
        this.dashFilters.startDate = toYmd(firstOfMonth);
        this.dashFilters.endDate = toYmd(now);
        if (fromInput) fromInput.value = this.dashFilters.startDate;
        if (toInput) toInput.value = this.dashFilters.endDate;
      } else if (preset === 'custom') {
        if (fromInput) this.dashFilters.startDate = fromInput.value || '';
        if (toInput) this.dashFilters.endDate = toInput.value || '';
      }

      this.applyDashboardFilters();
    },

    handleDashboardCustomDate() {
      const fromInput = document.getElementById('b2b-dash-from-date');
      const toInput = document.getElementById('b2b-dash-to-date');
      this.dashFilters.startDate = fromInput ? fromInput.value : '';
      this.dashFilters.endDate = toInput ? toInput.value : '';
      this.dashFilters.preset = 'custom';

      document.querySelectorAll('#b2b-portal-date-presets .btn-b2b-preset').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.preset === 'custom');
      });

      this.applyDashboardFilters();
    },

    handleDashboardFilterChange() {
      const searchInput = document.getElementById('b2b-dash-search-input');
      const typeSelect = document.getElementById('b2b-dash-type-filter');

      this.dashFilters.search = (searchInput ? searchInput.value : '').toLowerCase().trim();
      this.dashFilters.type = typeSelect ? typeSelect.value : 'pi';

      this.applyDashboardFilters();
    },

    resetDashboardFilters() {
      this.dashFilters = {
        preset: 'all',
        startDate: '',
        endDate: '',
        type: 'pi',
        search: ''
      };

      const searchInput = document.getElementById('b2b-dash-search-input');
      const fromInput = document.getElementById('b2b-dash-from-date');
      const toInput = document.getElementById('b2b-dash-to-date');
      const typeSelect = document.getElementById('b2b-dash-type-filter');

      if (searchInput) searchInput.value = '';
      if (fromInput) fromInput.value = '';
      if (toInput) toInput.value = '';
      if (typeSelect) typeSelect.value = 'pi';

      document.querySelectorAll('#b2b-portal-date-presets .btn-b2b-preset').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.preset === 'all');
      });

      this.applyDashboardFilters();
      this.showToast('Dashboard filters reset.', 'info');
    },

    applyDashboardFilters() {
      const type = this.dashFilters.type || 'pi';
      const search = this.dashFilters.search || '';
      const startDate = this.dashFilters.startDate || '';
      const endDate = this.dashFilters.endDate || '';

      let items = [];
      if (type === 'pi') {
        items = (this.cachedDashPIs || []).map(pi => ({ ...pi, record_type: 'pi' }));
      } else if (type === 'quotes') {
        items = (this.cachedDashQuotes || []).map(q => ({ ...q, record_type: 'quote' }));
      } else {
        const pis = (this.cachedDashPIs || []).map(pi => ({ ...pi, record_type: 'pi' }));
        const quotes = (this.cachedDashQuotes || []).map(q => ({ ...q, record_type: 'quote' }));
        items = [...pis, ...quotes].sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
      }

      // Filter by Keyword
      if (search) {
        items = items.filter(it => {
          const num = it.pi_number || it.quote_number || '';
          const dealer = it.dealer_name || '';
          const gstin = it.gstin || '';
          const contact = it.contact_person || '';
          return (
            num.toLowerCase().includes(search) ||
            dealer.toLowerCase().includes(search) ||
            gstin.toLowerCase().includes(search) ||
            contact.toLowerCase().includes(search)
          );
        });
      }

      // Filter by Date
      if (startDate) {
        items = items.filter(it => {
          const d = (it.created_at || it.pi_date || '').slice(0, 10);
          return d ? d >= startDate : true;
        });
      }
      if (endDate) {
        items = items.filter(it => {
          const d = (it.created_at || it.pi_date || '').slice(0, 10);
          return d ? d <= endDate : true;
        });
      }

      this.filteredDashRecords = items;

      // Update Mini Metrics
      const countEl = document.getElementById('b2b-dash-filtered-count');
      const taxableEl = document.getElementById('b2b-dash-filtered-taxable');
      const totalEl = document.getElementById('b2b-dash-filtered-total');

      const sumTaxable = items.reduce((acc, it) => acc + Number(it.taxable_amount || it.subtotal || 0), 0);
      const sumTotal = items.reduce((acc, it) => acc + Number(it.total_amount || 0), 0);

      if (countEl) countEl.textContent = `${items.length} Records`;
      if (taxableEl) taxableEl.textContent = window.B2BCalc.formatINR(sumTaxable);
      if (totalEl) totalEl.textContent = window.B2BCalc.formatINR(sumTotal);

      // Render Recent Records Table
      const tbody = document.getElementById('b2b-dash-recent-pi-tbody');
      if (tbody) {
        if (items.length === 0) {
          tbody.innerHTML = '<tr><td colspan="6" class="text-center" style="color: #64748b; padding: 24px;">No commercial records match the selected date or search filter.</td></tr>';
        } else {
          tbody.innerHTML = items.slice(0, 10).map(it => {
            const isPI = it.record_type === 'pi';
            const docNum = isPI ? it.pi_number : it.quote_number;
            const badgeType = isPI ? '<span class="badge-status badge-confirmed" style="font-size: 10px; margin-left: 6px;">PI</span>' : '<span class="badge-status badge-sent" style="font-size: 10px; margin-left: 6px;">Quote</span>';
            const dateStr = (it.created_at || it.pi_date || '').slice(0, 10) || '—';
            const actionBtn = isPI
              ? `<button class="btn-primary btn-sm" onclick="window.B2BApp.viewPI('${it.id}')">View PI</button>`
              : `<button class="btn-secondary btn-sm" onclick="window.B2BApp.convertQuoteToPI('${it.id}')">Convert to PI</button>`;

            return `
              <tr>
                <td><strong>${docNum}</strong>${badgeType}</td>
                <td>${it.dealer_name || 'Dealer'}</td>
                <td>${dateStr}</td>
                <td style="font-weight: 700; color: #60a5fa;">${window.B2BCalc.formatINR(it.total_amount)}</td>
                <td><span class="badge-status ${it.status === 'Issued' || it.status === 'Payment Received' ? 'badge-confirmed' : 'badge-draft'}">${it.status || 'Active'}</span></td>
                <td>
                  ${actionBtn}
                  ${isPI ? `<button class="btn-success btn-sm" style="background: #25D366; border: none; margin-left: 4px;" onclick="window.B2BApp.quickWhatsAppPI('${it.id}')">WhatsApp</button>` : ''}
                </td>
              </tr>
            `;
          }).join('');
        }
      }
    },

    exportDashboardToExcel() {
      const items = this.filteredDashRecords || [];
      if (items.length === 0) {
        this.showToast('No filtered records found to export!', 'warning');
        return;
      }

      const escapeCsv = (str) => {
        if (str === null || str === undefined) return '""';
        const val = String(str).replace(/"/g, '""');
        return `"${val}"`;
      };

      const headers = [
        "Record Type", "Document #", "Date", "Dealer Name", "Contact Person",
        "Phone", "Email", "State", "GSTIN", "Taxable Base (INR)",
        "CGST (INR)", "SGST (INR)", "IGST (INR)", "Total Value (INR)", "Status", "Created By"
      ];

      const csvRows = [headers.join(",")];
      items.forEach(it => {
        const isPI = it.record_type === 'pi';
        const docNum = isPI ? it.pi_number : it.quote_number;
        const dateVal = (it.created_at || it.pi_date || '').slice(0, 10);

        csvRows.push([
          escapeCsv(isPI ? "Proforma Invoice (PI)" : "Commercial Quote"),
          escapeCsv(docNum),
          escapeCsv(dateVal),
          escapeCsv(it.dealer_name),
          escapeCsv(it.contact_person),
          escapeCsv(it.phone),
          escapeCsv(it.email),
          escapeCsv(it.state || "Telangana"),
          escapeCsv(it.gstin || "N/A"),
          escapeCsv(Number(it.taxable_amount || it.subtotal || 0)),
          escapeCsv(Number(it.cgst_amount || 0)),
          escapeCsv(Number(it.sgst_amount || 0)),
          escapeCsv(Number(it.igst_amount || 0)),
          escapeCsv(Number(it.total_amount || 0)),
          escapeCsv(it.status || "Active"),
          escapeCsv(it.created_by || "B2B Team")
        ].join(","));
      });

      const csvContent = "\uFEFF" + csvRows.join("\r\n");
      const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const fromDate = this.dashFilters.startDate || "All";
      const toDate = this.dashFilters.endDate || "All";
      const filename = `B2B_Commercial_Report_${fromDate}_to_${toDate}.csv`;

      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);

      this.showToast(`✅ Exported ${items.length} B2B records to Excel successfully!`, 'success');
    },

    printDashboardReport() {
      const items = this.filteredDashRecords || [];
      if (items.length === 0) {
        this.showToast('No records to print for current filter!', 'warning');
        return;
      }

      const companyName = "KehanSri Solar & K Energy Solutions";
      const filterRange = (this.dashFilters.startDate || this.dashFilters.endDate)
        ? `${this.dashFilters.startDate || 'Start'} to ${this.dashFilters.endDate || 'Today'}`
        : "All Time";

      let totalTaxable = 0;
      let totalTax = 0;
      let grandTotal = 0;

      items.forEach(it => {
        totalTaxable += Number(it.taxable_amount || it.subtotal || 0);
        totalTax += (Number(it.cgst_amount || 0) + Number(it.sgst_amount || 0) + Number(it.igst_amount || 0));
        grandTotal += Number(it.total_amount || 0);
      });

      const tableRows = items.map((it, idx) => {
        const isPI = it.record_type === 'pi';
        const docNum = isPI ? it.pi_number : it.quote_number;
        const typeBadge = isPI ? 'Proforma Invoice (PI)' : 'Commercial Quote';
        const dateVal = (it.created_at || it.pi_date || '').slice(0, 10) || '—';
        return `
          <tr style="background: ${idx % 2 === 0 ? '#ffffff' : '#f8fafc'};">
            <td style="font-weight: 700; color: #1e3a8a;">${docNum}</td>
            <td style="font-size: 10.5px; color: #64748b;">${typeBadge}</td>
            <td>${dateVal}</td>
            <td><strong>${it.dealer_name || 'Dealer'}</strong></td>
            <td style="font-family: monospace; font-size: 11px;">${it.gstin || 'N/A'}</td>
            <td style="text-align: right;">₹${Math.round(Number(it.taxable_amount || it.subtotal || 0)).toLocaleString('en-IN')}</td>
            <td style="text-align: right; color: #64748b;">₹${Math.round(Number(it.cgst_amount || 0) + Number(it.sgst_amount || 0) + Number(it.igst_amount || 0)).toLocaleString('en-IN')}</td>
            <td style="text-align: right; font-weight: 800; color: #059669;">₹${Math.round(Number(it.total_amount || 0)).toLocaleString('en-IN')}</td>
            <td><span style="background: #e0e7ff; color: #3730a3; padding: 2px 6px; border-radius: 4px; font-weight: 700; font-size: 10px;">${it.status || 'Active'}</span></td>
          </tr>
        `;
      }).join('');

      const printHtml = `
        <!DOCTYPE html>
        <html>
        <head>
          <title>B2B Commercial Report - ${companyName}</title>
          <style>
            body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif; margin: 0; padding: 20px; color: #0f172a; font-size: 11.5px; }
            .header-box { border-bottom: 2px solid #2563eb; padding-bottom: 12px; margin-bottom: 16px; display: flex; justify-content: space-between; align-items: flex-end; }
            .comp-title { font-size: 20px; font-weight: 800; color: #1e3a8a; }
            .report-title { font-size: 15px; font-weight: 700; color: #0f172a; margin-top: 4px; }
            .summary-cards { display: flex; gap: 12px; margin-bottom: 16px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px 14px; }
            .summary-card { flex: 1; }
            .card-lbl { font-size: 9.5px; font-weight: 700; color: #64748b; text-transform: uppercase; }
            .card-val { font-size: 14px; font-weight: 800; color: #0f172a; margin-top: 2px; }
            table { width: 100%; border-collapse: collapse; margin-bottom: 20px; }
            th { background: #1e293b; color: #ffffff; font-weight: 700; text-align: left; padding: 7px 9px; font-size: 10.5px; }
            td { padding: 7px 9px; border-bottom: 1px solid #e2e8f0; font-size: 11px; }
            .total-row td { font-weight: 800; background: #eff6ff; border-top: 2px solid #2563eb; border-bottom: 2px solid #2563eb; }
            @media print { .no-print { display: none !important; } body { padding: 0; } }
          </style>
        </head>
        <body>
          <div class="no-print" style="margin-bottom: 16px; display: flex; justify-content: space-between; align-items: center; background: #eff6ff; padding: 10px 16px; border-radius: 6px;">
            <div><strong>🖨️ Print Preview Mode</strong> &bull; Click Print or press Ctrl+P / Cmd+P</div>
            <button onclick="window.print()" style="background: #2563eb; color: #fff; border: none; padding: 6px 14px; border-radius: 4px; font-weight: bold; cursor: pointer;">Print / Save PDF</button>
          </div>
          <div class="header-box">
            <div>
              <div class="comp-title">🏢 ${companyName}</div>
              <div class="report-title">B2B Commercial Activity &amp; Invoices Report</div>
              <div style="color: #64748b; font-size: 11px; margin-top: 2px;">Filter Range: <strong>${filterRange}</strong></div>
            </div>
            <div style="text-align: right; color: #64748b; font-size: 11px;">
              <div>Generated: ${new Date().toLocaleString('en-IN')}</div>
              <div>Portal: B2B Commercial Desk</div>
            </div>
          </div>
          <div class="summary-cards">
            <div class="summary-card"><div class="card-lbl">Total Records</div><div class="card-val">${items.length}</div></div>
            <div class="summary-card"><div class="card-lbl">Taxable Base</div><div class="card-val" style="color: #2563eb;">₹${Math.round(totalTaxable).toLocaleString('en-IN')}</div></div>
            <div class="summary-card"><div class="card-lbl">Total GST Base</div><div class="card-val" style="color: #7c3aed;">₹${Math.round(totalTax).toLocaleString('en-IN')}</div></div>
            <div class="summary-card"><div class="card-lbl">Gross Value</div><div class="card-val" style="color: #059669;">₹${Math.round(grandTotal).toLocaleString('en-IN')}</div></div>
          </div>
          <table>
            <thead>
              <tr>
                <th>Doc #</th><th>Type</th><th>Date</th><th>Dealer</th><th>GSTIN</th>
                <th style="text-align: right;">Taxable Base</th><th style="text-align: right;">GST</th><th style="text-align: right;">Total Amount</th><th>Status</th>
              </tr>
            </thead>
            <tbody>
              ${tableRows}
              <tr class="total-row">
                <td colspan="5">TOTAL SUMMARY (${items.length} Records)</td>
                <td style="text-align: right;">₹${Math.round(totalTaxable).toLocaleString('en-IN')}</td>
                <td style="text-align: right;">₹${Math.round(totalTax).toLocaleString('en-IN')}</td>
                <td style="text-align: right; color: #059669;">₹${Math.round(grandTotal).toLocaleString('en-IN')}</td>
                <td></td>
              </tr>
            </tbody>
          </table>
          <script>setTimeout(function() { window.print(); }, 400);</script>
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
    },

    exportQuotesToExcel() {
      const quotes = this.cachedDashQuotes || [];
      if (quotes.length === 0) {
        this.showToast('No quotations available to export!', 'warning');
        return;
      }
      const escapeCsv = (str) => {
        if (str === null || str === undefined) return '""';
        return `"${String(str).replace(/"/g, '""')}"`;
      };
      const headers = ["Quote #", "Dealer Name", "State", "Taxable Value (INR)", "CGST (INR)", "SGST (INR)", "IGST (INR)", "Total Value (INR)", "Status", "Date"];
      const rows = [headers.join(",")];
      quotes.forEach(q => {
        rows.push([
          escapeCsv(q.quote_number),
          escapeCsv(q.dealer_name),
          escapeCsv(q.state || "Telangana"),
          escapeCsv(Number(q.taxable_amount || q.subtotal || 0)),
          escapeCsv(Number(q.cgst_amount || 0)),
          escapeCsv(Number(q.sgst_amount || 0)),
          escapeCsv(Number(q.igst_amount || 0)),
          escapeCsv(Number(q.total_amount || 0)),
          escapeCsv(q.status || "Draft"),
          escapeCsv((q.created_at || '').slice(0, 10))
        ].join(","));
      });
      const blob = new Blob(["\uFEFF" + rows.join("\r\n")], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `B2B_Quotes_Export_${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      this.showToast(`✅ Exported ${quotes.length} commercial quotes to Excel!`, 'success');
    },

    printQuotesList() {
      const quotes = this.cachedDashQuotes || [];
      if (quotes.length === 0) {
        this.showToast('No quotations to print!', 'warning');
        return;
      }
      this.dashFilters.type = 'quotes';
      this.applyDashboardFilters();
      this.printDashboardReport();
    },

    exportPIsToExcel() {
      const pis = this.cachedDashPIs || [];
      if (pis.length === 0) {
        this.showToast('No Proforma Invoices available to export!', 'warning');
        return;
      }
      const escapeCsv = (str) => {
        if (str === null || str === undefined) return '""';
        return `"${String(str).replace(/"/g, '""')}"`;
      };
      const headers = ["PI Number", "Quote Ref", "Dealer Name", "GSTIN", "Bank Account", "Taxable Base (INR)", "CGST (INR)", "SGST (INR)", "IGST (INR)", "Total Value (INR)", "Status", "Date"];
      const rows = [headers.join(",")];
      pis.forEach(pi => {
        rows.push([
          escapeCsv(pi.pi_number),
          escapeCsv(pi.quote_number || "Direct PI"),
          escapeCsv(pi.dealer_name),
          escapeCsv(pi.gstin || "N/A"),
          escapeCsv(pi.bank_name || "ICICI Bank"),
          escapeCsv(Number(pi.taxable_amount || 0)),
          escapeCsv(Number(pi.cgst_amount || 0)),
          escapeCsv(Number(pi.sgst_amount || 0)),
          escapeCsv(Number(pi.igst_amount || 0)),
          escapeCsv(Number(pi.total_amount || 0)),
          escapeCsv(pi.status || "Issued"),
          escapeCsv((pi.created_at || pi.pi_date || '').slice(0, 10))
        ].join(","));
      });
      const blob = new Blob(["\uFEFF" + rows.join("\r\n")], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `B2B_Proforma_Invoices_Export_${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      this.showToast(`✅ Exported ${pis.length} Proforma Invoices to Excel!`, 'success');
    },

    printPIsList() {
      const pis = this.cachedDashPIs || [];
      if (pis.length === 0) {
        this.showToast('No Proforma Invoices to print!', 'warning');
        return;
      }
      this.dashFilters.type = 'pi';
      this.applyDashboardFilters();
      this.printDashboardReport();
    },

    // -------------------------------------------------------------
    // Executive Unified Hub (B2C & B2B Master Single-Pane)
    // -------------------------------------------------------------
    async loadExecutiveHub() {
      try {
        const res = await window.B2BApi.getUnifiedStats();
        if (!res || !res.success) {
          console.warn('Could not load unified executive stats', res);
          return;
        }

        this.unifiedData = res;
        this.renderExecutiveHub(res);
      } catch (err) {
        console.error('Error in loadExecutiveHub:', err);
      }
    },

    renderExecutiveHub(data) {
      if (!data) return;

      const u = data.unified || {};
      const b2c = data.b2c || {};
      const b2b = data.b2b || {};

      // 1. KPI Cards
      const totalRevEl = document.getElementById('b2b-exec-stat-total-rev');
      const totalQuotesEl = document.getElementById('b2b-exec-stat-total-quotes');
      const b2cRevEl = document.getElementById('b2b-exec-stat-b2c-rev');
      const b2cKwEl = document.getElementById('b2b-exec-stat-b2c-kw');
      const b2cNetEl = document.getElementById('b2b-exec-stat-b2c-net');
      const b2bRevEl = document.getElementById('b2b-exec-stat-b2b-rev');
      const b2bPiValEl = document.getElementById('b2b-exec-stat-b2b-pi-val');
      const b2bDealersEl = document.getElementById('b2b-exec-stat-dealers');
      const subsidiesEl = document.getElementById('b2b-exec-stat-subsidies');

      if (totalRevEl) totalRevEl.textContent = window.B2BCalc.formatINR(u.totalRevenue || 0);
      if (totalQuotesEl) totalQuotesEl.textContent = u.totalQuotes || 0;
      if (b2cRevEl) b2cRevEl.textContent = window.B2BCalc.formatINR(u.b2cRevenue || 0);
      if (b2cKwEl) b2cKwEl.textContent = b2c.totalKw || 0;
      if (b2cNetEl) b2cNetEl.textContent = window.B2BCalc.formatINR(b2c.totalNetRevenue || 0);
      if (b2bRevEl) b2bRevEl.textContent = window.B2BCalc.formatINR(u.b2bRevenue || 0);
      if (b2bPiValEl) b2bPiValEl.textContent = window.B2BCalc.formatINR(u.b2bPiValue || 0);
      if (b2bDealersEl) b2bDealersEl.textContent = u.totalDealers || b2b.activeDealers || 0;
      if (subsidiesEl) subsidiesEl.textContent = window.B2BCalc.formatINR(b2c.totalSubsidy || 0);

      // 2. Division Split Progress Bar
      const b2cShareEl = document.getElementById('b2b-exec-b2c-share');
      const b2cSplitRevEl = document.getElementById('b2b-exec-b2c-split-rev');
      const b2bShareEl = document.getElementById('b2b-exec-b2b-share');
      const b2bSplitRevEl = document.getElementById('b2b-exec-b2b-split-rev');
      const b2cBarEl = document.getElementById('b2b-exec-b2c-bar');
      const b2bBarEl = document.getElementById('b2b-exec-b2b-bar');

      const b2cShare = u.b2cShare || 0;
      const b2bShare = u.b2bShare || 0;
      if (b2cShareEl) b2cShareEl.textContent = `${b2cShare}%`;
      if (b2cSplitRevEl) b2cSplitRevEl.textContent = window.B2BCalc.formatINR(u.b2cRevenue || 0);
      if (b2bShareEl) b2bShareEl.textContent = `${b2bShare}%`;
      if (b2bSplitRevEl) b2bSplitRevEl.textContent = window.B2BCalc.formatINR(u.b2bRevenue || 0);

      if (b2cBarEl) b2cBarEl.style.width = `${Math.max(4, b2cShare)}%`;
      if (b2bBarEl) b2bBarEl.style.width = `${Math.max(4, b2bShare)}%`;

      // 3. Left: B2C Details
      const b2cCntEl = document.getElementById('b2b-exec-b2c-cnt');
      const b2cAvgKwEl = document.getElementById('b2b-exec-b2c-avg-kw');
      const b2cRepsEl = document.getElementById('b2b-exec-b2c-reps-cnt');
      if (b2cCntEl) b2cCntEl.textContent = b2c.totalQuotes || 0;
      if (b2cAvgKwEl) b2cAvgKwEl.textContent = `${b2c.avgKw || 0} kW`;
      if (b2cRepsEl) b2cRepsEl.textContent = (b2c.salesReps || []).length;

      const b2cTbody = document.getElementById('b2b-exec-b2c-table-body');
      if (b2cTbody) {
        const quotes = b2c.recentQuotes || [];
        if (quotes.length === 0) {
          b2cTbody.innerHTML = '<tr><td colspan="5" style="text-align: center; color: #64748b; padding: 20px;">No B2C residential proposals found.</td></tr>';
        } else {
          b2cTbody.innerHTML = quotes.map(q => `
            <tr>
              <td><strong style="color: #fb923c;">${q.quote_number || q.id}</strong></td>
              <td>
                <div style="font-weight: 600; color: #fff;">${q.client_name || 'Customer'}</div>
                <div style="font-size: 0.72rem; color: #94a3b8;">${q.client_address || ''}</div>
              </td>
              <td><span style="font-weight: 700; color: #38bdf8;">${q.kw_capacity || 0} kW</span></td>
              <td style="font-weight: 700; color: #34d399;">${window.B2BCalc.formatINR(q.total_cost || 0)}</td>
              <td><span class="b2b-role-badge" style="background: rgba(249,115,22,0.15); color: #fb923c;">${q.sales_rep || 'Direct'}</span></td>
            </tr>
          `).join('');
        }
      }

      // 4. Right: B2B Details
      const b2bCntEl = document.getElementById('b2b-exec-b2b-cnt');
      const b2bPiCntEl = document.getElementById('b2b-exec-b2b-pi-cnt');
      const b2bDealersCntEl = document.getElementById('b2b-exec-b2b-dealers-cnt');
      if (b2bCntEl) b2bCntEl.textContent = b2b.totalQuotes || 0;
      if (b2bPiCntEl) b2bPiCntEl.textContent = b2b.totalPIs || 0;
      if (b2bDealersCntEl) b2bDealersCntEl.textContent = b2b.activeDealers || 0;

      const b2bTbody = document.getElementById('b2b-exec-b2b-table-body');
      if (b2bTbody) {
        const pis = b2b.recentPIs || [];
        const quotes = b2b.recentQuotes || [];
        const combinedB2B = [...pis, ...quotes].slice(0, 6);

        if (combinedB2B.length === 0) {
          b2bTbody.innerHTML = '<tr><td colspan="5" style="text-align: center; color: #64748b; padding: 20px;">No B2B items found.</td></tr>';
        } else {
          b2bTbody.innerHTML = combinedB2B.map(item => {
            const isPI = !!item.pi_number;
            const ref = item.pi_number || item.quote_number || item.id;
            const status = item.status || (isPI ? 'Confirmed' : 'Draft');
            return `
              <tr>
                <td><strong style="color: ${isPI ? '#34d399' : '#60a5fa'};">${ref}</strong></td>
                <td>
                  <div style="font-weight: 600; color: #fff;">${item.dealer_name || 'Dealer'}</div>
                  <div style="font-size: 0.72rem; color: #94a3b8;">${item.gstin ? 'GST: ' + item.gstin : (isPI ? 'Official PI' : 'Commercial Quote')}</div>
                </td>
                <td style="font-weight: 700; color: #60a5fa;">${window.B2BCalc.formatINR(item.total_amount || 0)}</td>
                <td><span class="badge-status ${isPI ? 'badge-confirmed' : 'badge-draft'}">${status}</span></td>
                <td>
                  ${isPI 
                    ? `<button class="btn-primary btn-sm" style="padding: 2px 8px; font-size: 0.72rem;" onclick="window.B2BApp.viewPI('${item.id}')">View PI</button>`
                    : `<button class="btn-secondary btn-sm" style="padding: 2px 8px; font-size: 0.72rem;" onclick="window.B2BApp.switchView('quotes-list')">Inspect</button>`}
                </td>
              </tr>
            `;
          }).join('');
        }
      }

      // 5. Timeline Activity Stream
      this.renderExecutiveTimeline('all');
    },

    renderExecutiveTimeline(filter = 'all') {
      const tbody = document.getElementById('b2b-exec-timeline-body');
      if (!tbody) return;

      const items = (this.unifiedData && this.unifiedData.timeline) || [];
      const filtered = filter === 'all' ? items : items.filter(it => it.type === filter);

      if (filtered.length === 0) {
        tbody.innerHTML = '<tr><td colspan="8" style="text-align: center; color: #64748b; padding: 24px;">No transactions recorded for this filter.</td></tr>';
        return;
      }

      tbody.innerHTML = filtered.map(item => {
        let badgeHtml = '';
        if (item.type === 'b2c') {
          badgeHtml = '<span class="badge-status" style="background: rgba(249, 115, 22, 0.2); color: #fb923c; border: 1px solid rgba(249, 115, 22, 0.4);">☀️ B2C Residential</span>';
        } else if (item.type === 'b2b_pi') {
          badgeHtml = '<span class="badge-status" style="background: rgba(16, 185, 129, 0.2); color: #34d399; border: 1px solid rgba(16, 185, 129, 0.4);">📑 Proforma Invoice</span>';
        } else {
          badgeHtml = '<span class="badge-status" style="background: rgba(59, 130, 246, 0.2); color: #60a5fa; border: 1px solid rgba(59, 130, 246, 0.4);">🏢 B2B Commercial</span>';
        }

        const dateStr = (item.date || '').replace('T', ' ').substring(0, 16);

        return `
          <tr>
            <td>${badgeHtml}</td>
            <td><strong>${item.number || item.id}</strong></td>
            <td><strong style="color: #fff;">${item.title || 'Client'}</strong></td>
            <td style="color: #94a3b8; font-size: 0.8rem;">${item.subtitle || '-'}</td>
            <td style="font-weight: 700; color: #f8fafc;">${window.B2BCalc.formatINR(item.amount || 0)}</td>
            <td><span class="b2b-role-badge" style="font-size: 0.72rem;">${item.creator || 'Admin'}</span></td>
            <td style="color: #94a3b8; font-size: 0.78rem;">${dateStr}</td>
            <td><span class="badge-status badge-confirmed">${item.status || 'Active'}</span></td>
          </tr>
        `;
      }).join('');
    },

    async loadQuotesList() {
      const tbody = document.getElementById('b2b-quotes-table-tbody');
      if (!tbody) return;

      tbody.innerHTML = '<tr><td colspan="7" class="text-center" style="padding: 20px;">Loading quotations...</td></tr>';

      try {
        const res = await window.B2BApi.getQuotes();
        const quotes = (res && res.quotes) || [];
        const user = window.B2BAuth.currentUser;
        const role = user ? user.role : 'b2b_executive';

        if (quotes.length === 0) {
          tbody.innerHTML = '<tr><td colspan="7" class="text-center" style="color: #64748b; padding: 24px;">No quotations found. Click "➕ New Quote" to generate your first dealer quote.</td></tr>';
          return;
        }

        tbody.innerHTML = quotes.map(q => {
          let statusBadge = 'badge-draft';
          if (q.status === 'Sent') statusBadge = 'badge-sent';
          if (q.status === 'PI Generated' || q.status === 'Confirmed') statusBadge = 'badge-confirmed';

          let statusHtml = '';
          if (q.is_cancelled) {
            statusHtml = '<span class="badge-status badge-cancelled">Cancelled</span>';
          } else {
            statusHtml = `<span class="badge-status ${statusBadge}">${q.status}</span>`;
            if (q.edit_permission_status === 'requested') {
              statusHtml += ` <span class="badge-status badge-edit-requested" title="Edit Requested">Edit Requested</span>`;
            } else if (q.edit_permission_status === 'approved') {
              statusHtml += ` <span class="badge-status badge-edit-approved" title="Edit Approved">Edit Approved</span>`;
            }
          }

          let actionsHtml = '';
          // 1. Generate PI (available to all roles if not cancelled)
          if (!q.is_cancelled) {
            actionsHtml += `<button class="btn-primary btn-sm" onclick="window.B2BApp.convertQuoteToPI('${q.id}')">Generate PI</button> `;
          }

          // 2. Role specific actions
          if (role === 'b2b_executive') {
            if (q.is_cancelled) {
              actionsHtml += `<span style="font-size: 0.75rem; color: #f87171;">Cancelled</span> `;
            } else if (q.edit_permission_status === 'approved') {
              actionsHtml += `<button class="btn-secondary btn-sm" style="color: #34d399; border-color: rgba(52, 211, 153, 0.4);" onclick="window.B2BApp.editQuote('${q.id}')">Edit</button> `;
            } else if (q.edit_permission_status === 'requested') {
              actionsHtml += `<span style="font-size: 0.75rem; color: #fb923c; padding: 4px;">Pending Approval</span> `;
            } else {
              actionsHtml += `<button class="btn-secondary btn-sm" onclick="window.B2BApp.openRequestEditModal('quote', '${q.id}', '${q.quote_number}')">Request Edit</button> `;
            }
            actionsHtml += `<button class="btn-secondary btn-sm" onclick="window.B2BApp.cloneQuote('${q.id}')" title="Clone quote">Duplicate</button>`;
          } else if (role === 'b2b_manager') {
            if (q.is_cancelled) {
              actionsHtml += `<span style="font-size: 0.75rem; color: #f87171;">Cancelled</span> `;
            } else {
              actionsHtml += `<button class="btn-secondary btn-sm" onclick="window.B2BApp.editQuote('${q.id}')">Edit</button> `;
              if (q.edit_permission_status === 'requested') {
                actionsHtml += `<button class="btn-secondary btn-sm" style="color: #fb923c; border-color: rgba(249, 115, 22, 0.5);" onclick="window.B2BApp.openReviewEditModal('quote', '${q.id}', '${q.quote_number}', '${q.edit_requested_by || ''}', '${q.edit_requested_at || ''}', '${(q.edit_reason || '').replace(/'/g, "\\'")}')">Review Edit</button> `;
              }
              actionsHtml += `<button class="btn-secondary btn-sm" style="color: #f87171;" onclick="window.B2BApp.openCancelDocModal('quote', '${q.id}', '${q.quote_number}')">Cancel</button> `;
              actionsHtml += `<button class="btn-secondary btn-sm" onclick="window.B2BApp.cloneQuote('${q.id}')">Duplicate</button>`;
            }
          } else {
            // Admin
            if (q.is_cancelled) {
              actionsHtml += `<button class="btn-secondary btn-sm" style="color: #38bdf8;" onclick="window.B2BApp.uncancelDoc('quote', '${q.id}')">Restore</button> `;
            } else {
              actionsHtml += `<button class="btn-secondary btn-sm" onclick="window.B2BApp.editQuote('${q.id}')">Edit</button> `;
              if (q.edit_permission_status === 'requested') {
                actionsHtml += `<button class="btn-secondary btn-sm" style="color: #fb923c; border-color: rgba(249, 115, 22, 0.5);" onclick="window.B2BApp.openReviewEditModal('quote', '${q.id}', '${q.quote_number}', '${q.edit_requested_by || ''}', '${q.edit_requested_at || ''}', '${(q.edit_reason || '').replace(/'/g, "\\'")}')">Review Edit</button> `;
              }
              actionsHtml += `<button class="btn-secondary btn-sm" style="color: #f87171;" onclick="window.B2BApp.openCancelDocModal('quote', '${q.id}', '${q.quote_number}')">Cancel</button> `;
              actionsHtml += `<button class="btn-secondary btn-sm" onclick="window.B2BApp.cloneQuote('${q.id}')">Duplicate</button> `;
            }
            actionsHtml += `<button class="btn-secondary btn-sm" onclick="window.B2BApp.deleteQuote('${q.id}')" style="color: #ef4444;">Delete</button>`;
          }

          return `
            <tr>
              <td><strong>${q.quote_number}</strong></td>
              <td>${q.dealer_name}</td>
              <td>${q.state || 'Telangana'}</td>
              <td class="text-right tabular-nums">${window.B2BCalc.formatINR(q.taxable_amount)}</td>
              <td class="text-right tabular-nums" style="font-weight: 700; color: #60a5fa;">${window.B2BCalc.formatINR(q.total_amount)}</td>
              <td>${statusHtml}</td>
              <td style="white-space: nowrap;">${actionsHtml}</td>
            </tr>
          `;
        }).join('');
      } catch (e) {
        tbody.innerHTML = `<tr><td colspan="7" class="text-center" style="color: #ef4444;">Failed to load quotations.</td></tr>`;
      }
    },

    async loadPIList() {
      const tbody = document.getElementById('b2b-pi-table-tbody');
      if (!tbody) return;

      tbody.innerHTML = '<tr><td colspan="8" class="text-center" style="padding: 20px;">Loading Proforma Invoices...</td></tr>';

      try {
        const res = await window.B2BApi.getProformaInvoices();
        const pis = (res && res.invoices) || [];
        const user = window.B2BAuth.currentUser;
        const role = user ? user.role : 'b2b_executive';

        if (pis.length === 0) {
          tbody.innerHTML = '<tr><td colspan="8" class="text-center" style="color: #64748b; padding: 24px;">No Proforma Invoices available.</td></tr>';
          return;
        }

        tbody.innerHTML = pis.map(pi => {
          // 1. Business Status HTML
          let bizStatusHtml = '';
          if (pi.is_cancelled) {
            bizStatusHtml = `<span class="badge-status badge-cancelled">Cancelled</span>`;
          } else if (role === 'admin' || role === 'b2b_manager') {
            bizStatusHtml = `
              <select class="form-control" style="font-size: 0.76rem; padding: 3px 6px; width: auto;" onchange="window.B2BApp.changePIStatus('${pi.id}', this.value)">
                <option value="Issued" ${pi.status === 'Issued' ? 'selected' : ''}>Issued</option>
                <option value="Payment Received" ${pi.status === 'Payment Received' ? 'selected' : ''}>Payment Received</option>
                <option value="Dispatched" ${pi.status === 'Dispatched' ? 'selected' : ''}>Dispatched</option>
                <option value="Cancelled" ${pi.status === 'Cancelled' ? 'selected' : ''}>Cancelled</option>
              </select>
            `;
          } else {
            let badgeClass = 'badge-confirmed';
            if (pi.status === 'Payment Received') badgeClass = 'badge-confirmed';
            if (pi.status === 'Dispatched') badgeClass = 'badge-sent';
            bizStatusHtml = `<span class="badge-status ${badgeClass}">${pi.status || 'Issued'}</span>`;
          }

          // 2. Edit Access Status HTML
          let editAccessHtml = '';
          if (pi.is_cancelled) {
            editAccessHtml = `<span style="font-size: 0.74rem; color: #94a3b8;">Locked</span>`;
          } else if (pi.edit_permission_status === 'requested') {
            editAccessHtml = `<span class="badge-status badge-edit-requested">Requested</span>`;
          } else if (pi.edit_permission_status === 'approved') {
            editAccessHtml = `<span class="badge-status badge-edit-approved">Approved</span>`;
          } else if (pi.edit_permission_status === 'rejected') {
            editAccessHtml = `<span class="badge-status badge-edit-rejected">Rejected</span>`;
          } else {
            editAccessHtml = `<span style="font-size: 0.74rem; color: #64748b;">Standard</span>`;
          }

          // 3. Actions
          let actionsHtml = `
            <button class="btn-primary btn-sm" onclick="window.B2BApp.viewPI('${pi.id}')">View / Print PI</button>
            <button class="btn-success btn-sm" style="background: #25D366; border: none;" onclick="window.B2BApp.quickWhatsAppPI('${pi.id}')">WhatsApp</button>
          `;

          if (role === 'b2b_executive') {
            if (!pi.is_cancelled) {
              if (pi.edit_permission_status === 'approved') {
                actionsHtml += ` <button class="btn-secondary btn-sm" style="color: #34d399;" onclick="window.B2BApp.editPI('${pi.id}')">Edit</button>`;
              } else if (pi.edit_permission_status === 'requested') {
                actionsHtml += ` <span style="font-size: 0.75rem; color: #fb923c; padding: 4px;">Wait Approval</span>`;
              } else {
                actionsHtml += ` <button class="btn-secondary btn-sm" onclick="window.B2BApp.openRequestEditModal('proforma', '${pi.id}', '${pi.pi_number}')">Request Edit</button>`;
              }
            }
          } else if (role === 'b2b_manager') {
            if (!pi.is_cancelled) {
              actionsHtml += ` <button class="btn-secondary btn-sm" onclick="window.B2BApp.editPI('${pi.id}')">Edit</button>`;
              if (pi.edit_permission_status === 'requested') {
                actionsHtml += ` <button class="btn-secondary btn-sm" style="color: #fb923c;" onclick="window.B2BApp.openReviewEditModal('proforma', '${pi.id}', '${pi.pi_number}', '${pi.edit_requested_by || ''}', '${pi.edit_requested_at || ''}', '${(pi.edit_reason || '').replace(/'/g, "\\'")}')">Review Edit</button>`;
              }
              actionsHtml += ` <button class="btn-secondary btn-sm" style="color: #f87171;" onclick="window.B2BApp.openCancelDocModal('proforma', '${pi.id}', '${pi.pi_number}')">Cancel</button>`;
            }
          } else {
            // Admin
            if (pi.is_cancelled) {
              actionsHtml += ` <button class="btn-secondary btn-sm" style="color: #38bdf8;" onclick="window.B2BApp.uncancelDoc('proforma', '${pi.id}')">Restore</button>`;
            } else {
              actionsHtml += ` <button class="btn-secondary btn-sm" onclick="window.B2BApp.editPI('${pi.id}')">Edit</button>`;
              if (pi.edit_permission_status === 'requested') {
                actionsHtml += ` <button class="btn-secondary btn-sm" style="color: #fb923c;" onclick="window.B2BApp.openReviewEditModal('proforma', '${pi.id}', '${pi.pi_number}', '${pi.edit_requested_by || ''}', '${pi.edit_requested_at || ''}', '${(pi.edit_reason || '').replace(/'/g, "\\'")}')">Review Edit</button>`;
              }
              actionsHtml += ` <button class="btn-secondary btn-sm" style="color: #f87171;" onclick="window.B2BApp.openCancelDocModal('proforma', '${pi.id}', '${pi.pi_number}')">Cancel</button>`;
            }
            actionsHtml += ` <button class="btn-secondary btn-sm" onclick="window.B2BApp.deletePI('${pi.id}')" style="color: #ef4444;">Delete</button>`;
          }

          return `
            <tr>
              <td><strong>${pi.pi_number}</strong></td>
              <td>${pi.dealer_name}</td>
              <td>${pi.gstin || '-'}</td>
              <td>${pi.pi_date || '15-Oct-26'}</td>
              <td class="text-right tabular-nums" style="font-weight: 700; color: #60a5fa;">${window.B2BCalc.formatINR(pi.total_amount)}</td>
              <td>${bizStatusHtml}</td>
              <td>${editAccessHtml}</td>
              <td style="white-space: nowrap;">${actionsHtml}</td>
            </tr>
          `;
        }).join('');
      } catch (e) {
        tbody.innerHTML = `<tr><td colspan="8" class="text-center" style="color: #ef4444;">Failed to load PI list.</td></tr>`;
      }
    },

    async viewPI(id) {
      try {
        const res = await window.B2BApi.getProformaInvoice(id);
        if (res && res.invoice) {
          this.openPIModal(res.invoice);
        } else {
          this.showToast('Proforma Invoice not found', 'error');
        }
      } catch (e) {
        this.showToast('Failed to load PI', 'error');
      }
    },

    async quickWhatsAppPI(id) {
      try {
        const res = await window.B2BApi.getProformaInvoice(id);
        if (res && res.invoice) {
          window.B2BPdf.shareViaWhatsApp(res.invoice);
        }
      } catch (e) {
        this.showToast('Failed to generate WhatsApp link', 'error');
      }
    },

    async changePIStatus(id, newStatus) {
      if (newStatus === 'Cancelled') {
        this.openCancelDocModal('proforma', id, id);
        return;
      }
      try {
        await window.B2BApi.updatePIStatus(id, newStatus);
        this.showToast(`PI status updated to "${newStatus}"`, 'success');
      } catch (e) {
        this.showToast('Failed to update status', 'error');
      }
    },

    async editQuote(id) {
      try {
        const res = await window.B2BApi.getQuote(id);
        if (res && res.quote) {
          const q = res.quote;
          const items = typeof q.items === 'string' ? JSON.parse(q.items) : (q.items || []);

          this.editingDocType = 'quote';
          this.editingDocId = q.id;

          this.switchView('create-quote');

          const dealerSelect = document.getElementById('b2b-select-dealer');
          if (dealerSelect) dealerSelect.value = q.dealer_id || '';
          this.handleDealerChange();

          const stateEl = document.getElementById('b2b-select-dealer-state');
          if (stateEl && q.state) stateEl.value = q.state;

          const freightEl = document.getElementById('b2b-inp-freight');
          if (freightEl) freightEl.value = q.transport_charges || 0;

          const gstinEl = document.getElementById('b2b-inp-gstin');
          if (gstinEl && q.gstin) gstinEl.value = q.gstin;

          const billEl = document.getElementById('b2b-inp-billing-addr');
          if (billEl && q.billing_address) billEl.value = q.billing_address;

          const shipEl = document.getElementById('b2b-inp-shipping-addr');
          if (shipEl && q.shipping_address) shipEl.value = q.shipping_address;

          const phoneEl = document.getElementById('b2b-inp-dealer-phone');
          if (phoneEl && q.phone) phoneEl.value = q.phone;

          const emailEl = document.getElementById('b2b-inp-dealer-email');
          if (emailEl && q.email) emailEl.value = q.email;

          const termsEl = document.getElementById('b2b-inp-payment-terms');
          if (termsEl && q.payment_terms) termsEl.value = q.payment_terms;

          const validityEl = document.getElementById('b2b-inp-validity');
          if (validityEl && q.valid_until) validityEl.value = q.valid_until;

          const container = document.getElementById('b2b-line-items-container');
          if (container) {
            container.innerHTML = '';
            items.forEach(it => this.addItemRow({
              name: it.name || it.description,
              unitPrice: it.unitPrice || it.unit_price,
              qty: it.qty,
              gstPercent: it.gstPercent || it.gst_rate
            }));
          }

          const saveBtn = document.getElementById('b2b-btn-save-quote');
          if (saveBtn) saveBtn.innerHTML = `<span>💾 Update Quotation (${q.quote_number})</span>`;

          this.recalculateTotals();
          this.showToast(`Editing Quotation ${q.quote_number}`, 'info');
        }
      } catch (e) {
        this.showToast('Failed to load quotation for editing', 'error');
      }
    },

    async editPI(id) {
      try {
        const res = await window.B2BApi.getProformaInvoice(id);
        if (res && res.invoice) {
          const pi = res.invoice;
          const items = typeof pi.items === 'string' ? JSON.parse(pi.items) : (pi.items || []);

          this.editingDocType = 'proforma';
          this.editingDocId = pi.id;

          this.switchView('create-quote');

          const dealerSelect = document.getElementById('b2b-select-dealer');
          if (dealerSelect) dealerSelect.value = pi.dealer_id || '';
          this.handleDealerChange();

          const stateEl = document.getElementById('b2b-select-dealer-state');
          if (stateEl && pi.state) stateEl.value = pi.state;

          const freightEl = document.getElementById('b2b-inp-freight');
          if (freightEl) freightEl.value = pi.transport_charges || 0;

          const gstinEl = document.getElementById('b2b-inp-gstin');
          if (gstinEl && pi.gstin) gstinEl.value = pi.gstin;

          const billEl = document.getElementById('b2b-inp-billing-addr');
          if (billEl && pi.billing_address) billEl.value = pi.billing_address;

          const shipEl = document.getElementById('b2b-inp-shipping-addr');
          if (shipEl && pi.shipping_address) shipEl.value = pi.shipping_address;

          const phoneEl = document.getElementById('b2b-inp-dealer-phone');
          if (phoneEl && pi.phone) phoneEl.value = pi.phone;

          const emailEl = document.getElementById('b2b-inp-dealer-email');
          if (emailEl && pi.email) emailEl.value = pi.email;

          const termsEl = document.getElementById('b2b-inp-payment-terms');
          if (termsEl && pi.payment_terms) termsEl.value = pi.payment_terms;

          const validityEl = document.getElementById('b2b-inp-validity');
          if (validityEl && pi.valid_until) validityEl.value = pi.valid_until;

          const container = document.getElementById('b2b-line-items-container');
          if (container) {
            container.innerHTML = '';
            items.forEach(it => this.addItemRow({
              name: it.name || it.description,
              unitPrice: it.unitPrice || it.unit_price,
              qty: it.qty,
              gstPercent: it.gstPercent || it.gst_rate
            }));
          }

          const saveBtn = document.getElementById('b2b-btn-save-quote');
          if (saveBtn) saveBtn.innerHTML = `<span>💾 Update Proforma Invoice (${pi.pi_number})</span>`;

          this.recalculateTotals();
          this.showToast(`Editing Proforma Invoice ${pi.pi_number}`, 'info');
        }
      } catch (e) {
        this.showToast('Failed to load PI for editing', 'error');
      }
    },

    // -------------------------------------------------------------
    // Edit Permission Request / Review / Cancellation Modals
    // -------------------------------------------------------------
    openRequestEditModal(docType, id, number) {
      const modal = document.getElementById('modal-b2b-request-edit');
      const lbl = document.getElementById('lbl-request-edit-doc-title');
      const inpType = document.getElementById('inp-request-edit-type');
      const inpId = document.getElementById('inp-request-edit-id');
      const inpReason = document.getElementById('inp-request-edit-reason');

      if (lbl) lbl.textContent = `${docType === 'quote' ? 'Quotation' : 'Proforma Invoice'} #${number}`;
      if (inpType) inpType.value = docType;
      if (inpId) inpId.value = id;
      if (inpReason) inpReason.value = '';
      if (modal) modal.style.display = 'flex';
    },

    closeRequestEditModal() {
      const modal = document.getElementById('modal-b2b-request-edit');
      if (modal) modal.style.display = 'none';
    },

    async handleRequestEditSubmit(e) {
      if (e) e.preventDefault();
      const type = document.getElementById('inp-request-edit-type').value;
      const id = document.getElementById('inp-request-edit-id').value;
      const reason = document.getElementById('inp-request-edit-reason').value;

      if (!reason || !reason.trim()) {
        this.showToast('Please provide a reason for requesting edit access', 'error');
        return;
      }

      try {
        await window.B2BApi.requestEdit(type, id, reason.trim());
        this.showToast('Edit permission requested. Pending manager review.', 'success');
        this.closeRequestEditModal();
        await this.checkPendingApprovals();
        if (type === 'quote') {
          this.loadQuotesList();
        } else {
          this.loadPIList();
        }
      } catch (err) {
        this.showToast(err.message || 'Failed to request edit permission', 'error');
      }
    },

    openReviewEditModal(docType, id, number, requestedBy, requestedAt, reason) {
      this.reviewingDoc = { docType, id, number };
      const modal = document.getElementById('modal-b2b-review-edit');
      const lblTitle = document.getElementById('lbl-review-edit-doc-title');
      const lblBy = document.getElementById('lbl-review-edit-requested-by');
      const lblAt = document.getElementById('lbl-review-edit-requested-at');
      const lblReason = document.getElementById('lbl-review-edit-reason');
      const inpNotes = document.getElementById('inp-review-edit-notes');

      if (lblTitle) lblTitle.textContent = `${docType === 'quote' ? 'Quotation' : 'Proforma Invoice'} #${number}`;
      if (lblBy) lblBy.textContent = requestedBy || 'Executive';
      if (lblAt) lblAt.textContent = requestedAt || 'Recent';
      if (lblReason) lblReason.textContent = reason || 'No reason provided';
      if (inpNotes) inpNotes.value = '';
      if (modal) modal.style.display = 'flex';
    },

    closeReviewEditModal() {
      const modal = document.getElementById('modal-b2b-review-edit');
      if (modal) modal.style.display = 'none';
      this.reviewingDoc = null;
    },

    async submitReviewEdit(action) {
      if (!this.reviewingDoc) return;
      const { docType, id } = this.reviewingDoc;
      const notesEl = document.getElementById('inp-review-edit-notes');
      const notes = notesEl ? notesEl.value : '';

      try {
        await window.B2BApi.reviewEdit(docType, id, action, notes);
        this.showToast(`Edit permission request ${action === 'approve' ? 'approved' : 'rejected'}.`, 'success');
        this.closeReviewEditModal();
        await this.checkPendingApprovals();
        if (this.currentView === 'approvals') {
          this.loadApprovalsView();
        }
        if (this.currentView === 'dashboard') {
          this.refreshDashboard();
        }
        if (docType === 'quote') {
          this.loadQuotesList();
        } else {
          this.loadPIList();
        }
      } catch (err) {
        this.showToast(err.message || 'Failed to review edit request', 'error');
      }
    },

    // -------------------------------------------------------------
    // Approvals & Notification System
    // -------------------------------------------------------------
    async checkPendingApprovals(manual = false) {
      try {
        const res = await window.B2BApi.getPendingApprovals();
        if (!res || !res.success) return;

        const count = res.total_pending !== undefined ? res.total_pending : (res.pendingCount || 0);
        const piCount = res.pi_pending !== undefined ? res.pi_pending : (res.pendingPIApprovals || 0);
        const qCount = res.quote_pending !== undefined ? res.quote_pending : (res.pendingQuoteApprovals || 0);
        const requests = res.requests || [];
        this.pendingApprovalRequests = requests;

        // Topbar Notification Bell Badge
        const notifBadge = document.getElementById('badge-topbar-notif-count');
        if (notifBadge) {
          if (count > 0) {
            notifBadge.textContent = count > 99 ? '99+' : count;
            notifBadge.style.display = 'inline-block';
          } else {
            notifBadge.style.display = 'none';
          }
        }

        // Sidebar Nav Badge
        const navBadge = document.getElementById('nav-approvals-badge');
        if (navBadge) {
          if (count > 0) {
            navBadge.textContent = count;
            navBadge.style.display = 'inline-block';
          } else {
            navBadge.style.display = 'none';
          }
        }

        // Dashboard Stat Card
        const statEl = document.getElementById('stat-pending-approvals');
        if (statEl) {
          statEl.textContent = count;
        }

        // Dashboard Alert Banner
        const alertBanner = document.getElementById('b2b-dash-approval-alert-banner');
        const alertText = document.getElementById('b2b-dash-approval-alert-text');
        if (alertBanner) {
          if (count > 0) {
            alertBanner.style.display = 'flex';
            if (alertText) {
              let detailText = [];
              if (piCount > 0) detailText.push(`${piCount} Proforma Invoice(s)`);
              if (qCount > 0) detailText.push(`${qCount} Quotation(s)`);
              alertText.textContent = `There are ${count} pending edit request(s) waiting for approval (${detailText.join(', ')}).`;
            }
          } else {
            alertBanner.style.display = 'none';
          }
        }

        // Render Flyout list
        this.renderNotificationFlyout(requests);

        // Render Dashboard Table
        this.renderDashboardApprovals(requests);

        // Render Approvals View if currently active
        if (this.currentView === 'approvals') {
          this.renderApprovalsTable(requests);
        }

        // Pop toast notification if count increased (new request detected!)
        if (this.lastPendingApprovalsCount !== undefined && count > this.lastPendingApprovalsCount) {
          const newest = requests[0];
          const docLabel = newest ? (newest.doc_type === 'quote' ? 'Quote' : 'Proforma Invoice') + ' #' + (newest.doc_number || newest.number || newest.id) : 'Document';
          const who = newest && (newest.edit_requested_by || newest.requested_by) ? (newest.edit_requested_by || newest.requested_by) : 'An executive';
          this.showToast(`🔔 New Edit Request: ${who} requested edit access for ${docLabel}!`, 'warning');
        }
        this.lastPendingApprovalsCount = count;

        if (manual) {
          this.showToast(`Approval requests refreshed (${count} pending)`, 'info');
        }
      } catch (e) {
        console.error('Failed to check pending approvals', e);
      }
    },

    renderNotificationFlyout(requests) {
      const listEl = document.getElementById('b2b-notif-list');
      const pillEl = document.getElementById('flyout-pending-pill');
      if (pillEl) {
        pillEl.textContent = `${requests.length} Requests`;
      }
      if (!listEl) return;

      if (!requests || requests.length === 0) {
        listEl.innerHTML = `
          <div class="b2b-notif-empty" style="padding: 24px; text-align: center; color: var(--text-muted); font-size: 0.85rem;">
            No pending approval requests.
          </div>
        `;
        return;
      }

      listEl.innerHTML = requests.map(req => {
        const isPI = req.doc_type === 'proforma' || req.doc_type === 'pi';
        const docBadgeClass = isPI ? 'badge-confirmed' : 'badge-draft';
        const docNum = req.doc_number || req.number || req.id;
        const requestedBy = req.edit_requested_by || req.requested_by || 'Executive';
        const requestedAt = req.edit_requested_at || req.requested_at || 'Recent';
        const reason = req.edit_reason || req.reason || '';
        const docTitle = `${isPI ? 'Proforma Invoice' : 'Commercial Quote'} #${docNum}`;

        return `
          <div class="b2b-notif-item" onclick="window.B2BApp.openReviewEditModal('${req.doc_type}', '${req.id}', '${docNum}', '${requestedBy}', '${requestedAt}', '${reason.replace(/'/g, "\\'")}'); document.getElementById('b2b-notif-flyout').style.display = 'none';">
            <div style="display: flex; justify-content: space-between; align-items: center;">
              <span class="badge-status ${docBadgeClass}" style="font-size: 0.72rem; padding: 2px 7px;">${isPI ? 'Proforma Invoice' : 'Quote'}</span>
              <span style="font-size: 0.74rem; color: var(--text-muted);">${requestedAt.substring(0, 16)}</span>
            </div>
            <div style="font-weight: 700; font-size: 0.86rem; color: var(--text-main); margin-top: 2px;">
              ${docTitle}
            </div>
            <div style="font-size: 0.78rem; color: var(--text-muted);">
              <strong>${req.dealer_name || 'Dealer'}</strong> &bull; Requested by <span style="color: #0071e3; font-weight: 600;">${requestedBy}</span>
            </div>
            ${reason ? `
              <div class="approval-reason-callout">
                "${reason}"
              </div>
            ` : ''}
            <div style="display: flex; gap: 8px; margin-top: 6px;" onclick="event.stopPropagation();">
              <button class="btn-primary btn-sm" style="flex: 1; padding: 4px 8px; font-size: 0.75rem;" onclick="window.B2BApp.quickApproveEdit('${req.doc_type}', '${req.id}', '${docNum}'); document.getElementById('b2b-notif-flyout').style.display = 'none';">
                ✔ Quick Approve
              </button>
              <button class="btn-secondary btn-sm" style="flex: 1; padding: 4px 8px; font-size: 0.75rem;" onclick="window.B2BApp.openReviewEditModal('${req.doc_type}', '${req.id}', '${docNum}', '${requestedBy}', '${requestedAt}', '${reason.replace(/'/g, "\\'")}'); document.getElementById('b2b-notif-flyout').style.display = 'none';">
                Review...
              </button>
            </div>
          </div>
        `;
      }).join('');
    },

    renderDashboardApprovals(requests) {
      const tbody = document.getElementById('b2b-dash-pending-approvals-tbody');
      const badge = document.getElementById('dash-pending-approvals-badge');
      if (badge) badge.textContent = `${requests.length} Requests`;
      if (!tbody) return;

      if (!requests || requests.length === 0) {
        tbody.innerHTML = '<tr><td colspan="7" class="text-center" style="color: #64748b; padding: 20px;">No pending edit approval requests from executives.</td></tr>';
        return;
      }

      tbody.innerHTML = requests.map(req => {
        const isPI = req.doc_type === 'proforma' || req.doc_type === 'pi';
        const docBadgeClass = isPI ? 'badge-confirmed' : 'badge-draft';
        const docLabel = isPI ? 'Proforma Invoice' : 'Quotation';
        const docNum = req.doc_number || req.number || req.id;
        const requestedBy = req.edit_requested_by || req.requested_by || 'Executive';
        const requestedAt = req.edit_requested_at || req.requested_at || 'Recent';
        const reason = req.edit_reason || req.reason || 'Requested edit access to update quotation';

        return `
          <tr>
            <td><strong>${docNum}</strong></td>
            <td><span class="badge-status ${docBadgeClass}">${docLabel}</span></td>
            <td>${req.dealer_name || 'Dealer'}</td>
            <td><span style="font-weight: 600; color: #0071e3;">${requestedBy}</span></td>
            <td>
              <div style="max-width: 260px; font-size: 0.82rem; color: #78350f; background: rgba(255, 149, 0, 0.08); padding: 4px 8px; border-radius: 4px; border-left: 2px solid #ff9500;">
                ${reason}
              </div>
            </td>
            <td style="font-size: 0.8rem; color: var(--text-muted);">${requestedAt.substring(0, 16)}</td>
            <td>
              <div style="display: flex; gap: 6px;">
                <button class="btn-primary btn-sm" style="background: #34c759; border-color: #2da84a;" onclick="window.B2BApp.quickApproveEdit('${req.doc_type}', '${req.id}', '${docNum}')">
                  ✔ Approve
                </button>
                <button class="btn-secondary btn-sm" onclick="window.B2BApp.openReviewEditModal('${req.doc_type}', '${req.id}', '${docNum}', '${requestedBy}', '${requestedAt}', '${reason.replace(/'/g, "\\'")}')">
                  Review...
                </button>
                <button class="btn-secondary btn-sm" onclick="${isPI ? `window.B2BApp.viewPI('${req.id}')` : `window.B2BApp.viewQuote('${req.id}')`}">
                  View
                </button>
              </div>
            </td>
          </tr>
        `;
      }).join('');
    },

    async quickApproveEdit(docType, id, number) {
      if (!confirm(`Approve edit permission for ${docType === 'quote' ? 'Quotation' : 'Proforma Invoice'} #${number}?\nThis will unlock the document for executive editing.`)) {
        return;
      }
      try {
        await window.B2BApi.reviewEdit(docType, id, 'approve', 'Approved via quick actions');
        this.showToast(`Edit access approved for #${number}`, 'success');
        await this.checkPendingApprovals();
        if (this.currentView === 'approvals') this.loadApprovalsView();
        if (this.currentView === 'pi-list') this.loadPIList();
        if (this.currentView === 'quotes-list') this.loadQuotesList();
        if (this.currentView === 'dashboard') this.refreshDashboard();
      } catch (e) {
        this.showToast(e.message || 'Failed to approve edit request', 'error');
      }
    },

    async quickRejectEdit(docType, id, number) {
      const reason = prompt(`Reject edit permission for ${docType === 'quote' ? 'Quotation' : 'Proforma Invoice'} #${number}?\nEnter rejection reason for the executive:`, 'Edit not permitted at this stage');
      if (reason === null) return;
      try {
        await window.B2BApi.reviewEdit(docType, id, 'reject', reason);
        this.showToast(`Edit request rejected for #${number}`, 'info');
        await this.checkPendingApprovals();
        if (this.currentView === 'approvals') this.loadApprovalsView();
        if (this.currentView === 'pi-list') this.loadPIList();
        if (this.currentView === 'quotes-list') this.loadQuotesList();
        if (this.currentView === 'dashboard') this.refreshDashboard();
      } catch (e) {
        this.showToast(e.message || 'Failed to reject edit request', 'error');
      }
    },

    async loadApprovalsView(filter = 'all') {
      this.currentApprovalsFilter = filter || 'all';
      await this.checkPendingApprovals();
    },

    filterApprovals(filterType, btn) {
      this.currentApprovalsFilter = filterType;
      const tabs = document.querySelectorAll('#b2b-approvals-tabs button');
      tabs.forEach(t => t.classList.remove('active'));
      if (btn) btn.classList.add('active');
      this.renderApprovalsTable(this.pendingApprovalRequests || []);
    },

    handleApprovalsSearch(query) {
      this.approvalsSearchQuery = (query || '').toLowerCase().trim();
      this.renderApprovalsTable(this.pendingApprovalRequests || []);
    },

    renderApprovalsTable(allRequests) {
      const tbody = document.getElementById('b2b-approvals-tbody');
      const countAll = document.getElementById('approvals-count-all');
      const countPi = document.getElementById('approvals-count-pi');
      const countQuotes = document.getElementById('approvals-count-quotes');

      const piRequests = allRequests.filter(r => r.doc_type === 'proforma' || r.doc_type === 'pi');
      const quoteRequests = allRequests.filter(r => r.doc_type === 'quote');

      if (countAll) countAll.textContent = allRequests.length;
      if (countPi) countPi.textContent = piRequests.length;
      if (countQuotes) countQuotes.textContent = quoteRequests.length;

      if (!tbody) return;

      let filtered = allRequests;
      if (this.currentApprovalsFilter === 'proforma') {
        filtered = piRequests;
      } else if (this.currentApprovalsFilter === 'quote') {
        filtered = quoteRequests;
      }

      if (this.approvalsSearchQuery) {
        const q = this.approvalsSearchQuery;
        filtered = filtered.filter(r => {
          const docNum = (r.doc_number || r.number || '').toLowerCase();
          const docId = (r.id || '').toLowerCase();
          const dealer = (r.dealer_name || '').toLowerCase();
          const who = (r.edit_requested_by || r.requested_by || '').toLowerCase();
          const reason = (r.edit_reason || r.reason || '').toLowerCase();
          return docNum.includes(q) || docId.includes(q) || dealer.includes(q) || who.includes(q) || reason.includes(q);
        });
      }

      if (filtered.length === 0) {
        tbody.innerHTML = `
          <tr>
            <td colspan="8" class="text-center" style="padding: 40px; color: var(--text-muted);">
              <div style="font-size: 2rem; margin-bottom: 8px;">🎉</div>
              <strong style="color: var(--text-main); font-size: 0.95rem;">No Pending Approval Requests</strong>
              <div style="font-size: 0.82rem; margin-top: 4px;">All proforma invoices and quotations are up to date!</div>
            </td>
          </tr>
        `;
        return;
      }

      tbody.innerHTML = filtered.map(req => {
        const isPI = req.doc_type === 'proforma' || req.doc_type === 'pi';
        const docBadgeClass = isPI ? 'badge-confirmed' : 'badge-draft';
        const docLabel = isPI ? 'Proforma Invoice' : 'Quotation';
        const docNum = req.doc_number || req.number || req.id;
        const requestedBy = req.edit_requested_by || req.requested_by || 'Executive';
        const requestedAt = req.edit_requested_at || req.requested_at || 'Recent';
        const reason = req.edit_reason || req.reason || 'Requesting edit access to adjust quotation line items.';
        const user = (window.B2BAuth && window.B2BAuth.currentUser) || {};
        const isManagerOrAdmin = user.isManager || user.isAdmin || user.role === 'admin' || user.role === 'b2b_manager';

        return `
          <tr>
            <td>
              <strong>${docNum}</strong>
              <div style="font-size: 0.75rem; color: var(--text-muted);">${req.id}</div>
            </td>
            <td><span class="badge-status ${docBadgeClass}">${docLabel}</span></td>
            <td>
              <strong>${req.dealer_name || 'Dealer'}</strong>
            </td>
            <td>
              <span style="font-weight: 600; color: #0071e3; display: inline-flex; align-items: center; gap: 4px;">
                <span>👤</span>
                <span>${requestedBy}</span>
              </span>
            </td>
            <td>
              <div style="max-width: 320px; font-size: 0.84rem; color: #78350f; background: rgba(255, 149, 0, 0.08); padding: 8px 12px; border-radius: 6px; border-left: 3px solid #ff9500; line-height: 1.4;">
                ${reason}
              </div>
            </td>
            <td style="font-size: 0.8rem; color: var(--text-muted);">${requestedAt.substring(0, 16)}</td>
            <td>
              <span class="badge-status badge-pending" style="background: rgba(255, 149, 0, 0.15); color: #d97706; border: 1px solid rgba(255, 149, 0, 0.3);">
                ⏳ Pending Review
              </span>
            </td>
            <td>
              ${isManagerOrAdmin ? `
                <div style="display: flex; gap: 6px; flex-wrap: wrap;">
                  <button class="btn-primary btn-sm" style="background: #34c759; border-color: #2da84a;" onclick="window.B2BApp.quickApproveEdit('${req.doc_type}', '${req.id}', '${docNum}')" title="Approve immediately">
                    ✔ Approve
                  </button>
                  <button class="btn-secondary btn-sm" style="color: #ff3b30;" onclick="window.B2BApp.quickRejectEdit('${req.doc_type}', '${req.id}', '${docNum}')" title="Reject request">
                    ✖ Reject
                  </button>
                  <button class="btn-secondary btn-sm" onclick="window.B2BApp.openReviewEditModal('${req.doc_type}', '${req.id}', '${docNum}', '${requestedBy}', '${requestedAt}', '${reason.replace(/'/g, "\\'")}')" title="Add review notes">
                    Notes...
                  </button>
                  <button class="btn-secondary btn-sm" onclick="${isPI ? `window.B2BApp.viewPI('${req.id}')` : `window.B2BApp.viewQuote('${req.id}')`}" title="Preview document">
                    👁 View
                  </button>
                </div>
              ` : `
                <span style="font-size: 0.78rem; color: var(--text-muted);">Manager Approval Required</span>
              `}
            </td>
          </tr>
        `;
      }).join('');
    },

    openCancelDocModal(docType, id, number) {
      const modal = document.getElementById('modal-b2b-cancel-doc');
      const lbl = document.getElementById('lbl-cancel-doc-title');
      const inpType = document.getElementById('inp-cancel-doc-type');
      const inpId = document.getElementById('inp-cancel-doc-id');
      const inpReason = document.getElementById('inp-cancel-doc-reason');

      if (lbl) lbl.textContent = `${docType === 'quote' ? 'Quotation' : 'Proforma Invoice'} #${number}`;
      if (inpType) inpType.value = docType;
      if (inpId) inpId.value = id;
      if (inpReason) inpReason.value = '';
      if (modal) modal.style.display = 'flex';
    },

    closeCancelDocModal() {
      const modal = document.getElementById('modal-b2b-cancel-doc');
      if (modal) modal.style.display = 'none';
    },

    async handleCancelDocSubmit(e) {
      if (e) e.preventDefault();
      const type = document.getElementById('inp-cancel-doc-type').value;
      const id = document.getElementById('inp-cancel-doc-id').value;
      const reason = document.getElementById('inp-cancel-doc-reason').value;

      if (!reason || !reason.trim()) {
        this.showToast('Please provide a reason for cancellation', 'error');
        return;
      }

      try {
        await window.B2BApi.cancelDocument(type, id, reason.trim());
        this.showToast('Document cancelled successfully.', 'success');
        this.closeCancelDocModal();
        if (type === 'quote') {
          this.loadQuotesList();
        } else {
          this.loadPIList();
        }
      } catch (err) {
        this.showToast(err.message || 'Failed to cancel document', 'error');
      }
    },

    async uncancelDoc(docType, id) {
      if (confirm('Restore this document to active state? (Admin only)')) {
        try {
          await window.B2BApi.uncancelDocument(docType, id);
          this.showToast('Document restored successfully.', 'success');
          if (docType === 'quote') {
            this.loadQuotesList();
          } else {
            this.loadPIList();
          }
        } catch (err) {
          this.showToast(err.message || 'Failed to restore document', 'error');
        }
      }
    },

    async cloneQuote(id) {
      try {
        const res = await window.B2BApi.getQuote(id);
        if (res && res.quote) {
          const q = res.quote;
          const items = typeof q.items === 'string' ? JSON.parse(q.items) : (q.items || []);

          // Switch to create quote view and populate fields
          this.switchView('create-quote');

          const dealerSelect = document.getElementById('b2b-select-dealer');
          if (dealerSelect) dealerSelect.value = q.dealer_id || '';
          this.handleDealerChange();

          const container = document.getElementById('b2b-line-items-container');
          if (container) {
            container.innerHTML = '';
            items.forEach(it => this.addItemRow({
              name: it.name || it.description,
              unitPrice: it.unitPrice || it.unit_price,
              qty: it.qty,
              gstPercent: it.gstPercent || it.gst_rate
            }));
          }

          this.recalculateTotals();
          this.showToast('Quotation duplicated into editor. You can now adjust items and save.', 'info');
        }
      } catch (e) {
        this.showToast('Failed to clone quotation', 'error');
      }
    },

    async deleteQuote(id) {
      if (confirm('Are you sure you want to delete this quotation? (Admin action)')) {
        try {
          await window.B2BApi.deleteQuote(id);
          this.showToast('Quotation deleted', 'success');
          this.loadQuotesList();
        } catch (err) {
          this.showToast(err.message || 'Delete failed: Only Admin can delete quotations', 'error');
        }
      }
    },

    async deletePI(id) {
      if (confirm('Are you sure you want to delete this Proforma Invoice? (Admin action)')) {
        try {
          await window.B2BApi.deleteProformaInvoice(id);
          this.showToast('Proforma Invoice deleted', 'success');
          this.loadPIList();
        } catch (err) {
          this.showToast(err.message || 'Delete failed: Only Admin can delete Proforma Invoices', 'error');
        }
      }
    },

    async convertQuoteToPI(quoteId) {
      try {
        const res = await window.B2BApi.getQuote(quoteId);
        if (res && res.quote) {
          const q = res.quote;
          const items = typeof q.items === 'string' ? JSON.parse(q.items) : q.items;
          const calc = window.B2BCalc.calculateInvoice(items, q.state, q.transport_charges);

          const piPayload = {
            quote_id: q.id,
            quote_number: q.quote_number,
            dealer_id: q.dealer_id,
            dealer_name: q.dealer_name,
            gstin: q.gstin,
            contact_person: q.contact_person,
            phone: q.phone,
            email: q.email,
            billing_address: q.billing_address,
            shipping_address: q.shipping_address,
            state: q.state,
            subtotal: calc.subtotal,
            taxable_amount: calc.taxableAmount,
            cgst_amount: calc.cgstAmount,
            sgst_amount: calc.sgstAmount,
            igst_amount: calc.igstAmount,
            transport_charges: calc.transportCharges,
            total_amount: calc.grandTotal,
            amount_in_words: calc.amountInWords,
            payment_terms: q.payment_terms || '100% Advance against PI',
            delivery_terms: 'Ex-Warehouse Hyderabad',
            bank_name: 'ICICI BANK LIMITED',
            account_number: '038205006367',
            ifsc_code: 'ICIC0000382',
            branch_address: 'BANJARA HILLS',
            company_name: 'KehanSri Energy (OPC) Private Limited',
            company_gstin: '36AAMCK6275A1ZG',
            company_phone: '+91-9515914141',
            company_email: 'Kenergysales02@gmail.com',
            sales_contact: '9247561969',
            pi_date: '15-Oct-26',
            valid_until: q.valid_until || '17-Oct-26',
            status: 'Issued',
            items: calc.items
          };

          const saveRes = await window.B2BApi.saveProformaInvoice(piPayload);
          if (saveRes && saveRes.success) {
            piPayload.pi_number = saveRes.pi_number || 'KE-26-27/CD/009';
            this.showToast(`Proforma Invoice ${piPayload.pi_number} Generated!`, 'success');
            this.openPIModal(piPayload);
          }
        }
      } catch (err) {
        this.showToast('Failed to convert quote to PI: ' + err.message, 'error');
      }
    },

    // -------------------------------------------------------------
    // Dealer Management & Edit Flow
    // -------------------------------------------------------------
    renderDealersList() {
      const container = document.getElementById('b2b-dealers-cards-container');
      if (!container) return;

      if (this.dealers.length === 0) {
        container.innerHTML = '<div style="color: #64748b; padding: 20px;">No registered dealers found.</div>';
        return;
      }

      container.innerHTML = this.dealers.map(d => `
        <div class="b2b-card" style="margin-bottom: 16px;">
          <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 10px;">
            <div>
              <h3 style="font-size: 1.05rem; font-weight: 700; color: #fff;">${d.company_name}</h3>
              <div style="font-size: 0.8rem; color: #94a3b8;">${d.contact_person || ''} &bull; 📞 ${d.phone || ''}</div>
            </div>
            <span class="badge-status badge-confirmed">${d.tier || 'Tier 1'}</span>
          </div>
          <div style="font-size: 0.84rem; color: #cbd5e1; margin-bottom: 8px;">
            <strong>GSTIN:</strong> ${d.gstin || 'N/A'} | <strong>State:</strong> ${d.state || 'Telangana'}
          </div>
          <div style="font-size: 0.8rem; color: #94a3b8; line-height: 1.4; margin-bottom: 12px;">
            ${d.billing_address || ''}
          </div>
          <div style="display: flex; gap: 8px; border-top: 1px solid rgba(255,255,255,0.06); padding-top: 10px;">
            <button class="btn-primary btn-sm" onclick="window.B2BApp.editDealer('${d.id}')">✏️ Edit Details</button>
            <button class="btn-secondary btn-sm" onclick="window.B2BApp.deleteDealer('${d.id}')" style="color: #f87171;">Remove</button>
          </div>
        </div>
      `).join('');
    },

    editDealer(id) {
      const d = this.dealers.find(x => x.id === id);
      if (!d) return;

      document.getElementById('edit-dealer-id').value = d.id;
      document.getElementById('new-dealer-name').value = d.company_name || '';
      document.getElementById('new-dealer-contact').value = d.contact_person || '';
      document.getElementById('new-dealer-gstin').value = d.gstin || '';
      document.getElementById('new-dealer-phone').value = d.phone || '';
      document.getElementById('new-dealer-email').value = d.email || '';
      document.getElementById('new-dealer-state').value = d.state || 'Telangana';
      document.getElementById('new-dealer-tier').value = d.tier || 'Tier 1 / Authorized';
      document.getElementById('new-dealer-addr').value = d.billing_address || '';

      document.getElementById('dealer-form-title').textContent = 'Edit Dealer: ' + d.company_name;
      document.getElementById('btn-save-dealer-submit').innerHTML = '<span>Update Dealer Details</span>';
      document.getElementById('btn-cancel-dealer-edit').style.display = 'block';

      // Scroll to form
      document.getElementById('form-add-dealer').scrollIntoView({ behavior: 'smooth' });
    },

    resetDealerForm() {
      document.getElementById('form-add-dealer').reset();
      document.getElementById('edit-dealer-id').value = '';
      document.getElementById('dealer-form-title').textContent = 'Register New Dealer';
      document.getElementById('btn-save-dealer-submit').innerHTML = '<span>Save Dealer Partner</span>';
      document.getElementById('btn-cancel-dealer-edit').style.display = 'none';
    },

    async handleSaveDealer(e) {
      if (e) e.preventDefault();
      const editId = document.getElementById('edit-dealer-id').value;
      const name = document.getElementById('new-dealer-name').value.trim();
      const contact = document.getElementById('new-dealer-contact').value.trim();
      const gstin = document.getElementById('new-dealer-gstin').value.trim();
      const phone = document.getElementById('new-dealer-phone').value.trim();
      const email = document.getElementById('new-dealer-email').value.trim();
      const state = document.getElementById('new-dealer-state').value;
      const tier = document.getElementById('new-dealer-tier').value;
      const addr = document.getElementById('new-dealer-addr').value.trim();

      if (!name) {
        this.showToast('Dealer company name is required', 'error');
        return;
      }

      const dealerData = {
        id: editId || undefined,
        company_name: name,
        contact_person: contact,
        gstin,
        phone,
        email,
        state,
        tier,
        billing_address: addr,
        shipping_address: addr
      };

      try {
        const res = await window.B2BApi.saveDealer(dealerData);
        if (res && res.success) {
          this.showToast(editId ? 'Dealer updated successfully!' : 'Dealer registered successfully!', 'success');
          await this.loadDealers();
          this.renderDealersList();
          this.resetDealerForm();
        }
      } catch (err) {
        this.showToast(err.message || 'Failed to save dealer', 'error');
      }
    },

    async deleteDealer(id) {
      if (confirm('Are you sure you want to remove this dealer?')) {
        await window.B2BApi.deleteDealer(id);
        this.showToast('Dealer removed', 'success');
        await this.loadDealers();
        this.renderDealersList();
      }
    },

    // -------------------------------------------------------------
    // Product Catalog Rendering (Code-Wise SKU Display & Management)
    // -------------------------------------------------------------
    renderProductsList() {
      const container = document.getElementById('b2b-products-grid-container');
      if (!container) return;

      if (this.products.length === 0) {
        container.innerHTML = '<div style="color: #64748b; padding: 24px; grid-column: 1 / -1; text-align: center;">No products in catalog. Use "Bulk Upload Catalog (CSV)" or "Add Product" above to populate!</div>';
        return;
      }

      container.innerHTML = this.products.map(p => {
        const rate = parseFloat(p.unit_price) || 0;
        const gst = parseFloat(p.gst_rate) || 0;
        const priceWithGst = rate * (1 + gst / 100);

        return `
        <div class="b2b-card" style="margin-bottom: 0; display: flex; flex-direction: column; justify-content: space-between;">
          <div>
            <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 8px;">
              <div>
                <div style="display: flex; align-items: center; gap: 6px; margin-bottom: 4px;">
                  <span style="font-family: monospace; font-size: 0.74rem; background: rgba(59, 130, 246, 0.15); color: #60a5fa; border: 1px solid rgba(59, 130, 246, 0.3); padding: 2px 6px; border-radius: 4px; font-weight: 700;">${p.sku || p.code || 'CODE'}</span>
                  <span style="font-size: 0.7rem; color: #94a3b8; font-weight: 600; text-transform: uppercase;">&bull; ${p.category || 'General'}</span>
                </div>
                <h3 style="font-size: 0.96rem; font-weight: 700; color: #fff; margin-top: 2px; line-height: 1.3;">${p.name}</h3>
                <div style="font-size: 0.74rem; color: #a5b4fc; margin-top: 2px;">Brand: <strong>${p.brand || 'KehanSri'}</strong></div>
              </div>
              <span class="badge-status badge-sent" style="white-space: nowrap;">GST ${p.gst_rate}%</span>
            </div>
            <p style="font-size: 0.78rem; color: #94a3b8; margin-bottom: 12px; line-height: 1.4;">${p.description || ''}</p>
          </div>

          <div>
            <div style="border-top: 1px solid rgba(255,255,255,0.08); padding-top: 10px; margin-bottom: 10px;">
              <div style="display: flex; justify-content: space-between; align-items: center; font-size: 0.78rem; color: #94a3b8; margin-bottom: 6px;">
                <span>HSN: <strong>${p.hsn_code || '8541'}</strong></span>
                <span>Base (Excl. GST): <strong style="color: #cbd5e1;">${window.B2BCalc.formatINR(rate)}</strong></span>
              </div>
              <div style="display: flex; justify-content: space-between; align-items: center; background: rgba(16, 185, 129, 0.08); border: 1px solid rgba(16, 185, 129, 0.25); border-radius: 6px; padding: 6px 10px;">
                <span style="font-size: 0.75rem; color: #a7f3d0; font-weight: 700;">⭐ Full Price (Incl. GST):</span>
                <strong style="font-size: 1.05rem; color: #34d399;">${window.B2BCalc.formatINR(priceWithGst)} <span style="font-size: 0.7rem; color: #94a3b8; font-weight: normal;">/${p.unit || 'Unit'}</span></strong>
              </div>
            </div>

            <div style="display: flex; gap: 8px; border-top: 1px solid rgba(255,255,255,0.04); padding-top: 8px;">
              <button class="btn-primary btn-sm" onclick="window.B2BApp.editProduct('${p.id || p.sku}')" style="flex: 1; padding: 4px 8px; font-size: 0.76rem; justify-content: center;">
                <span>✏️ Edit</span>
              </button>
              <button class="btn-secondary btn-sm" onclick="window.B2BApp.deleteProduct('${p.id || p.sku}')" style="padding: 4px 8px; font-size: 0.76rem; color: #f87171;">
                <span>🗑️</span>
              </button>
            </div>
          </div>
        </div>
        `;
      }).join('');
    },

    // -------------------------------------------------------------
    // Single Product Add / Edit Modal Handlers
    // -------------------------------------------------------------
    openSingleProductModal(prod = null) {
      const modal = document.getElementById('b2b-single-product-modal');
      const title = document.getElementById('product-modal-title');
      const set = (id, val) => { const el = document.getElementById(id); if (el) el.value = val !== undefined ? val : ''; };

      const updateModalCalc = () => {
        const price = parseFloat(document.getElementById('modal-prod-price')?.value || 0);
        const gst = parseFloat(document.getElementById('modal-prod-gst')?.value || 0);
        const fullPrice = price * (1 + gst / 100);
        const gstAmt = price * (gst / 100);
        const previewEl = document.getElementById('modal-prod-single-price-preview');
        const breakdownEl = document.getElementById('modal-prod-single-calc-breakdown');
        if (previewEl) previewEl.textContent = window.B2BCalc.formatINR(fullPrice);
        if (breakdownEl) breakdownEl.textContent = `Base ₹${window.B2BCalc.formatINR(price)} + GST (${gst}%) ₹${window.B2BCalc.formatINR(gstAmt)} per unit`;
      };

      if (prod) {
        if (title) title.textContent = 'Edit Product: ' + (prod.name || prod.sku);
        set('modal-prod-id', prod.id || '');
        set('modal-prod-code', prod.sku || prod.code || '');
        set('modal-prod-brand', prod.brand || 'KehanSri');
        set('modal-prod-name', prod.name || '');
        set('modal-prod-category', prod.category || 'Solar Panels');
        set('modal-prod-hsn', prod.hsn_code || '8541');
        set('modal-prod-price', prod.unit_price || 0);
        set('modal-prod-gst', prod.gst_rate !== undefined ? prod.gst_rate : '5');
        set('modal-prod-unit', prod.unit || 'Nos');
        set('modal-prod-desc', prod.description || '');
      } else {
        if (title) title.textContent = 'Add New Product';
        set('modal-prod-id', '');
        set('modal-prod-code', '');
        set('modal-prod-brand', 'KehanSri');
        set('modal-prod-name', '');
        set('modal-prod-category', 'Solar Panels');
        set('modal-prod-hsn', '8541');
        set('modal-prod-price', '');
        set('modal-prod-gst', '5');
        set('modal-prod-unit', 'Nos');
        set('modal-prod-desc', '');
      }

      updateModalCalc();

      const priceInput = document.getElementById('modal-prod-price');
      const gstSelect = document.getElementById('modal-prod-gst');
      if (priceInput) priceInput.oninput = updateModalCalc;
      if (gstSelect) gstSelect.onchange = updateModalCalc;

      if (modal) modal.style.display = 'flex';
    },

    editProduct(idOrSku) {
      const prod = this.products.find(p => p.id === idOrSku || p.sku === idOrSku);
      if (prod) {
        this.openSingleProductModal(prod);
      }
    },

    async handleSaveSingleProduct(e) {
      if (e) e.preventDefault();
      const code = document.getElementById('modal-prod-code').value.trim();
      const name = document.getElementById('modal-prod-name').value.trim();
      const price = parseFloat(document.getElementById('modal-prod-price').value) || 0;

      if (!code || !name) {
        this.showToast('Product Code (SKU) and Product Name are required', 'error');
        return;
      }

      const payload = {
        id: document.getElementById('modal-prod-id').value || undefined,
        sku: code,
        name: name,
        category: document.getElementById('modal-prod-category').value,
        brand: document.getElementById('modal-prod-brand').value.trim() || 'KehanSri',
        hsn_code: document.getElementById('modal-prod-hsn').value.trim() || '8541',
        unit_price: price,
        gst_rate: parseFloat(document.getElementById('modal-prod-gst').value) || 5,
        unit: document.getElementById('modal-prod-unit').value.trim() || 'Nos',
        description: document.getElementById('modal-prod-desc').value.trim()
      };

      try {
        const res = await window.B2BApi.saveProduct(payload);
        if (res && res.success) {
          this.showToast(res.message || 'Product saved to catalog!', 'success');
          document.getElementById('b2b-single-product-modal').style.display = 'none';
          await this.loadProducts();
          this.renderProductsList();
          this.updateProductDropdowns();
        }
      } catch (err) {
        this.showToast(err.message || 'Failed to save product', 'error');
      }
    },

    async deleteProduct(idOrSku) {
      if (confirm('Are you sure you want to delete this product from the catalog?')) {
        try {
          await window.B2BApi.deleteProduct(idOrSku);
          this.showToast('Product removed from catalog', 'success');
          await this.loadProducts();
          this.renderProductsList();
          this.updateProductDropdowns();
        } catch (err) {
          this.showToast(err.message || 'Failed to delete product', 'error');
        }
      }
    },

    // -------------------------------------------------------------
    // Bulk Catalog CSV Upload Handlers
    // -------------------------------------------------------------
    openBulkUploadModal() {
      const modal = document.getElementById('b2b-bulk-upload-modal');
      const preview = document.getElementById('bulk-upload-preview-summary');
      const submitBtn = document.getElementById('btn-submit-bulk-upload');
      const fileInp = document.getElementById('inp-csv-file');

      if (preview) { preview.style.display = 'none'; preview.innerHTML = ''; }
      if (submitBtn) submitBtn.disabled = true;
      if (fileInp) fileInp.value = '';
      this.parsedBulkProducts = [];

      if (modal) modal.style.display = 'flex';
    },

    downloadCSVSample() {
      const csvContent = 
`code,name,category,brand,hsn_code,unit_price,gst_rate,unit,description
ADANI-3KW-KIT,ADANI TOPCON DCR 3KW 1PH 615WP 1 KIT WITH 5 PANELS,Solar Kits / Packages,Adani,85414011,103619.00,5,Kit,Complete 3kW Adani Topcon Kit with 5 panels
POLYCAB-4SQMM-DC,Polycab dc Cable Block,Cables & Wiring,Polycab,85444990,55.00,18,Mtrs,High grade solar DC cable 4 sq mm
WAAREE-540-BIFACIAL,Waaree 540W Mono PERC Bifacial Solar Panel,Solar Panels,Waaree,85414011,14580.00,5,Nos,High efficiency 540W bifacial dual glass module
GROWATT-5KW-INV,Growatt MIN 5000TL-X 5kW Grid-Tie Inverter,Inverters,Growatt,85044090,48500.00,12,Nos,Single phase dual MPPT grid connected inverter
LUMINOUS-150AH-BATT,Luminous Solar Tubular Battery 150Ah/12V,Solar Packages,Luminous,85072000,15200.00,18,Nos,C10 rated deep cycle solar tubular battery
EARTH-ROD-COPPER,Pure Copper Bonded Earthing Electrode 2m,Earthing & Safety,KehanSri,85359090,1450.00,18,Nos,17.2mm diameter copper bonded grounding rod`;

      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'b2b_products_template.csv';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    },

    parseCSVText() {
      const txtEl = document.getElementById('txt-csv-paste');
      const text = (txtEl ? txtEl.value : '').trim();
      const preview = document.getElementById('bulk-upload-preview-summary');
      const submitBtn = document.getElementById('btn-submit-bulk-upload');

      if (!text) {
        this.showToast('Please select a CSV file or paste CSV text first', 'error');
        return;
      }

      const lines = text.split(/\r?\n/).filter(line => line.trim().length > 0);
      if (lines.length < 2) {
        this.showToast('CSV must contain a header row and at least one data row', 'error');
        return;
      }

      const parseCSVLine = (line) => {
        const result = [];
        let cur = '';
        let inQuotes = false;
        for (let i = 0; i < line.length; i++) {
          const c = line[i];
          if (c === '"') {
            if (inQuotes && line[i + 1] === '"') {
              cur += '"';
              i++;
            } else {
              inQuotes = !inQuotes;
            }
          } else if (c === ',' && !inQuotes) {
            result.push(cur.trim());
            cur = '';
          } else {
            cur += c;
          }
        }
        result.push(cur.trim());
        return result;
      };

      const headerRow = parseCSVLine(lines[0]).map(h => h.toLowerCase().replace(/[^a-z0-9_]/g, ''));
      
      const getColIdx = (aliases) => {
        for (let i = 0; i < headerRow.length; i++) {
          if (aliases.includes(headerRow[i])) return i;
        }
        return -1;
      };

      const codeIdx = getColIdx(['code', 'sku', 'productcode', 'itemcode', 'product_code']);
      const nameIdx = getColIdx(['name', 'productname', 'product_name', 'itemname', 'description', 'title']);
      const catIdx = getColIdx(['category', 'cat', 'group']);
      const brandIdx = getColIdx(['brand', 'manufacturer', 'make']);
      const hsnIdx = getColIdx(['hsn', 'hsncode', 'hsn_code', 'hsn_sac']);
      const priceIdx = getColIdx(['unitprice', 'price', 'unit_price', 'rate', 'cost']);
      const gstIdx = getColIdx(['gstrate', 'gst', 'gst_rate', 'tax', 'taxrate']);
      const unitIdx = getColIdx(['unit', 'uom', 'units']);
      const descIdx = getColIdx(['description', 'specs', 'specifications', 'details']);

      const parsed = [];
      for (let i = 1; i < lines.length; i++) {
        const cols = parseCSVLine(lines[i]);
        if (cols.length === 0 || (cols.length === 1 && !cols[0])) continue;

        const sku = codeIdx >= 0 ? cols[codeIdx] : (cols[0] || 'SKU-' + i);
        const name = nameIdx >= 0 ? cols[nameIdx] : (cols[1] || sku);
        const category = catIdx >= 0 && cols[catIdx] ? cols[catIdx] : 'Solar Panels';
        const brand = brandIdx >= 0 && cols[brandIdx] ? cols[brandIdx] : 'KehanSri';
        const hsn = hsnIdx >= 0 && cols[hsnIdx] ? cols[hsnIdx] : '8541';
        const price = priceIdx >= 0 ? parseFloat(cols[priceIdx].replace(/[^0-9.]/g, '')) || 0 : (parseFloat(cols[2]) || 0);
        const gst = gstIdx >= 0 ? parseFloat(cols[gstIdx].replace(/[^0-9.]/g, '')) || 5 : 5;
        const unit = unitIdx >= 0 && cols[unitIdx] ? cols[unitIdx] : 'Nos';
        const desc = descIdx >= 0 && descIdx !== nameIdx ? cols[descIdx] : '';

        if (sku && name) {
          parsed.push({
            sku,
            name,
            category,
            brand,
            hsn_code: hsn,
            unit_price: price,
            gst_rate: gst,
            unit,
            description: desc
          });
        }
      }

      this.parsedBulkProducts = parsed;

      if (parsed.length === 0) {
        this.showToast('No valid product records found in CSV', 'error');
        if (submitBtn) submitBtn.disabled = true;
        return;
      }

      if (preview) {
        const sampleHtml = parsed.slice(0, 4).map(p => `
          <div style="display: flex; justify-content: space-between; padding: 4px 0; border-bottom: 1px solid rgba(255,255,255,0.06);">
            <span><strong>${p.sku}</strong>: ${p.name.substring(0, 36)}${p.name.length > 36 ? '...' : ''}</span>
            <span style="color: #34d399; font-weight: 700;">₹${p.unit_price} (GST ${p.gst_rate}%)</span>
          </div>
        `).join('');

        preview.innerHTML = `
          <div style="font-weight: 700; color: #10b981; margin-bottom: 6px;">✔ Validated ${parsed.length} products ready for catalog import</div>
          ${sampleHtml}
          ${parsed.length > 4 ? `<div style="font-size: 0.74rem; color: #94a3b8; margin-top: 4px;">...and ${parsed.length - 4} more products</div>` : ''}
        `;
        preview.style.display = 'block';
      }

      if (submitBtn) submitBtn.disabled = false;
      this.showToast(`Found ${parsed.length} products. Click "Import Products into Database" to apply!`, 'success');
    },

    async submitBulkUpload() {
      if (!this.parsedBulkProducts || this.parsedBulkProducts.length === 0) {
        this.showToast('No products ready for upload', 'error');
        return;
      }

      const submitBtn = document.getElementById('btn-submit-bulk-upload');
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.innerHTML = '<span>Uploading and syncing database...</span>';
      }

      try {
        const res = await window.B2BApi.bulkUploadProducts(this.parsedBulkProducts);
        if (res && res.success) {
          this.showToast(res.message || `Imported ${this.parsedBulkProducts.length} products successfully!`, 'success');
          document.getElementById('b2b-bulk-upload-modal').style.display = 'none';
          await this.loadProducts();
          this.renderProductsList();
          this.updateProductDropdowns();
        }
      } catch (err) {
        this.showToast(err.message || 'Failed to bulk upload products', 'error');
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.innerHTML = '<span>🚀 Import Products into Database</span>';
        }
      }
    },

    // -------------------------------------------------------------
    // Master Config, Dual Banks & Brand Management
    // -------------------------------------------------------------
    async loadCompanyConfig() {
      try {
        const res = await window.B2BApi.getConfig();
        if (res && res.config) {
          this.companyConfig = res.config;
          window.B2BPdf.companyConfig = res.config;

          // Extract dynamic bank accounts
          if (Array.isArray(res.config.bank_accounts) && res.config.bank_accounts.length > 0) {
            this.bankAccounts = JSON.parse(JSON.stringify(res.config.bank_accounts));
          } else {
            this.bankAccounts = [
              {
                id: 'bank_1',
                label: res.config.bank_label || 'KehanSri Solar (Primary)',
                bank_name: res.config.bank_name || 'ICICI BANK',
                account_name: res.config.account_name || 'KehanSri Solar',
                account_number: res.config.account_number || '38205006367',
                ifsc_code: res.config.ifsc_code || 'ICIC0000382',
                branch_address: res.config.branch_address || 'Banjara Hills, Road No 12, Hyderabad: 500034'
              },
              {
                id: 'bank_2',
                label: res.config.bank2_label || 'K Energy Solutions (2nd Company)',
                bank_name: res.config.bank2_name || 'ICICI BANK LIMITED',
                account_name: res.config.bank2_account_name || 'KehanSri Energy (OPC) Private Limited',
                account_number: res.config.bank2_account_number || '038205006367',
                ifsc_code: res.config.bank2_ifsc_code || 'ICIC0000382',
                branch_address: res.config.bank2_branch_address || 'BANJARA HILLS'
              }
            ];
          }

          // Extract dynamic company profiles (KehanSri & K Energy)
          if (res.config.companies && typeof res.config.companies === 'object') {
            this.companies = JSON.parse(JSON.stringify(res.config.companies));
          } else {
            this.companies = {
              kehansri: {
                key: 'kehansri',
                name: 'KehanSri Technologies',
                legal_name: 'KehanSri Technologies and Services Private Limited',
                gstin: '36AAFCK9821K1Z4',
                address: 'Street- 19, Sri Shyam Nagar, Telecom Nagar, Gachibowli, Hyderabad, Telangana: 500081',
                city_state: 'Hyderabad, Telangana',
                email: 'sales@kehansrisolar.com',
                phone: '+91 9493858086',
                sales_contact: '9247561969',
                logo_url: '../assets/kehansri-solar-logo.png',
                bank_id: 'bank_1'
              },
              kenergy: {
                key: 'kenergy',
                name: 'KehanSri Energy (OPC) Private Limited',
                legal_name: 'KehanSri Energy (OPC) Private Limited',
                gstin: '36AAMCK6275A1ZG',
                address: 'Banjara Hills, Road No 12, Hyderabad, Telangana: 500034',
                city_state: 'Hyderabad, Telangana',
                email: 'Kenergysales02@gmail.com',
                phone: '+91-9515914141',
                sales_contact: '9247561969',
                logo_url: '../assets/k-energy-solutions.png',
                bank_id: 'bank_2'
              }
            };
          }

          // Extract custom logo if saved
          if (res.config.company_logo) {
            this.companyLogo = res.config.company_logo;
            if (this.currentBrand === 'custom') {
              window.B2BPdf.customLogoUrl = res.config.company_logo;
            }
            this.updateCustomLogoUI(res.config.company_logo);
          }

          // Extract company signature if saved or in localStorage
          const savedSig = res.config.company_signature || (typeof localStorage !== 'undefined' && localStorage.getItem('b2b_custom_signature')) || null;
          if (savedSig) {
            this.companySignature = savedSig;
            window.B2BPdf.customSignatureUrl = savedSig;
            this.updateCustomSignatureUI(savedSig);
          }

          this.populateCompanyProfilesUI();
          this.renderAdminBankAccounts();
          this.updateBankDropdownLabels();
          this.updateBrandCardsUI();
        }
      } catch (e) {
        console.warn('Failed to load company config', e);
      }
    },

    renderAdminBankAccounts() {
      const container = document.getElementById('admin-bank-accounts-container');
      if (!container) return;

      if (!this.bankAccounts || this.bankAccounts.length === 0) {
        this.bankAccounts = [
          {
            id: 'bank_1',
            label: 'KehanSri Solar (Primary)',
            bank_name: 'ICICI BANK',
            account_name: 'KehanSri Solar',
            account_number: '38205006367',
            ifsc_code: 'ICIC0000382',
            branch_address: 'Banjara Hills, Road No 12, Hyderabad: 500034'
          },
          {
            id: 'bank_2',
            label: 'K Energy Solutions (2nd Company)',
            bank_name: 'ICICI BANK LIMITED',
            account_name: 'KehanSri Energy (OPC) Private Limited',
            account_number: '038205006367',
            ifsc_code: 'ICIC0000382',
            branch_address: 'BANJARA HILLS'
          }
        ];
      }

      container.innerHTML = this.bankAccounts.map((acc, idx) => {
        const isFirst = idx === 0;
        const isSecond = idx === 1;
        const borderColor = isFirst ? '#3b82f6' : (isSecond ? '#10b981' : '#a855f7');
        const badgeText = isFirst ? 'Primary Bank' : (isSecond ? '2nd Company / PI Default' : `Bank #${idx + 1}`);
        const badgeColor = isFirst ? 'rgba(59, 130, 246, 0.2)' : (isSecond ? 'rgba(16, 185, 129, 0.2)' : 'rgba(168, 85, 247, 0.2)');
        const textColor = isFirst ? '#93c5fd' : (isSecond ? '#6ee7b7' : '#d8b4fe');

        return `
          <div class="bank-account-card" data-bank-idx="${idx}" style="background: rgba(15, 23, 42, 0.7); padding: 20px; border-radius: 12px; border: 1px solid ${borderColor}; position: relative; box-shadow: 0 4px 14px rgba(0,0,0,0.2);">
            <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 14px; border-bottom: 1px solid rgba(255,255,255,0.07); padding-bottom: 10px;">
              <div style="display: flex; align-items: center; gap: 8px;">
                <span style="font-size: 1.25rem;">🏦</span>
                <h3 style="font-size: 1.02rem; font-weight: 700; color: #fff; margin: 0;">Bank Account #${idx + 1}</h3>
                <span class="badge-status" style="background: ${badgeColor}; color: ${textColor}; font-size: 0.72rem; padding: 2px 8px;">${badgeText}</span>
              </div>
              ${this.bankAccounts.length > 1 ? `
                <button type="button" class="btn-secondary btn-sm" onclick="window.B2BApp.removeBankAccount(${idx})" title="Delete this bank account" style="color: #f87171; border-color: rgba(239, 68, 68, 0.3); font-size: 0.75rem; padding: 3px 10px;">
                  🗑️ Remove
                </button>
              ` : ''}
            </div>

            <div class="form-group" style="margin-bottom: 10px;">
              <label style="font-size: 0.76rem; color: #94a3b8; font-weight: 600; text-transform: uppercase;">Account Label / Nickname</label>
              <input type="text" class="form-control" data-field="label" data-idx="${idx}" value="${acc.label || ''}" placeholder="e.g. KehanSri Solar (Primary)" oninput="window.B2BApp.updateAdminBankAccountField(${idx}, 'label', this.value)">
            </div>

            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 10px;">
              <div class="form-group" style="margin-bottom: 0;">
                <label style="font-size: 0.76rem; color: #94a3b8; font-weight: 600; text-transform: uppercase;">Bank Name *</label>
                <input type="text" class="form-control" data-field="bank_name" data-idx="${idx}" value="${acc.bank_name || ''}" placeholder="e.g. ICICI BANK" required oninput="window.B2BApp.updateAdminBankAccountField(${idx}, 'bank_name', this.value)">
              </div>
              <div class="form-group" style="margin-bottom: 0;">
                <label style="font-size: 0.76rem; color: #94a3b8; font-weight: 600; text-transform: uppercase;">Account Holder / Beneficiary *</label>
                <input type="text" class="form-control" data-field="account_name" data-idx="${idx}" value="${acc.account_name || ''}" placeholder="e.g. KehanSri Solar" required oninput="window.B2BApp.updateAdminBankAccountField(${idx}, 'account_name', this.value)">
              </div>
            </div>

            <!-- Prominent Account Number Field (Highlighting easy edit/change) -->
            <div class="form-group" style="margin-bottom: 10px;">
              <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px;">
                <label style="font-size: 0.78rem; color: #60a5fa; font-weight: 700; text-transform: uppercase; margin: 0;">
                  Account Number * (Editable)
                </label>
                <span style="font-size: 0.72rem; color: #10b981; font-weight: 600;">✓ Synced to Proforma Invoice</span>
              </div>
              <input type="text" class="form-control bank-acc-num-input" data-field="account_number" data-idx="${idx}" value="${acc.account_number || ''}" placeholder="e.g. 38205006367" required style="font-family: 'JetBrains Mono', monospace; font-size: 1.05rem; font-weight: 700; letter-spacing: 1px; border: 1.5px solid rgba(96, 165, 250, 0.4); background: rgba(15, 23, 42, 0.95); color: #fff;" oninput="window.B2BApp.updateAdminBankAccountField(${idx}, 'account_number', this.value)">
            </div>

            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 10px;">
              <div class="form-group" style="margin-bottom: 0;">
                <label style="font-size: 0.76rem; color: #94a3b8; font-weight: 600; text-transform: uppercase;">IFSC Code *</label>
                <input type="text" class="form-control" data-field="ifsc_code" data-idx="${idx}" value="${acc.ifsc_code || ''}" placeholder="e.g. ICIC0000382" required oninput="window.B2BApp.updateAdminBankAccountField(${idx}, 'ifsc_code', this.value)">
              </div>
              <div class="form-group" style="margin-bottom: 0;">
                <label style="font-size: 0.76rem; color: #94a3b8; font-weight: 600; text-transform: uppercase;">UPI ID / VPA (Optional)</label>
                <input type="text" class="form-control" data-field="upi_id" data-idx="${idx}" value="${acc.upi_id || ''}" placeholder="e.g. payments@icici" oninput="window.B2BApp.updateAdminBankAccountField(${idx}, 'upi_id', this.value)">
              </div>
            </div>

            <div class="form-group" style="margin-bottom: 0;">
              <label style="font-size: 0.76rem; color: #94a3b8; font-weight: 600; text-transform: uppercase;">Branch Address</label>
              <textarea class="form-control" data-field="branch_address" data-idx="${idx}" rows="2" placeholder="e.g. Banjara Hills, Road No 12, Hyderabad: 500034" oninput="window.B2BApp.updateAdminBankAccountField(${idx}, 'branch_address', this.value)">${acc.branch_address || ''}</textarea>
            </div>
          </div>
        `;
      }).join('');
    },

    updateAdminBankAccountField(index, field, value) {
      if (this.bankAccounts && this.bankAccounts[index]) {
        this.bankAccounts[index][field] = value;
      }
    },

    addBankAccount() {
      if (!this.bankAccounts) this.bankAccounts = [];
      const newIdx = this.bankAccounts.length + 1;
      const newId = 'bank_' + Date.now();
      this.bankAccounts.push({
        id: newId,
        label: `Bank Account #${newIdx}`,
        bank_name: '',
        account_name: (this.companyConfig && this.companyConfig.account_name) || 'KehanSri Solar',
        account_number: '',
        ifsc_code: '',
        branch_address: '',
        upi_id: ''
      });
      this.renderAdminBankAccounts();
      this.updateBankDropdownLabels();
      this.showToast(`➕ Added Bank Account #${newIdx}. Fill in the account number and click Save!`, 'info');

      // Scroll smoothly to the newly added bank account card
      setTimeout(() => {
        const container = document.getElementById('admin-bank-accounts-container');
        if (container && container.lastElementChild) {
          container.lastElementChild.scrollIntoView({ behavior: 'smooth', block: 'center' });
          const accInput = container.lastElementChild.querySelector('.bank-acc-num-input');
          if (accInput) accInput.focus();
        }
      }, 50);
    },

    removeBankAccount(index) {
      if (!this.bankAccounts || this.bankAccounts.length <= 1) {
        this.showToast('At least one bank account must remain.', 'warning');
        return;
      }
      const removedLabel = this.bankAccounts[index].label || `Bank #${index + 1}`;
      this.bankAccounts.splice(index, 1);
      this.renderAdminBankAccounts();
      this.updateBankDropdownLabels();
      this.showToast(`Removed "${removedLabel}". Click Save to persist this change.`, 'info');
    },

    populateAdminBankForm() {
      this.populateCompanyProfilesUI();
      this.renderAdminBankAccounts();
      this.updateBankDropdownLabels();
      this.updateBrandCardsUI();
      if (this.companyLogo) {
        this.updateCustomLogoUI(this.companyLogo);
      }
    },

    populateCompanyProfilesUI() {
      if (!this.companies) return;
      const k = this.companies.kehansri || {};
      const e = this.companies.kenergy || {};

      const setVal = (id, val) => {
        const el = document.getElementById(id);
        if (el && val !== undefined && val !== null) el.value = val;
      };

      setVal('comp-kehansri-name', k.name || 'KehanSri Technologies');
      setVal('comp-kehansri-legal', k.legal_name || 'KehanSri Technologies and Services Private Limited');
      setVal('comp-kehansri-gstin', k.gstin || '36AAFCK9821K1Z4');
      setVal('comp-kehansri-address', k.address || 'Street- 19, Sri Shyam Nagar, Telecom Nagar, Gachibowli, Hyderabad, Telangana: 500081');
      setVal('comp-kehansri-city', k.city_state || 'Hyderabad, Telangana');
      setVal('comp-kehansri-email', k.email || 'sales@kehansrisolar.com');
      setVal('comp-kehansri-phone', k.phone || '+91 9493858086');
      setVal('comp-kehansri-sales', k.sales_contact || '9247561969');

      setVal('comp-kenergy-name', e.name || 'KehanSri Energy (OPC) Private Limited');
      setVal('comp-kenergy-legal', e.legal_name || 'KehanSri Energy (OPC) Private Limited');
      setVal('comp-kenergy-gstin', e.gstin || '36AAMCK6275A1ZG');
      setVal('comp-kenergy-address', e.address || 'Banjara Hills, Road No 12, Hyderabad, Telangana: 500034');
      setVal('comp-kenergy-city', e.city_state || 'Hyderabad, Telangana');
      setVal('comp-kenergy-email', e.email || 'Kenergysales02@gmail.com');
      setVal('comp-kenergy-phone', e.phone || '+91-9515914141');
      setVal('comp-kenergy-sales', e.sales_contact || '9247561969');

      this.populateCompanyBankDropdowns();
    },

    populateCompanyBankDropdowns() {
      const accounts = (this.bankAccounts && this.bankAccounts.length > 0)
        ? this.bankAccounts
        : ((this.companyConfig && this.companyConfig.bank_accounts) || []);

      const populateSelect = (selectId, selectedBankId, fallbackId) => {
        const sel = document.getElementById(selectId);
        if (!sel) return;
        if (accounts.length > 0) {
          sel.innerHTML = accounts.map((acc, i) => {
            const val = acc.id || `bank_${i + 1}`;
            const label = acc.label || `Bank ${i + 1}: ${acc.bank_name || 'Account'}`;
            const num = acc.account_number ? ` - ${acc.account_number}` : '';
            return `<option value="${val}">${label} (${acc.bank_name || 'Bank'}${num})</option>`;
          }).join('');
        }
        const targetVal = selectedBankId || fallbackId;
        const matched = Array.from(sel.options).find(o => o.value === targetVal || o.value.replace('_', '') === targetVal.replace('_', ''));
        if (matched) {
          sel.value = matched.value;
        } else if (sel.options.length > 0) {
          sel.value = sel.options[0].value;
        }
      };

      const kBankId = (this.companies && this.companies.kehansri && this.companies.kehansri.bank_id) || 'bank_1';
      const eBankId = (this.companies && this.companies.kenergy && this.companies.kenergy.bank_id) || 'bank_2';

      populateSelect('comp-kehansri-bank', kBankId, 'bank_1');
      populateSelect('comp-kenergy-bank', eBankId, 'bank_2');
    },

    updateBankDropdownLabels() {
      const accounts = (this.bankAccounts && this.bankAccounts.length > 0)
        ? this.bankAccounts
        : ((this.companyConfig && this.companyConfig.bank_accounts) || []);

      if (!accounts || accounts.length === 0) return;

      // 1. Quotation Creator Bank Selector
      const quoteBankSel = document.getElementById('b2b-quote-select-bank');
      if (quoteBankSel) {
        const curVal = quoteBankSel.value;
        quoteBankSel.innerHTML = accounts.map((acc, i) => {
          const val = acc.id || `bank_${i + 1}`;
          const label = acc.label || `Bank ${i + 1}: ${acc.bank_name || 'Account'}`;
          const num = acc.account_number ? ` - ${acc.account_number}` : '';
          return `<option value="${val}">${label} (${acc.bank_name || 'Bank'}${num})</option>`;
        }).join('');
        if (curVal && accounts.some((a, i) => (a.id || `bank_${i + 1}`) === curVal)) {
          quoteBankSel.value = curVal;
        } else if (accounts.length > 1) {
          quoteBankSel.value = accounts[1].id || 'bank_2';
        }
      }

      // 2. Proforma Invoice Modal Bank Selector
      const modalBankSel = document.getElementById('select-pi-modal-bank');
      if (modalBankSel) {
        const curVal = modalBankSel.value;
        modalBankSel.innerHTML = accounts.map((acc, i) => {
          const val = acc.id || `bank_${i + 1}`;
          const label = acc.label || `Bank ${i + 1}`;
          const num = acc.account_number ? ` (${acc.account_number})` : '';
          return `<option value="${val}">${label}${num}</option>`;
        }).join('');
        if (curVal && accounts.some((a, i) => (a.id || `bank_${i + 1}`) === curVal)) {
          modalBankSel.value = curVal;
        } else if (accounts.length > 1) {
          modalBankSel.value = accounts[1].id || 'bank_2';
        }
      }

      // 3. Update Bank Dropdowns in Admin Company Profiles
      this.populateCompanyBankDropdowns();
    },

    setCompanyBrand(brandKey) {
      this.currentBrand = brandKey;
      localStorage.setItem('kehansri_b2b_brand', brandKey);
      window.B2BPdf.selectedBrandKey = brandKey;

      // 1. Update quick brand toggle buttons in topbar
      document.querySelectorAll('.btn-quick-brand-toggle').forEach(btn => {
        if (btn.getAttribute('data-brand') === brandKey) {
          btn.classList.add('active');
          btn.style.background = '#ffffff';
          btn.style.borderColor = 'rgba(0, 0, 0, 0.08)';
          btn.style.color = 'var(--primary-blue, #0071e3)';
          btn.style.boxShadow = '0 2px 8px rgba(0, 0, 0, 0.08), 0 1px 2px rgba(0, 0, 0, 0.04)';
        } else {
          btn.classList.remove('active');
          btn.style.background = 'transparent';
          btn.style.borderColor = 'transparent';
          btn.style.color = 'var(--text-muted, #6e6e73)';
          btn.style.boxShadow = 'none';
        }
      });

      // 2. Update quote creator brand buttons
      document.querySelectorAll('.btn-quote-brand').forEach(btn => {
        if (btn.getAttribute('data-quote-brand') === brandKey) {
          btn.classList.add('active');
          btn.style.background = '#ffffff';
          btn.style.borderColor = 'rgba(0, 0, 0, 0.08)';
          btn.style.color = 'var(--primary-blue, #0071e3)';
          btn.style.boxShadow = '0 2px 8px rgba(0, 0, 0, 0.08), 0 1px 2px rgba(0, 0, 0, 0.04)';
        } else {
          btn.classList.remove('active');
          btn.style.background = 'transparent';
          btn.style.borderColor = 'transparent';
          btn.style.color = 'var(--text-muted, #6e6e73)';
          btn.style.boxShadow = 'none';
        }
      });

      // 3. Auto-select corresponding bank for the active brand
      const targetBankId = brandKey === 'kehansri'
        ? ((this.companies && this.companies.kehansri && this.companies.kehansri.bank_id) || 'bank_1')
        : ((this.companies && this.companies.kenergy && this.companies.kenergy.bank_id) || 'bank_2');

      const quoteBank = document.getElementById('b2b-quote-select-bank');
      if (quoteBank) {
        const opt = Array.from(quoteBank.options).find(o => o.value === targetBankId || o.value.replace('_', '') === targetBankId.replace('_', ''));
        if (opt) quoteBank.value = opt.value;
      }
      const modalBank = document.getElementById('select-pi-modal-bank');
      if (modalBank) {
        const opt = Array.from(modalBank.options).find(o => o.value === targetBankId || o.value.replace('_', '') === targetBankId.replace('_', ''));
        if (opt) {
          modalBank.value = opt.value;
          window.B2BPdf.selectedBankKey = opt.value;
        }
      }

      // 4. Update Admin Console cards & badges
      this.updateBrandCardsUI();

      // 5. Update PI modal select if present
      const modalBrandSel = document.getElementById('select-pi-modal-brand');
      if (modalBrandSel) modalBrandSel.value = brandKey;

      // 6. Update Sidebar brand text
      const sidebarBrand = document.getElementById('b2b-sidebar-brand-name');
      const sidebarSub = document.getElementById('b2b-sidebar-brand-sub');
      if (brandKey === 'kenergy') {
        if (sidebarBrand) sidebarBrand.textContent = 'K Energy B2B';
        if (sidebarSub) sidebarSub.textContent = 'KehanSri Energy (OPC) Private Limited';
      } else if (brandKey === 'custom') {
        if (sidebarBrand) sidebarBrand.textContent = 'Custom Brand';
        if (sidebarSub) sidebarSub.textContent = 'Template Logo Active';
      } else {
        if (sidebarBrand) sidebarBrand.textContent = 'KehanSri Tech B2B';
        if (sidebarSub) sidebarSub.textContent = 'KehanSri Technologies & Services';
      }

      // 7. If PI modal is currently open, re-render it with new brand/logo/GSTIN!
      if (this.activePI) {
        const target = document.getElementById('pi-modal-render-container');
        window.B2BPdf.setBrandChoice(brandKey, target);
      }
    },

    updateBrandCardsUI() {
      const cardKehansri = document.getElementById('admin-card-brand-kehansri');
      const cardKEnergy = document.getElementById('admin-card-brand-kenergy');
      const cardCustom = document.getElementById('admin-card-brand-custom');
      const activeBadge = document.getElementById('admin-logo-active-badge');

      if (cardKehansri) {
        cardKehansri.style.border = this.currentBrand === 'kehansri' ? '2px solid var(--primary-blue, #0071e3)' : '1px solid var(--border-color)';
      }
      if (cardKEnergy) {
        cardKEnergy.style.border = this.currentBrand === 'kenergy' ? '2px solid var(--accent-amber, #ff9500)' : '1px solid var(--border-color)';
      }
      if (cardCustom) {
        cardCustom.style.border = this.currentBrand === 'custom' ? '2px solid var(--accent-purple, #af52de)' : '1px solid var(--border-color)';
      }

      if (activeBadge) {
        if (this.currentBrand === 'kenergy') {
          const gstin = (this.companies && this.companies.kenergy && this.companies.kenergy.gstin) || '36AAMCK6275A1ZG';
          activeBadge.textContent = `Active: ⚡ KehanSri Energy (OPC) Pvt Ltd (GST: ${gstin})`;
          activeBadge.style.background = 'rgba(255, 149, 0, 0.12)';
          activeBadge.style.color = '#d97706';
        } else if (this.currentBrand === 'custom') {
          activeBadge.textContent = 'Active: 🖼️ Custom Company Logo';
          activeBadge.style.background = 'rgba(175, 82, 222, 0.12)';
          activeBadge.style.color = '#8936b2';
        } else {
          const gstin = (this.companies && this.companies.kehansri && this.companies.kehansri.gstin) || '36AAFCK9821K1Z4';
          activeBadge.textContent = `Active: ☀️ KehanSri Technologies (GST: ${gstin})`;
          activeBadge.style.background = 'rgba(0, 113, 227, 0.12)';
          activeBadge.style.color = '#0071e3';
        }
      }
    },

    updateCustomLogoUI(logoUrl) {
      if (!logoUrl) return;
      const imgPreview = document.getElementById('img-admin-logo-preview');
      const thumb = document.getElementById('admin-custom-logo-thumb');
      const customOpt = document.getElementById('opt-modal-brand-custom');
      const quoteBtnCustom = document.getElementById('btn-quote-brand-custom');

      if (imgPreview) imgPreview.src = logoUrl;
      if (thumb) thumb.src = logoUrl;
      if (customOpt) customOpt.style.display = '';
      if (quoteBtnCustom) quoteBtnCustom.style.display = '';
    },

    handleLogoFileUpload(file) {
      if (!file || !file.type.startsWith('image/')) {
        this.showToast('Please select a valid image file (PNG, JPG, SVG, WebP)', 'warning');
        return;
      }
      const reader = new FileReader();
      reader.onload = (e) => {
        const dataUrl = e.target.result;
        this.companyLogo = dataUrl;
        window.B2BPdf.customLogoUrl = dataUrl;
        this.updateCustomLogoUI(dataUrl);
        this.setCompanyBrand('custom');
        this.showToast('Company logo updated! Click "Save Bank Accounts & Company Branding" to make it permanent.', 'success');
      };
      reader.readAsDataURL(file);
    },

    handleModalLogoUpload(file) {
      if (!file || !file.type.startsWith('image/')) {
        this.showToast('Please select a valid image file (PNG, JPG, SVG)', 'warning');
        return;
      }
      const reader = new FileReader();
      reader.onload = (e) => {
        const dataUrl = e.target.result;
        this.companyLogo = dataUrl;
        window.B2BPdf.setCustomLogo(dataUrl, document.getElementById('pi-modal-render-container'));
        this.updateCustomLogoUI(dataUrl);
        const modalBrandSel = document.getElementById('select-pi-modal-brand');
        if (modalBrandSel) modalBrandSel.value = 'custom';
        this.showToast('Template logo updated in Proforma Invoice! Go to Admin Console to save permanently.', 'success');
      };
      reader.readAsDataURL(file);
    },

    handleApplyLogoUrl() {
      const urlInput = document.getElementById('adm-custom-logo-url');
      const url = urlInput ? urlInput.value.trim() : '';
      if (!url) {
        this.showToast('Please enter an image URL', 'warning');
        return;
      }
      this.companyLogo = url;
      window.B2BPdf.customLogoUrl = url;
      this.updateCustomLogoUI(url);
      this.setCompanyBrand('custom');
      this.showToast('Company logo URL applied to template!', 'success');
    },

    handleResetLogo() {
      this.companyLogo = null;
      window.B2BPdf.customLogoUrl = null;
      const imgPreview = document.getElementById('img-admin-logo-preview');
      const thumb = document.getElementById('admin-custom-logo-thumb');
      if (imgPreview) imgPreview.src = '../assets/kehansri-solar-logo.png';
      if (thumb) thumb.src = '../assets/kehansri-solar-logo.png';
      this.setCompanyBrand('kehansri');
      this.showToast('Reset to KehanSri Solar official logo.', 'info');
    },

    handleModalSignatureUpload(file) {
      if (!file || !file.type.startsWith('image/')) {
        this.showToast('Please select a valid image file (PNG, JPG, SVG)', 'warning');
        return;
      }
      const reader = new FileReader();
      reader.onload = (e) => {
        const dataUrl = e.target.result;
        this.companySignature = dataUrl;
        try { localStorage.setItem('b2b_custom_signature', dataUrl); } catch (_) {}
        window.B2BPdf.setCustomSignature(dataUrl, document.getElementById('pi-modal-render-container'));
        this.updateCustomSignatureUI(dataUrl);
        this.showToast('Digital signature updated in Proforma Invoice template!', 'success');
      };
      reader.readAsDataURL(file);
    },

    handleAdminSignatureUpload(file) {
      if (!file || !file.type.startsWith('image/')) {
        this.showToast('Please select a valid image file (PNG, JPG, SVG)', 'warning');
        return;
      }
      const reader = new FileReader();
      reader.onload = (e) => {
        const dataUrl = e.target.result;
        this.companySignature = dataUrl;
        window.B2BPdf.customSignatureUrl = dataUrl;
        try { localStorage.setItem('b2b_custom_signature', dataUrl); } catch (_) {}
        this.updateCustomSignatureUI(dataUrl);
        this.showToast('Company signature uploaded! Click "Save Company Profiles" below to save permanently.', 'success');
      };
      reader.readAsDataURL(file);
    },

    handleResetSignature(isAdmin = false) {
      this.companySignature = null;
      window.B2BPdf.resetCustomSignature(document.getElementById('pi-modal-render-container'));
      this.updateCustomSignatureUI(null);
      this.showToast('Reset to official vector signature stamp.', 'info');
    },

    updateCustomSignatureUI(sigUrl) {
      const imgPreview = document.getElementById('img-admin-sig-preview');
      const placeholder = document.getElementById('txt-admin-sig-placeholder');
      if (sigUrl) {
        if (imgPreview) {
          imgPreview.src = sigUrl;
          imgPreview.style.display = 'block';
        }
        if (placeholder) placeholder.style.display = 'none';
      } else {
        if (imgPreview) {
          imgPreview.src = '';
          imgPreview.style.display = 'none';
        }
        if (placeholder) placeholder.style.display = 'block';
      }
    },

    openSignatureModal(context = 'modal') {
      this.signatureContext = context;
      const modal = document.getElementById('b2b-modal-signature');
      if (modal) {
        modal.style.display = 'flex';
      }
      // Ensure canvas is properly sized after display:flex layout pass
      setTimeout(() => {
        this.initSignaturePad();
      }, 50);
      setTimeout(() => {
        if (this.signaturePad) this.signaturePad.resizeCanvas();
      }, 150);
    },

    closeSignatureModal() {
      const modal = document.getElementById('b2b-modal-signature');
      if (modal) modal.style.display = 'none';
      this._pendingUploadedSig = null;
      const previewBox = document.getElementById('b2b-sig-upload-preview-box');
      if (previewBox) previewBox.style.display = 'none';
    },

    initSignaturePad() {
      const canvas = document.getElementById('b2b-signature-canvas');
      if (!canvas) return;
      const SigClass = window.SignaturePad || (typeof SignaturePad !== 'undefined' ? SignaturePad : null);
      if (!SigClass) {
        console.warn('SignaturePad class is not loaded');
        return;
      }
      if (!this.signaturePad) {
        this.signaturePad = new SigClass(canvas, {
          strokeColor: '#0f2b5c',
          lineWidth: 2.6
        });
      } else {
        this.signaturePad.resizeCanvas();
      }
    },

    handleApplyDrawnSignature() {
      if (!this.signaturePad || this.signaturePad.isEmpty()) {
        this.showToast('Please draw your signature inside the box before applying', 'warning');
        return;
      }
      const dataUrl = this.signaturePad.toDataURL();
      if (!dataUrl) {
        this.showToast('Canvas is empty', 'warning');
        return;
      }

      this.companySignature = dataUrl;
      try { localStorage.setItem('b2b_custom_signature', dataUrl); } catch (_) {}
      this.updateCustomSignatureUI(dataUrl);

      if (this.signatureContext === 'admin') {
        window.B2BPdf.customSignatureUrl = dataUrl;
        this.showToast('Digital signature captured! Click "Save Company Profiles" to save permanently.', 'success');
      } else {
        window.B2BPdf.setCustomSignature(dataUrl, document.getElementById('pi-modal-render-container'));
        this.showToast('Digital signature applied to template!', 'success');
      }
      this.closeSignatureModal();
    },

    async handleSaveDualBanks(e) {
      if (e) e.preventDefault();
      const btn = document.getElementById('btn-save-admin-banks');
      if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<span>⏳ Saving and synchronizing...</span>';
      }

      // Collect data directly from inputs to make sure every field change is captured
      const container = document.getElementById('admin-bank-accounts-container');
      if (container) {
        const cards = container.querySelectorAll('.bank-account-card');
        cards.forEach((card, idx) => {
          if (!this.bankAccounts[idx]) return;
          const getVal = (field) => {
            const input = card.querySelector(`[data-field="${field}"]`);
            return input ? input.value.trim() : '';
          };
          this.bankAccounts[idx].label = getVal('label') || `Bank Account #${idx + 1}`;
          this.bankAccounts[idx].bank_name = getVal('bank_name');
          this.bankAccounts[idx].account_name = getVal('account_name');
          this.bankAccounts[idx].account_number = getVal('account_number');
          this.bankAccounts[idx].ifsc_code = getVal('ifsc_code');
          this.bankAccounts[idx].branch_address = getVal('branch_address');
          this.bankAccounts[idx].upi_id = getVal('upi_id');
        });
      }

      // Validate required fields
      for (let i = 0; i < this.bankAccounts.length; i++) {
        const acc = this.bankAccounts[i];
        if (!acc.bank_name || !acc.account_number) {
          this.showToast(`Bank #${i + 1} requires Bank Name and Account Number.`, 'warning');
          if (btn) {
            btn.disabled = false;
            btn.innerHTML = '<span>💾 Save Bank Accounts &amp; Company Branding</span>';
          }
          return;
        }
      }

      const b1 = this.bankAccounts[0] || {};
      const b2 = this.bankAccounts[1] || {};

      // Collect Dual Company Entities Profile Data (KehanSri Technologies & K Energy)
      const compKehansri = {
        key: 'kehansri',
        name: (document.getElementById('comp-kehansri-name') ? document.getElementById('comp-kehansri-name').value.trim() : '') || 'KehanSri Technologies',
        legal_name: (document.getElementById('comp-kehansri-legal') ? document.getElementById('comp-kehansri-legal').value.trim() : '') || 'KehanSri Technologies and Services Private Limited',
        gstin: ((document.getElementById('comp-kehansri-gstin') ? document.getElementById('comp-kehansri-gstin').value.trim() : '') || '36AAFCK9821K1Z4').toUpperCase(),
        address: (document.getElementById('comp-kehansri-address') ? document.getElementById('comp-kehansri-address').value.trim() : '') || 'Street- 19, Sri Shyam Nagar, Telecom Nagar, Gachibowli, Hyderabad, Telangana: 500081',
        city_state: (document.getElementById('comp-kehansri-city') ? document.getElementById('comp-kehansri-city').value.trim() : '') || 'Hyderabad, Telangana',
        email: (document.getElementById('comp-kehansri-email') ? document.getElementById('comp-kehansri-email').value.trim() : '') || 'sales@kehansrisolar.com',
        phone: (document.getElementById('comp-kehansri-phone') ? document.getElementById('comp-kehansri-phone').value.trim() : '') || '+91 9493858086',
        sales_contact: (document.getElementById('comp-kehansri-sales') ? document.getElementById('comp-kehansri-sales').value.trim() : '') || '9247561969',
        logo_url: '../assets/kehansri-solar-logo.png',
        bank_id: (document.getElementById('comp-kehansri-bank') ? document.getElementById('comp-kehansri-bank').value : '') || 'bank_1'
      };

      const compKEnergy = {
        key: 'kenergy',
        name: (document.getElementById('comp-kenergy-name') ? document.getElementById('comp-kenergy-name').value.trim() : '') || 'KehanSri Energy (OPC) Private Limited',
        legal_name: (document.getElementById('comp-kenergy-legal') ? document.getElementById('comp-kenergy-legal').value.trim() : '') || 'KehanSri Energy (OPC) Private Limited',
        gstin: ((document.getElementById('comp-kenergy-gstin') ? document.getElementById('comp-kenergy-gstin').value.trim() : '') || '36AAMCK6275A1ZG').toUpperCase(),
        address: (document.getElementById('comp-kenergy-address') ? document.getElementById('comp-kenergy-address').value.trim() : '') || 'Banjara Hills, Road No 12, Hyderabad, Telangana: 500034',
        city_state: (document.getElementById('comp-kenergy-city') ? document.getElementById('comp-kenergy-city').value.trim() : '') || 'Hyderabad, Telangana',
        email: (document.getElementById('comp-kenergy-email') ? document.getElementById('comp-kenergy-email').value.trim() : '') || 'Kenergysales02@gmail.com',
        phone: (document.getElementById('comp-kenergy-phone') ? document.getElementById('comp-kenergy-phone').value.trim() : '') || '+91-9515914141',
        sales_contact: (document.getElementById('comp-kenergy-sales') ? document.getElementById('comp-kenergy-sales').value.trim() : '') || '9247561969',
        logo_url: '../assets/k-energy-solutions.png',
        bank_id: (document.getElementById('comp-kenergy-bank') ? document.getElementById('comp-kenergy-bank').value : '') || 'bank_2'
      };

      this.companies = {
        kehansri: compKehansri,
        kenergy: compKEnergy
      };

      const payload = {
        bank_accounts: this.bankAccounts,
        company_logo: this.companyLogo,
        companies: this.companies,
        company_signature: this.companySignature || '',
        // Backward compatibility sync for Bank 1
        bank_label: b1.label || 'KehanSri Solar (Primary)',
        bank_name: b1.bank_name || 'ICICI BANK',
        account_name: b1.account_name || 'KehanSri Solar',
        account_number: b1.account_number || '',
        ifsc_code: b1.ifsc_code || '',
        branch_address: b1.branch_address || '',
        // Backward compatibility sync for Bank 2
        bank2_label: b2.label || 'K Energy Solutions (2nd Company)',
        bank2_name: b2.bank_name || 'ICICI BANK LIMITED',
        bank2_account_name: b2.account_name || 'KehanSri Energy (OPC) Private Limited',
        bank2_account_number: b2.account_number || '',
        bank2_ifsc_code: b2.ifsc_code || '',
        bank2_branch_address: b2.branch_address || ''
      };

      try {
        const res = await window.B2BApi.saveConfig(payload);
        if (res && res.success) {
          this.companyConfig = { ...(this.companyConfig || {}), ...payload, companies: this.companies };
          window.B2BPdf.companyConfig = this.companyConfig;
          this.updateBankDropdownLabels();
          this.populateCompanyProfilesUI();
          this.updateBrandCardsUI();
          if (this.activePI) {
            const target = document.getElementById('pi-modal-render-container');
            window.B2BPdf.setBrandChoice(this.currentBrand, target);
          }
          this.showToast('✅ Dual company profiles, GSTINs, and bank accounts successfully saved and synchronized!', 'success');
        }
      } catch (err) {
        this.showToast(err.message || 'Failed to save configuration', 'error');
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.innerHTML = '<span>💾 Save Company Profiles, GSTINs &amp; Bank Accounts</span>';
        }
      }
    },

    // -------------------------------------------------------------
    // Search Filtering
    // -------------------------------------------------------------
    filterQuotesTable(term) {
      const q = term.toLowerCase();
      const rows = document.querySelectorAll('#b2b-quotes-table-tbody tr');
      rows.forEach(r => {
        r.style.display = r.textContent.toLowerCase().includes(q) ? '' : 'none';
      });
    },

    filterPITable(term) {
      const q = term.toLowerCase();
      const rows = document.querySelectorAll('#b2b-pi-table-tbody tr');
      rows.forEach(r => {
        r.style.display = r.textContent.toLowerCase().includes(q) ? '' : 'none';
      });
    },

    filterDealersCards(term) {
      const q = term.toLowerCase();
      const cards = document.querySelectorAll('#b2b-dealers-cards-container .b2b-card');
      cards.forEach(c => {
        c.style.display = c.textContent.toLowerCase().includes(q) ? '' : 'none';
      });
    },

    filterProductsCards(term) {
      const q = term.toLowerCase();
      const cards = document.querySelectorAll('#b2b-products-grid-container .b2b-card');
      cards.forEach(c => {
        c.style.display = c.textContent.toLowerCase().includes(q) ? '' : 'none';
      });
    },

    // -------------------------------------------------------------
    // Team & User Management (Admin Console)
    // -------------------------------------------------------------
    async loadTeamUsers() {
      const tbody = document.getElementById('b2b-team-users-tbody');
      const countBadge = document.getElementById('b2b-team-users-count');
      if (!tbody) return;

      tbody.innerHTML = '<tr><td colspan="7" style="text-align: center; color: #64748b; padding: 24px;">Loading user accounts...</td></tr>';

      try {
        const res = await window.B2BApi.getUsers();
        const users = (res && res.users) || [];
        this.teamUsers = users;

        if (countBadge) {
          countBadge.textContent = `${users.length} Registered Accounts`;
        }

        if (users.length === 0) {
          tbody.innerHTML = '<tr><td colspan="7" style="text-align: center; color: #94a3b8; padding: 24px;">No team users found. Click "Add New User" to register a team member.</td></tr>';
          return;
        }

        const currentUser = (window.B2BAuth && window.B2BAuth.currentUser) || {};
        const isAdmin = currentUser.isAdmin || currentUser.role === 'admin';

        tbody.innerHTML = users.map(u => {
          let roleBadgeClass = 'role-badge-exec';
          let roleLabel = 'Commercial Exec';
          let portalScope = '🏢 B2B Commercial Portal';
          let portalColor = '#38bdf8';

          if (u.role === 'admin') {
            roleBadgeClass = 'role-badge-admin';
            roleLabel = 'Administrator';
            portalScope = '👑 Dual Portals (B2C & B2B)';
            portalColor = '#c084fc';
          } else if (u.role === 'b2b_manager') {
            roleBadgeClass = 'role-badge-manager';
            roleLabel = 'B2B Manager';
            portalScope = '🏢 B2B Commercial Portal';
            portalColor = '#60a5fa';
          } else if (u.role === 'sales') {
            roleBadgeClass = 'role-badge-sales';
            roleLabel = 'B2C Sales Rep';
            portalScope = '☀️ B2C Residential Portal';
            portalColor = '#fb923c';
          }

          const initials = (u.display_name || u.username || 'U').substring(0, 2).toUpperCase();
          const contact = u.phone || u.email || '—';
          const isCurrent = (currentUser.username || '').toUpperCase() === (u.username || '').toUpperCase();

          const actionsHtml = isAdmin
            ? `<div style="display: flex; gap: 8px; justify-content: flex-end;">
                 <button type="button" class="btn-secondary btn-sm" onclick="window.B2BApp.openEditUserModal('${u.id}')" style="font-size: 0.76rem; padding: 4px 10px; color: #38bdf8; border-color: rgba(56, 189, 248, 0.4);" title="Edit user & change password">
                   <span>✏️ Edit / Password</span>
                 </button>
                 ${!isCurrent && u.username !== 'ADMIN'
                   ? `<button type="button" class="btn-secondary btn-sm" onclick="window.B2BApp.handleDeleteUser('${u.id}', '${u.username}')" style="font-size: 0.76rem; padding: 4px 10px; color: #ef4444; border-color: rgba(239, 68, 68, 0.4);" title="Delete user account">
                        <span>🗑️ Delete</span>
                      </button>`
                   : `<span style="font-size: 0.72rem; color: #94a3b8; padding: 4px 8px;">(Protected)</span>`
                 }
               </div>`
            : `<span style="font-size: 0.75rem; color: #64748b; font-style: italic;">View-only</span>`;

          return `
            <tr>
              <td>
                <div style="display: flex; align-items: center; gap: 10px;">
                  <div style="width: 32px; height: 32px; border-radius: 8px; background: rgba(59, 130, 246, 0.2); color: #60a5fa; font-weight: 800; font-size: 0.78rem; display: flex; align-items: center; justify-content: center;">
                    ${initials}
                  </div>
                  <div>
                    <strong style="color: #fff; font-size: 0.88rem;">@${u.username}</strong>
                    ${isCurrent ? '<span class="badge-status badge-confirmed" style="font-size: 0.65rem; margin-left: 4px;">You</span>' : ''}
                  </div>
                </div>
              </td>
              <td style="font-weight: 600; color: #e2e8f0;">${u.display_name || u.username}</td>
              <td><span class="b2b-role-badge ${roleBadgeClass}">${roleLabel}</span></td>
              <td><span style="font-weight: 600; font-size: 0.78rem; color: ${portalColor};">${portalScope}</span></td>
              <td style="font-size: 0.8rem; color: #94a3b8;">${contact}</td>
              <td><span class="badge-status badge-confirmed">Active</span></td>
              <td style="text-align: right;">${actionsHtml}</td>
            </tr>
          `;
        }).join('');
      } catch (e) {
        console.error('Failed to load team users', e);
        tbody.innerHTML = '<tr><td colspan="7" style="text-align: center; color: #f87171; padding: 24px;">Failed to load user accounts.</td></tr>';
      }
    },

    async handleCreateUser(e) {
      if (e) e.preventDefault();
      const uInp = document.getElementById('new-b2b-user-username');
      const nInp = document.getElementById('new-b2b-user-fullname');
      const rInp = document.getElementById('new-b2b-user-role');
      const pInp = document.getElementById('new-b2b-user-password');
      const phInp = document.getElementById('new-b2b-user-phone');
      const emInp = document.getElementById('new-b2b-user-email');
      const btn = document.getElementById('b2b-btn-submit-create-user');

      const username = uInp ? uInp.value.trim() : '';
      const displayName = nInp ? nInp.value.trim() : '';
      const role = rInp ? rInp.value : 'b2b_executive';
      const password = pInp ? pInp.value.trim() : '';
      const phone = phInp ? phInp.value.trim() : '';
      const email = emInp ? emInp.value.trim() : '';

      if (!username || username.length < 3) {
        this.showToast('Username must be at least 3 characters long', 'warning');
        return;
      }
      if (!displayName) {
        this.showToast('Please enter full display name', 'warning');
        return;
      }
      if (!password || password.length < 4) {
        this.showToast('Password must be at least 4 characters long', 'warning');
        return;
      }

      if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<span>⏳ Creating Account...</span>';
      }

      try {
        const res = await window.B2BApi.createUser({
          username,
          displayName,
          role,
          password,
          phone,
          email
        });

        if (res && res.success) {
          this.showToast(`Account created for @${username} (${displayName})!`, 'success');
          const addCard = document.getElementById('b2b-add-user-card');
          if (addCard) addCard.style.display = 'none';
          const form = document.getElementById('b2b-form-create-user');
          if (form) form.reset();
          await this.loadTeamUsers();
        } else {
          this.showToast(res.error || 'Failed to create user', 'error');
        }
      } catch (err) {
        this.showToast(err.message || 'Error creating user account', 'error');
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.innerHTML = '<span>➕ Create Account &amp; Grant Access</span>';
        }
      }
    },

    openEditUserModal(userId) {
      const users = this.teamUsers || [];
      const user = users.find(u => String(u.id) === String(userId) || u.username === userId);
      if (!user) {
        this.showToast('User record not found', 'error');
        return;
      }

      const modal = document.getElementById('modal-b2b-edit-user');
      if (!modal) return;

      const setVal = (id, val) => {
        const el = document.getElementById(id);
        if (el) el.value = val || '';
      };

      setVal('edit-b2b-user-id', user.id);
      setVal('edit-b2b-user-username', user.username);
      setVal('edit-b2b-user-fullname', user.display_name || user.username);
      setVal('edit-b2b-user-role', user.role || 'b2b_executive');
      setVal('edit-b2b-user-phone', user.phone || '');
      setVal('edit-b2b-user-email', user.email || '');
      setVal('edit-b2b-user-password', '');
      setVal('edit-b2b-user-confirm-password', '');

      const sub = document.getElementById('lbl-b2b-edit-user-sub');
      if (sub) sub.textContent = `Editing credentials for @${user.username} (${user.display_name || user.username})`;

      const errBox = document.getElementById('b2b-edit-user-error');
      if (errBox) errBox.style.display = 'none';

      modal.style.display = 'flex';
    },

    closeEditUserModal() {
      const modal = document.getElementById('modal-b2b-edit-user');
      if (modal) modal.style.display = 'none';
    },

    async handleSaveEditUser(e) {
      if (e) e.preventDefault();
      const getVal = (id) => (document.getElementById(id)?.value || '').trim();
      const id = getVal('edit-b2b-user-id');
      const username = getVal('edit-b2b-user-username');
      const displayName = getVal('edit-b2b-user-fullname');
      const role = getVal('edit-b2b-user-role');
      const phone = getVal('edit-b2b-user-phone');
      const email = getVal('edit-b2b-user-email');
      const password = getVal('edit-b2b-user-password');
      const confirmPass = getVal('edit-b2b-user-confirm-password');
      const errBox = document.getElementById('b2b-edit-user-error');
      const btn = document.getElementById('btn-submit-b2b-edit-user');

      const showError = (msg) => {
        if (errBox) {
          errBox.textContent = msg;
          errBox.style.display = 'block';
        } else {
          this.showToast(msg, 'error');
        }
      };

      if (errBox) errBox.style.display = 'none';

      if (!username || username.length < 3) {
        showError('Username must be at least 3 characters long.');
        return;
      }
      if (!displayName) {
        showError('Display name is required.');
        return;
      }
      if (password && password.length < 4) {
        showError('New password must be at least 4 characters long.');
        return;
      }
      if (password && password !== confirmPass) {
        showError('Passwords do not match. Please re-enter.');
        return;
      }

      if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<span>⏳ Saving Changes...</span>';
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

        const res = await window.B2BApi.updateUser(payload);
        if (res && res.success) {
          this.closeEditUserModal();
          this.showToast(res.message || `Account '@${username}' updated successfully!`, 'success');
          await this.loadTeamUsers();
        } else {
          showError(res.error || 'Failed to update user');
        }
      } catch (err) {
        showError(err.message || 'Error updating user');
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.innerHTML = '<span>💾 Save User Changes</span>';
        }
      }
    },

    async handleDeleteUser(userId, username) {
      if (!confirm(`Are you sure you want to permanently delete user "@${username}"? This will revoke all portal access.`)) {
        return;
      }

      try {
        const res = await window.B2BApi.deleteUser(userId);
        if (res && res.success) {
          this.showToast(`User @${username} deleted successfully.`, 'info');
          await this.loadTeamUsers();
        } else {
          this.showToast(res.error || 'Failed to delete user', 'error');
        }
      } catch (err) {
        this.showToast(err.message || 'Error deleting user', 'error');
      }
    },

    filterTeamUsers(term) {
      const q = term.toLowerCase();
      const rows = document.querySelectorAll('#b2b-team-users-tbody tr');
      rows.forEach(r => {
        r.style.display = r.textContent.toLowerCase().includes(q) ? '' : 'none';
      });
    },

    // -------------------------------------------------------------
    // Toast Notification System
    // -------------------------------------------------------------
    showToast(message, type = 'info') {
      let toast = document.getElementById('b2b-toast');
      if (!toast) {
        toast = document.createElement('div');
        toast.id = 'b2b-toast';
        toast.style.cssText = `
          position: fixed;
          bottom: 24px;
          right: 24px;
          padding: 12px 20px;
          border-radius: 8px;
          color: #fff;
          font-weight: 600;
          font-size: 0.88rem;
          box-shadow: 0 8px 24px rgba(0,0,0,0.4);
          z-index: 9999;
          transition: all 0.3s ease;
          display: none;
        `;
        document.body.appendChild(toast);
      }

      if (type === 'success') {
        toast.style.background = 'linear-gradient(135deg, #059669, #047857)';
        toast.style.border = '1px solid #10b981';
      } else if (type === 'error') {
        toast.style.background = 'linear-gradient(135deg, #dc2626, #b91c1c)';
        toast.style.border = '1px solid #f87171';
      } else {
        toast.style.background = 'linear-gradient(135deg, #2563eb, #1d4ed8)';
        toast.style.border = '1px solid #60a5fa';
      }

      toast.textContent = message;
      toast.style.display = 'block';

      setTimeout(() => {
        toast.style.display = 'none';
      }, 4000);
    }
  };

  window.B2BApp = B2BApp;

  // Boot on DOM ready
  document.addEventListener('DOMContentLoaded', () => {
    window.B2BApp.init();
  });
})(window);

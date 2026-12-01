/**
 * QuoteCraft Pro - B2B Team Portal PDF & Proforma Invoice Renderer
 * Recreates the exact KehanSri Energy (OPC) Private Limited & KehanSri Solar
 * Proforma Invoice template 1:1 matching user specifications.
 * Supports dual banks identical to B2C (Bank 1 & Bank 2) and logo switching (KehanSri vs K Energy).
 */

(function (window) {
  'use strict';

  // Default Dual Bank Profiles matching B2C
  const DEFAULT_BANKS = {
    bank1: {
      name: 'ICICI BANK',
      accountNumber: '38205006367',
      ifsc: 'ICIC0000382',
      branch: 'Banjara Hills, Road No 12, Hyderabad: 500034',
      holder: 'KehanSri Solar',
      label: 'Bank 1: KehanSri Solar (Primary)'
    },
    bank2: {
      name: 'ICICI BANK LIMITED',
      accountNumber: '038205006367',
      ifsc: 'ICIC0000382',
      branch: 'BANJARA HILLS',
      holder: 'KehanSri Energy (OPC) Private Limited',
      label: 'Bank 2: K Energy Solutions (2nd Company)'
    }
  };

  const B2BPdf = {
    currentPI: null,
    selectedBankKey: 'bank2', // Default to Bank 2 (ICICI Bank Limited 038205006367 as per user template)
    selectedBrandKey: 'kenergy', // 'kenergy' or 'kehansri'
    customLogoUrl: null,
    customSignatureUrl: null,
    selectedPartnerBrand: 'adani', // 'adani', 'tata', 'waaree', 'rayzon', 'polycab', 'custom'
    customPartnerLogoUrl: null,

    getPartnerBrandMarkup(brandKey, customLogoUrl) {
      if (brandKey === 'custom' && customLogoUrl) {
        return `<img src="${customLogoUrl}" alt="Partner Brand Logo" style="max-height: 42px; max-width: 125px; object-fit: contain;">`;
      }
      if (brandKey === 'tata') {
        return `<img src="../assets/tata-solar-logo.png" alt="Tata Power Solar" style="max-height: 42px; max-width: 125px; object-fit: contain;">`;
      }
      if (brandKey === 'waaree') {
        return `<img src="../assets/waaree-logo.svg" alt="Waaree Solar" style="max-height: 42px; max-width: 125px; object-fit: contain;">`;
      }
      if (brandKey === 'rayzon') {
        return `<img src="../assets/rayzon-solar-logo.png" alt="Rayzon Solar" style="max-height: 42px; max-width: 125px; object-fit: contain;">`;
      }
      if (brandKey === 'polycab') {
        return `<img src="../assets/polycab-logo.png" alt="Polycab" style="max-height: 40px; max-width: 125px; object-fit: contain;">`;
      }
      // Default: Adani Solar (Vector Gradient Replica)
      return `
        <svg viewBox="0 0 500 220" width="118" height="44">
          <defs>
            <linearGradient id="adaniGradPI" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stop-color="#0072bc" />
              <stop offset="35%" stop-color="#2e3192" />
              <stop offset="70%" stop-color="#662d91" />
              <stop offset="88%" stop-color="#9e1f63" />
              <stop offset="100%" stop-color="#c1272d" />
            </linearGradient>
          </defs>
          <text x="250" y="130" text-anchor="middle" font-family="'Plus Jakarta Sans', Arial, sans-serif" font-weight="900" font-size="135" fill="url(#adaniGradPI)" letter-spacing="-4">adani</text>
          <line x1="80" y1="168" x2="420" y2="168" stroke="#58595b" stroke-width="6" stroke-linecap="round" />
          <text x="250" y="215" text-anchor="middle" font-family="'Plus Jakarta Sans', Arial, sans-serif" font-weight="600" font-size="46" fill="#58595b" letter-spacing="4">Solar</text>
        </svg>
      `;
    },

    sanitizeLogoSrc(src) {
      if (!src) return '';
      src = String(src).trim();
      // If it's a raw unencoded SVG data URI (data:image/svg+xml;utf8,<svg... or data:image/svg+xml,<svg...)
      if (src.startsWith('data:image/svg+xml') && !src.includes(';base64,')) {
        try {
          const commaIdx = src.indexOf(',');
          if (commaIdx !== -1) {
            let svgBody = src.substring(commaIdx + 1);
            try { svgBody = decodeURIComponent(svgBody); } catch (_) {}
            const b64 = (typeof window !== 'undefined' && window.btoa)
              ? window.btoa(unescape(encodeURIComponent(svgBody)))
              : '';
            if (b64) {
              return 'data:image/svg+xml;base64,' + b64;
            }
          }
        } catch (e) {
          console.warn('Failed to encode SVG logo to base64', e);
        }
        return src.replace(/"/g, '&quot;');
      }
      return src;
    },

    getBankDetails() {
      // Check if B2BApp has synchronized config from server/DB
      const cfg = (window.B2BApp && window.B2BApp.companyConfig) || {};
      const accounts = cfg.bank_accounts || [];

      // Look up matching account in dynamic bank_accounts list
      const matched = accounts.find(a => a.id === this.selectedBankKey || a.id === `bank_${this.selectedBankKey}`);
      if (matched) {
        return {
          name: matched.bank_name || DEFAULT_BANKS.bank1.name,
          accountNumber: matched.account_number || DEFAULT_BANKS.bank1.accountNumber,
          ifsc: matched.ifsc_code || DEFAULT_BANKS.bank1.ifsc,
          branch: matched.branch_address || DEFAULT_BANKS.bank1.branch,
          holder: matched.account_name || DEFAULT_BANKS.bank1.holder,
          label: matched.label || matched.bank_name
        };
      }

      if (this.selectedBankKey === 'bank1' || this.selectedBankKey === 'bank_1') {
        return {
          name: cfg.bank_name || DEFAULT_BANKS.bank1.name,
          accountNumber: cfg.account_number || DEFAULT_BANKS.bank1.accountNumber,
          ifsc: cfg.ifsc_code || DEFAULT_BANKS.bank1.ifsc,
          branch: cfg.branch_address || DEFAULT_BANKS.bank1.branch,
          holder: cfg.account_name || DEFAULT_BANKS.bank1.holder,
          label: cfg.bank_label || DEFAULT_BANKS.bank1.label
        };
      } else {
        return {
          name: cfg.bank2_name || DEFAULT_BANKS.bank2.name,
          accountNumber: cfg.bank2_account_number || DEFAULT_BANKS.bank2.accountNumber,
          ifsc: cfg.bank2_ifsc_code || DEFAULT_BANKS.bank2.ifsc,
          branch: cfg.bank2_branch_address || DEFAULT_BANKS.bank2.branch,
          holder: cfg.bank2_account_name || DEFAULT_BANKS.bank2.holder,
          label: cfg.bank2_label || DEFAULT_BANKS.bank2.label
        };
      }
    },

    /**
     * Render the exact Proforma Invoice matching user's template
     * @param {Object} pi Proforma Invoice record
     * @param {HTMLElement} targetEl Container to render into
     */
    renderExactTemplate(pi, targetEl) {
      if (!targetEl) return;
      this.currentPI = pi;

      // Honor brand and bank stored on the PI if present and not already selected
      if (!this.selectedBrandKey && pi.brand_choice) {
        this.selectedBrandKey = pi.brand_choice;
      }
      if (!this.selectedBankKey && pi.bank_choice) {
        this.selectedBankKey = pi.bank_choice;
      }

      const calc = window.B2BCalc || {
        formatINR: (n) => '₹' + Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 }),
        numberToINRWords: (n) => 'RUPEES ONLY'
      };

      const piNumber = pi.pi_number || 'KE-26-27/CD/009';
      const piDate = pi.pi_date || '15-Oct-26';
      const validityDate = pi.valid_until || '17-Oct-26';
      const salesContact = pi.sales_contact || pi.company_phone || '9247561969';

      const dealerName = pi.dealer_name || pi.company_name || 'SURYODHAYA ENTERPRISE';
      const dealerGstin = pi.gstin || '36BBNPP4464J1Z2';
      const billingAddress = pi.billing_address || '10-4-439, Subhash Nagar Road, Ravali Wooden Furniture, Subhash Nagar, Karimnagar, Karimnagar, Telangana, 505001';
      const shippingAddress = pi.shipping_address || billingAddress;
      const dealerPhone = pi.phone || '6301496054';

      const items = pi.items || [];
      const isIntra = !pi.igst_amount || pi.igst_amount <= 0;

      // Ensure 5 rows minimum like the template
      const displayRows = [...items];
      while (displayRows.length < 5) {
        displayRows.push({
          s_no: displayRows.length + 1,
          name: '',
          unitPrice: '',
          qty: '',
          gstPercent: '',
          gstAmt: 0,
          total: 0,
          isEmpty: true
        });
      }

      const taxableValue = parseFloat(pi.taxable_amount || pi.subtotal || 0);
      const cgstVal = parseFloat(pi.cgst_amount || 0);
      const sgstVal = parseFloat(pi.sgst_amount || 0);
      const igstVal = parseFloat(pi.igst_amount || 0);
      const grandTotalVal = parseFloat(pi.total_amount || 0);

      const words = pi.amount_in_words || calc.numberToINRWords(grandTotalVal);

      // Active Bank
      const activeBank = this.getBankDetails();

      // Dual Company Profile configuration
      const cfg = (window.B2BApp && window.B2BApp.companyConfig) || {};
      const companies = cfg.companies || {};

      const defaultProfiles = {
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

      const customLogo = this.customLogoUrl || pi.custom_logo_url || cfg.company_logo;

      // Brand selection: strictly honor this.selectedBrandKey
      const brand = this.selectedBrandKey || pi.brand_choice || 'kenergy';
      const isCustom = brand === 'custom';
      const isKEnergy = brand === 'kenergy';
      const isKehansri = brand === 'kehansri';

      let activeCompany = companies[brand] || defaultProfiles[brand] || defaultProfiles.kenergy;
      if (isCustom) {
        activeCompany = {
          key: 'custom',
          name: cfg.company_name || pi.company_name || 'Custom Solar Partner',
          legal_name: cfg.company_name || pi.company_name || 'Custom Solar Partner',
          gstin: cfg.company_gstin || pi.company_gstin || '36AAMCK6275A1ZG',
          address: cfg.company_address || pi.company_address || 'Hyderabad, Telangana',
          city_state: 'Hyderabad, Telangana',
          email: cfg.company_email || pi.company_email || 'sales@kehansrisolar.com',
          phone: cfg.company_phone || pi.company_phone || '+91-9515914141',
          sales_contact: pi.sales_contact || '9247561969',
          logo_url: customLogo
        };
      }

      const bannerTitle = activeCompany.name || (isKEnergy ? 'KehanSri Energy (OPC) Private Limited' : 'KehanSri Technologies');
      const signatoryCompany = `For ${activeCompany.legal_name || activeCompany.name}`;
      const companyGstin = activeCompany.gstin || (isKEnergy ? '36AAMCK6275A1ZG' : '36AAFCK9821K1Z4');
      const companyEmail = activeCompany.email || (isKEnergy ? 'Kenergysales02@gmail.com' : 'sales@kehansrisolar.com');
      const companyPhone = activeCompany.phone || (isKEnergy ? '+91-9515914141' : '+91 9493858086');
      const companyCityState = activeCompany.city_state || 'Hyderabad, Telangana';
      const companyAddress = activeCompany.address || (isKEnergy ? 'Banjara Hills, Road No 12, Hyderabad, Telangana: 500034' : 'Street- 19, Sri Shyam Nagar, Telecom Nagar, Gachibowli, Hyderabad, Telangana: 500081');
      const companySalesContact = activeCompany.sales_contact || pi.sales_contact || '9247561969';

      // Logo for K Energy vs KehanSri vs Custom
      let logoMarkup = '';
      if (isCustom) {
        if (customLogo) {
          const safeLogo = this.sanitizeLogoSrc(customLogo);
          logoMarkup = `
            <div class="pi-brand-logo-mark" style="display: flex; flex-direction: column; align-items: flex-start; justify-content: center; width: 160px;">
              <img src="${safeLogo}" alt="Company Logo" style="max-height: 80px; max-width: 155px; object-fit: contain;">
            </div>
          `;
        } else {
          logoMarkup = `
            <div class="pi-brand-logo-mark" style="display: flex; flex-direction: column; align-items: flex-start; justify-content: center; width: 160px;">
              <div style="width: 120px; height: 50px; background: #f8fafc; border: 1px dashed #cbd5e1; border-radius: 4px; display: flex; align-items: center; justify-content: center; font-size: 11px; color: #64748b; font-weight: 600;">Logo Space</div>
            </div>
          `;
        }
      } else if (isKEnergy) {
        // Authentic K Energy Solutions Logo (Increased size)
        logoMarkup = `
          <div class="pi-brand-logo-mark" style="display: flex; flex-direction: column; align-items: flex-start; justify-content: center; width: 160px;">
            <img src="../assets/k-energy-solutions.png" alt="K Energy Solutions" style="max-height: 96px; max-width: 160px; object-fit: contain;" onerror="this.onerror=null; this.src='/assets/k-energy-solutions.png';">
          </div>
        `;
      } else {
        // KehanSri Technologies Official Logo Mark (Only Logo - No Text Below)
        logoMarkup = `
          <div class="pi-brand-logo-mark" style="display: flex; flex-direction: column; align-items: flex-start; justify-content: center; width: 160px;">
            <img src="../assets/kehansri-solar-logo.png" alt="KehanSri Technologies" style="max-height: 80px; max-width: 155px; object-fit: contain;" onerror="this.onerror=null; this.src='/assets/kehansri-solar-logo.png';">
          </div>
        `;
      }

      // Active Signature resolution (custom / PI-specific / company-wide / local fallback)
      const activeSig = this.customSignatureUrl || pi.signature_url || pi.custom_signature_url || cfg.company_signature || (typeof localStorage !== 'undefined' && localStorage.getItem('b2b_custom_signature')) || null;
      let signatureMarkup = '';
      if (activeSig) {
        const safeSig = this.sanitizeLogoSrc(activeSig);
        signatureMarkup = `
          <div class="pi-sig-active-img-wrapper">
            <img src="${safeSig}" alt="Authorised Signature" class="pi-sig-img" style="max-height: 56px; max-width: 175px; object-fit: contain;">
          </div>
        `;
      } else {
        signatureMarkup = `
          <div class="pi-default-sig-stamp">
            <!-- Authentic Seal Stamp Watermark -->
            <svg class="pi-stamp-seal-svg" width="65" height="65" viewBox="0 0 100 100">
              <circle cx="50" cy="50" r="44" stroke="#0071e3" stroke-width="1.8" fill="none" stroke-dasharray="3,2" opacity="0.45" />
              <circle cx="50" cy="50" r="38" stroke="#0071e3" stroke-width="1.2" fill="none" opacity="0.4" />
              <path id="stampTextPath" d="M 50, 50 m -32, 0 a 32,32 0 1,1 64,0 a 32,32 0 1,1 -64,0" fill="none" />
              <text font-size="7.5" font-weight="700" fill="#0071e3" opacity="0.65" letter-spacing="1.2">
                <textPath href="#stampTextPath" startOffset="50%" text-anchor="middle">★ KEHANSRI SOLAR ★ VERIFIED</textPath>
              </text>
            </svg>
            <!-- Hand-drawn Vector Signature Replica -->
            <svg class="pi-signature-stroke-svg" width="180" height="52" viewBox="0 0 200 65">
              <path d="M12 45 Q 32 15, 52 40 T 92 25 T 132 45 T 172 30" stroke="#0f2b5c" stroke-width="2.6" fill="none" stroke-linecap="round"/>
              <path d="M38 28 Q 68 56, 108 28 T 158 50" stroke="#0f2b5c" stroke-width="2.2" fill="none" stroke-linecap="round"/>
              <path d="M55 44 L145 44" stroke="#0f2b5c" stroke-width="1.5" stroke-dasharray="2,2"/>
            </svg>
          </div>
        `;
      }

      const html = `
        <div class="pi-document-wrapper" id="printable-proforma-invoice">
          <!-- Page Header -->
          <div class="pi-doc-title">PROFORMA INVOICE</div>

          <!-- Blue Header Banner -->
          <div class="pi-company-banner">
            <h1>${bannerTitle}</h1>
          </div>

          <!-- Gold Contact Sub-strip -->
          <div class="pi-company-contact-strip">
            <div style="font-size: 10px; margin-bottom: 2px; opacity: 0.95;">
              <span>Registered Office: <strong>${companyAddress}</strong></span>
            </div>
            <div style="font-size: 10.5px;">
              <span>${companyCityState}</span>
              <span class="sep">|</span>
              <span>GSTIN: <strong>${companyGstin}</strong></span>
              <span class="sep">|</span>
              <span>Email: ${companyEmail}</span>
              <span class="sep">|</span>
              <span>Ph: ${companyPhone}</span>
            </div>
          </div>

          <!-- Header Details Grid (Logo Left, Metadata Right) -->
          <div class="pi-meta-grid">
            <div class="pi-logo-area">
              ${logoMarkup}
            </div>

            <div class="pi-invoice-numbers-box">
              <div class="pi-meta-row">
                <span class="pi-meta-label">PI No :</span>
                <span class="pi-meta-val highlight-pi">${piNumber}</span>
              </div>
              <div class="pi-meta-row">
                <span class="pi-meta-label">PI Date :</span>
                <span class="pi-meta-val">${piDate}</span>
              </div>
              <div class="pi-meta-row">
                <span class="pi-meta-label">Validity Date :</span>
                <span class="pi-meta-val">${validityDate}</span>
              </div>
              <div class="pi-meta-row">
                <span class="pi-meta-label">Sales Contact :</span>
                <span class="pi-meta-val">${salesContact}</span>
              </div>
            </div>
          </div>

          <!-- Bill To / Ship To Side-by-Side Boxes -->
          <div class="pi-addresses-grid">
            <!-- BILL TO -->
            <div class="pi-address-card">
              <div class="pi-card-header">BILL TO</div>
              <div class="pi-card-body">
                <div class="pi-addr-line"><span class="lbl">Customer Name:</span> <strong class="name">${dealerName}</strong></div>
                <div class="pi-addr-line"><span class="lbl">Gst NO.</span> <span class="gstin">${dealerGstin}</span></div>
                <div class="pi-addr-line address-block"><span class="lbl">Address:</span> <span class="val">${billingAddress}</span></div>
                <div class="pi-addr-line"><span class="lbl">Contact:</span> <span class="val">${dealerPhone}</span></div>
              </div>
            </div>

            <!-- SHIP TO -->
            <div class="pi-address-card">
              <div class="pi-card-header">SHIP TO</div>
              <div class="pi-card-body">
                <div class="pi-addr-line"><span class="lbl">Name:</span> <strong class="name">${dealerName}</strong></div>
                <div class="pi-addr-line"><span class="lbl">Gst NO.</span> <span class="gstin">${dealerGstin}</span></div>
                <div class="pi-addr-line address-block"><span class="lbl">Address:</span> <span class="val">${shippingAddress}</span></div>
                <div class="pi-addr-line"><span class="lbl">Contact:</span> <span class="val">${dealerPhone}</span></div>
              </div>
            </div>
          </div>

          <!-- Line Items Table -->
          <table class="pi-items-table">
            <thead>
              <tr>
                <th style="width: 5%;">S.No</th>
                <th style="width: 38%; text-align: left;">Product / Description</th>
                <th style="width: 8%;">Qty</th>
                <th style="width: 13%;">Unit Price (₹)</th>
                <th style="width: 9%;">GST %</th>
                <th style="width: 13%;">GST Amount (₹)</th>
                <th style="width: 14%;">Product Total (₹)</th>
              </tr>
            </thead>
            <tbody>
              ${displayRows.map((row, idx) => {
                if (row.isEmpty) {
                  return `
                    <tr class="empty-row">
                      <td class="text-center">${row.s_no}</td>
                      <td></td>
                      <td></td>
                      <td></td>
                      <td></td>
                      <td class="text-right">₹0.00</td>
                      <td class="text-right">₹0.00</td>
                    </tr>
                  `;
                }
                const uPrice = parseFloat(row.unitPrice || row.unit_price || 0);
                const q = parseFloat(row.qty || 0);
                const gPercent = parseFloat(row.gstPercent || row.gst_rate || 0);
                const taxable = Math.max(0, (uPrice * q) - parseFloat(row.discount || 0));
                const gAmt = parseFloat(row.gstAmount || row.gstAmt || row.gst_amount || (taxable * (gPercent / 100)));
                const prodTot = parseFloat(row.productTotal || row.product_total || row.total || (taxable + gAmt));

                return `
                  <tr>
                    <td class="text-center">${row.s_no || row.sno || idx + 1}</td>
                    <td class="text-left font-bold-item">${row.name || row.description || ''}</td>
                    <td class="text-center tabular-nums">${q}</td>
                    <td class="text-right tabular-nums">₹${uPrice.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
                    <td class="text-center tabular-nums">${gPercent}%</td>
                    <td class="text-right tabular-nums">₹${gAmt.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
                    <td class="text-right tabular-nums font-bold" style="font-weight: 700; color: #0f172a;">₹${prodTot.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>

          <!-- Financial Summary Section -->
          <div class="pi-financial-summary-block">
            <table class="pi-totals-table">
              <tr>
                <td class="tot-label">Gross Total (Taxable Value)</td>
                <td class="tot-value">${calc.formatINR(taxableValue)}</td>
              </tr>
              ${isIntra ? `
                <tr>
                  <td class="tot-label">CGST</td>
                  <td class="tot-value">${calc.formatINR(cgstVal)}</td>
                </tr>
                <tr>
                  <td class="tot-label">SGST</td>
                  <td class="tot-value">${calc.formatINR(sgstVal)}</td>
                </tr>
              ` : `
                <tr>
                  <td class="tot-label">IGST</td>
                  <td class="tot-value">${calc.formatINR(igstVal)}</td>
                </tr>
              `}
              <tr class="grand-total-row">
                <td class="tot-label">GRAND TOTAL</td>
                <td class="tot-value grand-val">${calc.formatINR(grandTotalVal)}</td>
              </tr>
            </table>
          </div>

          <!-- Amount In Words Strip (Yellow Highlighted) -->
          <div class="pi-amount-words-strip">
            <span class="lbl">Amount Chargeable (in words):</span>
            <span class="words">${words}</span>
          </div>

          <!-- Redesigned Corporate Two-Column Footer: Terms & Bank on Left, Executive Signature on Right -->
          <div class="pi-footer-two-col">
            <div class="pi-terms-and-bank-col">
              <!-- Terms & Conditions Card -->
              <div class="pi-terms-card">
                <div class="pi-card-mini-header">
                  <span class="icon">⚖️</span>
                  <span class="title">TERMS &amp; CONDITIONS OF SALE</span>
                </div>
                <ol class="pi-terms-list">
                  <li><strong>Commercial Document:</strong> This is a Proforma Invoice for order confirmation and advance payment; not a statutory Tax Invoice.</li>
                  <li><strong>Validity &amp; Dispatch:</strong> Material delivery is subject to realization of advance payment and stock availability. Prices valid until <strong>${validityDate}</strong>.</li>
                  <li><strong>Sales Policy:</strong> Goods once dispatched or sold will not be returned or exchanged. All commercial disputes are strictly subject to <strong>Hyderabad jurisdiction</strong>.</li>
                  <li><strong>Remittance:</strong> Electronic transfers (NEFT / RTGS / IMPS) must be drawn exclusively in favour of <strong>${activeBank.holder || (isKEnergy ? 'KehanSri Energy (OPC) Private Limited' : 'KehanSri Solar')}</strong>.</li>
                </ol>
              </div>

              <!-- Company Settlement Account Details Card -->
              <div class="pi-bank-card">
                <div class="pi-card-mini-header">
                  <span class="icon">🏦</span>
                  <span class="title">OFFICIAL SETTLEMENT ACCOUNT DETAILS</span>
                  <span class="pi-bank-badge">${activeBank.label || 'Default Account'}</span>
                </div>
                <div class="pi-bank-grid">
                  <div class="b-cell"><span class="b-lbl">Bank Name</span><span class="b-val bold">${activeBank.name}</span></div>
                  <div class="b-cell"><span class="b-lbl">Beneficiary A/C Name</span><span class="b-val">${activeBank.holder}</span></div>
                  <div class="b-cell"><span class="b-lbl">Account Number</span><span class="b-val bold mono-highlight">${activeBank.accountNumber}</span></div>
                  <div class="b-cell"><span class="b-lbl">IFSC Code</span><span class="b-val bold ifsc-highlight">${activeBank.ifsc}</span></div>
                  <div class="b-cell span-2"><span class="b-lbl">Branch Address</span><span class="b-val">${activeBank.branch}</span></div>
                </div>
              </div>
            </div>

            <!-- Authorised Corporate Signatory Card with Upload/Draw Support -->
            <div class="pi-signature-card" id="pi-sig-card-preview"
              title="Click here to upload or draw your digital signature"
              onclick="if(window.B2BApp &amp;&amp; window.B2BApp.openSignatureModal) window.B2BApp.openSignatureModal();">
              <div class="pi-sig-header">
                <div class="pi-sig-for">For &amp; on behalf of</div>
                <div class="pi-sig-company">${activeCompany.legal_name || activeCompany.name || signatoryCompany}</div>
              </div>

              <div class="pi-sig-image-holder" id="pi-sig-image-holder">
                ${signatureMarkup}
                <div class="pi-sig-hover-hint">
                  <span>✍️ Click to Upload / Draw Sign</span>
                </div>
              </div>

              <div class="pi-sig-footer">
                <div class="pi-sig-line"></div>
                <div class="pi-sig-title">Authorised Signatory</div>
                <div class="pi-sig-verified-badge">
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#16a34a" stroke-width="2.5"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><polyline points="9 12 11 14 15 10"/></svg>
                  <span>Digitally Certified &amp; Authorized</span>
                </div>
              </div>
            </div>
          </div>

          <!-- Bottom Visual Showcase Banner (Partner Brand & Tier-1 Certification Quality Badges) -->
          <div class="pi-bottom-brand-banner">
            <div class="pi-partner-showcase-row">
              <div class="pi-showcase-cell brand-partner">
                <div class="pi-badge-caption">TIER-1 TECHNOLOGY PARTNER</div>
                <div class="pi-partner-logo-container" style="display: flex; align-items: center; justify-content: center; min-height: 44px;">
                  ${this.getPartnerBrandMarkup(
                    this.selectedPartnerBrand || pi.partner_brand || 'adani',
                    this.customPartnerLogoUrl || pi.custom_partner_logo
                  )}
                </div>
              </div>

              <div class="pi-showcase-divider"></div>

              <div class="pi-showcase-cell quality-badges">
                <div class="pi-quality-pill">
                  <div class="pill-icon">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#0284c7" stroke-width="1.8">
                      <rect x="3" y="3" width="18" height="18" rx="2" fill="rgba(2, 132, 199, 0.08)" stroke="#0284c7"/>
                      <line x1="3" y1="9" x2="21" y2="9"/><line x1="3" y1="15" x2="21" y2="15"/>
                      <line x1="9" y1="3" x2="9" y2="21"/><line x1="15" y1="3" x2="15" y2="21"/>
                    </svg>
                  </div>
                  <div class="pill-text">
                    <span class="pill-head">TOPCon / Bifacial</span>
                    <span class="pill-sub">Tier-1 PV Modules</span>
                  </div>
                </div>

                <div class="pi-quality-pill">
                  <div class="pill-icon">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#16a34a" stroke-width="1.8">
                      <circle cx="12" cy="12" r="9" fill="rgba(22, 163, 74, 0.08)" stroke="#16a34a"/>
                      <polyline points="12 7 12 12 15 15"/>
                    </svg>
                  </div>
                  <div class="pill-text">
                    <span class="pill-head">MNRE Approved</span>
                    <span class="pill-sub">Govt of India Approved</span>
                  </div>
                </div>

                <div class="pi-quality-pill">
                  <div class="pill-icon">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#7c3aed" stroke-width="1.8">
                      <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" fill="rgba(124, 58, 237, 0.08)" stroke="#7c3aed"/>
                    </svg>
                  </div>
                  <div class="pill-text">
                    <span class="pill-head">IS / IEC Certified</span>
                    <span class="pill-sub">IEC 61215 &amp; 61730</span>
                  </div>
                </div>

                <div class="pi-quality-pill">
                  <div class="pill-icon">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#d97706" stroke-width="1.8">
                      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" fill="rgba(217, 119, 6, 0.08)" stroke="#d97706"/>
                      <text x="12" y="14" font-size="6.5" font-weight="900" fill="#d97706" text-anchor="middle">30Y</text>
                    </svg>
                  </div>
                  <div class="pill-text">
                    <span class="pill-head">30-Year Warranty</span>
                    <span class="pill-sub">Linear Performance</span>
                  </div>
                </div>
              </div>
            </div>

            <!-- Corporate Gratitude Bar with Contact Strip -->
            <div class="pi-corporate-gratitude-bar">
              <div class="grat-left">
                <span class="grat-icon">🤝</span>
                <span class="grat-text">Thank You For Your Valued Business &amp; Partnership!</span>
              </div>
              <div class="grat-right">
                <span class="contact-item">📞 Sales Desk: <strong>${companySalesContact}</strong></span>
                <span class="sep">•</span>
                <span class="contact-item">✉️ ${companyEmail}</span>
                <span class="sep">•</span>
                <span class="contact-item">🌐 ${isKEnergy ? 'kenergy.in' : 'kehansrisolar.com'}</span>
              </div>
            </div>
          </div>

          <!-- Bottom Legal & Compliance Disclaimer -->
          <div class="pi-preliminary-note">
            <span>⚡ Computer-generated Proforma Invoice • Authenticated via QuoteCraft Pro B2B Enterprise • Subject to Hyderabad Jurisdiction • E. &amp; O.E.</span>
          </div>
        </div>
      `;

      targetEl.innerHTML = html;
    },

    setBankChoice(bankKey, targetEl) {
      this.selectedBankKey = bankKey;
      if (this.currentPI) {
        this.currentPI.bank_choice = bankKey;
      }
      if (this.currentPI && targetEl) {
        this.renderExactTemplate(this.currentPI, targetEl);
      }
    },

    setBrandChoice(brandKey, targetEl) {
      this.selectedBrandKey = brandKey;
      if (this.currentPI) {
        this.currentPI.brand_choice = brandKey;
      }
      // If company has linked bank, auto-sync modal bank selector
      if (window.B2BApp && window.B2BApp.companies && window.B2BApp.companies[brandKey]) {
        const linkedBankId = window.B2BApp.companies[brandKey].bank_id;
        const modalBankSel = document.getElementById('select-pi-modal-bank');
        if (linkedBankId && modalBankSel) {
          const matched = Array.from(modalBankSel.options).find(o => o.value === linkedBankId || o.value.replace('_', '') === linkedBankId.replace('_', ''));
          if (matched) {
            modalBankSel.value = matched.value;
            this.selectedBankKey = matched.value;
            if (this.currentPI) this.currentPI.selected_bank = matched.value;
          }
        }
      }
      if (this.currentPI && targetEl) {
        this.renderExactTemplate(this.currentPI, targetEl);
      }
    },

    setCustomLogo(logoUrl, targetEl) {
      this.customLogoUrl = logoUrl;
      this.selectedBrandKey = 'custom';
      if (this.currentPI) {
        this.currentPI.brand_choice = 'custom';
        this.currentPI.custom_logo_url = logoUrl;
      }
      if (this.currentPI && targetEl) {
        this.renderExactTemplate(this.currentPI, targetEl);
      }
    },

    setPartnerBrand(brandKey, customLogoUrl = null, targetEl = null) {
      this.selectedPartnerBrand = brandKey;
      if (customLogoUrl) this.customPartnerLogoUrl = customLogoUrl;
      if (this.currentPI) {
        this.currentPI.partner_brand = brandKey;
        if (customLogoUrl) this.currentPI.custom_partner_logo = customLogoUrl;
      }
      if (this.currentPI && targetEl) {
        this.renderExactTemplate(this.currentPI, targetEl);
      }
    },

    setCustomSignature(sigUrl, targetEl) {
      this.customSignatureUrl = sigUrl;
      if (this.currentPI) {
        this.currentPI.signature_url = sigUrl;
      }
      try {
        localStorage.setItem('b2b_custom_signature', sigUrl);
      } catch (_) {}
      const btnReset = document.getElementById('btn-modal-reset-signature');
      if (btnReset) btnReset.style.display = 'inline-flex';
      if (this.currentPI && targetEl) {
        this.renderExactTemplate(this.currentPI, targetEl);
      }
    },

    resetCustomSignature(targetEl) {
      this.customSignatureUrl = null;
      if (this.currentPI) {
        delete this.currentPI.signature_url;
        delete this.currentPI.custom_signature_url;
      }
      try {
        localStorage.removeItem('b2b_custom_signature');
      } catch (_) {}
      const btnReset = document.getElementById('btn-modal-reset-signature');
      if (btnReset) btnReset.style.display = 'none';
      if (this.currentPI && targetEl) {
        this.renderExactTemplate(this.currentPI, targetEl);
      }
    },

    async downloadPDF(piNumber = 'Proforma_Invoice') {
      const el = document.getElementById('printable-proforma-invoice');
      if (!el) {
        if (window.B2BApp && typeof window.B2BApp.showToast === 'function') {
          window.B2BApp.showToast('Proforma Invoice preview element not found.', 'error');
        }
        return;
      }

      const cleanPiNumber = String(piNumber).replace(/[/\\?%*:|"<>]/g, '_');
      const btnExport = document.getElementById('btn-export-pdf-pi-modal');
      const originalHtml = btnExport ? btnExport.innerHTML : '';

      if (btnExport) {
        btnExport.disabled = true;
        btnExport.innerHTML = '<span>⏳ Generating PDF...</span>';
      }

      if (typeof html2pdf === 'undefined') {
        if (btnExport) {
          btnExport.disabled = false;
          btnExport.innerHTML = originalHtml;
        }
        window.print();
        return;
      }

      try {
        const opt = {
          margin: [8, 8, 8, 8],
          filename: `Proforma_Invoice_${cleanPiNumber}.pdf`,
          image: { type: 'jpeg', quality: 0.98 },
          html2canvas: {
            scale: 2.5,
            useCORS: true,
            letterRendering: true,
            logging: false,
            scrollX: 0,
            scrollY: 0
          },
          jsPDF: {
            unit: 'mm',
            format: 'a4',
            orientation: 'portrait'
          },
          pagebreak: { mode: ['avoid-all', 'css', 'legacy'] }
        };

        await html2pdf().set(opt).from(el).save();

        if (window.B2BApp && typeof window.B2BApp.showToast === 'function') {
          window.B2BApp.showToast(`📄 Proforma Invoice PDF saved (${cleanPiNumber}.pdf)`, 'success');
        }
      } catch (err) {
        console.error('PDF generation error, falling back to window.print:', err);
        if (window.B2BApp && typeof window.B2BApp.showToast === 'function') {
          window.B2BApp.showToast('Direct download error. Opening system print dialog...', 'info');
        }
        window.print();
      } finally {
        if (btnExport) {
          btnExport.disabled = false;
          btnExport.innerHTML = originalHtml || '<span>📄 Download PDF</span>';
        }
      }
    },

    exportToPdf(piNumber = 'Proforma_Invoice') {
      return this.downloadPDF(piNumber);
    },

    printCurrentPI() {
      const toastEl = document.getElementById('b2b-toast');
      if (toastEl) {
        toastEl.style.display = 'none';
      }
      window.print();
    },

    downloadHTML(piNumber = 'Proforma_Invoice') {
      const el = document.getElementById('printable-proforma-invoice');
      if (!el) return;

      const fullDoc = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${piNumber}</title><link rel="stylesheet" href="styles/b2b.css"></head><body style="background:#fff; margin:0; padding:20px;">${el.outerHTML}</body></html>`;

      const blob = new Blob([fullDoc], { type: 'text/html' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${piNumber}.html`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    },

    shareViaWhatsApp(pi) {
      if (!pi) pi = this.currentPI;
      if (!pi) return;

      const calc = window.B2BCalc || { formatINR: n => '₹' + n };
      const activeBank = this.getBankDetails();

      const brand = this.selectedBrandKey || (pi && pi.brand_choice) || 'kenergy';
      const cfg = (window.B2BApp && window.B2BApp.companyConfig) || {};
      const comp = (cfg.companies && cfg.companies[brand]) || {
        name: brand === 'kehansri' ? 'KehanSri Technologies' : 'KehanSri Energy (OPC) Private Limited',
        gstin: brand === 'kehansri' ? '36AAFCK9821K1Z4' : '36AAMCK6275A1ZG',
        address: brand === 'kehansri' ? 'Street- 19, Sri Shyam Nagar, Telecom Nagar, Gachibowli, Hyderabad, Telangana: 500081' : 'Banjara Hills, Road No 12, Hyderabad, Telangana: 500034',
        sales_contact: '9247561969'
      };

      const phone = (pi.phone || '').replace(/[^0-9]/g, '');
      const text = `*PROFORMA INVOICE - ${comp.name}*\n` +
        `GSTIN: ${comp.gstin || (brand === 'kehansri' ? '36AAFCK9821K1Z4' : '36AAMCK6275A1ZG')} | ${comp.address || 'Hyderabad'}\n` +
        `-----------------------------------------\n` +
        `📄 *PI No:* ${pi.pi_number}\n` +
        `📅 *Date:* ${pi.pi_date || '15-Oct-26'} (Valid until: ${pi.valid_until || '17-Oct-26'})\n` +
        `🏢 *Customer:* ${pi.dealer_name}\n` +
        `📑 *GSTIN:* ${pi.gstin || 'N/A'}\n` +
        `-----------------------------------------\n` +
        `💵 *Taxable Value:* ${calc.formatINR(pi.taxable_amount || pi.subtotal)}\n` +
        `📊 *Total GST:* ${calc.formatINR((pi.cgst_amount || 0) + (pi.sgst_amount || 0) + (pi.igst_amount || 0))}\n` +
        `⭐ *GRAND TOTAL:* ${calc.formatINR(pi.total_amount)}\n` +
        `-----------------------------------------\n` +
        `🏦 *Bank Transfer Details:*\n` +
        `Bank: ${activeBank.name}\n` +
        `A/C No: ${activeBank.accountNumber}\n` +
        `IFSC Code: ${activeBank.ifsc}\n` +
        `Beneficiary: ${activeBank.holder}\n` +
        `Branch: ${activeBank.branch}\n` +
        `-----------------------------------------\n` +
        `📞 *Sales Contact:* ${pi.sales_contact || '9247561969'}\n` +
        `_This is an official Proforma Invoice for estimation & advance payment._`;

      const whatsappUrl = phone
        ? `https://api.whatsapp.com/send?phone=91${phone}&text=${encodeURIComponent(text)}`
        : `https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`;

      window.open(whatsappUrl, '_blank');
    }
  };

  window.B2BPdf = B2BPdf;
})(window);

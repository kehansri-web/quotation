/**
 * QuoteCraft Pro - B2B Team Portal Calculation & Tax Engine
 * Handles GST Intra-state (CGST + SGST) vs Inter-state (IGST),
 * line-item totals, and Indian currency number-to-words.
 */

(function (window) {
  'use strict';

  const B2BCalc = {
    COMPANY_STATE: 'Telangana',

    /**
     * Determines whether the transaction is Intra-state (CGST+SGST) or Inter-state (IGST)
     * @param {string} dealerState 
     * @returns {boolean} True if dealer is in Telangana
     */
    isIntraState(dealerState) {
      if (!dealerState) return true;
      return dealerState.trim().toLowerCase() === this.COMPANY_STATE.toLowerCase();
    },

    /**
     * Validate whether a GST rate is valid (numeric between 0% and 100%)
     * @param {any} rate
     * @returns {boolean}
     */
    isValidGSTRate(rate) {
      if (rate === null || rate === undefined || rate === '') return false;
      const num = parseFloat(rate);
      return !isNaN(num) && num >= 0 && num <= 100;
    },

    /**
     * Calculate line item totals
     * Taxable Amount = Quantity × Unit Price − Applicable Discount
     * GST Amount = Taxable Amount × GST Rate ÷ 100
     * Product Total = Taxable Amount + GST Amount
     * @param {Object} item { unitPrice, qty, gstPercent, discountPercent, discount }
     */
    calculateItem(item) {
      const price = parseFloat(item.unitPrice !== undefined ? item.unitPrice : item.unit_price) || 0;
      const qty = parseFloat(item.qty) || 0;
      
      let rawGst = item.gstPercent !== undefined ? item.gstPercent : (item.gst_rate !== undefined ? item.gst_rate : 18.0);
      let gstRate = parseFloat(rawGst);
      if (isNaN(gstRate) || gstRate < 0) gstRate = 0;
      if (gstRate > 100) gstRate = 100; // clamp to permitted 0-100% range

      const discRate = parseFloat(item.discountPercent) || 0;
      const discFixed = parseFloat(item.discount) || 0;

      const gross = price * qty;
      const discount = discFixed > 0 ? discFixed : (gross * (discRate / 100));
      const taxable = Math.max(0, gross - discount);
      const gstAmt = taxable * (gstRate / 100);
      const total = taxable + gstAmt;

      return {
        unitPrice: Math.round(price * 100) / 100,
        qty: qty,
        gross: Math.round(gross * 100) / 100,
        discount: Math.round(discount * 100) / 100,
        taxable: Math.round(taxable * 100) / 100,
        gstRate: gstRate,
        gstAmt: Math.round(gstAmt * 100) / 100,
        total: Math.round(total * 100) / 100,
        productTotal: Math.round(total * 100) / 100
      };
    },

    /**
     * Calculate invoice grand totals
     * @param {Array} items List of items
     * @param {string} dealerState Dealer's state
     * @param {number} transportCharges Extra transport/freight
     */
    calculateInvoice(items, dealerState = 'Telangana', transportCharges = 0) {
      const isIntra = this.isIntraState(dealerState);
      let subtotal = 0;
      let totalDiscount = 0;
      let taxableAmount = 0;
      let totalGst = 0;

      const processedItems = (items || []).map(it => {
        const calc = this.calculateItem(it);
        subtotal += calc.gross;
        totalDiscount += calc.discount;
        taxableAmount += calc.taxable;
        totalGst += calc.gstAmt;
        return { ...it, ...calc };
      });

      const freight = parseFloat(transportCharges) || 0;
      taxableAmount += freight;

      let cgst = 0;
      let sgst = 0;
      let igst = 0;

      if (isIntra) {
        cgst = Math.round((totalGst / 2) * 100) / 100;
        sgst = Math.round((totalGst - cgst) * 100) / 100;
        igst = 0;
      } else {
        cgst = 0;
        sgst = 0;
        igst = Math.round(totalGst * 100) / 100;
      }

      const grandTotal = Math.round((taxableAmount + totalGst) * 100) / 100;

      return {
        items: processedItems,
        subtotal: Math.round(subtotal * 100) / 100,
        discountTotal: Math.round(totalDiscount * 100) / 100,
        taxableAmount: Math.round(taxableAmount * 100) / 100,
        totalGst: Math.round(totalGst * 100) / 100,
        cgstAmount: cgst,
        sgstAmount: sgst,
        igstAmount: igst,
        transportCharges: freight,
        grandTotal: grandTotal,
        isIntraState: isIntra,
        amountInWords: this.numberToINRWords(grandTotal)
      };
    },

    /**
     * Convert number to Indian Currency Words (Lakh, Crore format)
     * e.g., 358849.85 -> THREE LAKH FIFTY EIGHT THOUSAND EIGHT HUNDRED FORTY NINE RUPEES AND EIGHTY FIVE PAISE ONLY
     */
    numberToINRWords(num) {
      if (num === null || num === undefined || isNaN(num) || num === 0) {
        return 'ZERO RUPEES ONLY';
      }

      const units = ['', 'ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT', 'NINE', 'TEN',
        'ELEVEN', 'TWELVE', 'THIRTEEN', 'FOURTEEN', 'FIFTEEN', 'SIXTEEN', 'SEVENTEEN', 'EIGHTEEN', 'NINETEEN'];
      const tens = ['', '', 'TWENTY', 'THIRTY', 'FORTY', 'FIFTY', 'SIXTY', 'SEVENTY', 'EIGHTY', 'NINETY'];

      function convertBelowThousand(n) {
        let res = '';
        if (n >= 100) {
          res += units[Math.floor(n / 100)] + ' HUNDRED ';
          n %= 100;
        }
        if (n >= 20) {
          res += tens[Math.floor(n / 10)] + ' ';
          n %= 10;
        }
        if (n > 0) {
          res += units[n] + ' ';
        }
        return res.trim();
      }

      const totalNum = Math.abs(parseFloat(num));
      const rupees = Math.floor(totalNum);
      const paise = Math.round((totalNum - rupees) * 100);

      let crore = Math.floor(rupees / 10000000);
      let rem = rupees % 10000000;
      let lakh = Math.floor(rem / 100000);
      rem = rem % 100000;
      let thousand = Math.floor(rem / 1000);
      let hundredAndBelow = rem % 1000;

      let parts = [];
      if (crore > 0) parts.push(convertBelowThousand(crore) + ' CRORE');
      if (lakh > 0) parts.push(convertBelowThousand(lakh) + ' LAKH');
      if (thousand > 0) parts.push(convertBelowThousand(thousand) + ' THOUSAND');
      if (hundredAndBelow > 0) parts.push(convertBelowThousand(hundredAndBelow));

      let result = parts.join(' ').trim();
      if (!result) result = 'ZERO';
      result += ' RUPEES';

      if (paise > 0) {
        result += ' AND ' + convertBelowThousand(paise) + ' PAISE';
      }

      return result + ' ONLY';
    },

    /**
     * Format number as Indian Currency string: ₹3,58,849.85
     */
    formatINR(num) {
      if (num === null || num === undefined || isNaN(num)) return '₹0.00';
      const val = parseFloat(num);
      return '₹' + val.toLocaleString('en-IN', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
      });
    }
  };

  window.B2BCalc = B2BCalc;
})(window);

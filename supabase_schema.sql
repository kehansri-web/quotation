-- ============================================================================
-- 🚀 QuoteCraft Pro - Updated Supabase PostgreSQL Schema (Full & Migrations)
-- Run this script in your Supabase SQL Editor:
-- (Supabase Dashboard -> SQL Editor -> New query -> Paste & Click Run)
-- ============================================================================

-- 1. QUOTES TABLE
CREATE TABLE IF NOT EXISTS quotes (
  id TEXT PRIMARY KEY,
  quote_number TEXT NOT NULL,
  client_name TEXT NOT NULL,
  client_phone TEXT,
  client_email TEXT,
  client_address TEXT,
  kw_capacity NUMERIC NOT NULL,
  partner_brand TEXT NOT NULL,
  structure_type TEXT,
  total_cost NUMERIC NOT NULL,
  subsidy NUMERIC NOT NULL,
  net_cost NUMERIC NOT NULL,
  sales_rep TEXT,
  sales_username TEXT DEFAULT 'SALES',
  installer_brand TEXT DEFAULT 'kehansri',
  customer_type TEXT DEFAULT 'residential',
  system_type TEXT DEFAULT 'on-grid',
  status TEXT DEFAULT 'Generated',
  quote_json JSONB NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::TEXT, NOW()) NOT NULL
);

-- Safe migrations for existing quotes table
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS sales_username TEXT DEFAULT 'SALES';
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS installer_brand TEXT DEFAULT 'kehansri';
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS customer_type TEXT DEFAULT 'residential';
ALTER TABLE quotes ADD COLUMN IF NOT EXISTS system_type TEXT DEFAULT 'on-grid';

-- 2. COMPANY CONFIG TABLE (Bank 1 & Bank 2 Support)
CREATE TABLE IF NOT EXISTS company_config (
  id INTEGER PRIMARY KEY DEFAULT 1,
  
  -- Bank 1 (Primary Account)
  bank_label TEXT DEFAULT 'KehanSri Solar (Primary)',
  bank_name TEXT NOT NULL DEFAULT 'ICICI BANK',
  account_name TEXT NOT NULL DEFAULT 'KehanSri Solar',
  account_number TEXT NOT NULL DEFAULT '38205006367',
  ifsc_code TEXT NOT NULL DEFAULT 'ICIC0000382',
  branch_address TEXT NOT NULL DEFAULT 'Banjara Hills, Road No 12, Hyderabad: 500034',

  -- Bank 2 (2nd Company Account)
  bank2_label TEXT DEFAULT 'Kehansri Energy (2nd Company)',
  bank2_name TEXT DEFAULT 'ICICI BANK LIMITED',
  bank2_account_name TEXT DEFAULT 'Kehansri  Energy (OPC) Solutions',
  bank2_account_number TEXT DEFAULT '038205006367',
  bank2_ifsc_code TEXT DEFAULT 'ICIC0000382',
  bank2_branch_address TEXT DEFAULT 'BANJARA  HILLS',

  -- Company Details
  company_name TEXT NOT NULL DEFAULT 'KehanSri Solar',
  company_email TEXT DEFAULT 'sales@kehansrisolar.com',
  company_phone TEXT DEFAULT '+91 9493858086',
  company_address TEXT DEFAULT 'Street- 19, Sri Shyam Nagar, Telecom Nagar, Gachibowli, Hyderabad, Telangana: 500081',
  sales_username TEXT DEFAULT 'SALES',
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::TEXT, NOW()) NOT NULL
);

-- Safe migrations for existing company_config table
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS bank_label TEXT DEFAULT 'KehanSri Solar (Primary)';
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS bank2_label TEXT DEFAULT 'Kehansri Energy (2nd Company)';
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS bank2_name TEXT DEFAULT 'ICICI BANK LIMITED';
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS bank2_account_name TEXT DEFAULT 'Kehansri  Energy (OPC) Solutions';
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS bank2_account_number TEXT DEFAULT '038205006367';
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS bank2_ifsc_code TEXT DEFAULT 'ICIC0000382';
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS bank2_branch_address TEXT DEFAULT 'BANJARA  HILLS';
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS bank_accounts_json TEXT;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS company_logo TEXT;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS company_signature TEXT;
ALTER TABLE company_config ADD COLUMN IF NOT EXISTS companies_json TEXT;

-- 3. USERS TABLE (Sales Staff & Admin Accounts)
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT DEFAULT 'sales',
  phone TEXT,
  email TEXT,
  is_active INTEGER DEFAULT 1,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::TEXT, NOW()) NOT NULL,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::TEXT, NOW())
);

-- 4. SEED INITIAL CONFIG & DEFAULT USERS (If Empty or Update Existing)
INSERT INTO company_config (
  id, bank_label, bank_name, account_name, account_number, ifsc_code, branch_address,
  bank2_label, bank2_name, bank2_account_name, bank2_account_number, bank2_ifsc_code, bank2_branch_address,
  company_name, company_email, company_phone, company_address
) VALUES (
  1, 'KehanSri Solar (Primary)', 'ICICI BANK', 'KehanSri Solar', '38205006367', 'ICIC0000382', 'Banjara Hills, Road No 12, Hyderabad: 500034',
  'Kehansri Energy (2nd Company)', 'ICICI BANK LIMITED', 'Kehansri  Energy (OPC) Solutions', '038205006367', 'ICIC0000382', 'BANJARA  HILLS',
  'KehanSri Solar', 'sales@kehansrisolar.com', '+91 9493858086', 'Street- 19, Sri Shyam Nagar, Telecom Nagar, Gachibowli, Hyderabad, Telangana: 500081'
) ON CONFLICT (id) DO UPDATE SET
  bank_label = EXCLUDED.bank_label,
  bank_name = EXCLUDED.bank_name,
  account_name = EXCLUDED.account_name,
  account_number = EXCLUDED.account_number,
  ifsc_code = EXCLUDED.ifsc_code,
  branch_address = EXCLUDED.branch_address,
  bank2_label = EXCLUDED.bank2_label,
  bank2_name = EXCLUDED.bank2_name,
  bank2_account_name = EXCLUDED.bank2_account_name,
  bank2_account_number = EXCLUDED.bank2_account_number,
  bank2_ifsc_code = EXCLUDED.bank2_ifsc_code,
  bank2_branch_address = EXCLUDED.bank2_branch_address,
  company_name = EXCLUDED.company_name,
  company_email = EXCLUDED.company_email,
  company_phone = EXCLUDED.company_phone,
  company_address = EXCLUDED.company_address;

-- Seed Default Admin, Sales & B2B users
INSERT INTO users (id, username, display_name, password_hash, role, phone, email, is_active)
VALUES 
  ('usr_admin_master', 'ADMIN', 'Administrator', '998495085d3419bb9fe39103c80a256dfd8c7c77c617b3c2bb0df10bc82226fb', 'admin', '+91 9493858086', 'admin@kehansrisolar.com', 1),
  ('usr_sales_default', 'SALES', 'Sales Executive', 'd4e5f3aa5e3d7cb0ef4ce6143c74900a0dc1b61c9448ca3ca32be96e1ccb9649', 'sales', '+91 9493858086', 'sales@kehansrisolar.com', 1),
  ('usr_b2b_mgr', 'b2bmanager', 'B2B Sales Manager', '94bbbbbfab1955b23d906e579cfa7be139bf47863ef549ea5b839b234148b30e', 'b2b_manager', '9247561969', 'Kenergysales02@gmail.com', 1),
  ('usr_b2b_exec', 'b2bexec', 'B2B Sales Executive', '94bbbbbfab1955b23d906e579cfa7be139bf47863ef549ea5b839b234148b30e', 'b2b_executive', '9515914141', 'sales@kehansrisolar.com', 1)
ON CONFLICT (username) DO NOTHING;

-- 5. B2B SPECIFIC TABLES

-- B2B Quotations Table
CREATE TABLE IF NOT EXISTS b2b_quotations (
  id TEXT PRIMARY KEY,
  quote_number TEXT NOT NULL UNIQUE,
  dealer_id TEXT,
  dealer_name TEXT NOT NULL,
  contact_person TEXT,
  phone TEXT,
  email TEXT,
  billing_address TEXT,
  shipping_address TEXT,
  gstin TEXT,
  state TEXT NOT NULL DEFAULT 'Telangana',
  subtotal NUMERIC NOT NULL DEFAULT 0,
  discount_total NUMERIC NOT NULL DEFAULT 0,
  taxable_amount NUMERIC NOT NULL DEFAULT 0,
  cgst_amount NUMERIC NOT NULL DEFAULT 0,
  sgst_amount NUMERIC NOT NULL DEFAULT 0,
  igst_amount NUMERIC NOT NULL DEFAULT 0,
  transport_charges NUMERIC NOT NULL DEFAULT 0,
  total_amount NUMERIC NOT NULL DEFAULT 0,
  payment_terms TEXT,
  delivery_terms TEXT,
  valid_until TEXT,
  notes TEXT,
  status TEXT DEFAULT 'Draft',
  created_by TEXT NOT NULL,
  assigned_to TEXT,
  items_json JSONB NOT NULL,
  signature_url TEXT,
  edit_permission_status TEXT DEFAULT 'none',
  edit_requested_by TEXT,
  edit_requested_at TIMESTAMP WITH TIME ZONE,
  edit_reason TEXT,
  edit_approved_by TEXT,
  edit_approved_at TIMESTAMP WITH TIME ZONE,
  is_cancelled INTEGER DEFAULT 0,
  cancelled_by TEXT,
  cancelled_at TIMESTAMP WITH TIME ZONE,
  cancellation_reason TEXT,
  is_deleted INTEGER DEFAULT 0,
  deleted_by TEXT,
  deleted_at TIMESTAMP WITH TIME ZONE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::TEXT, NOW()) NOT NULL,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::TEXT, NOW()) NOT NULL
);

-- Safe migrations for existing b2b_quotations table
ALTER TABLE b2b_quotations ADD COLUMN IF NOT EXISTS signature_url TEXT;
ALTER TABLE b2b_quotations ADD COLUMN IF NOT EXISTS edit_permission_status TEXT DEFAULT 'none';
ALTER TABLE b2b_quotations ADD COLUMN IF NOT EXISTS edit_requested_by TEXT;
ALTER TABLE b2b_quotations ADD COLUMN IF NOT EXISTS edit_requested_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE b2b_quotations ADD COLUMN IF NOT EXISTS edit_reason TEXT;
ALTER TABLE b2b_quotations ADD COLUMN IF NOT EXISTS edit_approved_by TEXT;
ALTER TABLE b2b_quotations ADD COLUMN IF NOT EXISTS edit_approved_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE b2b_quotations ADD COLUMN IF NOT EXISTS is_cancelled INTEGER DEFAULT 0;
ALTER TABLE b2b_quotations ADD COLUMN IF NOT EXISTS cancelled_by TEXT;
ALTER TABLE b2b_quotations ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE b2b_quotations ADD COLUMN IF NOT EXISTS cancellation_reason TEXT;
ALTER TABLE b2b_quotations ADD COLUMN IF NOT EXISTS is_deleted INTEGER DEFAULT 0;
ALTER TABLE b2b_quotations ADD COLUMN IF NOT EXISTS deleted_by TEXT;
ALTER TABLE b2b_quotations ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMP WITH TIME ZONE;

-- B2B Proforma Invoices Table
CREATE TABLE IF NOT EXISTS b2b_proforma_invoices (
  id TEXT PRIMARY KEY,
  pi_number TEXT NOT NULL UNIQUE,
  quote_id TEXT,
  quote_number TEXT,
  dealer_id TEXT,
  dealer_name TEXT NOT NULL,
  gstin TEXT,
  contact_person TEXT,
  phone TEXT,
  email TEXT,
  billing_address TEXT,
  shipping_address TEXT,
  state TEXT NOT NULL DEFAULT 'Telangana',
  subtotal NUMERIC NOT NULL DEFAULT 0,
  discount_total NUMERIC NOT NULL DEFAULT 0,
  taxable_amount NUMERIC NOT NULL DEFAULT 0,
  cgst_amount NUMERIC NOT NULL DEFAULT 0,
  sgst_amount NUMERIC NOT NULL DEFAULT 0,
  igst_amount NUMERIC NOT NULL DEFAULT 0,
  transport_charges NUMERIC NOT NULL DEFAULT 0,
  total_amount NUMERIC NOT NULL DEFAULT 0,
  amount_in_words TEXT,
  payment_terms TEXT,
  delivery_terms TEXT,
  bank_choice TEXT DEFAULT 'bank2',
  bank_name TEXT DEFAULT 'ICICI BANK LIMITED',
  account_name TEXT DEFAULT 'KehanSri Energy (OPC) Private Limited',
  account_number TEXT DEFAULT '038205006367',
  ifsc_code TEXT DEFAULT 'ICIC0000382',
  branch_address TEXT DEFAULT 'BANJARA HILLS',
  company_name TEXT DEFAULT 'KehanSri Energy (OPC) Private Limited',
  company_gstin TEXT DEFAULT '36AAMCK6275A1ZG',
  company_email TEXT DEFAULT 'Kenergysales02@gmail.com',
  company_phone TEXT DEFAULT '+91-9515914141',
  sales_contact TEXT DEFAULT '9247561969',
  status TEXT DEFAULT 'Issued',
  issued_date TEXT NOT NULL,
  due_date TEXT,
  validity_date TEXT,
  terms_conditions TEXT,
  created_by TEXT NOT NULL,
  pi_json JSONB NOT NULL,
  signature_url TEXT,
  edit_permission_status TEXT DEFAULT 'none',
  edit_requested_by TEXT,
  edit_requested_at TIMESTAMP WITH TIME ZONE,
  edit_reason TEXT,
  edit_approved_by TEXT,
  edit_approved_at TIMESTAMP WITH TIME ZONE,
  is_cancelled INTEGER DEFAULT 0,
  cancelled_by TEXT,
  cancelled_at TIMESTAMP WITH TIME ZONE,
  cancellation_reason TEXT,
  is_deleted INTEGER DEFAULT 0,
  deleted_by TEXT,
  deleted_at TIMESTAMP WITH TIME ZONE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::TEXT, NOW()) NOT NULL,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::TEXT, NOW()) NOT NULL
);

-- Safe migrations for existing b2b_proforma_invoices table
ALTER TABLE b2b_proforma_invoices ADD COLUMN IF NOT EXISTS signature_url TEXT;
ALTER TABLE b2b_proforma_invoices ADD COLUMN IF NOT EXISTS edit_permission_status TEXT DEFAULT 'none';
ALTER TABLE b2b_proforma_invoices ADD COLUMN IF NOT EXISTS edit_requested_by TEXT;
ALTER TABLE b2b_proforma_invoices ADD COLUMN IF NOT EXISTS edit_requested_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE b2b_proforma_invoices ADD COLUMN IF NOT EXISTS edit_reason TEXT;
ALTER TABLE b2b_proforma_invoices ADD COLUMN IF NOT EXISTS edit_approved_by TEXT;
ALTER TABLE b2b_proforma_invoices ADD COLUMN IF NOT EXISTS edit_approved_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE b2b_proforma_invoices ADD COLUMN IF NOT EXISTS is_cancelled INTEGER DEFAULT 0;
ALTER TABLE b2b_proforma_invoices ADD COLUMN IF NOT EXISTS cancelled_by TEXT;
ALTER TABLE b2b_proforma_invoices ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE b2b_proforma_invoices ADD COLUMN IF NOT EXISTS cancellation_reason TEXT;
ALTER TABLE b2b_proforma_invoices ADD COLUMN IF NOT EXISTS is_deleted INTEGER DEFAULT 0;
ALTER TABLE b2b_proforma_invoices ADD COLUMN IF NOT EXISTS deleted_by TEXT;
ALTER TABLE b2b_proforma_invoices ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMP WITH TIME ZONE;

-- B2B Dealers Table
CREATE TABLE IF NOT EXISTS b2b_dealers (
  id TEXT PRIMARY KEY,
  company_name TEXT NOT NULL,
  contact_person TEXT NOT NULL,
  phone TEXT NOT NULL,
  email TEXT,
  gstin TEXT,
  pan TEXT,
  billing_address TEXT,
  shipping_address TEXT,
  state TEXT NOT NULL DEFAULT 'Telangana',
  city TEXT,
  pincode TEXT,
  tier TEXT DEFAULT 'Tier 1 / Authorized',
  credit_limit NUMERIC DEFAULT 0,
  payment_terms TEXT DEFAULT '100% Advance against PI',
  is_active INTEGER DEFAULT 1,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::TEXT, NOW()) NOT NULL,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::TEXT, NOW()) NOT NULL
);

-- B2B Products Table
CREATE TABLE IF NOT EXISTS b2b_products (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  brand TEXT NOT NULL,
  sku TEXT NOT NULL UNIQUE,
  specifications TEXT,
  uom TEXT NOT NULL DEFAULT 'Watts',
  base_price NUMERIC NOT NULL,
  dealer_price NUMERIC NOT NULL,
  wholesale_price NUMERIC NOT NULL,
  gst_rate NUMERIC NOT NULL DEFAULT 12.0,
  hsn_code TEXT DEFAULT '8541',
  in_stock INTEGER DEFAULT 1,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::TEXT, NOW()) NOT NULL
);

-- B2B Audit Logs Table
CREATE TABLE IF NOT EXISTS b2b_audit_logs (
  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  doc_type TEXT NOT NULL,
  doc_id TEXT NOT NULL,
  action TEXT NOT NULL,
  user_id TEXT NOT NULL,
  user_role TEXT NOT NULL,
  reason TEXT,
  details_json JSONB,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT TIMEZONE('utc'::TEXT, NOW()) NOT NULL
);

-- 6. ROW LEVEL SECURITY & PERMISSIONS
ALTER TABLE quotes ENABLE ROW LEVEL SECURITY;
ALTER TABLE company_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE b2b_quotations ENABLE ROW LEVEL SECURITY;
ALTER TABLE b2b_proforma_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE b2b_dealers ENABLE ROW LEVEL SECURITY;
ALTER TABLE b2b_products ENABLE ROW LEVEL SECURITY;
ALTER TABLE b2b_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow all access to quotes" ON quotes;
DROP POLICY IF EXISTS "Allow all access to config" ON company_config;
DROP POLICY IF EXISTS "Allow all access to users" ON users;
DROP POLICY IF EXISTS "Allow all access to b2b_quotes" ON b2b_quotations;
DROP POLICY IF EXISTS "Allow all access to b2b_pi" ON b2b_proforma_invoices;
DROP POLICY IF EXISTS "Allow all access to b2b_dealers" ON b2b_dealers;
DROP POLICY IF EXISTS "Allow all access to b2b_products" ON b2b_products;
DROP POLICY IF EXISTS "Allow all access to b2b_audit_logs" ON b2b_audit_logs;

CREATE POLICY "Allow all access to quotes" ON quotes FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Allow all access to config" ON company_config FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Allow all access to users" ON users FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Allow all access to b2b_quotes" ON b2b_quotations FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Allow all access to b2b_pi" ON b2b_proforma_invoices FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Allow all access to b2b_dealers" ON b2b_dealers FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Allow all access to b2b_products" ON b2b_products FOR ALL USING (true) WITH CHECK (true);
CREATE POLICY "Allow all access to b2b_audit_logs" ON b2b_audit_logs FOR ALL USING (true) WITH CHECK (true);

-- 7. HIGH-PERFORMANCE INDEXES
CREATE INDEX IF NOT EXISTS idx_quotes_created_at ON quotes(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_quotes_sales_username ON quotes(sales_username);
CREATE INDEX IF NOT EXISTS idx_quotes_customer_type ON quotes(customer_type);
CREATE INDEX IF NOT EXISTS idx_users_username ON users(username);
CREATE INDEX IF NOT EXISTS idx_b2b_quotes_created_at ON b2b_quotations(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_b2b_quotes_dealer ON b2b_quotations(dealer_id);
CREATE INDEX IF NOT EXISTS idx_b2b_pi_created_at ON b2b_proforma_invoices(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_b2b_dealers_gstin ON b2b_dealers(gstin);
CREATE INDEX IF NOT EXISTS idx_b2b_audit_doc_id ON b2b_audit_logs(doc_id);

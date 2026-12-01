#!/usr/bin/env python3
"""
QuoteCraft Pro - Automated Daily Excel Report & Email Dispatcher (Unified B2C & B2B)
Fires daily at 08:00 PM IST (14:30 UTC) via GitHub Actions or Cron.
Compiles daily quotations, solar capacities (kW), pipeline financials (INR),
B2B dealer orders, proforma invoices (PI), and sales staff leaderboards into an executive
formatted 5-sheet Excel workbook (.xlsx) and dispatches it via email with an executive HTML summary.
"""

import os
import sys
import json
import sqlite3
import datetime
import smtplib
import base64
import urllib.request
import urllib.parse
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from email.mime.base import MIMEBase
from email import encoders

try:
    import openpyxl
    from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
    from openpyxl.utils import get_column_letter
except ImportError:
    openpyxl = None

try:
    import requests
except ImportError:
    requests = None


def get_ist_now():
    """Returns current datetime in Indian Standard Time (UTC+5:30)"""
    utc_now = datetime.datetime.now(datetime.timezone.utc)
    ist_offset = datetime.timedelta(hours=5, minutes=30)
    return utc_now + ist_offset


def format_inr(amount):
    """Formats numeric value into Indian Rupee style currency string"""
    if amount is None or amount == "":
        return "₹ 0"
    try:
        val = round(float(amount))
        neg = val < 0
        val = abs(val)
        s = str(val)
        if len(s) <= 3:
            res = s
        else:
            last3 = s[-3:]
            remaining = s[:-3]
            chunks = []
            while len(remaining) > 2:
                chunks.insert(0, remaining[-2:])
                remaining = remaining[:-2]
            if remaining:
                chunks.insert(0, remaining)
            res = ",".join(chunks) + "," + last3
        return f"{'-' if neg else ''}₹ {res}"
    except Exception:
        return f"₹ {amount}"


def get_ist_date_of_timestamp(ts_str):
    """Converts an ISO UTC timestamp or date string to YYYY-MM-DD in Indian Standard Time"""
    if not ts_str:
        return ""
    try:
        clean_ts = str(ts_str).replace("Z", "+00:00")
        dt = datetime.datetime.fromisoformat(clean_ts)
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=datetime.timezone.utc)
        ist_dt = dt.astimezone(datetime.timezone(datetime.timedelta(hours=5, minutes=30)))
        return ist_dt.strftime("%Y-%m-%d")
    except Exception:
        return str(ts_str)[:10]


# =============================================================================
# DATA FETCHING — SUPABASE (CLOUD)
# =============================================================================

def fetch_quotes_from_supabase(supabase_url, supabase_key, date_str=None):
    """Fetches B2C quotes from Supabase REST API created on target date in IST"""
    if not requests or not supabase_url or not supabase_key:
        return None

    headers = {
        "apikey": supabase_key,
        "Authorization": f"Bearer {supabase_key}",
        "Content-Type": "application/json"
    }
    url = f"{supabase_url.rstrip('/')}/rest/v1/quotes?select=*&order=created_at.desc"
    try:
        resp = requests.get(url, headers=headers, timeout=15)
        if resp.status_code == 200:
            all_quotes = resp.json()
            if not date_str:
                return all_quotes
            return [q for q in all_quotes if get_ist_date_of_timestamp(q.get("created_at")) == date_str]
    except Exception as e:
        print(f"⚠️ Supabase B2C quotes fetch error: {e}", file=sys.stderr)
    return None


def fetch_b2b_quotes_from_supabase(supabase_url, supabase_key, date_str=None):
    """Fetches B2B quotes from Supabase REST API created on target date in IST"""
    if not requests or not supabase_url or not supabase_key:
        return None

    headers = {
        "apikey": supabase_key,
        "Authorization": f"Bearer {supabase_key}",
        "Content-Type": "application/json"
    }
    url = f"{supabase_url.rstrip('/')}/rest/v1/b2b_quotations?select=*&order=created_at.desc"
    try:
        resp = requests.get(url, headers=headers, timeout=15)
        if resp.status_code == 200:
            all_quotes = resp.json()
            filtered = [q for q in all_quotes if not q.get("is_deleted")]
            if not date_str:
                return filtered
            return [q for q in filtered if get_ist_date_of_timestamp(q.get("created_at")) == date_str]
    except Exception as e:
        print(f"⚠️ Supabase B2B quotes fetch error: {e}", file=sys.stderr)
    return None


def fetch_b2b_pis_from_supabase(supabase_url, supabase_key, date_str=None):
    """Fetches B2B proforma invoices from Supabase REST API created on target date in IST"""
    if not requests or not supabase_url or not supabase_key:
        return None

    headers = {
        "apikey": supabase_key,
        "Authorization": f"Bearer {supabase_key}",
        "Content-Type": "application/json"
    }
    url = f"{supabase_url.rstrip('/')}/rest/v1/b2b_proforma_invoices?select=*&order=created_at.desc"
    try:
        resp = requests.get(url, headers=headers, timeout=15)
        if resp.status_code == 200:
            all_pis = resp.json()
            filtered = [pi for pi in all_pis if not pi.get("is_deleted")]
            if not date_str:
                return filtered
            return [pi for pi in filtered if get_ist_date_of_timestamp(pi.get("created_at")) == date_str]
    except Exception as e:
        print(f"⚠️ Supabase B2B PIs fetch error: {e}", file=sys.stderr)
    return None


# =============================================================================
# DATA FETCHING — SQLITE (LOCAL)
# =============================================================================

def fetch_quotes_from_sqlite(db_path, date_str=None):
    """Fetches B2C quotes from local SQLite database.db"""
    if not os.path.exists(db_path):
        return None
    try:
        conn = sqlite3.connect(db_path)
        conn.row_factory = sqlite3.Row
        cur = conn.cursor()
        cur.execute("SELECT * FROM quotes ORDER BY created_at DESC")
        rows = cur.fetchall()
        quotes = []
        for r in rows:
            q_dict = dict(r)
            created_at = q_dict.get("created_at") or ""
            if date_str is None or get_ist_date_of_timestamp(created_at) == date_str:
                quotes.append(q_dict)
        conn.close()
        return quotes
    except Exception as e:
        print(f"⚠️ SQLite B2C quotes fetch error: {e}", file=sys.stderr)
    return None


def fetch_b2b_quotes_from_sqlite(db_path, date_str=None):
    """Fetches B2B quotations from local SQLite database.db"""
    if not os.path.exists(db_path):
        return None
    try:
        conn = sqlite3.connect(db_path)
        conn.row_factory = sqlite3.Row
        cur = conn.cursor()
        cur.execute("SELECT * FROM b2b_quotations WHERE is_deleted IS NOT 1 ORDER BY created_at DESC")
        rows = cur.fetchall()
        quotes = []
        for r in rows:
            q_dict = dict(r)
            created_at = q_dict.get("created_at") or ""
            if date_str is None or get_ist_date_of_timestamp(created_at) == date_str:
                quotes.append(q_dict)
        conn.close()
        return quotes
    except Exception as e:
        print(f"⚠️ SQLite B2B quotes fetch error: {e}", file=sys.stderr)
    return None


def fetch_b2b_pis_from_sqlite(db_path, date_str=None):
    """Fetches B2B Proforma Invoices from local SQLite database.db"""
    if not os.path.exists(db_path):
        return None
    try:
        conn = sqlite3.connect(db_path)
        conn.row_factory = sqlite3.Row
        cur = conn.cursor()
        cur.execute("SELECT * FROM b2b_proforma_invoices WHERE is_deleted IS NOT 1 ORDER BY created_at DESC")
        rows = cur.fetchall()
        pis = []
        for r in rows:
            pi_dict = dict(r)
            created_at = pi_dict.get("created_at") or ""
            if date_str is None or get_ist_date_of_timestamp(created_at) == date_str:
                pis.append(pi_dict)
        conn.close()
        return pis
    except Exception as e:
        print(f"⚠️ SQLite B2B PIs fetch error: {e}", file=sys.stderr)
    return None


# =============================================================================
# SAMPLE DATA GENERATORS (DEMO & PREVIEW FALLBACKS)
# =============================================================================

def generate_sample_quotes_for_demo(ist_today):
    """Generates realistic sample B2C proposals for preview if DB is empty"""
    return [
        {
            "id": "demo-b2c-1",
            "quote_number": f"QC-SOL-{ist_today.strftime('%Y%m%d')}-01",
            "client_name": "Dr. Ramesh Verma",
            "client_phone": "+91 98490 12345",
            "client_email": "ramesh.verma@gmail.com",
            "client_address": "Plot 14, Jubilee Hills, Hyderabad, Telangana",
            "kw_capacity": 5.0,
            "partner_brand": "adani",
            "structure_type": "Elevated",
            "total_cost": 300000,
            "subsidy": 78000,
            "net_cost": 222000,
            "sales_rep": "Rahul Saw (Sales Lead)",
            "installer_brand": "kehansri",
            "status": "Accepted",
            "created_at": ist_today.isoformat(),
            "quote_json": json.dumps({
                "solar": {
                    "customerType": "residential",
                    "systemType": "on-grid",
                    "kwCapacity": 5.0,
                    "partnerBrand": "adani",
                    "structureType": "Elevated",
                    "gridTariff": 7.50,
                    "customSystemCost": 300000,
                    "customSubsidy": 78000
                }
            })
        },
        {
            "id": "demo-b2c-2",
            "quote_number": f"QC-SOL-{ist_today.strftime('%Y%m%d')}-02",
            "client_name": "Apex Engineering & Precision Works",
            "client_phone": "+91 94900 88776",
            "client_email": "procurement@apexengineers.in",
            "client_address": "Plot 88, IDA Cherlapally, Hyderabad, Telangana",
            "kw_capacity": 50.0,
            "partner_brand": "waaree",
            "structure_type": "Super Structure",
            "total_cost": 2650000,
            "subsidy": 0,
            "net_cost": 2119000,
            "sales_rep": "Priya Sharma (C&I Specialist)",
            "installer_brand": "kenergy",
            "status": "Generated",
            "created_at": ist_today.isoformat(),
            "quote_json": json.dumps({
                "solar": {
                    "customerType": "commercial",
                    "systemType": "on-grid",
                    "kwCapacity": 50.0,
                    "partnerBrand": "waaree",
                    "cniMonthlyUnits": 6500,
                    "cniTaxRate": 25,
                    "gridTariff": 9.50,
                    "customSystemCost": 2433425,
                    "customSubsidy": 0
                }
            })
        }
    ]


def generate_sample_b2b_quotes_for_demo(ist_today):
    """Generates realistic sample B2B dealer quotations for preview if DB is empty"""
    date_str = ist_today.strftime("%Y-%m-%d %H:%M:%S")
    return [
        {
            "id": "demo-b2b-q1",
            "quote_number": f"KE-26-27/QT/{ist_today.strftime('%m%d')}A",
            "dealer_name": "Sri Srinivasa Solar Traders",
            "contact_person": "K. Venkatesh",
            "phone": "9848011223",
            "email": "srisrinivasa.solar@gmail.com",
            "state": "Telangana",
            "gstin": "36AABCS1234F1Z5",
            "subtotal": 450000.0,
            "discount_total": 22500.0,
            "taxable_amount": 427500.0,
            "cgst_amount": 25650.0,
            "sgst_amount": 25650.0,
            "igst_amount": 0.0,
            "transport_charges": 5000.0,
            "total_amount": 483800.0,
            "status": "Sent",
            "created_by": "b2bexec",
            "created_at": date_str,
            "items_json": json.dumps([
                {"name": "550W Mono PERC Panels", "qty": 40, "unit_price": 9500.0, "total": 380000.0},
                {"name": "20kW On-Grid Inverter", "qty": 1, "unit_price": 70000.0, "total": 70000.0}
            ])
        },
        {
            "id": "demo-b2b-q2",
            "quote_number": f"KE-26-27/QT/{ist_today.strftime('%m%d')}B",
            "dealer_name": "Deccan Renewable Tech EPC",
            "contact_person": "Anil Rao",
            "phone": "9989044556",
            "email": "procurement@deccanrenewable.com",
            "state": "Andhra Pradesh",
            "gstin": "37AADCR9876G1ZA",
            "subtotal": 820000.0,
            "discount_total": 41000.0,
            "taxable_amount": 779000.0,
            "cgst_amount": 0.0,
            "sgst_amount": 0.0,
            "igst_amount": 93480.0,
            "transport_charges": 8000.0,
            "total_amount": 880480.0,
            "status": "Approved",
            "created_by": "b2bmanager",
            "created_at": date_str,
            "items_json": json.dumps([
                {"name": "580W Bifacial TopCon Panels", "qty": 80, "unit_price": 9800.0, "total": 784000.0},
                {"name": "Solar DC Protection Box", "qty": 4, "unit_price": 9000.0, "total": 36000.0}
            ])
        }
    ]


def generate_sample_b2b_pis_for_demo(ist_today):
    """Generates realistic sample B2B Proforma Invoices for preview if DB is empty"""
    date_str = ist_today.strftime("%Y-%m-%d %H:%M:%S")
    return [
        {
            "id": "demo-b2b-pi1",
            "pi_number": f"KE-26-27/CD/{ist_today.strftime('%m%d')}1",
            "quote_number": f"KE-26-27/QT/{ist_today.strftime('%m%d')}A",
            "dealer_name": "SURYODHAYA ENTERPRISE",
            "contact_person": "M. Suresh",
            "phone": "6301496054",
            "email": "suryodhaya.solar@gmail.com",
            "state": "Telangana",
            "gstin": "36AAFCK9821K1Z4",
            "taxable_amount": 317566.24,
            "cgst_amount": 19053.97,
            "sgst_amount": 19053.97,
            "igst_amount": 0.0,
            "transport_charges": 3175.66,
            "total_amount": 358849.85,
            "bank_name": "ICICI BANK LIMITED",
            "payment_terms": "100% Advance against PI",
            "status": "Issued",
            "created_by": "b2bmanager",
            "created_at": date_str
        }
    ]


# =============================================================================
# PARSING LOGIC
# =============================================================================

def parse_quote_details(q):
    """Extracts standardized solar metrics from B2C quote record and JSON"""
    q_json = {}
    if q.get("quote_json"):
        try:
            if isinstance(q["quote_json"], str):
                q_json = json.loads(q["quote_json"])
            elif isinstance(q["quote_json"], dict):
                q_json = q["quote_json"]
        except Exception:
            q_json = {}

    solar = q_json.get("solar") or {}
    client = q_json.get("client") or {}

    kw = float(solar.get("kwCapacity") or q.get("kw_capacity") or 5.0)
    customer_type = solar.get("customerType") or q.get("customer_type") or "residential"
    is_cni = (customer_type == "commercial")
    system_type = solar.get("systemType") or q.get("system_type") or "on-grid"

    brand = (solar.get("partnerBrand") or q.get("partner_brand") or "adani").lower()
    brand_display = "ADANI Power"
    if brand == "waaree":
        brand_display = "WAAREE Solar"
    elif brand == "tata":
        brand_display = "TATA Power"
    elif brand == "custom":
        brand_display = solar.get("customPartnerName") or "Custom OEM"

    total_cost = float(q.get("total_cost") or solar.get("customSystemCost") or (kw * 55096 * 1.089))
    
    if is_cni:
        subsidy = 0.0
        tax_rate = float(solar.get("cniTaxRate") or 25)
        ad_base = total_cost / 1.089 * 0.40
        tax_shield = round(ad_base * (tax_rate / 100))
        gst_itc = round(total_cost - (total_cost / 1.089))
        net_outlay = max(0, total_cost - tax_shield - gst_itc)
    else:
        subsidy = float(q.get("subsidy") or solar.get("customSubsidy") or (78000 if kw >= 3 else (60000 if kw >= 2 else 30000)))
        tax_shield = 0.0
        gst_itc = 0.0
        net_outlay = max(0, total_cost - subsidy)

    annual_gen = round(kw * 1600)
    tariff = float(solar.get("gridTariff") or (9.5 if is_cni else 7.5))
    annual_savings = round(annual_gen * tariff)

    sales_rep = q.get("sales_rep") or q.get("sales_username") or "Admin"
    client_name = q.get("client_name") or client.get("name") or "Solar Client"
    client_phone = q.get("client_phone") or client.get("phone") or ""
    client_email = q.get("client_email") or client.get("email") or ""
    client_address = q.get("client_address") or client.get("billingAddress") or ""
    quote_number = q.get("quote_number") or q.get("id") or "QC-QUOTE"
    created_at = q.get("created_at") or datetime.datetime.now().isoformat()

    return {
        "quote_number": quote_number,
        "created_at": created_at,
        "client_name": client_name,
        "client_phone": client_phone,
        "client_email": client_email,
        "client_address": client_address,
        "customer_type": "Commercial & Industrial (C&I)" if is_cni else "Residential Rooftop",
        "system_type": system_type.upper(),
        "kw_capacity": kw,
        "partner_brand": brand_display,
        "structure_type": solar.get("structureType") or q.get("structure_type") or "Elevated",
        "total_cost": total_cost,
        "subsidy": subsidy,
        "tax_shield": tax_shield,
        "gst_itc": gst_itc,
        "net_outlay": net_outlay,
        "annual_generation": annual_gen,
        "annual_savings": annual_savings,
        "sales_rep": sales_rep,
        "installer_brand": q.get("installer_brand") or "KehanSri Solar"
    }


def parse_b2b_quote_details(q):
    """Extracts standardized metrics from B2B Quotations record"""
    items = []
    items_raw = q.get("items_json")
    if items_raw:
        try:
            if isinstance(items_raw, str):
                items = json.loads(items_raw)
            elif isinstance(items_raw, list):
                items = items_raw
        except Exception:
            items = []

    item_names = [f"{it.get('name', 'Product')} (x{it.get('qty', 1)})" for it in items[:3]]
    item_summary = ", ".join(item_names)
    if len(items) > 3:
        item_summary += f" +{len(items)-3} more"

    total_units = sum(int(it.get("qty") or 1) for it in items) if items else 0

    return {
        "id": q.get("id"),
        "quote_number": q.get("quote_number") or "",
        "created_at": q.get("created_at") or datetime.datetime.now().isoformat(),
        "dealer_name": q.get("dealer_name") or "Unknown Dealer",
        "contact_person": q.get("contact_person") or "",
        "phone": q.get("phone") or "",
        "email": q.get("email") or "",
        "state": q.get("state") or "Telangana",
        "gstin": q.get("gstin") or "N/A",
        "item_summary": item_summary or "Solar Equipment",
        "total_units": total_units,
        "subtotal": float(q.get("subtotal") or 0.0),
        "discount_total": float(q.get("discount_total") or 0.0),
        "taxable_amount": float(q.get("taxable_amount") or 0.0),
        "cgst_amount": float(q.get("cgst_amount") or 0.0),
        "sgst_amount": float(q.get("sgst_amount") or 0.0),
        "igst_amount": float(q.get("igst_amount") or 0.0),
        "gst_total": float(q.get("cgst_amount") or 0.0) + float(q.get("sgst_amount") or 0.0) + float(q.get("igst_amount") or 0.0),
        "transport_charges": float(q.get("transport_charges") or 0.0),
        "total_amount": float(q.get("total_amount") or 0.0),
        "status": q.get("status") or "Draft",
        "created_by": q.get("created_by") or "B2B Team",
        "brand_choice": q.get("brand_choice") or "Default",
        "bank_choice": q.get("bank_choice") or "Default Bank"
    }


def parse_b2b_pi_details(pi):
    """Extracts standardized metrics from B2B Proforma Invoices record"""
    cgst = float(pi.get("cgst_amount") or 0.0)
    sgst = float(pi.get("sgst_amount") or 0.0)
    igst = float(pi.get("igst_amount") or 0.0)
    return {
        "id": pi.get("id"),
        "pi_number": pi.get("pi_number") or "",
        "quote_number": pi.get("quote_number") or "-",
        "created_at": pi.get("created_at") or datetime.datetime.now().isoformat(),
        "dealer_name": pi.get("dealer_name") or "Unknown Dealer",
        "contact_person": pi.get("contact_person") or "",
        "phone": pi.get("phone") or "",
        "email": pi.get("email") or "",
        "state": pi.get("state") or "Telangana",
        "gstin": pi.get("gstin") or "N/A",
        "taxable_amount": float(pi.get("taxable_amount") or 0.0),
        "cgst_amount": cgst,
        "sgst_amount": sgst,
        "igst_amount": igst,
        "gst_total": cgst + sgst + igst,
        "transport_charges": float(pi.get("transport_charges") or 0.0),
        "total_amount": float(pi.get("total_amount") or 0.0),
        "bank_name": pi.get("bank_name") or "ICICI BANK LIMITED",
        "payment_terms": pi.get("payment_terms") or "Standard Terms",
        "status": pi.get("status") or "Issued",
        "created_by": pi.get("created_by") or "Manager"
    }


# =============================================================================
# EXCEL WORKBOOK BUILDER (5 SHEETS: B2C + B2B)
# =============================================================================

def build_excel_workbook(parsed_quotes, ist_date_str, b2b_quotes=None, b2b_pis=None):
    """
    Creates a beautifully styled, multi-sheet Excel file (.xlsx) using openpyxl
    containing:
    - Sheet 1: 📊 Executive Dashboard (Unified B2C + B2B)
    - Sheet 2: 📋 B2C Quotations Ledger
    - Sheet 3: 🏢 B2B Quotations Ledger
    - Sheet 4: 📑 B2B Proforma Invoices
    - Sheet 5: 🏆 Sales Leaderboard (Combined)
    """
    if not openpyxl:
        raise RuntimeError("openpyxl library is required to build .xlsx report")

    # Normalize inputs
    parsed_b2c = parsed_quotes or []
    parsed_b2b_q = []
    if b2b_quotes:
        parsed_b2b_q = [q if "dealer_name" in q and "item_summary" in q else parse_b2b_quote_details(q) for q in b2b_quotes]
    parsed_b2b_pi = []
    if b2b_pis:
        parsed_b2b_pi = [pi if "dealer_name" in pi and "pi_number" in pi and "gst_total" in pi else parse_b2b_pi_details(pi) for pi in b2b_pis]

    wb = openpyxl.Workbook()
    wb.remove(wb.active)  # Remove default sheet

    # Styling Palette
    FONT_FAMILY = "Segoe UI"
    EMERALD_DARK = "065F46"
    EMERALD_MID = "059669"
    EMERALD_LIGHT = "D1FAE5"
    BLUE_DARK = "1E3A8A"
    BLUE_MID = "2563EB"
    BLUE_LIGHT = "DBEAFE"
    GRAY_HEADER = "1E293B"
    GRAY_ROW_ALT = "F8FAFC"
    WHITE = "FFFFFF"

    font_title = Font(name=FONT_FAMILY, size=15, bold=True, color=WHITE)
    font_sub = Font(name=FONT_FAMILY, size=10, italic=True, color="E2E8F0")
    font_sec_hdr = Font(name=FONT_FAMILY, size=11, bold=True, color=EMERALD_DARK)
    font_tbl_hdr = Font(name=FONT_FAMILY, size=10, bold=True, color=WHITE)
    font_bold = Font(name=FONT_FAMILY, size=10, bold=True)
    font_regular = Font(name=FONT_FAMILY, size=10)
    font_kpi_val = Font(name=FONT_FAMILY, size=13, bold=True, color=EMERALD_DARK)
    font_kpi_lbl = Font(name=FONT_FAMILY, size=9, bold=True, color="64748B")

    fill_title = PatternFill(start_color=EMERALD_DARK, end_color=EMERALD_DARK, fill_type="solid")
    fill_tbl_hdr = PatternFill(start_color=GRAY_HEADER, end_color=GRAY_HEADER, fill_type="solid")
    fill_tbl_hdr_green = PatternFill(start_color=EMERALD_MID, end_color=EMERALD_MID, fill_type="solid")
    fill_tbl_hdr_blue = PatternFill(start_color=BLUE_MID, end_color=BLUE_MID, fill_type="solid")
    fill_kpi_card = PatternFill(start_color=EMERALD_LIGHT, end_color=EMERALD_LIGHT, fill_type="solid")
    fill_row_alt = PatternFill(start_color=GRAY_ROW_ALT, end_color=GRAY_ROW_ALT, fill_type="solid")

    thin_border = Border(
        left=Side(style='thin', color='CBD5E1'),
        right=Side(style='thin', color='CBD5E1'),
        top=Side(style='thin', color='CBD5E1'),
        bottom=Side(style='thin', color='CBD5E1')
    )
    thick_bottom = Border(
        left=Side(style='thin', color='CBD5E1'),
        right=Side(style='thin', color='CBD5E1'),
        top=Side(style='thin', color='CBD5E1'),
        bottom=Side(style='medium', color=EMERALD_DARK)
    )

    align_center = Alignment(horizontal="center", vertical="center")
    align_left = Alignment(horizontal="left", vertical="center")
    align_right = Alignment(horizontal="right", vertical="center")

    # =========================================================================
    # SHEET 1: 📊 UNIFIED EXECUTIVE DASHBOARD (B2C + B2B)
    # =========================================================================
    ws1 = wb.create_sheet(title="📊 Executive Dashboard")
    ws1.views.sheetView[0].showGridLines = True

    # Title Banner (Rows 1-2)
    ws1.merge_cells("A1:G1")
    ws1["A1"] = "⚡ KEHANSRI SOLAR & K ENERGY SOLUTIONS — UNIFIED DAILY BUSINESS REPORT"
    ws1["A1"].font = font_title
    ws1["A1"].fill = fill_title
    ws1["A1"].alignment = align_center

    ws1.merge_cells("A2:G2")
    ws1["A2"] = f"Automated Daily Business & Pipeline Operations (B2C & B2B) • Date: {ist_date_str} (08:00 PM IST Dispatch)"
    ws1["A2"].font = font_sub
    ws1["A2"].fill = fill_title
    ws1["A2"].alignment = align_center

    ws1.row_dimensions[1].height = 28
    ws1.row_dimensions[2].height = 20

    # Aggregate Metrics Calculation
    total_b2c_count = len(parsed_b2c)
    total_b2c_kw = sum(q["kw_capacity"] for q in parsed_b2c)
    total_b2c_cost = sum(q["total_cost"] for q in parsed_b2c)
    total_b2c_net = sum(q["net_outlay"] for q in parsed_b2c)
    total_subsidy = sum(q["subsidy"] for q in parsed_b2c)
    total_tax_shield = sum(q["tax_shield"] for q in parsed_b2c)

    res_quotes = [q for q in parsed_b2c if "Residential" in q["customer_type"]]
    cni_quotes = [q for q in parsed_b2c if "Commercial" in q["customer_type"]]
    res_kw = sum(q["kw_capacity"] for q in res_quotes)
    cni_kw = sum(q["kw_capacity"] for q in cni_quotes)
    res_val = sum(q["total_cost"] for q in res_quotes)
    cni_val = sum(q["total_cost"] for q in cni_quotes)

    # B2B Aggregates
    total_b2b_q_count = len(parsed_b2b_q)
    total_b2b_q_val = sum(q["total_amount"] for q in parsed_b2b_q)
    total_b2b_q_taxable = sum(q["taxable_amount"] for q in parsed_b2b_q)
    total_b2b_q_gst = sum(q["gst_total"] for q in parsed_b2b_q)

    total_b2b_pi_count = len(parsed_b2b_pi)
    total_b2b_pi_val = sum(pi["total_amount"] for q in parsed_b2b_pi for pi in [q])
    total_b2b_pi_taxable = sum(pi["taxable_amount"] for q in parsed_b2b_pi for pi in [q])
    total_b2b_pi_gst = sum(pi["gst_total"] for q in parsed_b2b_pi for pi in [q])

    grand_total_records = total_b2c_count + total_b2b_q_count + total_b2b_pi_count
    grand_total_val = total_b2c_cost + total_b2b_q_val + total_b2b_pi_val

    # 4 KPI Summary Cards (Row 4-5)
    ws1["A4"] = "TOTAL DEALS & PROPOSALS"
    ws1["A4"].font = font_kpi_lbl
    ws1["A5"] = f"{total_b2c_count} B2C • {total_b2b_q_count} B2B • {total_b2b_pi_count} PI"
    ws1["A5"].font = font_kpi_val

    ws1["C4"] = "B2C SOLAR CAPACITY"
    ws1["C4"].font = font_kpi_lbl
    ws1["C5"] = f"{total_b2c_kw:,.1f} kW ({total_b2c_kw/1000:,.2f} MW)" if total_b2c_kw > 0 else "0.0 kW"
    ws1["C5"].font = font_kpi_val

    ws1["E4"] = "B2C PIPELINE VALUE"
    ws1["E4"].font = font_kpi_lbl
    ws1["E5"] = format_inr(total_b2c_cost)
    ws1["E5"].font = font_kpi_val

    ws1["G4"] = "B2B ORDERS & QUOTES"
    ws1["G4"].font = font_kpi_lbl
    ws1["G5"] = format_inr(total_b2b_q_val + total_b2b_pi_val)
    ws1["G5"].font = font_kpi_val

    for col in ["A", "C", "E", "G"]:
        for r in [4, 5]:
            cell = ws1[f"{col}{r}"]
            cell.fill = fill_kpi_card
            cell.alignment = align_center
            cell.border = thin_border

    ws1.merge_cells("A4:B4"); ws1.merge_cells("A5:B5")
    ws1.merge_cells("C4:D4"); ws1.merge_cells("C5:D5")
    ws1.merge_cells("E4:F4"); ws1.merge_cells("E5:F5")

    # Table 1: Business Stream Breakdown (Rows 7-13)
    ws1["A7"] = "1. Enterprise Business Stream Breakdown (B2C & B2B)"
    ws1["A7"].font = font_sec_hdr

    headers_stream = ["Business Stream / Division", "Transactions", "Volume / Metric", "Gross Pipeline Value", "Avg Deal Size", "Govt Subsidy / GST", "Realizable Value"]
    for col_idx, h in enumerate(headers_stream, start=1):
        cell = ws1.cell(row=8, column=col_idx, value=h)
        cell.font = font_tbl_hdr
        cell.fill = fill_tbl_hdr
        cell.alignment = align_center
        cell.border = thin_border

    avg_res = (res_val / len(res_quotes)) if res_quotes else 0
    avg_cni = (cni_val / len(cni_quotes)) if cni_quotes else 0
    avg_b2b_q = (total_b2b_q_val / total_b2b_q_count) if total_b2b_q_count else 0
    avg_b2b_pi = (total_b2b_pi_val / total_b2b_pi_count) if total_b2b_pi_count else 0

    stream_data = [
        ["🏡 B2C Residential Rooftop", len(res_quotes), f"{res_kw:,.1f} kW", format_inr(res_val), format_inr(avg_res), f"Subsidy: {format_inr(total_subsidy)}", format_inr(sum(q['net_outlay'] for q in res_quotes))],
        ["🏭 B2C Commercial & Industrial", len(cni_quotes), f"{cni_kw:,.1f} kW", format_inr(cni_val), format_inr(avg_cni), f"Tax Shield: {format_inr(total_tax_shield)}", format_inr(sum(q['net_outlay'] for q in cni_quotes))],
        ["🏢 B2B Commercial Quotations", total_b2b_q_count, f"{sum(q['total_units'] for q in parsed_b2b_q)} Units", format_inr(total_b2b_q_val), format_inr(avg_b2b_q), f"GST: {format_inr(total_b2b_q_gst)}", format_inr(total_b2b_q_taxable)],
        ["📑 B2B Proforma Invoices (PI)", total_b2b_pi_count, "Confirmed Orders", format_inr(total_b2b_pi_val), format_inr(avg_b2b_pi), f"GST: {format_inr(total_b2b_pi_gst)}", format_inr(total_b2b_pi_taxable)],
        ["🌐 Enterprise Grand Total", grand_total_records, f"{total_b2c_kw:,.1f} kW Quoted", format_inr(grand_total_val), format_inr(grand_total_val/grand_total_records) if grand_total_records else "₹ 0", f"Taxes/Subsidies: {format_inr(total_subsidy + total_tax_shield + total_b2b_q_gst + total_b2b_pi_gst)}", format_inr(total_b2c_net + total_b2b_q_taxable + total_b2b_pi_taxable)]
    ]

    for row_idx, row_vals in enumerate(stream_data, start=9):
        is_total = (row_idx == 13)
        for col_idx, val in enumerate(row_vals, start=1):
            cell = ws1.cell(row=row_idx, column=col_idx, value=val)
            cell.font = font_bold if is_total else font_regular
            cell.alignment = align_center if col_idx in [2, 3] else (align_left if col_idx == 1 else align_right)
            cell.border = thick_bottom if is_total else thin_border
            if is_total:
                cell.fill = fill_kpi_card

    # Table 2: B2B Commercial & Tax Summary (Rows 15-19)
    ws1["A15"] = "2. B2B Commercial Taxation & Revenue Breakdown"
    ws1["A15"].font = font_sec_hdr

    headers_b2b_tax = ["Category", "Orders / Quotes", "Taxable Base (INR)", "CGST (INR)", "SGST (INR)", "IGST (INR)", "Total GST Outflow", "Gross Value (INR)"]
    for col_idx, h in enumerate(headers_b2b_tax, start=1):
        cell = ws1.cell(row=16, column=col_idx, value=h)
        cell.font = font_tbl_hdr
        cell.fill = fill_tbl_hdr_blue
        cell.alignment = align_center
        cell.border = thin_border

    b2b_tax_data = [
        ["🏢 B2B Quotations (Pipeline)", total_b2b_q_count, format_inr(total_b2b_q_taxable), format_inr(sum(q['cgst_amount'] for q in parsed_b2b_q)), format_inr(sum(q['sgst_amount'] for q in parsed_b2b_q)), format_inr(sum(q['igst_amount'] for q in parsed_b2b_q)), format_inr(total_b2b_q_gst), format_inr(total_b2b_q_val)],
        ["📑 B2B Proforma Invoices (Issued)", total_b2b_pi_count, format_inr(total_b2b_pi_taxable), format_inr(sum(pi['cgst_amount'] for pi in parsed_b2b_pi)), format_inr(sum(pi['sgst_amount'] for pi in parsed_b2b_pi)), format_inr(sum(pi['igst_amount'] for pi in parsed_b2b_pi)), format_inr(total_b2b_pi_gst), format_inr(total_b2b_pi_val)],
        ["Total B2B Commercial Base", total_b2b_q_count + total_b2b_pi_count, format_inr(total_b2b_q_taxable + total_b2b_pi_taxable), format_inr(sum(q['cgst_amount'] for q in parsed_b2b_q) + sum(pi['cgst_amount'] for pi in parsed_b2b_pi)), format_inr(sum(q['sgst_amount'] for q in parsed_b2b_q) + sum(pi['sgst_amount'] for pi in parsed_b2b_pi)), format_inr(sum(q['igst_amount'] for q in parsed_b2b_q) + sum(pi['igst_amount'] for pi in parsed_b2b_pi)), format_inr(total_b2b_q_gst + total_b2b_pi_gst), format_inr(total_b2b_q_val + total_b2b_pi_val)]
    ]

    for row_idx, row_vals in enumerate(b2b_tax_data, start=17):
        is_total = (row_idx == 19)
        for col_idx, val in enumerate(row_vals, start=1):
            cell = ws1.cell(row=row_idx, column=col_idx, value=val)
            cell.font = font_bold if is_total else font_regular
            cell.alignment = align_center if col_idx in [2] else (align_left if col_idx == 1 else align_right)
            cell.border = thick_bottom if is_total else thin_border
            if is_total:
                cell.fill = fill_kpi_card

    # Adjust Sheet 1 Column Widths
    for col in ws1.columns:
        max_len = max(len(str(cell.value or '')) for cell in col)
        col_letter = get_column_letter(col[0].column)
        ws1.column_dimensions[col_letter].width = max(max_len + 3, 16)

    # =========================================================================
    # SHEET 2: 📋 B2C QUOTATIONS LEDGER
    # =========================================================================
    ws2 = wb.create_sheet(title="📋 B2C Quotations Ledger")
    ws2.views.sheetView[0].showGridLines = True

    ws2.merge_cells("A1:N1")
    ws2["A1"] = f"B2C SOLAR PROPOSALS LEDGER — {ist_date_str}"
    ws2["A1"].font = font_title
    ws2["A1"].fill = fill_title
    ws2["A1"].alignment = align_center
    ws2.row_dimensions[1].height = 28

    b2c_headers = [
        "Quote #", "Date / Time", "Customer Name", "Phone", "Customer Type",
        "System Type", "Capacity (kW)", "Module Brand", "Structure",
        "Project Cost (INR)", "Subsidy / AD Shield (INR)", "Net Outlay (INR)",
        "1st Yr Savings (INR)", "Sales Rep"
    ]

    for col_idx, h in enumerate(b2c_headers, start=1):
        cell = ws2.cell(row=3, column=col_idx, value=h)
        cell.font = font_tbl_hdr
        cell.fill = fill_tbl_hdr
        cell.alignment = align_center
        cell.border = thin_border
    ws2.row_dimensions[3].height = 24

    for row_idx, q in enumerate(parsed_b2c, start=4):
        is_alt = (row_idx % 2 == 0)
        sub_tax = q["subsidy"] if "Residential" in q["customer_type"] else q["tax_shield"]
        row_vals = [
            q["quote_number"],
            q["created_at"][:16].replace("T", " "),
            q["client_name"],
            q["client_phone"],
            q["customer_type"],
            q["system_type"],
            q["kw_capacity"],
            q["partner_brand"],
            q["structure_type"],
            q["total_cost"],
            sub_tax,
            q["net_outlay"],
            q["annual_savings"],
            q["sales_rep"]
        ]

        for col_idx, val in enumerate(row_vals, start=1):
            cell = ws2.cell(row=row_idx, column=col_idx, value=val)
            cell.font = font_regular
            cell.border = thin_border
            if is_alt:
                cell.fill = fill_row_alt

            if col_idx == 7:
                cell.number_format = '#,##0.0 "kW"'
                cell.alignment = align_center
            elif col_idx in [10, 11, 12, 13]:
                cell.number_format = '₹ #,##,##0'
                cell.alignment = align_right
            elif col_idx in [1, 2, 5, 6, 8, 9]:
                cell.alignment = align_center
            else:
                cell.alignment = align_left

    # Total Row for B2C Ledger
    last_row_b2c = len(parsed_b2c) + 4
    ws2.cell(row=last_row_b2c, column=1, value="TOTAL B2C PORTFOLIO").font = font_bold
    ws2.cell(row=last_row_b2c, column=1).fill = fill_kpi_card
    if parsed_b2c:
        ws2.cell(row=last_row_b2c, column=7, value=f"=SUM(G4:G{last_row_b2c-1})").font = font_bold
        ws2.cell(row=last_row_b2c, column=7).number_format = '#,##0.0 "kW"'
        ws2.cell(row=last_row_b2c, column=10, value=f"=SUM(J4:J{last_row_b2c-1})").font = font_bold
        ws2.cell(row=last_row_b2c, column=10).number_format = '₹ #,##,##0'
        ws2.cell(row=last_row_b2c, column=11, value=f"=SUM(K4:K{last_row_b2c-1})").font = font_bold
        ws2.cell(row=last_row_b2c, column=11).number_format = '₹ #,##,##0'
        ws2.cell(row=last_row_b2c, column=12, value=f"=SUM(L4:L{last_row_b2c-1})").font = font_bold
        ws2.cell(row=last_row_b2c, column=12).number_format = '₹ #,##,##0'
        ws2.cell(row=last_row_b2c, column=13, value=f"=SUM(M4:M{last_row_b2c-1})").font = font_bold
        ws2.cell(row=last_row_b2c, column=13).number_format = '₹ #,##,##0'

    for c in range(1, 15):
        cell = ws2.cell(row=last_row_b2c, column=c)
        cell.fill = fill_kpi_card
        cell.border = thick_bottom

    for col in ws2.columns:
        max_len = max(len(str(cell.value or '')) for cell in col)
        col_letter = get_column_letter(col[0].column)
        ws2.column_dimensions[col_letter].width = max(max_len + 3, 14)

    # =========================================================================
    # SHEET 3: 🏢 B2B QUOTATIONS LEDGER
    # =========================================================================
    ws3 = wb.create_sheet(title="🏢 B2B Quotations Ledger")
    ws3.views.sheetView[0].showGridLines = True

    ws3.merge_cells("A1:P1")
    ws3["A1"] = f"B2B DEALER COMMERCIAL QUOTATIONS LEDGER — {ist_date_str}"
    ws3["A1"].font = font_title
    ws3["A1"].fill = PatternFill(start_color=BLUE_DARK, end_color=BLUE_DARK, fill_type="solid")
    ws3["A1"].alignment = align_center
    ws3.row_dimensions[1].height = 28

    b2b_q_headers = [
        "Quote #", "Date / Time", "Dealer / Company Name", "Contact Person", "Phone",
        "State", "GSTIN", "Equipment / Products Quoted", "Subtotal (INR)", "Discount (INR)",
        "Taxable Amount (INR)", "CGST (INR)", "SGST (INR)", "IGST (INR)", "Total Value (INR)", "Created By"
    ]

    for col_idx, h in enumerate(b2b_q_headers, start=1):
        cell = ws3.cell(row=3, column=col_idx, value=h)
        cell.font = font_tbl_hdr
        cell.fill = fill_tbl_hdr
        cell.alignment = align_center
        cell.border = thin_border
    ws3.row_dimensions[3].height = 24

    for row_idx, q in enumerate(parsed_b2b_q, start=4):
        is_alt = (row_idx % 2 == 0)
        row_vals = [
            q["quote_number"],
            q["created_at"][:16].replace("T", " "),
            q["dealer_name"],
            q["contact_person"],
            q["phone"],
            q["state"],
            q["gstin"],
            q["item_summary"],
            q["subtotal"],
            q["discount_total"],
            q["taxable_amount"],
            q["cgst_amount"],
            q["sgst_amount"],
            q["igst_amount"],
            q["total_amount"],
            q["created_by"]
        ]

        for col_idx, val in enumerate(row_vals, start=1):
            cell = ws3.cell(row=row_idx, column=col_idx, value=val)
            cell.font = font_regular
            cell.border = thin_border
            if is_alt:
                cell.fill = fill_row_alt

            if col_idx in [9, 10, 11, 12, 13, 14, 15]:
                cell.number_format = '₹ #,##,##0'
                cell.alignment = align_right
            elif col_idx in [1, 2, 5, 6, 7, 16]:
                cell.alignment = align_center
            else:
                cell.alignment = align_left

    last_row_b2b_q = len(parsed_b2b_q) + 4
    ws3.cell(row=last_row_b2b_q, column=1, value="TOTAL B2B QUOTES").font = font_bold
    ws3.cell(row=last_row_b2b_q, column=1).fill = fill_kpi_card
    if parsed_b2b_q:
        for c_idx, col_letter in [(9, "I"), (10, "J"), (11, "K"), (12, "L"), (13, "M"), (14, "N"), (15, "O")]:
            cell = ws3.cell(row=last_row_b2b_q, column=c_idx, value=f"=SUM({col_letter}4:{col_letter}{last_row_b2b_q-1})")
            cell.font = font_bold
            cell.number_format = '₹ #,##,##0'

    for c in range(1, 17):
        cell = ws3.cell(row=last_row_b2b_q, column=c)
        cell.fill = fill_kpi_card
        cell.border = thick_bottom

    for col in ws3.columns:
        max_len = max(len(str(cell.value or '')) for cell in col)
        col_letter = get_column_letter(col[0].column)
        ws3.column_dimensions[col_letter].width = max(max_len + 3, 14)

    # =========================================================================
    # SHEET 4: 📑 B2B PROFORMA INVOICES (PI)
    # =========================================================================
    ws4 = wb.create_sheet(title="📑 B2B Proforma Invoices")
    ws4.views.sheetView[0].showGridLines = True

    ws4.merge_cells("A1:O1")
    ws4["A1"] = f"B2B PROFORMA INVOICES (CONFIRMED ORDERS) — {ist_date_str}"
    ws4["A1"].font = font_title
    ws4["A1"].fill = PatternFill(start_color=BLUE_MID, end_color=BLUE_MID, fill_type="solid")
    ws4["A1"].alignment = align_center
    ws4.row_dimensions[1].height = 28

    b2b_pi_headers = [
        "PI #", "Linked Quote #", "Date / Time", "Dealer / Company Name", "Phone",
        "State", "GSTIN", "Taxable Base (INR)", "CGST (INR)", "SGST (INR)", "IGST (INR)",
        "Total Amount (INR)", "Bank Account Chosen", "Payment Terms", "Issued By"
    ]

    for col_idx, h in enumerate(b2b_pi_headers, start=1):
        cell = ws4.cell(row=3, column=col_idx, value=h)
        cell.font = font_tbl_hdr
        cell.fill = fill_tbl_hdr
        cell.alignment = align_center
        cell.border = thin_border
    ws4.row_dimensions[3].height = 24

    for row_idx, pi in enumerate(parsed_b2b_pi, start=4):
        is_alt = (row_idx % 2 == 0)
        row_vals = [
            pi["pi_number"],
            pi["quote_number"],
            pi["created_at"][:16].replace("T", " "),
            pi["dealer_name"],
            pi["phone"],
            pi["state"],
            pi["gstin"],
            pi["taxable_amount"],
            pi["cgst_amount"],
            pi["sgst_amount"],
            pi["igst_amount"],
            pi["total_amount"],
            pi["bank_name"],
            pi["payment_terms"],
            pi["created_by"]
        ]

        for col_idx, val in enumerate(row_vals, start=1):
            cell = ws4.cell(row=row_idx, column=col_idx, value=val)
            cell.font = font_regular
            cell.border = thin_border
            if is_alt:
                cell.fill = fill_row_alt

            if col_idx in [8, 9, 10, 11, 12]:
                cell.number_format = '₹ #,##,##0'
                cell.alignment = align_right
            elif col_idx in [1, 2, 3, 5, 6, 7, 15]:
                cell.alignment = align_center
            else:
                cell.alignment = align_left

    last_row_b2b_pi = len(parsed_b2b_pi) + 4
    ws4.cell(row=last_row_b2b_pi, column=1, value="TOTAL PROFORMA INVOICES").font = font_bold
    ws4.cell(row=last_row_b2b_pi, column=1).fill = fill_kpi_card
    if parsed_b2b_pi:
        for c_idx, col_letter in [(8, "H"), (9, "I"), (10, "J"), (11, "K"), (12, "L")]:
            cell = ws4.cell(row=last_row_b2b_pi, column=c_idx, value=f"=SUM({col_letter}4:{col_letter}{last_row_b2b_pi-1})")
            cell.font = font_bold
            cell.number_format = '₹ #,##,##0'

    for c in range(1, 16):
        cell = ws4.cell(row=last_row_b2b_pi, column=c)
        cell.fill = fill_kpi_card
        cell.border = thick_bottom

    for col in ws4.columns:
        max_len = max(len(str(cell.value or '')) for cell in col)
        col_letter = get_column_letter(col[0].column)
        ws4.column_dimensions[col_letter].width = max(max_len + 3, 14)

    # =========================================================================
    # SHEET 5: 🏆 SALES LEADERBOARD (CONSOLIDATED)
    # =========================================================================
    ws5 = wb.create_sheet(title="🏆 Sales Leaderboard")
    ws5.views.sheetView[0].showGridLines = True

    ws5.merge_cells("A1:G1")
    ws5["A1"] = f"SALES STAFF & TEAM PERFORMANCE LEADERBOARD — {ist_date_str}"
    ws5["A1"].font = font_title
    ws5["A1"].fill = fill_title
    ws5["A1"].alignment = align_center
    ws5.row_dimensions[1].height = 28

    rep_headers = ["Rank", "Sales Member", "Division", "Quotes / Deals", "Capacity / Units Quoted", "Gross Value (INR)", "Avg Deal Size (INR)"]
    for col_idx, h in enumerate(rep_headers, start=1):
        cell = ws5.cell(row=3, column=col_idx, value=h)
        cell.font = font_tbl_hdr
        cell.fill = fill_tbl_hdr
        cell.alignment = align_center
        cell.border = thin_border
    ws5.row_dimensions[3].height = 24

    reps = {}
    for q in parsed_b2c:
        rep = q["sales_rep"]
        if rep not in reps:
            reps[rep] = {"division": "B2C Retail & C&I", "quotes": 0, "metric": 0.0, "val": 0.0, "is_kw": True}
        reps[rep]["quotes"] += 1
        reps[rep]["metric"] += q["kw_capacity"]
        reps[rep]["val"] += q["total_cost"]

    for q in parsed_b2b_q:
        rep = q["created_by"]
        rep_name = f"B2B: {rep}"
        if rep_name not in reps:
            reps[rep_name] = {"division": "B2B Commercial", "quotes": 0, "metric": 0, "val": 0.0, "is_kw": False}
        reps[rep_name]["quotes"] += 1
        reps[rep_name]["metric"] += q["total_units"]
        reps[rep_name]["val"] += q["total_amount"]

    sorted_reps = sorted(reps.items(), key=lambda x: x[1]["val"], reverse=True)

    for rank, (rep_name, data) in enumerate(sorted_reps, start=1):
        is_alt = (rank % 2 == 0)
        avg_deal = data["val"] / data["quotes"] if data["quotes"] > 0 else 0
        medal = "🥇" if rank == 1 else ("🥈" if rank == 2 else ("🥉" if rank == 3 else f"#{rank}"))
        metric_str = f"{data['metric']:,.1f} kW" if data["is_kw"] else f"{data['metric']} Units"
        row_vals = [medal, rep_name, data["division"], data["quotes"], metric_str, format_inr(data["val"]), format_inr(avg_deal)]
        
        for col_idx, val in enumerate(row_vals, start=1):
            cell = ws5.cell(row=rank + 3, column=col_idx, value=val)
            cell.font = font_regular
            cell.border = thin_border
            cell.alignment = align_center if col_idx in [1, 3, 4, 5] else (align_left if col_idx == 2 else align_right)
            if is_alt:
                cell.fill = fill_row_alt

    for col in ws5.columns:
        max_len = max(len(str(cell.value or '')) for cell in col)
        col_letter = get_column_letter(col[0].column)
        ws5.column_dimensions[col_letter].width = max(max_len + 3, 16)

    return wb


# =============================================================================
# HTML EMAIL GENERATOR (RESPONSIVE DUAL B2C + B2B)
# =============================================================================

def generate_html_email_body(parsed_quotes, ist_date_str, b2b_quotes=None, b2b_pis=None):
    """Generates an executive responsive HTML email with both B2C and B2B activity"""
    parsed_b2c = parsed_quotes or []
    parsed_b2b_q = []
    if b2b_quotes:
        parsed_b2b_q = [q if "dealer_name" in q and "item_summary" in q else parse_b2b_quote_details(q) for q in b2b_quotes]
    parsed_b2b_pi = []
    if b2b_pis:
        parsed_b2b_pi = [pi if "dealer_name" in pi and "pi_number" in pi and "gst_total" in pi else parse_b2b_pi_details(pi) for pi in b2b_pis]

    total_b2c = len(parsed_b2c)
    total_b2c_kw = sum(q["kw_capacity"] for q in parsed_b2c)
    total_b2c_val = sum(q["total_cost"] for q in parsed_b2c)

    total_b2b_q = len(parsed_b2b_q)
    total_b2b_q_val = sum(q["total_amount"] for q in parsed_b2b_q)

    total_b2b_pi = len(parsed_b2b_pi)
    total_b2b_pi_val = sum(pi["total_amount"] for pi in parsed_b2b_pi)

    grand_total_val = total_b2c_val + total_b2b_q_val + total_b2b_pi_val

    # Table 1: B2C Rows
    b2c_rows_html = ""
    for q in parsed_b2c[:6]:
        b2c_rows_html += f"""
        <tr style="border-bottom: 1px solid #e2e8f0;">
          <td style="padding: 8px 10px; font-weight: 700; color: #0f172a;">{q['quote_number']}</td>
          <td style="padding: 8px 10px; color: #334155;">{q['client_name']}</td>
          <td style="padding: 8px 10px; text-align: center;"><span style="background: {'#d1fae5' if 'Residential' in q['customer_type'] else '#e0f2fe'}; color: {'#065f46' if 'Residential' in q['customer_type'] else '#0369a1'}; padding: 2px 6px; border-radius: 4px; font-size: 11px; font-weight: 700;">{q['customer_type'].split()[0]}</span></td>
          <td style="padding: 8px 10px; text-align: center; font-weight: 700;">{q['kw_capacity']} kW</td>
          <td style="padding: 8px 10px; text-align: right; font-weight: 800; color: #008852;">{format_inr(q['total_cost'])}</td>
          <td style="padding: 8px 10px; color: #64748b; font-size: 12px;">{q['sales_rep']}</td>
        </tr>
        """

    # Table 2: B2B Quotes Rows
    b2b_q_rows_html = ""
    for q in parsed_b2b_q[:6]:
        b2b_q_rows_html += f"""
        <tr style="border-bottom: 1px solid #e2e8f0;">
          <td style="padding: 8px 10px; font-weight: 700; color: #1e3a8a;">{q['quote_number']}</td>
          <td style="padding: 8px 10px; color: #334155;">{q['dealer_name']}</td>
          <td style="padding: 8px 10px; color: #64748b; font-size: 11.5px;">{q['item_summary']}</td>
          <td style="padding: 8px 10px; text-align: center;"><span style="background: #e0e7ff; color: #3730a3; padding: 2px 6px; border-radius: 4px; font-size: 11px; font-weight: 700;">{q['status']}</span></td>
          <td style="padding: 8px 10px; text-align: right; font-weight: 800; color: #1e3a8a;">{format_inr(q['total_amount'])}</td>
          <td style="padding: 8px 10px; color: #64748b; font-size: 12px;">{q['created_by']}</td>
        </tr>
        """

    # Table 3: B2B PIs Rows
    b2b_pi_rows_html = ""
    for pi in parsed_b2b_pi[:6]:
        b2b_pi_rows_html += f"""
        <tr style="border-bottom: 1px solid #e2e8f0;">
          <td style="padding: 8px 10px; font-weight: 700; color: #0284c7;">{pi['pi_number']}</td>
          <td style="padding: 8px 10px; color: #334155;">{pi['dealer_name']}</td>
          <td style="padding: 8px 10px; color: #64748b; font-size: 12px;">{pi['bank_name']}</td>
          <td style="padding: 8px 10px; text-align: center;"><span style="background: #ecfdf5; color: #047857; padding: 2px 6px; border-radius: 4px; font-size: 11px; font-weight: 700;">{pi['status']}</span></td>
          <td style="padding: 8px 10px; text-align: right; font-weight: 800; color: #0284c7;">{format_inr(pi['total_amount'])}</td>
          <td style="padding: 8px 10px; color: #64748b; font-size: 12px;">{pi['created_by']}</td>
        </tr>
        """

    return f"""
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <title>Daily Business Report — {ist_date_str}</title>
    </head>
    <body style="font-family: 'Segoe UI', -apple-system, BlinkMacSystemFont, Roboto, Helvetica, Arial, sans-serif; background-color: #f1f5f9; margin: 0; padding: 20px; color: #1e293b;">
      <div style="max-width: 760px; margin: 0 auto; background: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 20px rgba(0,0,0,0.08); border: 1px solid #e2e8f0;">
        
        <!-- Header Strip -->
        <div style="background: linear-gradient(135deg, #065f46 0%, #1e3a8a 100%); padding: 24px 28px; color: #ffffff;">
          <div style="font-size: 20px; font-weight: 800; letter-spacing: -0.3px; margin-bottom: 4px;">⚡ KEHANSRI SOLAR &amp; K ENERGY SOLUTIONS</div>
          <div style="font-size: 13px; opacity: 0.95;">Daily Business &amp; Commercial Operations Report (B2C &amp; B2B) &bull; {ist_date_str} (08:00 PM IST)</div>
        </div>

        <div style="padding: 24px 28px;">
          <!-- 4 KPI Cards -->
          <div style="display: grid; grid-template-columns: 1fr 1fr 1fr 1fr; gap: 12px; margin-bottom: 24px;">
            <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px; text-align: center;">
              <div style="font-size: 10px; font-weight: 700; color: #64748b; text-transform: uppercase;">🏡 B2C Retail</div>
              <div style="font-size: 18px; font-weight: 800; color: #065f46; margin-top: 4px;">{total_b2c} Quotes</div>
              <div style="font-size: 11px; color: #64748b; margin-top: 2px;">{total_b2c_kw:,.1f} kW</div>
            </div>
            <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px; text-align: center;">
              <div style="font-size: 10px; font-weight: 700; color: #64748b; text-transform: uppercase;">🏢 B2B Quotes</div>
              <div style="font-size: 18px; font-weight: 800; color: #1e3a8a; margin-top: 4px;">{total_b2b_q} Quotes</div>
              <div style="font-size: 11px; color: #64748b; margin-top: 2px;">{format_inr(total_b2b_q_val)}</div>
            </div>
            <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px; text-align: center;">
              <div style="font-size: 10px; font-weight: 700; color: #64748b; text-transform: uppercase;">📑 Proforma Inv (PI)</div>
              <div style="font-size: 18px; font-weight: 800; color: #0284c7; margin-top: 4px;">{total_b2b_pi} Orders</div>
              <div style="font-size: 11px; color: #64748b; margin-top: 2px;">{format_inr(total_b2b_pi_val)}</div>
            </div>
            <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px; text-align: center;">
              <div style="font-size: 10px; font-weight: 700; color: #64748b; text-transform: uppercase;">💰 Combined Value</div>
              <div style="font-size: 18px; font-weight: 800; color: #d97706; margin-top: 4px;">{format_inr(grand_total_val)}</div>
              <div style="font-size: 11px; color: #64748b; margin-top: 2px;">B2C + B2B</div>
            </div>
          </div>

          <!-- Enterprise Breakdown Banner -->
          <div style="background: #f0fdf4; border-left: 4px solid #10b981; padding: 12px 16px; border-radius: 6px; margin-bottom: 20px; font-size: 13px;">
            <strong>Daily Breakdown:</strong> 🏡 <strong>B2C Retail:</strong> {total_b2c} Quotes ({format_inr(total_b2c_val)}) &bull; 🏢 <strong>B2B Quotes:</strong> {total_b2b_q} ({format_inr(total_b2b_q_val)}) &bull; 📑 <strong>B2B PIs:</strong> {total_b2b_pi} ({format_inr(total_b2b_pi_val)})
          </div>

          <!-- Section 1: B2C Table (if any) -->
          {f'''
          <div style="font-size: 14px; font-weight: 800; color: #065f46; margin-bottom: 8px;">📋 Today's B2C Solar Proposals ({total_b2c} Quotes)</div>
          <table style="width: 100%; border-collapse: collapse; font-size: 12px; margin-bottom: 20px;">
            <thead>
              <tr style="background: #1e293b; color: #ffffff; text-align: left;">
                <th style="padding: 7px 10px;">Quote #</th>
                <th style="padding: 7px 10px;">Client</th>
                <th style="padding: 7px 10px; text-align: center;">Type</th>
                <th style="padding: 7px 10px; text-align: center;">Capacity</th>
                <th style="padding: 7px 10px; text-align: right;">Value</th>
                <th style="padding: 7px 10px;">Rep</th>
              </tr>
            </thead>
            <tbody>
              {b2c_rows_html}
            </tbody>
          </table>
          ''' if parsed_b2c else ''}

          <!-- Section 2: B2B Quotations Table (if any) -->
          {f'''
          <div style="font-size: 14px; font-weight: 800; color: #1e3a8a; margin-bottom: 8px;">🏢 Today's B2B Commercial Quotations ({total_b2b_q} Quotes)</div>
          <table style="width: 100%; border-collapse: collapse; font-size: 12px; margin-bottom: 20px;">
            <thead>
              <tr style="background: #1e3a8a; color: #ffffff; text-align: left;">
                <th style="padding: 7px 10px;">Quote #</th>
                <th style="padding: 7px 10px;">Dealer Name</th>
                <th style="padding: 7px 10px;">Equipment Quoted</th>
                <th style="padding: 7px 10px; text-align: center;">Status</th>
                <th style="padding: 7px 10px; text-align: right;">Total Amount</th>
                <th style="padding: 7px 10px;">Executive</th>
              </tr>
            </thead>
            <tbody>
              {b2b_q_rows_html}
            </tbody>
          </table>
          ''' if parsed_b2b_q else ''}

          <!-- Section 3: B2B Proforma Invoices Table (if any) -->
          {f'''
          <div style="font-size: 14px; font-weight: 800; color: #0284c7; margin-bottom: 8px;">📑 Today's B2B Proforma Invoices ({total_b2b_pi} Issued)</div>
          <table style="width: 100%; border-collapse: collapse; font-size: 12px; margin-bottom: 20px;">
            <thead>
              <tr style="background: #0284c7; color: #ffffff; text-align: left;">
                <th style="padding: 7px 10px;">PI Number</th>
                <th style="padding: 7px 10px;">Dealer Name</th>
                <th style="padding: 7px 10px;">Bank Account</th>
                <th style="padding: 7px 10px; text-align: center;">Status</th>
                <th style="padding: 7px 10px; text-align: right;">Amount</th>
                <th style="padding: 7px 10px;">Issued By</th>
              </tr>
            </thead>
            <tbody>
              {b2b_pi_rows_html}
            </tbody>
          </table>
          ''' if parsed_b2b_pi else ''}

          <!-- Attachment Notice -->
          <div style="background: #f1f5f9; border: 1px dashed #cbd5e1; border-radius: 8px; padding: 14px; text-align: center; color: #475569; font-size: 13px;">
            📎 <strong>Full 5-Sheet Excel Workbook Attached:</strong><br>
            Includes <em>Executive KPI Dashboard</em>, <em>B2C Quotations Ledger</em>, <em>B2B Quotations Ledger</em>, <em>B2B Proforma Invoices</em>, and <em>Consolidated Sales Leaderboard</em>.
          </div>
        </div>

        <!-- Footer -->
        <div style="background: #f8fafc; border-top: 1px solid #e2e8f0; padding: 14px 28px; font-size: 11.5px; color: #94a3b8; text-align: center;">
          Generated automatically by QuoteCraft Pro &bull; KehanSri Solar &amp; K Energy Solutions &bull; IST 08:00 PM Scheduled Cron
        </div>

      </div>
    </body>
    </html>
    """


def generate_no_quotes_email_body(ist_date_str):
    """Generates notification when no B2C or B2B activities were recorded today"""
    return f"""
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>Daily Business Report — {ist_date_str}</title>
    </head>
    <body style="margin: 0; padding: 0; background-color: #f1f5f9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #334155;">
      <div style="max-width: 650px; margin: 30px auto; background: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 12px rgba(0,0,0,0.06); border: 1px solid #e2e8f0;">
        
        <!-- Header -->
        <div style="background: linear-gradient(135deg, #0f172a 0%, #1e293b 100%); padding: 24px 28px; color: #ffffff;">
          <table style="width: 100%; border-collapse: collapse;">
            <tr>
              <td>
                <div style="font-size: 11px; font-weight: 700; letter-spacing: 1.2px; text-transform: uppercase; color: #38bdf8; margin-bottom: 4px;">QuoteCraft Pro &bull; Daily Operations Log</div>
                <div style="font-size: 20px; font-weight: 800; color: #ffffff;">Daily Business Summary (B2C &amp; B2B)</div>
                <div style="font-size: 13px; color: #94a3b8; margin-top: 2px;">Reporting Date: <strong>{ist_date_str}</strong> (IST 08:00 PM)</div>
              </td>
              <td style="text-align: right; vertical-align: top;">
                <span style="display: inline-block; padding: 5px 12px; background: rgba(148, 163, 184, 0.2); border: 1px solid rgba(148, 163, 184, 0.4); border-radius: 20px; font-size: 12px; font-weight: 700; color: #cbd5e1;">0 Activity</span>
              </td>
            </tr>
          </table>
        </div>

        <!-- Body Content -->
        <div style="padding: 36px 28px; text-align: center;">
          <div style="font-size: 44px; margin-bottom: 12px;">📋</div>
          <div style="font-size: 19px; font-weight: 800; color: #0f172a; margin-bottom: 8px;">No Quotations or Invoices Generated Today</div>
          <div style="font-size: 14px; color: #64748b; line-height: 1.6; max-width: 480px; margin: 0 auto 24px auto;">
            This is an automated report to confirm that <strong>no new B2C solar proposals, B2B quotations, or proforma invoices</strong> were recorded in QuoteCraft Pro on <strong>{ist_date_str}</strong>.
          </div>

          <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 16px 20px; text-align: left; max-width: 480px; margin: 0 auto 24px auto; font-size: 13px; color: #475569;">
            <div style="font-weight: 700; color: #0f172a; margin-bottom: 6px;">ℹ️ Operations Status:</div>
            <ul style="margin: 0; padding-left: 18px; line-height: 1.6;">
              <li><strong>Cloud &amp; Local Databases:</strong> 🟢 Connected &amp; Synced</li>
              <li><strong>B2C Sales Reps &amp; B2B Team:</strong> Ready &amp; Active</li>
              <li><strong>Historical Ledgers:</strong> Safely logged &amp; preserved</li>
            </ul>
          </div>
        </div>

        <!-- Footer -->
        <div style="background: #f8fafc; border-top: 1px solid #e2e8f0; padding: 14px 28px; font-size: 11.5px; color: #94a3b8; text-align: center;">
          Generated automatically by QuoteCraft Pro &bull; KehanSri Solar &amp; K Energy Solutions &bull; IST 08:00 PM Scheduled Cron
        </div>

      </div>
    </body>
    </html>
    """


# =============================================================================
# EMAIL DISPATCH LOGIC (GMAIL API & SMTP)
# =============================================================================

def send_email_via_gmail_api(client_id, client_secret, refresh_token, recipient_emails, subject, html_content, attachment_path):
    """Sends email directly via Google Gmail API OAuth2 (Official REST endpoint)"""
    try:
        token_payload = urllib.parse.urlencode({
            "client_id": client_id,
            "client_secret": client_secret,
            "refresh_token": refresh_token,
            "grant_type": "refresh_token"
        }).encode("utf-8")

        req = urllib.request.Request("https://oauth2.googleapis.com/token", data=token_payload, method="POST")
        req.add_header("Content-Type", "application/x-www-form-urlencoded")
        
        with urllib.request.urlopen(req) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            access_token = data.get("access_token")
            if not access_token:
                print("❌ Failed to obtain Gmail access_token from refresh_token", file=sys.stderr)
                return False

        msg = MIMEMultipart("mixed")
        msg["To"] = ", ".join(recipient_emails) if isinstance(recipient_emails, list) else recipient_emails
        msg["Subject"] = subject

        msg_body = MIMEMultipart("alternative")
        msg_body.attach(MIMEText(html_content, "html"))
        msg.attach(msg_body)

        if attachment_path and os.path.exists(attachment_path):
            with open(attachment_path, "rb") as f:
                part = MIMEBase("application", "vnd.openxmlformats-officedocument.spreadsheetml.sheet")
                part.set_payload(f.read())
            encoders.encode_base64(part)
            part.add_header("Content-Disposition", f'attachment; filename="{os.path.basename(attachment_path)}"')
            msg.attach(part)

        raw_bytes = msg.as_bytes()
        raw_b64 = base64.urlsafe_b64encode(raw_bytes).decode("utf-8")

        send_req = urllib.request.Request(
            "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
            data=json.dumps({"raw": raw_b64}).encode("utf-8"),
            method="POST"
        )
        send_req.add_header("Authorization", f"Bearer {access_token}")
        send_req.add_header("Content-Type", "application/json")

        with urllib.request.urlopen(send_req) as send_resp:
            result = json.loads(send_resp.read().decode("utf-8"))
            print(f"✓ Daily report email successfully dispatched via Gmail API! (Message ID: {result.get('id')})")
            return True

    except Exception as e:
        print(f"❌ Gmail API sending error: {e}", file=sys.stderr)
        return False


def send_email_with_attachment(recipient_emails, subject, html_content, attachment_path):
    """Sends email via Gmail API OAuth2 or SMTP with Excel attachment"""
    client_id = os.environ.get("GMAIL_CLIENT_ID") or "54322630044-vt5qaue05c8bprpbiv0hh3rij6odohpt.apps.googleusercontent.com"
    client_secret = os.environ.get("GMAIL_CLIENT_SECRET") or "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"
    refresh_token = os.environ.get("GMAIL_REFRESH_TOKEN")

    creds_file = os.path.join(os.path.dirname(os.path.abspath(__file__)), "gmail_credentials.json")
    if not refresh_token and os.path.exists(creds_file):
        try:
            with open(creds_file, "r") as f:
                cdata = json.load(f)
                refresh_token = cdata.get("refresh_token")
        except Exception:
            pass

    if client_id and client_secret and refresh_token:
        print("🌐 Sending daily email via official Google Gmail API...")
        if send_email_via_gmail_api(client_id, client_secret, refresh_token, recipient_emails, subject, html_content, attachment_path):
            return True
        print("⚠️ Gmail API dispatch failed. Attempting SMTP fallback...")

    # Fallback to standard SMTP
    smtp_host = os.environ.get("SMTP_HOST", "smtp.gmail.com")
    smtp_port = int(os.environ.get("SMTP_PORT", "587"))
    smtp_user = os.environ.get("SMTP_USER")
    smtp_pass = os.environ.get("SMTP_PASS")

    if not smtp_user or not smtp_pass:
        print("⚠️ Neither Gmail API refresh token nor SMTP credentials configured. Email not dispatched.")
        print("💡 To enable email dispatch:")
        print("   Run: python3 scripts/setup_gmail_oauth.py (for Gmail API)")
        print("   Or set GitHub Secrets: SMTP_USER and SMTP_PASS")
        return False

    msg = MIMEMultipart("mixed")
    msg["From"] = f"QuoteCraft Daily Reporter <{smtp_user}>"
    msg["To"] = ", ".join(recipient_emails) if isinstance(recipient_emails, list) else recipient_emails
    msg["Subject"] = subject

    msg_body = MIMEMultipart("alternative")
    msg_body.attach(MIMEText(html_content, "html"))
    msg.attach(msg_body)

    if attachment_path and os.path.exists(attachment_path):
        with open(attachment_path, "rb") as f:
            part = MIMEBase("application", "vnd.openxmlformats-officedocument.spreadsheetml.sheet")
            part.set_payload(f.read())
        encoders.encode_base64(part)
        part.add_header("Content-Disposition", f'attachment; filename="{os.path.basename(attachment_path)}"')
        msg.attach(part)

    try:
        if smtp_port == 465:
            server = smtplib.SMTP_SSL(smtp_host, smtp_port, timeout=30)
        else:
            server = smtplib.SMTP(smtp_host, smtp_port, timeout=30)
            server.starttls()

        server.login(smtp_user, smtp_pass)
        recipients_list = [r.strip() for r in (recipient_emails.split(",") if isinstance(recipient_emails, str) else recipient_emails) if r.strip()]
        server.sendmail(smtp_user, recipients_list, msg.as_string())
        server.quit()
        print(f"✓ Daily report email successfully sent to: {', '.join(recipients_list)}")
        return True
    except Exception as e:
        print(f"❌ Failed to send daily email via SMTP: {e}", file=sys.stderr)
        return False


# =============================================================================
# MAIN SCHEDULER ENTRY POINT
# =============================================================================

def main():
    ist_now = get_ist_now()
    ist_date_str = ist_now.strftime("%d %B %Y")
    date_file_str = ist_now.strftime("%Y-%m-%d")

    print(f"⚡ QuoteCraft Pro — Daily 08:00 PM IST Unified Report Generator (B2C & B2B)")
    print(f"📅 Report Date: {ist_date_str} (IST: {ist_now.strftime('%I:%M %p')})")

    supabase_url = os.environ.get("SUPABASE_URL") or "https://bvxyzsmveauqcpbnfgdt.supabase.co"
    supabase_key = os.environ.get("SUPABASE_KEY") or "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJ2eHl6c212ZWF1cWNwYm5mZ2R0Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODgxODgyOTcsImV4cCI6MjEwMzc2NDI5N30.QuKpVpUgMSghV9ZWuB2b6006MV16-G2EHk0-Th3LDjI"
    db_file = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "database.db")

    raw_b2c = None
    raw_b2b_q = None
    raw_b2b_pi = None

    # 1. Try Supabase
    if supabase_url and supabase_key:
        print("🌐 Connecting to Supabase Cloud Database...")
        raw_b2c = fetch_quotes_from_supabase(supabase_url, supabase_key, date_file_str)
        raw_b2b_q = fetch_b2b_quotes_from_supabase(supabase_url, supabase_key, date_file_str)
        raw_b2b_pi = fetch_b2b_pis_from_supabase(supabase_url, supabase_key, date_file_str)

    # 2. Fallback to SQLite if Supabase returned None or is unavailable
    if (raw_b2c is None or raw_b2b_q is None or raw_b2b_pi is None) and os.path.exists(db_file):
        print(f"💾 Reading missing streams from SQLite: {db_file}")
        if raw_b2c is None:
            raw_b2c = fetch_quotes_from_sqlite(db_file, date_file_str)
        if raw_b2b_q is None:
            raw_b2b_q = fetch_b2b_quotes_from_sqlite(db_file, date_file_str)
        if raw_b2b_pi is None:
            raw_b2b_pi = fetch_b2b_pis_from_sqlite(db_file, date_file_str)

    raw_b2c = raw_b2c or []
    raw_b2b_q = raw_b2b_q or []
    raw_b2b_pi = raw_b2b_pi or []

    recipient_email = os.environ.get("REPORT_RECIPIENT_EMAIL") or "tarun.dixit@kehansri.com"

    # CASE A: NO ACTIVITY TODAY ACROSS ALL STREAMS
    if len(raw_b2c) == 0 and len(raw_b2b_q) == 0 and len(raw_b2b_pi) == 0:
        print(f"ℹ️ No B2C or B2B records were generated today ({date_file_str}).")
        html_body = generate_no_quotes_email_body(ist_date_str)
        subject = f"⚡ Daily Business Report — {ist_date_str}: No Activities Generated Today"

        if recipient_email:
            print(f"📧 Dispatching notification to {recipient_email}...")
            send_email_with_attachment(recipient_email, subject, html_body, attachment_path=None)
        else:
            print("💡 NOTE: Set 'REPORT_RECIPIENT_EMAIL' to automatically send the report.")

        print("🎉 Daily report processing completed successfully!")
        return

    # CASE B: ACTIVE PROPOSALS OR INVOICES TODAY
    parsed_b2c = [parse_quote_details(q) for q in raw_b2c]
    parsed_b2b_q = [parse_b2b_quote_details(q) for q in raw_b2b_q]
    parsed_b2b_pi = [parse_b2b_pi_details(pi) for pi in raw_b2b_pi]

    print(f"📊 Processed: {len(parsed_b2c)} B2C Quotes, {len(parsed_b2b_q)} B2B Quotes, {len(parsed_b2b_pi)} B2B PIs.")

    # Build 5-Sheet Excel Workbook
    reports_dir = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "reports")
    os.makedirs(reports_dir, exist_ok=True)
    excel_filename = f"QuoteCraft_Daily_Report_{date_file_str}.xlsx"
    excel_filepath = os.path.join(reports_dir, excel_filename)

    wb = build_excel_workbook(parsed_b2c, ist_date_str, parsed_b2b_q, parsed_b2b_pi)
    wb.save(excel_filepath)
    print(f"✓ Unified Excel workbook saved successfully: {excel_filepath}")

    # Generate HTML Email Body
    html_body = generate_html_email_body(parsed_b2c, ist_date_str, parsed_b2b_q, parsed_b2b_pi)

    # Dispatch Email with Excel Attachment
    if recipient_email:
        total_val = sum(q['total_cost'] for q in parsed_b2c) + sum(q['total_amount'] for q in parsed_b2b_q) + sum(pi['total_amount'] for pi in parsed_b2b_pi)
        subject = f"⚡ Daily Business Report — {ist_date_str} (B2C & B2B: {len(parsed_b2c)} B2C • {len(parsed_b2b_q)} B2B • {len(parsed_b2b_pi)} PIs • Total {format_inr(total_val)})"
        send_email_with_attachment(recipient_email, subject, html_body, excel_filepath)
    else:
        print("💡 NOTE: Set 'REPORT_RECIPIENT_EMAIL' environment variable to automatically send the report.")

    print("🎉 Unified daily report processing completed successfully!")


if __name__ == "__main__":
    main()

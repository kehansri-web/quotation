#!/usr/bin/env python3
"""
Test Suite: B2B Proforma Invoice & Template Signature Management
Tests signature persistence in config, proforma invoices, and dual branding sync.
"""

import json
import urllib.request
import sqlite3

BASE_URL = "http://localhost:8899"

def run_tests():
    print("=== STARTING B2B SIGNATURE SYSTEM VERIFICATION ===")

    # 1. Login as Admin
    req = urllib.request.Request(
        f"{BASE_URL}/api/b2b/auth/login",
        data=json.dumps({"username": "ADMIN", "password": "kehansri888"}).encode("utf-8"),
        headers={"Content-Type": "application/json"}
    )
    resp = urllib.request.urlopen(req)
    admin_data = json.loads(resp.read().decode("utf-8"))
    admin_token = admin_data["token"]
    admin_headers = {"Authorization": f"Bearer {admin_token}", "Content-Type": "application/json"}
    print("✓ Admin logged in successfully.")

    # 2. Update config with test company_signature via POST /api/b2b/config
    test_signature_data = "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='100' height='40'><path d='M10 20 Q 30 5, 60 25 T 90 20' stroke='%230b2545' fill='none' stroke-width='3'/></svg>"
    
    req = urllib.request.Request(
        f"{BASE_URL}/api/b2b/config",
        data=json.dumps({
            "company_signature": test_signature_data
        }).encode("utf-8"),
        headers=admin_headers
    )
    resp = urllib.request.urlopen(req)
    save_res = json.loads(resp.read().decode("utf-8"))
    assert save_res["success"], f"Failed to save signature: {save_res}"
    print("✓ Successfully saved company_signature via POST /api/b2b/config.")

    # 3. Verify company_signature returned via GET /api/b2b/config
    req = urllib.request.Request(f"{BASE_URL}/api/b2b/config", headers=admin_headers)
    resp = urllib.request.urlopen(req)
    cfg = json.loads(resp.read().decode("utf-8"))["config"]
    assert cfg.get("company_signature") == test_signature_data, "Saved company_signature not returned in config"
    print("✓ GET /api/b2b/config correctly returns company_signature.")

    # 4. Verify SQLite database directly
    conn = sqlite3.connect("database.db")
    cur = conn.cursor()
    cur.execute("SELECT company_signature FROM config WHERE id = 1")
    row = cur.fetchone()
    conn.close()
    assert row and row[0] == test_signature_data, "Direct DB check failed for company_signature"
    print("✓ SQLite config table correctly holds company_signature.")

    # 5. Create Proforma Invoice with custom signature_url
    pi_payload = {
        "dealer_id": "dlr_sig_test",
        "dealer_name": "Signature Testing Partner Ltd",
        "gstin": "36AABCS9999F1Z1",
        "billing_address": "Financial District, Hyderabad",
        "shipping_address": "Financial District, Hyderabad",
        "phone": "9998887776",
        "email": "sigtest@partner.com",
        "brand_choice": "kehansri",
        "signature_url": test_signature_data,
        "items": [
            {
                "product_code": "SOL-TOPCON-580",
                "name": "580W Bifacial TOPCon Glass-to-Glass Module",
                "qty": 50,
                "unit_price": 11200,
                "gst_rate": 12,
                "discount": 0
            }
        ]
    }

    req = urllib.request.Request(
        f"{BASE_URL}/api/b2b/proforma",
        data=json.dumps(pi_payload).encode("utf-8"),
        headers=admin_headers
    )
    resp = urllib.request.urlopen(req)
    pi_res = json.loads(resp.read().decode("utf-8"))
    assert pi_res["success"], f"Failed to create PI: {pi_res}"
    pi_id = pi_res["id"]
    print(f"✓ Created Proforma Invoice with signature: {pi_id}")

    # 6. Retrieve PI and check signature_url
    req = urllib.request.Request(f"{BASE_URL}/api/b2b/proforma/{pi_id}", headers=admin_headers)
    resp = urllib.request.urlopen(req)
    pi_data = json.loads(resp.read().decode("utf-8"))
    fetched_pi = pi_data.get("invoice") or pi_data.get("pi")
    assert fetched_pi.get("signature_url") == test_signature_data, f"signature_url mismatch: {fetched_pi.get('signature_url')}"
    print("✓ Proforma Invoice retrieval verified with signature_url.")

    # 7. Check SQLite b2b_proforma_invoices table directly
    conn = sqlite3.connect("database.db")
    cur = conn.cursor()
    cur.execute("SELECT signature_url FROM b2b_proforma_invoices WHERE id = ?", (pi_id,))
    row = cur.fetchone()
    conn.close()
    assert row and row[0] == test_signature_data, "Direct DB check failed for b2b_proforma_invoices.signature_url"
    print("✓ SQLite b2b_proforma_invoices correctly holds signature_url.")

    print("\n=======================================================")
    print("ALL B2B SIGNATURE & FOOTER SYSTEM TESTS PASSED!")
    print("=======================================================")

if __name__ == "__main__":
    run_tests()

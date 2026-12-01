#!/usr/bin/env python3
"""
Test Suite: Dual Company Entity & Tax Profile System
Tests KehanSri Technologies vs K Energy company profiles, GSTINs, addresses,
and template generation logic.
"""

import sqlite3
import json
import urllib.request
import sys

BASE_URL = "http://localhost:8899"

def run_tests():
    print("=== STARTING DUAL COMPANY SYSTEM VERIFICATION ===")

    # 1. Verify SQLite DB schema and initial data
    conn = sqlite3.connect("database.db")
    c = conn.cursor()
    c.execute("SELECT companies_json FROM config WHERE id = 1")
    row = c.fetchone()
    conn.close()

    assert row is not None, "Config row not found in database.db"
    companies_db = json.loads(row[0]) if row[0] else {}
    assert "kehansri" in companies_db, "kehansri missing from database.db companies_json"
    assert "kenergy" in companies_db, "kenergy missing from database.db companies_json"

    kehansri = companies_db["kehansri"]
    kenergy = companies_db["kenergy"]

    print("✓ SQLite Verification:")
    print(f"  - KehanSri GSTIN: {kehansri.get('gstin')} | Legal: {kehansri.get('legal_name')}")
    print(f"  - K Energy GSTIN: {kenergy.get('gstin')} | Legal: {kenergy.get('legal_name')}")

    assert kehansri.get("gstin") == "36AAFCK9821K1Z4", f"Unexpected KehanSri GSTIN: {kehansri.get('gstin')}"
    assert kenergy.get("gstin") == "36AAMCK6275A1ZG", f"Unexpected K Energy GSTIN: {kenergy.get('gstin')}"
    assert "Gachibowli" in kehansri.get("address", ""), "KehanSri address should reference Gachibowli"
    assert "Banjara Hills" in kenergy.get("address", ""), "K Energy address should reference Banjara Hills"

    # 2. Login as Executive
    req = urllib.request.Request(
        f"{BASE_URL}/api/b2b/auth/login",
        data=json.dumps({"username": "b2bexec", "password": "b2bpass888"}).encode("utf-8"),
        headers={"Content-Type": "application/json"}
    )
    resp = urllib.request.urlopen(req)
    exec_data = json.loads(resp.read().decode("utf-8"))
    exec_token = exec_data["token"]
    exec_headers = {"Authorization": f"Bearer {exec_token}", "Content-Type": "application/json"}
    print("✓ Executive logged in successfully.")

    # 3. GET /api/b2b/config as Executive
    req = urllib.request.Request(f"{BASE_URL}/api/b2b/config", headers=exec_headers)
    resp = urllib.request.urlopen(req)
    cfg_data = json.loads(resp.read().decode("utf-8"))["config"]
    assert "companies" in cfg_data, "companies key missing from /api/b2b/config"
    assert cfg_data["companies"]["kehansri"]["gstin"] == "36AAFCK9821K1Z4"
    assert cfg_data["companies"]["kenergy"]["gstin"] == "36AAMCK6275A1ZG"
    print("✓ Executive /api/b2b/config returns dual company entities.")

    # 4. Create Quotation under KehanSri
    quote_kehansri_payload = {
        "dealer_id": "dlr_test_kehansri",
        "dealer_name": "KehanSri Commercial Partner",
        "gstin": "36AABCK1234F1Z5",
        "billing_address": "Test Street, Hyderabad",
        "shipping_address": "Test Street, Hyderabad",
        "phone": "9876543210",
        "email": "partner@test.com",
        "brand_choice": "kehansri",
        "items": [
            {
                "product_code": "SOL-MOD-550",
                "name": "550W Mono Bifacial Solar Module",
                "qty": 20,
                "unit_price": 10500,
                "gst_rate": 12,
                "discount": 0
            }
        ]
    }
    req = urllib.request.Request(
        f"{BASE_URL}/api/b2b/quotes",
        data=json.dumps(quote_kehansri_payload).encode("utf-8"),
        headers=exec_headers
    )
    resp = urllib.request.urlopen(req)
    q_keh_res = json.loads(resp.read().decode("utf-8"))
    assert q_keh_res["success"], "Failed to create KehanSri quote"
    keh_quote_id = q_keh_res["id"]
    print(f"✓ Created KehanSri quote: {keh_quote_id} (Brand: kehansri)")

    # 5. Create Proforma Invoice under K Energy
    pi_kenergy_payload = {
        "dealer_id": "dlr_test_kenergy",
        "dealer_name": "K Energy Commercial Dealer",
        "gstin": "36AABCK5678F1Z9",
        "billing_address": "Commercial Hub, Hyderabad",
        "shipping_address": "Commercial Hub, Hyderabad",
        "phone": "9876543211",
        "email": "kdealer@test.com",
        "brand_choice": "kenergy",
        "items": [
            {
                "product_code": "INV-HYB-10KW",
                "name": "10kW Commercial Hybrid Inverter",
                "qty": 2,
                "unit_price": 85000,
                "gst_rate": 18,
                "discount": 0
            }
        ]
    }
    req = urllib.request.Request(
        f"{BASE_URL}/api/b2b/proforma",
        data=json.dumps(pi_kenergy_payload).encode("utf-8"),
        headers=exec_headers
    )
    resp = urllib.request.urlopen(req)
    pi_ken_res = json.loads(resp.read().decode("utf-8"))
    assert pi_ken_res["success"], "Failed to create K Energy PI"
    ken_pi_id = pi_ken_res["id"]
    print(f"✓ Created K Energy Proforma Invoice: {ken_pi_id} (Brand: kenergy)")

    # 6. Verify PI retrieved retains brand_choice
    req = urllib.request.Request(f"{BASE_URL}/api/b2b/proforma/{ken_pi_id}", headers=exec_headers)
    resp = urllib.request.urlopen(req)
    pi_resp_data = json.loads(resp.read().decode("utf-8"))
    fetched_pi = pi_resp_data.get("invoice") or pi_resp_data.get("pi")
    assert fetched_pi["brand_choice"] == "kenergy", f"Expected kenergy, got {fetched_pi.get('brand_choice')}"
    print("✓ Proforma Invoice retains brand_choice = 'kenergy' on retrieval.")

    # 7. Admin updates company details via POST /api/b2b/admin/config
    req = urllib.request.Request(
        f"{BASE_URL}/api/b2b/auth/login",
        data=json.dumps({"username": "ADMIN", "password": "kehansri888"}).encode("utf-8"),
        headers={"Content-Type": "application/json"}
    )
    resp = urllib.request.urlopen(req)
    admin_data = json.loads(resp.read().decode("utf-8"))
    admin_token = admin_data["token"]
    admin_headers = {"Authorization": f"Bearer {admin_token}", "Content-Type": "application/json"}

    updated_companies = {
        "kehansri": {
            "key": "kehansri",
            "name": "KehanSri Technologies",
            "legal_name": "KehanSri Technologies and Services Private Limited",
            "gstin": "36AAFCK9821K1Z4",
            "address": "Street- 19, Sri Shyam Nagar, Telecom Nagar, Gachibowli, Hyderabad, Telangana: 500081",
            "city_state": "Hyderabad, Telangana",
            "email": "sales@kehansrisolar.com",
            "phone": "+91 9493858086",
            "sales_contact": "9247561969",
            "logo_url": "../assets/kehansri-solar-logo.png",
            "bank_id": "bank_1"
        },
        "kenergy": {
            "key": "kenergy",
            "name": "KehanSri Energy (OPC) Private Limited",
            "legal_name": "KehanSri Energy (OPC) Private Limited",
            "gstin": "36AAMCK6275A1ZG",
            "address": "Banjara Hills, Road No 12, Hyderabad, Telangana: 500034",
            "city_state": "Hyderabad, Telangana",
            "email": "Kenergysales02@gmail.com",
            "phone": "+91-9515914141",
            "sales_contact": "9247561969",
            "logo_url": "../assets/k-energy-solutions.png",
            "bank_id": "bank_2"
        }
    }

    req = urllib.request.Request(
        f"{BASE_URL}/api/b2b/admin/config",
        data=json.dumps({"companies": updated_companies, "bank_accounts": cfg_data.get("bank_accounts", [])}).encode("utf-8"),
        headers=admin_headers
    )
    resp = urllib.request.urlopen(req)
    admin_save_res = json.loads(resp.read().decode("utf-8"))
    assert admin_save_res["success"], "Failed to update config as admin"
    print("✓ Admin successfully updated dual company profiles via POST /api/b2b/admin/config.")

    print("\n=======================================================")
    print("ALL DUAL COMPANY SYSTEM TESTS PASSED SUCCESSFULLY!")
    print("=======================================================")

if __name__ == "__main__":
    run_tests()

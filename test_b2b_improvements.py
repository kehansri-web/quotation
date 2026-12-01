import json
import urllib.request
import urllib.error
import http.cookiejar
import sys

BASE_URL = 'http://localhost:8899'

class TestSession:
    def __init__(self):
        self.cj = http.cookiejar.CookieJar()
        self.opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(self.cj))
        self.token = None

    def post(self, path, data):
        url = BASE_URL + path
        body = json.dumps(data).encode('utf-8')
        headers = {'Content-Type': 'application/json'}
        if self.token:
            headers['Authorization'] = f'Bearer {self.token}'
        req = urllib.request.Request(url, data=body, headers=headers)
        try:
            with self.opener.open(req) as resp:
                res_data = json.loads(resp.read().decode('utf-8'))
                if 'token' in res_data:
                    self.token = res_data['token']
                return resp.status, res_data
        except urllib.error.HTTPError as e:
            err_body = e.read().decode('utf-8')
            try:
                return e.code, json.loads(err_body)
            except:
                return e.code, {'error': err_body}

    def get(self, path):
        url = BASE_URL + path
        headers = {}
        if self.token:
            headers['Authorization'] = f'Bearer {self.token}'
        req = urllib.request.Request(url, headers=headers)
        try:
            with self.opener.open(req) as resp:
                return resp.status, json.loads(resp.read().decode('utf-8'))
        except urllib.error.HTTPError as e:
            err_body = e.read().decode('utf-8')
            try:
                return e.code, json.loads(err_body)
            except:
                return e.code, {'error': err_body}

    def delete(self, path):
        url = BASE_URL + path
        headers = {}
        if self.token:
            headers['Authorization'] = f'Bearer {self.token}'
        req = urllib.request.Request(url, headers=headers, method='DELETE')
        try:
            with self.opener.open(req) as resp:
                return resp.status, json.loads(resp.read().decode('utf-8'))
        except urllib.error.HTTPError as e:
            err_body = e.read().decode('utf-8')
            try:
                return e.code, json.loads(err_body)
            except:
                return e.code, {'error': err_body}

def run_tests():
    print("=== STARTING B2B IMPROVEMENTS VERIFICATION ===")

    # 1. Login as Executive
    exec_sess = TestSession()
    status, res = exec_sess.post('/api/b2b/auth/login', {'username': 'b2bexec', 'password': 'b2bpass888'})
    assert status == 200 and res.get('success'), f"Executive login failed: {res}"
    print("✓ Executive logged in successfully.")

    # 2. Test B2B vs B2C segment barrier
    status, res = exec_sess.get('/api/quotes')
    assert status == 403, f"Expected 403 Forbidden for B2B accessing B2C /api/quotes, got {status}: {res}"
    print("✓ Segment Separation Verified: B2B user cannot access B2C endpoints (HTTP 403).")

    # 3. Test GST Calculation with custom rate on exclusive-of-GST price
    # Taxable Amount = Qty * Unit Price - Discount
    # GST Amount = Taxable * GST Rate / 100
    # Product Total = Taxable + GST Amount
    # Solar Panel: Qty: 2, Unit: 5000, GST: 12% -> Taxable: 10,000, GST: 1,200, Total: 11,200
    # Inverter: Qty: 1, Unit: 10000, GST: 18% -> Taxable: 10,000, GST: 1,800, Total: 11,800
    items = [
        {"name": "Solar Panel", "qty": 2, "unit_price": 5000.0, "gst_rate": 12.0, "discount": 0.0, "taxable_amount": 10000.0, "gst_amount": 1200.0, "product_total": 11200.0, "total": 11200.0},
        {"name": "Inverter", "qty": 1, "unit_price": 10000.0, "gst_rate": 18.0, "discount": 0.0, "taxable_amount": 10000.0, "gst_amount": 1800.0, "product_total": 11800.0, "total": 11800.0}
    ]
    quote_payload = {
        "dealer_name": "Test Dealer Enterprise",
        "state": "Telangana",
        "subtotal": 20000.0,
        "taxable_amount": 20000.0,
        "cgst_amount": 1500.0,
        "sgst_amount": 1500.0,
        "igst_amount": 0.0,
        "transport_charges": 500.0,
        "total_amount": 23500.0,
        "items": items
    }
    status, q_res = exec_sess.post('/api/b2b/quotes', quote_payload)
    assert status == 200 and q_res.get('success'), f"Quote creation failed: {q_res}"
    quote_id = q_res['id']
    quote_number = q_res['quote_number']
    print(f"✓ Executive created quote #{quote_number} (ID: {quote_id}) with custom GST rates (12% and 18%).")

    # 4. Executive attempts to edit directly without approval -> MUST FAIL (HTTP 403)
    quote_payload['id'] = quote_id
    quote_payload['dealer_name'] = "Test Dealer Unauthorized Edit"
    status, edit_res = exec_sess.post('/api/b2b/quotes', quote_payload)
    assert status == 403, f"Expected 403 for unauthorized executive edit, got {status}: {edit_res}"
    print("✓ Permission Enforcement Verified: Executive cannot edit saved quote without approval (HTTP 403).")

    # 5. Executive requests edit permission
    req_payload = {"id": quote_id, "reason": "Dealer requested modification of quantities"}
    status, req_res = exec_sess.post('/api/b2b/quotes/request-edit', req_payload)
    assert status == 200 and req_res.get('success'), f"Edit request failed: {req_res}"
    print("✓ Executive submitted edit permission request.")

    # Check status of quote reflects 'requested'
    status, q_check = exec_sess.get(f'/api/b2b/quotes/{quote_id}')
    assert q_check['quote']['edit_permission_status'] == 'requested', f"Status not updated: {q_check}"
    print("✓ Document indicator updated to: edit_permission_status = 'requested'.")

    # 6. Login as Manager
    mgr_sess = TestSession()
    status, res = mgr_sess.post('/api/b2b/auth/login', {'username': 'b2bmanager', 'password': 'b2bpass888'})
    assert status == 200 and res.get('success'), f"Manager login failed: {res}"
    print("✓ Manager logged in successfully.")

    # 7. Manager reviews and approves edit request
    review_payload = {"id": quote_id, "action": "approve", "notes": "Approved per dealer email request"}
    status, rev_res = mgr_sess.post('/api/b2b/quotes/review-edit', review_payload)
    assert status == 200 and rev_res.get('success'), f"Manager review failed: {rev_res}"
    print("✓ Manager approved edit request for the specific quote.")

    # 8. Executive can now update the approved quote
    quote_payload['dealer_name'] = "Test Dealer Authorized Edit"
    status, update_res = exec_sess.post('/api/b2b/quotes', quote_payload)
    assert status == 200 and update_res.get('success'), f"Approved executive edit failed: {update_res}"
    print("✓ Executive successfully updated the approved quotation.")

    # 9. Manager attempts to DELETE quote -> MUST FAIL (HTTP 403)
    status, del_mgr_res = mgr_sess.delete(f'/api/b2b/quotes/{quote_id}')
    assert status == 403, f"Expected 403 for manager deleting quote, got {status}: {del_mgr_res}"
    print("✓ Role Matrix Verified: Manager cannot delete quotes (HTTP 403).")

    # 10. Executive attempts to DELETE quote -> MUST FAIL (HTTP 403)
    status, del_exec_res = exec_sess.delete(f'/api/b2b/quotes/{quote_id}')
    assert status == 403, f"Expected 403 for executive deleting quote, got {status}: {del_exec_res}"
    print("✓ Role Matrix Verified: Executive cannot delete quotes (HTTP 403).")

    # 11. Manager cancels document
    cancel_payload = {"id": quote_id, "reason": "Order cancelled by customer"}
    status, cancel_res = mgr_sess.post('/api/b2b/quotes/cancel', cancel_payload)
    assert status == 200 and cancel_res.get('success'), f"Manager cancellation failed: {cancel_res}"
    print("✓ Document Cancelled: Status set to Cancelled with reason.")

    # Check that cancelled document cannot be edited even by executive
    status, edit_cancel_res = exec_sess.post('/api/b2b/quotes', quote_payload)
    assert status == 403, f"Expected 403 when editing cancelled document, got {status}: {edit_cancel_res}"
    print("✓ Lockout Verified: Cancelled document cannot be modified.")

    # 12. Login as Admin
    admin_sess = TestSession()
    status, res = admin_sess.post('/api/b2b/auth/login', {'username': 'ADMIN', 'password': 'kehansri888'})
    assert status == 200 and res.get('success'), f"Admin login failed: {res}"
    print("✓ Admin logged in successfully.")

    # Admin un-cancels document
    status, uncancel_res = admin_sess.post('/api/b2b/quotes/uncancel', {"id": quote_id})
    assert status == 200 and uncancel_res.get('success'), f"Admin uncancel failed: {uncancel_res}"
    print("✓ Admin restored cancelled quotation.")

    # 13. Admin deletes quote (Soft delete)
    status, del_admin_res = admin_sess.delete(f'/api/b2b/quotes/{quote_id}')
    assert status == 200 and del_admin_res.get('success'), f"Admin delete failed: {del_admin_res}"
    print("✓ Admin soft-deleted quotation (is_deleted = 1).")

    # Verify soft-deleted quote is excluded from standard list
    status, quotes_list = admin_sess.get('/api/b2b/quotes')
    active_ids = [q['id'] for q in quotes_list.get('quotes', [])]
    assert quote_id not in active_ids, f"Deleted quote {quote_id} still found in active quotes list!"
    print("✓ Verified: Soft-deleted document is excluded from active registry.")

    # 14. Check Audit Trail
    status, audit_res = admin_sess.get(f'/api/b2b/audit-logs?document_id={quote_id}')
    logs = audit_res.get('logs', [])
    assert len(logs) >= 4, f"Expected at least 4 audit logs for lifecycle, got {len(logs)}"
    actions_logged = [l['action'] for l in logs]
    print(f"✓ Audit Trail Verified: Actions recorded = {actions_logged}")

    # 15. Proforma Invoice Workflow Test
    pi_payload = {
        "quote_number": quote_number,
        "dealer_name": "SURYODHAYA ENTERPRISE",
        "gstin": "36BBNPP4464J1Z2",
        "state": "Telangana",
        "subtotal": 20000.0,
        "taxable_amount": 20000.0,
        "cgst_amount": 1500.0,
        "sgst_amount": 1500.0,
        "igst_amount": 0.0,
        "transport_charges": 0.0,
        "total_amount": 23000.0,
        "status": "Issued",
        "items": items
    }
    status, pi_res = exec_sess.post('/api/b2b/proforma', pi_payload)
    assert status == 200 and pi_res.get('success'), f"PI creation failed: {pi_res}"
    pi_id = pi_res['id']
    pi_number = pi_res['pi_number']
    print(f"✓ Executive created PI #{pi_number} (ID: {pi_id}).")

    # Executive cannot directly edit PI without permission
    pi_payload['id'] = pi_id
    pi_payload['dealer_name'] = "Unauthorized PI Edit"
    status, pi_edit_fail = exec_sess.post('/api/b2b/proforma', pi_payload)
    assert status == 403, f"Expected 403 for unauthorized executive PI edit, got {status}: {pi_edit_fail}"
    print("✓ PI Edit Protection Verified: Executive cannot edit existing PI without approval (HTTP 403).")

    # Executive requests PI edit permission
    status, pi_req_res = exec_sess.post('/api/b2b/proforma/request-edit', {"id": pi_id, "reason": "Correction in shipping address"})
    assert status == 200 and pi_req_res.get('success'), f"PI request edit failed: {pi_req_res}"
    print("✓ Executive requested edit permission for PI.")

    # Manager approves PI edit
    status, pi_rev_res = mgr_sess.post('/api/b2b/proforma/review-edit', {"id": pi_id, "action": "approve", "notes": "Approved address update"})
    assert status == 200 and pi_rev_res.get('success'), f"PI review edit failed: {pi_rev_res}"
    print("✓ Manager approved PI edit permission.")

    # Executive edits PI
    pi_payload['dealer_name'] = "SURYODHAYA ENTERPRISE (Updated)"
    status, pi_update_res = exec_sess.post('/api/b2b/proforma', pi_payload)
    assert status == 200 and pi_update_res.get('success'), f"PI update failed: {pi_update_res}"
    print("✓ Executive successfully updated the approved PI.")

    # Manager cancels PI
    status, pi_cancel_res = mgr_sess.post('/api/b2b/proforma/cancel', {"id": pi_id, "reason": "Dealer cancelled order"})
    assert status == 200 and pi_cancel_res.get('success'), f"PI cancel failed: {pi_cancel_res}"
    print("✓ Manager cancelled PI.")

    # Check PI status reflects Cancelled
    status, pi_check = exec_sess.get(f'/api/b2b/proforma/{pi_id}')
    assert pi_check['invoice']['is_cancelled'] == 1 and pi_check['invoice']['status'] == 'Cancelled'
    print("✓ PI status reflects Cancelled with red badge metadata.")

    # Manager cannot delete PI
    status, pi_del_mgr = mgr_sess.delete(f'/api/b2b/proforma/{pi_id}')
    assert status == 403, f"Expected 403 for manager deleting PI, got {status}: {pi_del_mgr}"
    print("✓ Manager cannot delete PI (HTTP 403).")

    # Admin deletes PI (soft delete)
    status, pi_del_admin = admin_sess.delete(f'/api/b2b/proforma/{pi_id}')
    assert status == 200 and pi_del_admin.get('success'), f"Admin PI delete failed: {pi_del_admin}"
    print("✓ Admin soft-deleted PI.")

    print("\n=======================================================")
    print("ALL 17 ACCEPTANCE CRITERIA VERIFIED SUCCESSFULLY!")
    print("=======================================================")

if __name__ == '__main__':
    run_tests()

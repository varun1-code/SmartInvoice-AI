
from app.database import SessionLocal
from app.models import Invoice, Vendor

from app.services.verification_service import (
    verify_vendor_gstin,
    verify_invoice_number,
    verify_line_item_calculations,
    verify_subtotal,
    verify_tax_amount,
    verify_grand_total,
)

db = SessionLocal()

try:
    invoice = db.query(Invoice).filter(
        Invoice.id == 2
    ).first()

    if not invoice:
        print("Invoice not found")
        raise SystemExit

    vendor = db.query(Vendor).filter(
        Vendor.id == invoice.vendor_id
    ).first()

    if not vendor:
        print("Vendor not found")
        raise SystemExit

    print("\n========== SMARTINVOICE VERIFICATION ==========")

    results = []

    # 1. Vendor GSTIN
    print("\n1. VENDOR GSTIN")
    results.append(verify_vendor_gstin(invoice, vendor))

    # 2. Invoice number
    print("\n2. INVOICE NUMBER")
    results.append(
        verify_invoice_number(
            invoice,
            "BPT-2026-1042"
        )
    )

    # 3. Line item calculations
    print("\n3. LINE ITEM CALCULATIONS")

    line_results = verify_line_item_calculations(invoice)

    for result in line_results:
        print(result)

    results.extend(line_results)

    # 4. Subtotal
    print("\n4. SUBTOTAL")
    results.append(verify_subtotal(invoice))

    # 5. Tax amount
    print("\n5. TAX AMOUNT")
    results.append(verify_tax_amount(invoice))

    # 6. Grand total
    print("\n6. GRAND TOTAL")
    results.append(verify_grand_total(invoice))

    # Final summary
    print("\n========== VERIFICATION SUMMARY ==========")

    passed = sum(1 for r in results if r["status"] == "passed")
    failed = sum(1 for r in results if r["status"] == "failed")
    needs_review = sum(
        1 for r in results if r["status"] == "needs_review"
    )

    print("Total checks:", len(results))
    print("Passed:", passed)
    print("Failed:", failed)
    print("Needs review:", needs_review)

    print("\n========== ALL RESULTS ==========")

    for result in results:
        print(
            f'{result["check_name"]}: '
            f'{result["status"].upper()} - '
            f'{result["message"]}'
        )

finally:
    db.close()

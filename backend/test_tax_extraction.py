
from app.database import SessionLocal
from app.models import Invoice
from app.services.gemini_service import extract_invoice_data

db = SessionLocal()

try:
    invoice = db.query(Invoice).filter(
        Invoice.id == 2
    ).first()

    if not invoice:
        print("Invoice not found")
    else:
        result = extract_invoice_data(invoice.extracted_text)

        print("\n--- GEMINI TAX EXTRACTION TEST ---")
        print("Subtotal:", result.subtotal)
        print("CGST:", result.cgst_amount)
        print("SGST:", result.sgst_amount)
        print("IGST:", result.igst_amount)
        print("Total tax:", result.tax_amount)
        print("Grand total:", result.total_amount)

finally:
    db.close()

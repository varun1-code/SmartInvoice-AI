from decimal import Decimal
import re

from app.models import Invoice


TOLERANCE = Decimal("0.01")


def to_decimal(value):
    """Convert values safely into Decimal."""
    if value is None:
        return None
    return Decimal(str(value))


def normalize_identifier(value):
    """Normalize invoice numbers and GSTINs for comparison."""
    if not value:
        return None
    return re.sub(r"[^A-Z0-9]", "", value.strip().upper())


# --------------------------------------------------
# 1. VENDOR GSTIN VERIFICATION
# --------------------------------------------------

def verify_vendor_gstin(invoice, vendor=None):
    extracted_gstin = (
        invoice.extracted_vendor_gstin.strip().upper()
        if invoice.extracted_vendor_gstin
        else None
    )

    registered_gstin = (
        vendor.gstin.strip().upper()
        if vendor and vendor.gstin
        else None
    )

    if not extracted_gstin:
        return {
            "check_name": "vendor_gstin",
            "status": "needs_review",
            "message": "Extracted vendor GSTIN is missing.",
        }

    if vendor is None:
        return {
            "check_name": "vendor_gstin",
            "status": "needs_review",
            "message": (
                f"No registered vendor found for GSTIN: {extracted_gstin}. "
                "Manual vendor verification is required."
            ),
        }

    if not registered_gstin:
        return {
            "check_name": "vendor_gstin",
            "status": "needs_review",
            "message": "Registered vendor GSTIN is missing.",
        }

    if registered_gstin == extracted_gstin:
        return {
            "check_name": "vendor_gstin",
            "status": "passed",
            "message": "Vendor GSTIN matches.",
        }

    return {
        "check_name": "vendor_gstin",
        "status": "failed",
        "message": (
            f"GSTIN mismatch. Registered: {registered_gstin}, "
            f"Invoice: {extracted_gstin}"
        ),
    }


# --------------------------------------------------
# 2. INVOICE NUMBER VERIFICATION
# --------------------------------------------------

def verify_invoice_number(invoice):
    uploaded_number = (
        invoice.invoice_number.strip().upper()
        if invoice.invoice_number
        else None
    )

    extracted_number = (
        invoice.extracted_invoice_number.strip().upper()
        if invoice.extracted_invoice_number
        else None
    )

    if not uploaded_number or not extracted_number:
        return {
            "check_name": "invoice_number",
            "status": "needs_review",
            "message": "Uploaded or extracted invoice number is missing.",
        }

    if uploaded_number == extracted_number:
        return {
            "check_name": "invoice_number",
            "status": "passed",
            "message": f"Invoice number matches: {uploaded_number}",
        }

    return {
        "check_name": "invoice_number",
        "status": "failed",
        "message": (
            f"Invoice number mismatch. "
            f"Uploaded: {uploaded_number}, "
            f"Extracted: {extracted_number}"
        ),
    }


# --------------------------------------------------
# 3. DUPLICATE INVOICE DETECTION
# --------------------------------------------------

def verify_duplicate_invoice(invoice, db):
    """
    Detect an earlier invoice with the same normalized vendor GSTIN
    and extracted invoice number.

    The current invoice is excluded from the search. A match is flagged
    as failed so the invoice cannot be treated as automatically verified.
    """
    current_invoice_number = normalize_identifier(
        invoice.extracted_invoice_number
    )
    current_gstin = normalize_identifier(invoice.extracted_vendor_gstin)

    if not current_invoice_number:
        return {
            "check_name": "duplicate_invoice",
            "status": "needs_review",
            "message": "Cannot check for duplicates because the extracted invoice number is missing.",
        }

    if not current_gstin:
        return {
            "check_name": "duplicate_invoice",
            "status": "needs_review",
            "message": "Cannot reliably check for duplicates because the vendor GSTIN is missing.",
        }

    # Fetch earlier analyzed invoices. The comparison is normalized in
    # Python so differences in spaces, hyphens and letter casing are handled.
    previous_invoices = (
        db.query(Invoice)
        .filter(
            Invoice.id != invoice.id,
            Invoice.extracted_invoice_number.isnot(None),
        )
        .all()
    )

    for previous in previous_invoices:
        previous_invoice_number = normalize_identifier(
            previous.extracted_invoice_number or previous.invoice_number
        )

        previous_gstin_value = previous.extracted_vendor_gstin

        # If the previous invoice has no extracted GSTIN, use the GSTIN
        # of its linked registered vendor when available.
        if not previous_gstin_value and previous.vendor:
            previous_gstin_value = previous.vendor.gstin

        previous_gstin = normalize_identifier(previous_gstin_value)

        if (
            previous_invoice_number == current_invoice_number
            and previous_gstin == current_gstin
        ):
            return {
                "check_name": "duplicate_invoice",
                "status": "failed",
                "message": (
                    "Potential duplicate detected. "
                    f"Matching invoice ID: {previous.id}, "
                    f"invoice number: {previous.extracted_invoice_number}, "
                    f"vendor GSTIN: {previous_gstin_value}."
                ),
            }

    return {
        "check_name": "duplicate_invoice",
        "status": "passed",
        "message": "No matching invoice was found for this vendor GSTIN and invoice number.",
    }


# --------------------------------------------------
# 4. LINE ITEM CALCULATION VERIFICATION
# --------------------------------------------------

def verify_line_item_calculations(invoice):
    results = []

    for item in invoice.line_items:
        if (
            item.quantity is None
            or item.unit_price is None
            or item.line_total is None
        ):
            results.append({
                "check_name": f"line_item_{item.id}",
                "status": "needs_review",
                "message": f"Missing calculation values for: {item.description}",
            })
            continue

        expected_total = (
            to_decimal(item.quantity) * to_decimal(item.unit_price)
        )
        actual_total = to_decimal(item.line_total)
        difference = abs(expected_total - actual_total)

        if difference <= TOLERANCE:
            results.append({
                "check_name": f"line_item_{item.id}",
                "status": "passed",
                "message": (
                    f"Line item calculation is correct: {item.description}"
                ),
            })
        else:
            results.append({
                "check_name": f"line_item_{item.id}",
                "status": "failed",
                "message": (
                    f"Line item calculation mismatch: {item.description}. "
                    f"Expected: {expected_total}, Actual: {actual_total}"
                ),
            })

    return results


# --------------------------------------------------
# 5. SUBTOTAL VERIFICATION
# --------------------------------------------------

def verify_subtotal(invoice):
    if invoice.subtotal is None:
        return {
            "check_name": "subtotal",
            "status": "needs_review",
            "message": "Invoice subtotal is missing.",
        }

    if not invoice.line_items:
        return {
            "check_name": "subtotal",
            "status": "needs_review",
            "message": "No line items available to verify subtotal.",
        }

    if any(item.line_total is None for item in invoice.line_items):
        return {
            "check_name": "subtotal",
            "status": "needs_review",
            "message": "One or more line-item totals are missing.",
        }

    calculated_subtotal = sum(
        (to_decimal(item.line_total) for item in invoice.line_items),
        Decimal("0.00"),
    )
    invoice_subtotal = to_decimal(invoice.subtotal)
    difference = abs(calculated_subtotal - invoice_subtotal)

    if difference <= TOLERANCE:
        return {
            "check_name": "subtotal",
            "status": "passed",
            "message": f"Subtotal matches: {calculated_subtotal}",
        }

    return {
        "check_name": "subtotal",
        "status": "failed",
        "message": (
            f"Subtotal mismatch. Calculated: {calculated_subtotal}, "
            f"Invoice: {invoice_subtotal}"
        ),
    }


# --------------------------------------------------
# 6. TAX AMOUNT VERIFICATION
# --------------------------------------------------

def verify_tax_amount(invoice):
    tax_components = [
        invoice.cgst_amount,
        invoice.sgst_amount,
        invoice.igst_amount,
    ]

    if all(value is None for value in tax_components):
        return {
            "check_name": "tax_amount",
            "status": "needs_review",
            "message": "Individual tax components are missing.",
        }

    if invoice.tax_amount is None:
        return {
            "check_name": "tax_amount",
            "status": "needs_review",
            "message": "Total tax amount is missing.",
        }

    calculated_tax = sum(
        (
            to_decimal(value) if value is not None else Decimal("0.00")
            for value in tax_components
        ),
        Decimal("0.00"),
    )
    invoice_tax = to_decimal(invoice.tax_amount)
    difference = abs(calculated_tax - invoice_tax)

    if difference <= TOLERANCE:
        return {
            "check_name": "tax_amount",
            "status": "passed",
            "message": f"Tax calculation matches: {calculated_tax}",
        }

    return {
        "check_name": "tax_amount",
        "status": "failed",
        "message": (
            f"Tax mismatch. Calculated: {calculated_tax}, "
            f"Invoice: {invoice_tax}"
        ),
    }


# --------------------------------------------------
# 7. GRAND TOTAL VERIFICATION
# --------------------------------------------------

def verify_grand_total(invoice):
    if invoice.subtotal is None or invoice.tax_amount is None:
        return {
            "check_name": "grand_total",
            "status": "needs_review",
            "message": "Subtotal or tax amount is missing.",
        }

    if invoice.total_amount is None:
        return {
            "check_name": "grand_total",
            "status": "needs_review",
            "message": "Invoice grand total is missing.",
        }

    calculated_total = (
        to_decimal(invoice.subtotal) + to_decimal(invoice.tax_amount)
    )
    invoice_total = to_decimal(invoice.total_amount)
    difference = abs(calculated_total - invoice_total)

    if difference <= TOLERANCE:
        return {
            "check_name": "grand_total",
            "status": "passed",
            "message": f"Grand total matches: {calculated_total}",
        }

    return {
        "check_name": "grand_total",
        "status": "failed",
        "message": (
            f"Grand total mismatch. Calculated: {calculated_total}, "
            f"Invoice: {invoice_total}"
        ),
    }

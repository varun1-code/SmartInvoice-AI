"""Invoice upload, extraction, analysis and verification API routes."""
import re
import logging
from datetime import date
from decimal import Decimal
from pathlib import Path
from uuid import uuid4

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session


from app.database import get_db
from app.models import (
    AuditLog,
    Invoice,
    InvoiceLineItem,
    DuplicateReview,
    Vendor,
    VerificationResult,
)
from app.schemas import (
    DuplicateReviewRequest,
    InvoiceApprovalRequest,
    InvoiceRejectionRequest,
    InvoiceNumberCorrectionRequest,
)

from app.services.gemini_service import extract_invoice_data
from app.services.pdf_extractor import extract_text_from_pdf
from app.services.verification_service import (
    verify_duplicate_invoice,
    verify_grand_total,
    verify_invoice_number,
    verify_line_item_calculations,
    verify_subtotal,
    verify_tax_amount,
    verify_vendor_gstin,
)

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/invoices", tags=["Invoices"])

UPLOAD_DIR = Path(__file__).resolve().parents[2] / "storage" / "invoices"
MAX_FILE_SIZE = 10 * 1024 * 1024  # 10 MiB


def to_decimal(value):
    """Convert a value to Decimal without introducing float arithmetic."""
    return Decimal(str(value)) if value is not None else None


@router.post("/upload")
async def upload_invoice(
    vendor_id: int | None = Form(None),
    invoice_number: str = Form(...),
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
):
    """Upload an invoice for either a registered or an unregistered vendor."""
    invoice_number = invoice_number.strip()
    if not invoice_number:
        raise HTTPException(status_code=400, detail="Invoice number is required")

    # A vendor is optional. If an ID is supplied, make sure it exists.
    if vendor_id is not None:
        vendor = db.query(Vendor).filter(Vendor.id == vendor_id).first()
        if vendor is None:
            raise HTTPException(status_code=404, detail="Selected vendor not found")

    # Prevent obvious duplicate uploads. For unregistered vendors, this check
    # is deliberately conservative because there is no reliable vendor ID yet.
    duplicate_query = db.query(Invoice).filter(
        Invoice.invoice_number == invoice_number,
        Invoice.vendor_id == vendor_id,
    )
    if duplicate_query.first() is not None:
        raise HTTPException(
            status_code=409,
            detail="An invoice with this number already exists for this vendor selection",
        )

    if not file.filename or not file.filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Only PDF files are allowed")

    header = await file.read(5)
    await file.seek(0)
    if header != b"%PDF-":
        raise HTTPException(status_code=400, detail="Invalid PDF file")

    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    file_path = UPLOAD_DIR / f"{uuid4().hex}.pdf"
    total_size = 0

    try:
        with file_path.open("wb") as destination:
            while chunk := await file.read(1024 * 1024):
                total_size += len(chunk)
                if total_size > MAX_FILE_SIZE:
                    raise HTTPException(
                        status_code=413,
                        detail="File size exceeds 10 MB",
                    )
                destination.write(chunk)

        invoice = Invoice(
            invoice_number=invoice_number,
            vendor_id=vendor_id,
            file_path=str(file_path),
            status="uploaded",
        )
        db.add(invoice)
        db.commit()
        db.refresh(invoice)

        return {
            "message": "Invoice uploaded successfully",
            "invoice_id": invoice.id,
            "invoice_number": invoice.invoice_number,
            "vendor_id": invoice.vendor_id,
            "vendor_type": "registered" if invoice.vendor_id is not None else "unregistered",
            "file_path": invoice.file_path,
            "status": invoice.status,
        }

    except IntegrityError as exc:
        db.rollback()
        file_path.unlink(missing_ok=True)
        raise HTTPException(
            status_code=409,
            detail="Invoice with this number already exists for this vendor",
        ) from exc
    except HTTPException:
        db.rollback()
        file_path.unlink(missing_ok=True)
        raise
    except Exception:
        db.rollback()
        file_path.unlink(missing_ok=True)
        logger.exception("Invoice upload failed")
        raise
    finally:
        await file.close()


@router.post("/{invoice_id}/extract")
def extract_invoice_text(invoice_id: int, db: Session = Depends(get_db)):
    invoice = db.query(Invoice).filter(Invoice.id == invoice_id).first()
    if invoice is None:
        raise HTTPException(status_code=404, detail="Invoice not found")
    if not invoice.file_path:
        raise HTTPException(status_code=400, detail="Invoice has no stored PDF")

    try:
        extracted_text = extract_text_from_pdf(invoice.file_path)
        if not extracted_text or not extracted_text.strip():
            raise HTTPException(status_code=422, detail="No text found in PDF")

        invoice.extracted_text = extracted_text
        invoice.status = "text_extracted"
        db.commit()
        db.refresh(invoice)

        return {
            "message": "PDF text extracted successfully",
            "invoice_id": invoice.id,
            "status": invoice.status,
            "extracted_text": invoice.extracted_text,
        }
    except HTTPException:
        db.rollback()
        raise
    except Exception as exc:
        db.rollback()
        logger.exception("PDF extraction failed for invoice ID %s", invoice_id)
        raise HTTPException(
            status_code=500,
            detail="PDF text extraction failed",
        ) from exc


@router.post("/{invoice_id}/analyze")
def analyze_invoice(invoice_id: int, db: Session = Depends(get_db)):
    invoice = db.query(Invoice).filter(Invoice.id == invoice_id).first()
    if invoice is None:
        raise HTTPException(status_code=404, detail="Invoice not found")
    if not invoice.extracted_text or not invoice.extracted_text.strip():
        raise HTTPException(
            status_code=400,
            detail="Extract PDF text before AI analysis",
        )

    try:
        result = extract_invoice_data(invoice.extracted_text)

        invoice.extracted_invoice_number = (
            result.invoice_number.strip() if result.invoice_number else None
        )
        invoice.extracted_vendor_name = result.vendor_name
        invoice.extracted_vendor_gstin = (
            result.vendor_gstin.strip().upper() if result.vendor_gstin else None
        )
        invoice.invoice_date = (
            date.fromisoformat(result.invoice_date) if result.invoice_date else None
        )
        invoice.due_date = (
            date.fromisoformat(result.due_date) if result.due_date else None
        )
        invoice.currency = result.currency or "INR"
        invoice.subtotal = to_decimal(result.subtotal)
        invoice.cgst_amount = to_decimal(result.cgst_amount)
        invoice.sgst_amount = to_decimal(result.sgst_amount)
        invoice.igst_amount = to_decimal(result.igst_amount)
        invoice.tax_amount = to_decimal(result.tax_amount)
        invoice.total_amount = to_decimal(result.total_amount)

        # Replace previous AI line items rather than accumulating duplicates.
        db.query(InvoiceLineItem).filter(
            InvoiceLineItem.invoice_id == invoice.id
        ).delete(synchronize_session=False)

        saved_line_items = []
        for item in result.line_items:
            if not item.description or not item.description.strip():
                raise ValueError("An extracted line item is missing its description")

            line_item = InvoiceLineItem(
                invoice_id=invoice.id,
                description=item.description.strip(),
                quantity=to_decimal(item.quantity),
                unit_price=to_decimal(item.unit_price),
                tax_rate=to_decimal(item.tax_rate),
                line_total=to_decimal(item.line_total),
            )
            db.add(line_item)
            saved_line_items.append(line_item)

        # A new analysis invalidates the previous verification report.
        db.query(VerificationResult).filter(
            VerificationResult.invoice_id == invoice.id
        ).delete(synchronize_session=False)

        invoice.status = "analyzed"
        db.commit()
        db.refresh(invoice)

        for item in saved_line_items:
            db.refresh(item)

        return {
            "message": "AI invoice extraction and database storage successful",
            "invoice_id": invoice.id,
            "status": invoice.status,
            "saved_invoice": {
                "invoice_number": invoice.invoice_number,
                "extracted_invoice_number": invoice.extracted_invoice_number,
                "vendor_name": invoice.extracted_vendor_name,
                "vendor_gstin": invoice.extracted_vendor_gstin,
                "invoice_date": invoice.invoice_date,
                "due_date": invoice.due_date,
                "currency": invoice.currency,
                "subtotal": invoice.subtotal,
                "cgst_amount": invoice.cgst_amount,
                "sgst_amount": invoice.sgst_amount,
                "igst_amount": invoice.igst_amount,
                "tax_amount": invoice.tax_amount,
                "total_amount": invoice.total_amount,
            },
            "saved_line_items": [
                {
                    "id": item.id,
                    "description": item.description,
                    "quantity": item.quantity,
                    "unit_price": item.unit_price,
                    "tax_rate": item.tax_rate,
                    "line_total": item.line_total,
                }
                for item in saved_line_items
            ],
        }
    except ValueError as exc:
        db.rollback()
        logger.warning("Invalid AI extraction for invoice ID %s: %s", invoice_id, exc)
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:
        db.rollback()
        logger.exception("Invoice analysis failed for invoice ID %s", invoice_id)
        raise HTTPException(
            status_code=502,
            detail="Invoice analysis or database storage failed. Check backend logs.",
        ) from exc


@router.post("/{invoice_id}/verify")
def verify_invoice(invoice_id: int, db: Session = Depends(get_db)):
    invoice = db.query(Invoice).filter(Invoice.id == invoice_id).first()
    if invoice is None:
        raise HTTPException(status_code=404, detail="Invoice not found")
    if invoice.status not in {"analyzed", "verified", "needs_review"}:
        raise HTTPException(
            status_code=400,
            detail="Analyze the invoice before verification",
        )

    # Unregistered vendors are allowed through verification. The GSTIN check
    # will return needs_review when there is no linked registered vendor.
    vendor = None
    if invoice.vendor_id is not None:
        vendor = db.query(Vendor).filter(Vendor.id == invoice.vendor_id).first()

    try:
        results = [
            verify_vendor_gstin(invoice, vendor),
            verify_invoice_number(invoice),
            verify_duplicate_invoice(invoice, db),
            *verify_line_item_calculations(invoice),
            verify_subtotal(invoice),
            verify_tax_amount(invoice),
            verify_grand_total(invoice),
            ]

        passed = sum(result["status"] == "passed" for result in results)
        failed = sum(result["status"] == "failed" for result in results)
        needs_review = sum(
            result["status"] == "needs_review" for result in results
        )

        invoice.status = "needs_review" if failed or needs_review else "verified"

        # Keep only the latest verification report.
        db.query(VerificationResult).filter(
            VerificationResult.invoice_id == invoice.id
        ).delete(synchronize_session=False)

        for result in results:
            db.add(
                VerificationResult(
                    invoice_id=invoice.id,
                    check_name=result["check_name"],
                    status=result["status"],
                    message=result["message"],
                )
            )

        db.commit()

        return {
            "message": "Invoice verification completed",
            "invoice_id": invoice.id,
            "invoice_status": invoice.status,
            "summary": {
                "total_checks": len(results),
                "passed": passed,
                "failed": failed,
                "needs_review": needs_review,
            },
            "verification_results": results,
        }
    except Exception as exc:
        db.rollback()
        logger.exception("Invoice verification failed for invoice ID %s", invoice_id)
        raise HTTPException(
            status_code=500,
            detail="Invoice verification failed",
        ) from exc


@router.get("/{invoice_id}")
def get_invoice_details(invoice_id: int, db: Session = Depends(get_db)):
    invoice = (
        db.query(Invoice)
        .filter(Invoice.id == invoice_id)
        .first()
    )

    if invoice is None:
        raise HTTPException(status_code=404, detail="Invoice not found")

    registered_vendor = invoice.vendor

    return {
        "invoice_id": invoice.id,
        "invoice_number": invoice.invoice_number,
        "extracted_invoice_number": invoice.extracted_invoice_number,
        "status": invoice.status,
        "vendor": {
            "id": registered_vendor.id if registered_vendor else None,
            "registered_name": registered_vendor.name if registered_vendor else None,
            "registered_gstin": registered_vendor.gstin if registered_vendor else None,
            "extracted_name": invoice.extracted_vendor_name,
            "extracted_gstin": invoice.extracted_vendor_gstin,
        },
        "invoice_date": invoice.invoice_date,
        "due_date": invoice.due_date,
        "currency": invoice.currency,
        "subtotal": invoice.subtotal,
        "cgst_amount": invoice.cgst_amount,
        "sgst_amount": invoice.sgst_amount,
        "igst_amount": invoice.igst_amount,
        "tax_amount": invoice.tax_amount,
        "total_amount": invoice.total_amount,
        "line_items": [
            {
                "id": item.id,
                "description": item.description,
                "quantity": item.quantity,
                "unit_price": item.unit_price,
                "tax_rate": item.tax_rate,
                "line_total": item.line_total,
            }
            for item in invoice.line_items
        ],
        "verification_results": [
            {
                "check_name": result.check_name,
                "status": result.status,
                "message": result.message,
            }
            for result in invoice.verification_results
        ],
    }





@router.post("/{invoice_id}/approve")
def approve_invoice(
    invoice_id: int,
    request: InvoiceApprovalRequest,
    db: Session = Depends(get_db),
):
    invoice = (
        db.query(Invoice)
        .filter(Invoice.id == invoice_id)
        .first()
    )

    if invoice is None:
        raise HTTPException(
            status_code=404,
            detail="Invoice not found",
        )

    # Permanently block invoices confirmed as duplicates.
    confirmed_duplicate = (
        db.query(DuplicateReview)
        .filter(
            DuplicateReview.invoice_id == invoice.id,
            DuplicateReview.decision == "confirmed_duplicate",
        )
        .order_by(DuplicateReview.id.desc())
        .first()
    )

    if confirmed_duplicate:
        raise HTTPException(
            status_code=409,
            detail={
                "message": (
                    "Approval blocked: this invoice has "
                    "been confirmed as a duplicate."
                ),
                "invoice_id": invoice.id,
                "matched_invoice_id": confirmed_duplicate.matched_invoice_id,
            },
        )

    # Retrieve all failed verification checks.
    failed_checks = (
        db.query(VerificationResult)
        .filter(
            VerificationResult.invoice_id == invoice.id,
            VerificationResult.status == "failed",
        )
        .all()
    )

    # Check whether duplicate detection flagged this invoice.
    duplicate_check = next(
        (
            check for check in failed_checks
            if check.check_name == "duplicate_invoice"
        ),
        None,
    )

    # If duplicate was detected, require a human review decision.
    if duplicate_check:
        latest_review = (
            db.query(DuplicateReview)
            .filter(DuplicateReview.invoice_id == invoice.id)
            .order_by(DuplicateReview.id.desc())
            .first()
        )

        if (
            latest_review is None
            or latest_review.decision != "not_duplicate"
        ):
            raise HTTPException(
                status_code=409,
                detail=(
                    "Potential duplicate detected. "
                    "A human reviewer must confirm that this "
                    "is not a duplicate before approval."
                ),
            )

    # Other failed verification checks cannot be bypassed.
    other_failures = [
        check.check_name
        for check in failed_checks
        if check.check_name != "duplicate_invoice"
    ]

    if other_failures:
        raise HTTPException(
            status_code=409,
            detail={
                "message": "Other verification failures must be resolved before approval.",
                "failed_checks": other_failures,
            },
        )

    if invoice.status not in {"verified", "needs_review"}:
        raise HTTPException(
            status_code=400,
            detail="Only verified or reviewed invoices can be approved",
        )

    invoice.status = "approved"

    audit_log = AuditLog(
        invoice_id=invoice.id,
        action="invoice_approved",
        details=(
            f"Approved by: {request.reviewer}. "
            f"Comments: {request.comments or 'None'}"
        ),
    )

    db.add(audit_log)

    try:
        db.commit()
        db.refresh(invoice)

        return {
            "message": "Invoice approved successfully",
            "invoice_id": invoice.id,
            "status": invoice.status,
            "reviewer": request.reviewer,
            "comments": request.comments,
        }

    except Exception as exc:
        db.rollback()
        logger.exception(
            "Invoice approval failed for ID %s",
            invoice_id,
        )
        raise HTTPException(
            status_code=500,
            detail="Invoice approval failed",
        ) from exc



@router.post("/{invoice_id}/reject")
def reject_invoice(
    invoice_id: int,
    request: InvoiceRejectionRequest,
    db: Session = Depends(get_db),
):
    invoice = (
        db.query(Invoice)
        .filter(Invoice.id == invoice_id)
        .first()
    )

    if invoice is None:
        raise HTTPException(status_code=404, detail="Invoice not found")

    if invoice.status not in {"verified", "needs_review"}:
        raise HTTPException(
            status_code=400,
            detail="Only verified or reviewed invoices can be rejected",
        )

    invoice.status = "rejected"

    audit_log = AuditLog(
        invoice_id=invoice.id,
        action="invoice_rejected",
        details=(
            f"Rejected by: {request.reviewer}. "
            f"Reason: {request.reason}"
        ),
    )
    db.add(audit_log)

    try:
        db.commit()
        db.refresh(invoice)

        return {
            "message": "Invoice rejected successfully",
            "invoice_id": invoice.id,
            "status": invoice.status,
            "reviewer": request.reviewer,
            "reason": request.reason,
        }
    except Exception as exc:
        db.rollback()
        logger.exception("Invoice rejection failed for ID %s", invoice_id)
        raise HTTPException(
            status_code=500,
            detail="Invoice rejection failed",
        ) from exc


@router.get("/")
def get_all_invoices(db: Session = Depends(get_db)):
    invoices = (
        db.query(Invoice)
        .order_by(Invoice.created_at.desc())
        .all()
    )

    return [
        {
            "id": invoice.id,
            "invoice_number": invoice.invoice_number,
            "extracted_invoice_number": invoice.extracted_invoice_number,
            "vendor_id": invoice.vendor_id,
            "vendor_name": (
                invoice.vendor.name if invoice.vendor else invoice.extracted_vendor_name
            ),
            "invoice_date": invoice.invoice_date,
            "due_date": invoice.due_date,
            "total_amount": invoice.total_amount,
            "currency": invoice.currency,
            "status": invoice.status,
            "created_at": invoice.created_at,
        }
        for invoice in invoices
    ]


@router.get("/{invoice_id}/audit-logs")
def get_invoice_audit_logs(
    invoice_id: int,
    db: Session = Depends(get_db),
):
    invoice = (
        db.query(Invoice)
        .filter(Invoice.id == invoice_id)
        .first()
    )

    if invoice is None:
        raise HTTPException(status_code=404, detail="Invoice not found")

    audit_logs = (
        db.query(AuditLog)
        .filter(AuditLog.invoice_id == invoice_id)
        .order_by(AuditLog.created_at.desc())
        .all()
    )

    return [
        {
            "id": log.id,
            "invoice_id": log.invoice_id,
            "action": log.action,
            "details": log.details,
            "created_at": log.created_at,
        }
        for log in audit_logs
    ]


@router.post("/{invoice_id}/duplicate-review")
def review_duplicate_invoice(
    invoice_id: int,
    request: DuplicateReviewRequest,
    db: Session = Depends(get_db),
):
    invoice = (
        db.query(Invoice)
        .filter(Invoice.id == invoice_id)
        .first()
    )

    if invoice is None:
        raise HTTPException(
            status_code=404,
            detail="Invoice not found",
        )

    # A human review is allowed only when automatic verification
    # has identified a potential duplicate.
    duplicate_check = (
        db.query(VerificationResult)
        .filter(
            VerificationResult.invoice_id == invoice.id,
            VerificationResult.check_name == "duplicate_invoice",
            VerificationResult.status == "failed",
        )
        .first()
    )

    if duplicate_check is None:
        raise HTTPException(
            status_code=400,
            detail="No detected duplicate is available for review",
        )

    # Extract the matching invoice ID from the duplicate-check message.
    match = re.search(
        r"Matching invoice ID:\s*(\d+)",
        duplicate_check.message or "",
    )

    if match is None:
        raise HTTPException(
            status_code=400,
            detail="Could not identify the matching invoice. Run verification again.",
        )

    matched_invoice_id = int(match.group(1))

    matched_invoice = (
        db.query(Invoice)
        .filter(Invoice.id == matched_invoice_id)
        .first()
    )

    if matched_invoice is None:
        raise HTTPException(
            status_code=404,
            detail="Matching invoice record not found",
        )

    try:
        review = DuplicateReview(
            invoice_id=invoice.id,
            matched_invoice_id=matched_invoice.id,
            reviewer=request.reviewer.strip(),
            decision=request.decision,
            comments=request.comments.strip(),
        )

        db.add(review)

        db.add(
            AuditLog(
                invoice_id=invoice.id,
                action="duplicate_review_completed",
                details=(
                    f"Duplicate review decision: {request.decision}. "
                    f"Matching invoice ID: {matched_invoice.id}. "
                    f"Reviewer: {request.reviewer}. "
                    f"Comments: {request.comments}"
                ),
            )
        )

        # Keep the invoice under review. A separate approval action
        # is still required after the duplicate investigation.
        invoice.status = "needs_review"

        db.commit()
        db.refresh(review)

        return {
            "message": "Duplicate review recorded successfully",
            "review_id": review.id,
            "invoice_id": invoice.id,
            "matched_invoice_id": matched_invoice.id,
            "decision": review.decision,
            "reviewer": review.reviewer,
            "comments": review.comments,
            "invoice_status": invoice.status,
        }

    except Exception as exc:
        db.rollback()
        logger.exception(
            "Duplicate review failed for invoice ID %s",
            invoice_id,
        )
        raise HTTPException(
            status_code=500,
            detail="Could not save duplicate review",
        ) from exc
@router.patch("/{invoice_id}/correct-invoice-number")
def correct_invoice_number(
    invoice_id: int,
    request: InvoiceNumberCorrectionRequest,
    db: Session = Depends(get_db)
):
    invoice = db.query(Invoice).filter(
        Invoice.id == invoice_id
    ).first()

    if invoice is None:
        raise HTTPException(status_code=404, detail="Invoice not found")

    old_number = invoice.invoice_number
    new_number = request.invoice_number.strip()

    invoice.invoice_number = new_number
    invoice.status = "analyzed"

    db.query(VerificationResult).filter(
        VerificationResult.invoice_id == invoice_id
    ).delete(synchronize_session=False)

    db.add(AuditLog(
        invoice_id=invoice_id,
        action="invoice_number_corrected",
        details=(
            f"Invoice number changed from '{old_number}' to "
            f"'{new_number}'. Corrected by: {request.corrected_by}. "
            f"Reason: {request.reason}"
        )
    ))

    try:
        db.commit()
        db.refresh(invoice)

        return {
            "message": "Invoice number corrected successfully",
            "invoice_id": invoice.id,
            "old_invoice_number": old_number,
            "new_invoice_number": invoice.invoice_number,
            "status": invoice.status
        }

    except Exception as exc:
        db.rollback()

        logger.exception(
            "Invoice number correction failed for invoice ID %s",
            invoice_id
        )

        raise HTTPException(
            status_code=500,
            detail="Failed to correct invoice number"
        ) from exc
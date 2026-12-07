
"""Vendor registration, listing and invoice-linking API routes."""

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import AuditLog, Invoice, Vendor, VerificationResult
from app.schemas import VendorCreate, VendorResponse

router = APIRouter(prefix="/vendors", tags=["Vendors"])


@router.get("/", response_model=list[VendorResponse])
def get_vendors(db: Session = Depends(get_db)):
    """Return all registered vendors."""
    return db.query(Vendor).order_by(Vendor.name.asc()).all()


@router.post("/", response_model=VendorResponse, status_code=201)
def create_vendor(
    vendor: VendorCreate,
    db: Session = Depends(get_db),
):
    """Register a new vendor after human verification."""
    gstin = vendor.gstin.strip().upper() if vendor.gstin else None

    if gstin:
        existing_vendor = (
            db.query(Vendor)
            .filter(Vendor.gstin == gstin)
            .first()
        )
        if existing_vendor:
            raise HTTPException(
                status_code=409,
                detail="Vendor with this GSTIN already exists",
            )

    new_vendor = Vendor(
        name=vendor.name.strip(),
        gstin=gstin,
        email=vendor.email,
        address=vendor.address,
    )

    db.add(new_vendor)

    try:
        db.commit()
        db.refresh(new_vendor)
        return new_vendor
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="Vendor with this GSTIN already exists",
        ) from exc


@router.post("/{vendor_id}/invoices/{invoice_id}/link")
def link_invoice_to_vendor(
    vendor_id: int,
    invoice_id: int,
    reviewer: str,
    comments: str | None = None,
    db: Session = Depends(get_db),
):
    """
    Link an unregistered invoice to a registered vendor after
    a human reviewer has checked the vendor details.
    """
    vendor = db.query(Vendor).filter(Vendor.id == vendor_id).first()
    if vendor is None:
        raise HTTPException(status_code=404, detail="Vendor not found")

    invoice = db.query(Invoice).filter(Invoice.id == invoice_id).first()
    if invoice is None:
        raise HTTPException(status_code=404, detail="Invoice not found")

    if invoice.vendor_id is not None:
        raise HTTPException(
            status_code=409,
            detail="This invoice is already linked to a registered vendor",
        )

    if invoice.status not in {"analyzed", "needs_review", "verified"}:
        raise HTTPException(
            status_code=400,
            detail="Invoice must be analyzed before it can be linked to a vendor",
        )

    if not reviewer or len(reviewer.strip()) < 2:
        raise HTTPException(
            status_code=422,
            detail="Reviewer name must contain at least 2 characters",
        )

    # Check whether linking this invoice would violate the
    # vendor + invoice number uniqueness constraint.
    duplicate = (
        db.query(Invoice)
        .filter(
            Invoice.vendor_id == vendor_id,
            Invoice.invoice_number == invoice.invoice_number,
        )
        .first()
    )
    if duplicate:
        raise HTTPException(
            status_code=409,
            detail="This vendor already has an invoice with this invoice number",
        )

    try:
        invoice.vendor_id = vendor.id

        # The previous verification report was generated without
        # a registered vendor. It must be regenerated.
        db.query(VerificationResult).filter(
            VerificationResult.invoice_id == invoice.id
        ).delete(synchronize_session=False)

        invoice.status = "analyzed"

        db.add(
            AuditLog(
                invoice_id=invoice.id,
                action="invoice_linked_to_vendor",
                details=(
                    f"Linked to vendor: {vendor.name} (ID: {vendor.id}). "
                    f"Reviewed by: {reviewer.strip()}. "
                    f"Comments: {comments or 'None'}"
                ),
            )
        )

        db.commit()
        db.refresh(invoice)

        return {
            "message": "Invoice linked to vendor successfully",
            "invoice_id": invoice.id,
            "vendor_id": vendor.id,
            "vendor_name": vendor.name,
            "status": invoice.status,
            "next_step": "Run invoice verification again",
        }

    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="Could not link invoice because a duplicate invoice exists",
        ) from exc
    except Exception:
        db.rollback()
        raise

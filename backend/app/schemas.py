
from typing import Optional, Literal

from pydantic import (
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
    field_validator,
)


class VendorCreate(BaseModel):
    name: str
    gstin: Optional[str] = None
    email: Optional[EmailStr] = None
    address: Optional[str] = None

    @field_validator("gstin", mode="before")
    @classmethod
    def clean_gstin(cls, value):
        if value is None:
            return None

        value = value.strip().upper()

        if not value:
            return None

        if len(value) != 15:
            raise ValueError("GSTIN must contain exactly 15 characters")

        return value


class VendorResponse(BaseModel):
    id: int
    name: str
    gstin: Optional[str]
    email: Optional[str]
    address: Optional[str]

    model_config = ConfigDict(from_attributes=True)


class InvoiceLineItemExtracted(BaseModel):
    description: Optional[str] = None
    quantity: Optional[float] = None
    unit_price: Optional[float] = None
    tax_rate: Optional[float] = None
    line_total: Optional[float] = None


class InvoiceExtraction(BaseModel):
    invoice_number: Optional[str] = None
    vendor_name: Optional[str] = None
    vendor_gstin: Optional[str] = None

    invoice_date: Optional[str] = None
    due_date: Optional[str] = None

    currency: Optional[str] = "INR"

    subtotal: Optional[float] = None
    cgst_amount: Optional[float] = None
    sgst_amount: Optional[float] = None
    igst_amount: Optional[float] = None
    tax_amount: Optional[float] = None
    total_amount: Optional[float] = None

    line_items: list[InvoiceLineItemExtracted] = Field(
        default_factory=list
    )


class InvoiceApprovalRequest(BaseModel):
    reviewer: str = Field(..., min_length=2, max_length=100)
    comments: str | None = None


class InvoiceRejectionRequest(BaseModel):
    reviewer: str = Field(..., min_length=2, max_length=100)
    reason: str = Field(..., min_length=5, max_length=1000)


class DuplicateReviewRequest(BaseModel):
    reviewer: str = Field(..., min_length=2, max_length=100)

    decision: Literal[
        "not_duplicate",
        "confirmed_duplicate"
    ]

    comments: str = Field(..., min_length=5, max_length=1000)

class InvoiceNumberCorrectionRequest(BaseModel):
    invoice_number: str = Field(..., min_length=2, max_length=100)
    corrected_by: str = Field(..., min_length=2, max_length=100)
    reason: str = Field(..., min_length=5, max_length=500)
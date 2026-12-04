from decimal import Decimal, InvalidOperation
from typing import Annotated, Literal

from pydantic import (
    BaseModel,
    EmailStr,
    Field,
    StrictStr,
    StringConstraints,
    field_validator,
    model_validator,
)

from app.validation import is_valid_gstin


class SignupRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=1024)
    account_type: Literal["client", "ca"] = "client"
    org_name: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=255)
    ] | None = None

    @model_validator(mode="after")
    def require_client_organization(self):
        if self.account_type == "client" and not self.org_name:
            raise ValueError("Business name is required for client accounts.")
        return self


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(max_length=1024)
    expected_account_type: Literal["client", "ca"] | None = None


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(max_length=1024)
    new_password: str = Field(min_length=8, max_length=1024)


class ProfileUpdateRequest(BaseModel):
    locale: Literal["en", "hi", "kn", "ta", "mr", "te"]


class ForgotPasswordRequest(BaseModel):
    email: EmailStr


class ResetPasswordRequest(BaseModel):
    email: EmailStr
    reset_code: str = Field(pattern=r"^\d{6}$")
    new_password: str = Field(min_length=8, max_length=1024)


class UserOut(BaseModel):
    id: str
    email: str
    locale: str
    account_type: Literal["client", "ca"]
    ca_code: str | None


class MembershipOut(BaseModel):
    org_id: str
    org_name: str
    role: str


class MeOut(BaseModel):
    user: UserOut
    memberships: list[MembershipOut]


AmountInput = Annotated[
    StrictStr,
    StringConstraints(pattern=r"^-?\d+(?:\.\d{1,2})?$", max_length=16),
]
InvoiceText255 = Annotated[StrictStr, StringConstraints(max_length=255)]
InvoiceText64 = Annotated[StrictStr, StringConstraints(max_length=64)]
InvoiceText16 = Annotated[StrictStr, StringConstraints(max_length=16)]
InvoiceText15 = Annotated[StrictStr, StringConstraints(max_length=15)]


class CorrectedExtractedInvoiceFields(BaseModel):
    vendor_name: InvoiceText255 | None
    vendor_gstin: InvoiceText15 | None
    invoice_no: InvoiceText64 | None
    invoice_date: InvoiceText16 | None
    taxable: AmountInput | None
    cgst: AmountInput | None
    sgst: AmountInput | None
    igst: AmountInput | None
    total: AmountInput | None

    @field_validator("vendor_gstin")
    @classmethod
    def validate_vendor_gstin(cls, value: str | None) -> str | None:
        if value is None:
            return None
        gstin = value.strip()
        if not gstin:
            return None
        if not is_valid_gstin(gstin):
            raise ValueError(
                "Enter a valid 15-character GSTIN with the correct checksum."
            )
        return gstin

    @field_validator("taxable", "cgst", "sgst", "igst", "total")
    @classmethod
    def validate_amount_range(cls, value: str | None) -> str | None:
        if value is None:
            return None
        try:
            amount = Decimal(value)
        except InvalidOperation as exc:
            raise ValueError("amount must be a decimal string") from exc
        if not amount.is_finite() or abs(amount) > Decimal("999999999999.99"):
            raise ValueError("amount exceeds the supported invoice range")
        return value


class NoticeReplyApproval(BaseModel):
    draft_reply: Annotated[
        StrictStr,
        StringConstraints(strip_whitespace=True, min_length=1, max_length=20000),
    ]

from pydantic import BaseModel, EmailStr, Field


class SignupRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8)
    org_name: str


class LoginRequest(BaseModel):
    email: EmailStr
    password: str


class UserOut(BaseModel):
    id: str
    email: str
    locale: str


class MembershipOut(BaseModel):
    org_id: str
    org_name: str
    role: str


class MeOut(BaseModel):
    user: UserOut
    memberships: list[MembershipOut]

from decimal import Decimal
from uuid import UUID

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from sqlalchemy.orm import Session as DBSession

from app.db import get_db
from app.deps import current_user, require_client_user, require_role
from app.documents import _compress_image, resolve_upload_mime_type
from app.gemini import ExtractionError, extract_notice, get_cached_notice
from app.models import AuditEvent, Notice, User
from app.schemas import NoticeReplyApproval

router = APIRouter(
    prefix="/notices",
    tags=["notices"],
    dependencies=[Depends(require_client_user)],
)
READ_ROLES = ["owner", "accountant", "reviewer"]
WRITE_ROLES = ["owner", "accountant"]
MAX_NOTICE_SIZE = 20 * 1024 * 1024
ALLOWED_IMAGE_TYPES = {"image/jpeg", "image/jpg", "image/png", "image/webp"}
DIRECT_NOTICE_TYPES = {"application/pdf", "image/heic", "image/heif", "image/avif"}
ALLOWED_NOTICE_TYPES = ALLOWED_IMAGE_TYPES | DIRECT_NOTICE_TYPES
CENT = Decimal("0.01")


def _notice_response(notice: Notice) -> dict[str, object]:
    return {
        "id": str(notice.id),
        "org_id": str(notice.org_id),
        "notice_type": notice.notice_type,
        "reference_no": notice.reference_no,
        "due_date": notice.due_date.isoformat() if notice.due_date else None,
        "amount_demanded": format(notice.amount_demanded.quantize(CENT), ".2f"),
        "plain_explanation": notice.plain_explanation,
        "draft_reply": notice.draft_reply,
        "status": notice.status,
        "created_at": notice.created_at.isoformat(),
    }


@router.post("/upload")
def upload_notice(
    org_id: UUID,
    file: UploadFile = File(...),
    user: User = Depends(current_user),
    db: DBSession = Depends(get_db),
) -> dict[str, object]:
    require_role(org_id, WRITE_ROLES)(user=user, db=db)
    content_type = resolve_upload_mime_type(file)
    if content_type not in ALLOWED_NOTICE_TYPES:
        raise HTTPException(
            status_code=400,
            detail="Upload a PDF, JPEG, or PNG notice.",
        )

    source = file.file.read(MAX_NOTICE_SIZE + 1)
    if len(source) > MAX_NOTICE_SIZE:
        raise HTTPException(status_code=400, detail="Notice file must be 20 MB or smaller.")
    if not source:
        raise HTTPException(status_code=400, detail="Notice file is empty.")

    extracted = get_cached_notice(source, user.locale, db)
    if extracted is not None:
        data = source
        mime_type = content_type
    elif content_type == "application/pdf":
        if not source.startswith(b"%PDF-"):
            raise HTTPException(status_code=400, detail="The uploaded PDF is invalid.")
        data = source
        mime_type = content_type
    elif content_type in DIRECT_NOTICE_TYPES:
        data = source
        mime_type = content_type
    else:
        try:
            data = _compress_image(source)
        except ValueError as exc:
            raise HTTPException(
                status_code=400,
                detail="Upload a valid JPEG or PNG notice image.",
            ) from exc
        mime_type = "image/jpeg"

    if extracted is None:
        try:
            extracted = extract_notice(
                data,
                mime_type,
                user.locale,
                db,
                cache_key_bytes=source,
            )
        except ExtractionError as exc:
            raise HTTPException(
                status_code=502,
                detail="Could not read this notice. Try another file or retry.",
            ) from exc

    notice = Notice(
        org_id=org_id,
        notice_type=extracted["notice_type"],
        reference_no=extracted["reference_no"],
        due_date=extracted["due_date"],
        amount_demanded=extracted["amount_demanded"],
        plain_explanation=extracted["plain_explanation"],
        draft_reply=extracted["draft_reply"],
        status="open",
    )
    db.add(notice)
    db.flush()
    db.add(
        AuditEvent(
            org_id=org_id,
            actor_user_id=user.id,
            entity_type="notice",
            entity_id=notice.id,
            action="notice.triaged",
            metadata_json={
                "notice_type": notice.notice_type,
                "reference_no": notice.reference_no,
                "due_date": notice.due_date.isoformat() if notice.due_date else None,
                "amount_demanded": format(notice.amount_demanded.quantize(CENT), ".2f"),
                "locale": user.locale,
            },
        )
    )
    db.commit()
    db.refresh(notice)
    return _notice_response(notice)


@router.get("")
def list_notices(
    org_id: UUID,
    user: User = Depends(current_user),
    db: DBSession = Depends(get_db),
) -> list[dict[str, object]]:
    require_role(org_id, READ_ROLES)(user=user, db=db)
    notices = (
        db.query(Notice)
        .filter(Notice.org_id == org_id)
        .order_by(Notice.due_date.asc().nullslast(), Notice.created_at.desc())
        .all()
    )
    return [_notice_response(notice) for notice in notices]


@router.patch("/{notice_id}/approve")
def approve_notice(
    notice_id: UUID,
    org_id: UUID,
    body: NoticeReplyApproval | None = None,
    user: User = Depends(current_user),
    db: DBSession = Depends(get_db),
) -> dict[str, object]:
    require_role(org_id, WRITE_ROLES)(user=user, db=db)
    notice = (
        db.query(Notice)
        .filter_by(id=notice_id, org_id=org_id)
        .first()
    )
    if notice is None:
        raise HTTPException(status_code=404, detail="notice not found")
    if notice.status == "resolved":
        raise HTTPException(
            status_code=409,
            detail="A resolved notice cannot be approved.",
        )

    if body is not None:
        notice.draft_reply = body.draft_reply
    notice.status = "approved"
    db.add(
        AuditEvent(
            org_id=org_id,
            actor_user_id=user.id,
            entity_type="notice",
            entity_id=notice.id,
            action="notice.reply_approved",
            metadata_json={
                "notice_type": notice.notice_type,
                "draft_reply_updated": body is not None,
            },
        )
    )
    db.commit()
    db.refresh(notice)
    return _notice_response(notice)

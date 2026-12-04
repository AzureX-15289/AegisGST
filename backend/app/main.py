from collections.abc import AsyncGenerator
from collections.abc import Awaitable, Callable
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi import Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi import HTTPException
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from starlette.responses import Response as StarletteResponse

from app.db import Base, SessionLocal, engine
from app import models as _models  # noqa: F401
from app.auth import router as auth_router
from app.ca import router as ca_router
from app.documents import router as documents_router
from app.invoices import router as invoices_router
from app.ledger import router as ledger_router
from app.notices import router as notices_router
from app.packs import router as packs_router
from app.phase5 import router as phase5_router
from app.rules_engine import seed_rules
from app.supplier_disputes import router as supplier_disputes_router
import inspect
import sys

def _patch_get_logger(mod):
    if mod is None or not hasattr(mod, "get_logger"):
        return
    orig = mod.get_logger
    if getattr(orig, "_vercel_patched", False):
        return
    if len(inspect.signature(orig).parameters) == 1:
        def _wrapped(name, *args, **kwargs):
            return orig(name)
        _wrapped._vercel_patched = True
        mod.get_logger = _wrapped

for _m in list(sys.modules.values()):
    if getattr(_m, "__name__", "").endswith("opentelemetry._logs"):
        _patch_get_logger(_m)

try:
    import fastapi.telemetry._asgi as _fa_asgi
    _patch_get_logger(getattr(_fa_asgi, "_logs", None))
except Exception:
    pass


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncGenerator[None, None]:
    with SessionLocal() as db:
        seed_rules(db)
        db.commit()
    app.state.rule_library_seeded = True
    yield


app = FastAPI(title="AegisGST API", lifespan=lifespan)

ALLOWED_ORIGINS = {
    "http://localhost:3000",
    "https://aegisgst.vercel.app",
}

app.add_middleware(
    CORSMiddleware,
    allow_origins=list(ALLOWED_ORIGINS),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def validate_write_origin(
    request: Request,
    call_next: Callable[[Request], Awaitable[StarletteResponse]],
) -> StarletteResponse:
    origin = request.headers.get("origin")
    if (
        request.method in {"POST", "PUT", "PATCH", "DELETE"}
        and origin
        and origin not in ALLOWED_ORIGINS
    ):
        return JSONResponse(status_code=403, content={"detail": "origin not allowed"})
    return await call_next(request)


Base.metadata.create_all(bind=engine)
if engine.dialect.name == "postgresql":
    with engine.begin() as connection:
        connection.execute(
            text(
                "ALTER TABLE users ADD COLUMN IF NOT EXISTS "
                "account_type VARCHAR NOT NULL DEFAULT 'client'"
            )
        )
        connection.execute(
            text("ALTER TABLE users ADD COLUMN IF NOT EXISTS ca_code VARCHAR")
        )
        connection.execute(
            text(
                "CREATE UNIQUE INDEX IF NOT EXISTS ix_users_ca_code_unique "
                "ON users (ca_code)"
            )
        )
        connection.execute(
            text("ALTER TABLE audit_events ALTER COLUMN org_id DROP NOT NULL")
        )

app.include_router(auth_router)
app.include_router(ca_router)
app.include_router(documents_router)
app.include_router(invoices_router)
app.include_router(ledger_router)
app.include_router(notices_router)
app.include_router(packs_router)
app.include_router(phase5_router)
app.include_router(supplier_disputes_router)

@app.get("/health")
def health():
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
    except SQLAlchemyError as exc:
        raise HTTPException(status_code=503, detail="database unavailable") from exc
    return {"status": "ok", "db": "ok"}

@app.get("/")
def root():
    return {"status": "ok", "service": "AegisGST API"}
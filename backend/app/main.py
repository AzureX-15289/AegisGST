import os
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import create_engine, text
from app.db import Base
from app import models  # noqa: F401 — registers models with Base.metadata
from app.auth import router as auth_router

DATABASE_URL = os.getenv(
    "DATABASE_URL",
    "postgresql+psycopg://aegisgst:aegisgst_dev@localhost:5432/aegisgst",
)
engine = create_engine(DATABASE_URL, future=True)

app = FastAPI(title="AegisGST API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "https://aegisgst.vercel.app",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Creates tables on startup. For a prototype this replaces Alembic.
# Later: switch to proper Alembic migrations.
Base.metadata.create_all(bind=engine)

app.include_router(auth_router)

@app.get("/health")
def health():
    with engine.connect() as conn:
        conn.execute(text("SELECT 1"))
    return {"status": "ok", "db": "ok"}

@app.get("/")
def root():
    return {"status": "ok", "service": "AegisGST API"}
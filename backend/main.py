from collections import defaultdict, deque
from contextlib import asynccontextmanager
import logging
import os
import time
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text

from database import Base, async_session_maker, engine
from routers import accounts, auth, bills, budgets, categories, dashboard, debts, emis, goals, investments, savings_hub, transactions
from seed import ensure_seed_data

logger = logging.getLogger("uvicorn.error")


@asynccontextmanager
async def lifespan(app: FastAPI):
    try:
        async with engine.begin() as conn:
            await conn.execute(text("SELECT 1"))
            await conn.run_sync(Base.metadata.create_all)
            await conn.execute(text("ALTER TABLE payment_methods ADD COLUMN IF NOT EXISTS credit_limit NUMERIC(12,2)"))
            await conn.execute(text("ALTER TABLE payment_methods ADD COLUMN IF NOT EXISTS statement_day INTEGER"))
            await conn.execute(text("ALTER TABLE payment_methods ADD COLUMN IF NOT EXISTS due_day INTEGER"))
            await conn.execute(text("ALTER TABLE investments ADD COLUMN IF NOT EXISTS interest_rate NUMERIC(6,2)"))
            await conn.execute(text("ALTER TABLE investments ADD COLUMN IF NOT EXISTS maturity_date TIMESTAMP"))
            await conn.execute(text("ALTER TABLE savings_goals ADD COLUMN IF NOT EXISTS target_date TIMESTAMP"))
            await conn.execute(text("CREATE INDEX IF NOT EXISTS ix_tx_user_date ON transactions (user_id, tx_date)"))
            await conn.execute(text("CREATE INDEX IF NOT EXISTS ix_tx_user_type ON transactions (user_id, type)"))
            await conn.execute(text("CREATE INDEX IF NOT EXISTS ix_budget_user_ym ON budgets (user_id, year, month)"))
            await conn.execute(text("CREATE INDEX IF NOT EXISTS ix_savings_rec_user_date ON savings_records (user_id, saved_date)"))
            await conn.execute(text("CREATE INDEX IF NOT EXISTS ix_pm_user ON payment_methods (user_id)"))
            await conn.execute(text("CREATE INDEX IF NOT EXISTS ix_cat_user ON categories (user_id)"))
            await conn.execute(text("CREATE INDEX IF NOT EXISTS ix_inv_user ON investments (user_id)"))
            await conn.execute(text("CREATE INDEX IF NOT EXISTS ix_bill_user ON bill_reminders (user_id)"))
            await conn.execute(text("CREATE INDEX IF NOT EXISTS ix_goal_user ON savings_goals (user_id)"))
            await conn.execute(text("CREATE INDEX IF NOT EXISTS ix_debt_user ON debts (user_id)"))
            await conn.execute(text("CREATE INDEX IF NOT EXISTS ix_sc_user ON savings_challenges (user_id)"))
            await conn.execute(text("CREATE INDEX IF NOT EXISTS ix_habit_user ON financial_habits (user_id)"))
            await conn.execute(text("CREATE INDEX IF NOT EXISTS ix_emi_user ON emis (user_id)"))
        async with async_session_maker() as session:
            await ensure_seed_data(session)
        logger.info("Successfully connected to the database and verified seed data")
    except Exception as e:
        logger.error(f"Failed to connect to the database: {e}")
        raise e
    yield
    await engine.dispose()


app = FastAPI(
    title="VaravuSelavu API",
    description="Backend API for VaravuSelavu (வரவு செலவு) — Income, Expense, Transfer & Investments",
    version="1.1.0",
    lifespan=lifespan,
)

_default_origins = [
    "https://varavu-selavu-sigma.vercel.app",
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:8081",
    "http://127.0.0.1:8081",
]
_extra_origins = [o.strip() for o in os.environ.get("CORS_ORIGINS", "").split(",") if o.strip()]

app.add_middleware(GZipMiddleware, minimum_size=500)
app.add_middleware(
    CORSMiddleware,
    allow_origins=_default_origins + _extra_origins,
    allow_origin_regex=r"^https://[a-zA-Z0-9-]+\.vercel\.app$",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Lightweight sliding-window rate limiter per client IP
_rate_buckets: dict[str, deque[float]] = defaultdict(deque)


@app.middleware("http")
async def rate_limit_middleware(request: Request, call_next):
    path = request.url.path
    if path in ("/", "/api/v1/health"):
        return await call_next(request)
    fwd = request.headers.get("x-forwarded-for")
    ip = fwd.split(",")[0].strip() if fwd else (request.client.host if request.client else "unknown")
    now = time.monotonic()
    is_auth = path.startswith("/api/v1/auth/")
    limit = 30 if is_auth else 180
    bucket_key = f"{ip}:{'auth' if is_auth else 'api'}"
    if len(_rate_buckets) > 5000:
        stale = [k for k, v in _rate_buckets.items() if not v or now - v[-1] > 60.0]
        for k in stale:
            del _rate_buckets[k]
    q = _rate_buckets[bucket_key]
    while q and now - q[0] > 60.0:
        q.popleft()
    if len(q) >= limit:
        return JSONResponse(status_code=429, content={"detail": "Too many requests. Please slow down."})
    q.append(now)
    return await call_next(request)

app.include_router(auth.router)
app.include_router(dashboard.router)
app.include_router(accounts.router)
app.include_router(categories.router)
app.include_router(transactions.router)
app.include_router(budgets.router)
app.include_router(bills.router)
app.include_router(goals.router)
app.include_router(debts.router)
app.include_router(emis.router)
app.include_router(savings_hub.router)
app.include_router(investments.router)


@app.get("/")
async def root():
    return {"message": "Welcome to Money Tracker API"}


@app.get("/api/v1/health")
async def health_check():
    return {"status": "healthy"}

from contextlib import asynccontextmanager
import logging
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text

from database import Base, async_session_maker, engine
from routers import accounts, auth, bills, budgets, categories, dashboard, debts, goals, investments, savings_hub, transactions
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

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(dashboard.router)
app.include_router(accounts.router)
app.include_router(categories.router)
app.include_router(transactions.router)
app.include_router(budgets.router)
app.include_router(bills.router)
app.include_router(goals.router)
app.include_router(debts.router)
app.include_router(savings_hub.router)
app.include_router(investments.router)


@app.get("/")
async def root():
    return {"message": "Welcome to Money Tracker API"}


@app.get("/api/v1/health")
async def health_check():
    return {"status": "healthy"}

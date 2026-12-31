from collections import defaultdict
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from typing import Literal, Optional
from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from auth import get_current_user
from cache import cache_get, cache_set
from database import get_db
from models import Category, Investment, PaymentMethod, Transaction, User
from routers.transactions import serialize_tx
from schemas import AssetAllocation, CategoryBreakdown, DashboardSummary, TimelineBucket

router = APIRouter(prefix="/api/v1/dashboard", tags=["Dashboard"])


def period_start(now: datetime, period: str) -> datetime:
    if period == "day":
        return now.replace(hour=0, minute=0, second=0, microsecond=0)
    if period == "week":
        start = now - timedelta(days=now.weekday())
        return start.replace(hour=0, minute=0, second=0, microsecond=0)
    if period == "year":
        return now.replace(month=1, day=1, hour=0, minute=0, second=0, microsecond=0)
    # default 'month'
    return now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)


def period_end(start_dt: datetime, period: str) -> datetime:
    if period == "day":
        return start_dt + timedelta(days=1)
    if period == "week":
        return start_dt + timedelta(days=7)
    if period == "year":
        return start_dt.replace(year=start_dt.year + 1)
    # default 'month'
    if start_dt.month == 12:
        return start_dt.replace(year=start_dt.year + 1, month=1)
    return start_dt.replace(month=start_dt.month + 1)


def bucket_key_and_label(dt: datetime, period: str) -> tuple[str, str]:
    if period == "day":
        return dt.strftime("%Y-%m-%d"), dt.strftime("%d %b %Y")
    if period == "week":
        iso_year, iso_week, _ = dt.isocalendar()
        return f"{iso_year}-W{iso_week:02d}", f"Week {iso_week}, {iso_year}"
    if period == "year":
        return dt.strftime("%Y"), dt.strftime("%Y")
    # month
    return dt.strftime("%Y-%m"), dt.strftime("%b %Y")


@router.get("", response_model=DashboardSummary)
async def get_dashboard(
    period: Literal["day", "week", "month", "year"] = Query("month"),
    month: Optional[int] = Query(None, ge=1, le=12),
    year: Optional[int] = Query(None, ge=2000, le=2100),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    cache_key = f"dash:{user.id}:{period}:{month}:{year}"
    cached = cache_get(cache_key)
    if cached is not None:
        return cached

    now = datetime.now(timezone.utc)
    if month and year:
        now = now.replace(year=year, month=month, day=1)

    start_dt = period_start(now, period)
    end_dt = period_end(start_dt, period)

    # 1. Accounts total balance
    acc_res = await db.execute(select(PaymentMethod).where(PaymentMethod.user_id == user.id))
    accounts = acc_res.scalars().all()
    total_cash_balance = sum((Decimal(a.balance) for a in accounts), Decimal("0.00"))

    # 2. Investments summary & asset allocation
    inv_res = await db.execute(select(Investment).where(Investment.user_id == user.id))
    investments = inv_res.scalars().all()
    total_invested = Decimal("0.00")
    portfolio_value = Decimal("0.00")
    alloc_map: dict[str, Decimal] = defaultdict(lambda: Decimal("0.00"))

    for inv in investments:
        qty = Decimal(inv.quantity or 0)
        invested = (qty * Decimal(inv.avg_buy_price or 0)).quantize(Decimal("0.01"))
        current = (qty * Decimal(inv.current_price or 0)).quantize(Decimal("0.01"))
        total_invested += invested
        portfolio_value += current
        if current > 0:
            alloc_map[inv.asset_type] += current

    unrealized_pnl = (portfolio_value - total_invested).quantize(Decimal("0.01"))
    pnl_percent = round(float((unrealized_pnl / total_invested) * 100), 2) if total_invested > 0 else 0.0
    net_worth = (total_cash_balance + portfolio_value).quantize(Decimal("0.01"))

    asset_allocation = [
        AssetAllocation(
            asset_type=atype,
            value=val,
            percentage=round(float((val / portfolio_value) * 100), 1) if portfolio_value > 0 else 0.0,
        )
        for atype, val in sorted(alloc_map.items(), key=lambda item: item[1], reverse=True)
    ]

    # 3. Load lightweight transaction columns for period summary + timeline grouping
    all_tx_res = await db.execute(
        select(
            Transaction.amount,
            Transaction.type,
            Transaction.tx_date,
            Transaction.category_id,
            Category.name.label("category_name"),
        )
        .outerjoin(Category, Transaction.category_id == Category.id)
        .where(Transaction.user_id == user.id)
        .order_by(Transaction.tx_date.desc(), Transaction.created_at.desc())
    )
    all_tx_rows = all_tx_res.all()

    period_income = Decimal("0.00")
    period_expense = Decimal("0.00")
    prior_net = Decimal("0.00")
    all_txs_net = Decimal("0.00")
    cat_totals: dict[tuple, Decimal] = defaultdict(lambda: Decimal("0.00"))
    timeline_map: dict[str, dict] = {}

    for amt_raw, tx_type, raw_tx_date, cat_id, cat_name in all_tx_rows:
        tx_dt = raw_tx_date if raw_tx_date.tzinfo else raw_tx_date.replace(tzinfo=timezone.utc)
        amt = Decimal(amt_raw)

        if tx_type == "income":
            all_txs_net += amt
        elif tx_type == "expense":
            all_txs_net -= amt

        # Timeline bucket (day-wise, week-wise, monthly, yearly)
        b_key, b_label = bucket_key_and_label(tx_dt, period)
        if b_key not in timeline_map:
            timeline_map[b_key] = {
                "label": b_label,
                "income": Decimal("0.00"),
                "expense": Decimal("0.00"),
                "transfer": Decimal("0.00"),
            }
        if tx_type == "income":
            timeline_map[b_key]["income"] += amt
        elif tx_type == "expense":
            timeline_map[b_key]["expense"] += amt
        elif tx_type == "transfer":
            timeline_map[b_key]["transfer"] += amt

        # Current period vs prior periods (with upper bound so past month filters exclude future months)
        if start_dt <= tx_dt < end_dt:
            if tx_type == "income":
                period_income += amt
            elif tx_type == "expense":
                period_expense += amt
                cat_key = (cat_id, cat_name or "Uncategorized")
                cat_totals[cat_key] += amt
        elif tx_dt < start_dt:
            if tx_type == "income":
                prior_net += amt
            elif tx_type == "expense":
                prior_net -= amt

    initial_opening = (total_cash_balance - all_txs_net).quantize(Decimal("0.01"))
    carry_forward_balance = (initial_opening + prior_net).quantize(Decimal("0.01"))
    period_net = (period_income - period_expense).quantize(Decimal("0.01"))
    closing_balance = (carry_forward_balance + period_net).quantize(Decimal("0.01"))

    expense_breakdown = [
        CategoryBreakdown(
            category_id=cid,
            category_name=cname,
            amount=amt,
            percentage=round(float((amt / period_expense) * 100), 1) if period_expense > 0 else 0.0,
        )
        for (cid, cname), amt in sorted(cat_totals.items(), key=lambda item: item[1], reverse=True)
    ]

    # Compute carry-forward opening & closing balances chronologically across buckets
    running_bal = initial_opening
    chronological_buckets: list[TimelineBucket] = []
    for _, data in sorted(timeline_map.items(), key=lambda item: item[0]):
        net = (data["income"] - data["expense"]).quantize(Decimal("0.01"))
        opening = running_bal
        closing = (opening + net).quantize(Decimal("0.01"))
        running_bal = closing
        chronological_buckets.append(
            TimelineBucket(
                label=data["label"],
                opening_balance=opening,
                income=data["income"],
                expense=data["expense"],
                transfer=data["transfer"],
                net=net,
                closing_balance=closing,
            )
        )
    timeline = list(reversed(chronological_buckets))[:12]

    recent_res = await db.execute(
        select(Transaction)
        .options(
            selectinload(Transaction.category),
            selectinload(Transaction.payment_method),
            selectinload(Transaction.to_payment_method),
        )
        .where(Transaction.user_id == user.id)
        .order_by(Transaction.tx_date.desc(), Transaction.created_at.desc())
        .limit(8)
    )
    recent_transactions = [serialize_tx(tx) for tx in recent_res.scalars().all()]

    summary = DashboardSummary(
        period=period,
        net_worth=net_worth,
        total_cash_balance=total_cash_balance,
        portfolio_value=portfolio_value,
        total_invested=total_invested,
        unrealized_pnl=unrealized_pnl,
        pnl_percent=pnl_percent,
        carry_forward_balance=carry_forward_balance,
        monthly_income=period_income,
        monthly_expense=period_expense,
        monthly_net=period_net,
        closing_balance=closing_balance,
        expense_breakdown=expense_breakdown,
        asset_allocation=asset_allocation,
        timeline=timeline,
        recent_transactions=recent_transactions,
    )
    cache_set(cache_key, summary, ttl_seconds=20)
    return summary

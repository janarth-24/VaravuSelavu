import csv
import io
import json
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from typing import List, Literal, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import extract, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from auth import get_current_user, get_current_user_download
from cache import cache_get, cache_invalidate_prefix, cache_set
from database import get_db
from models import (
    FinancialHabit,
    HabitLog,
    PaymentMethod,
    SavingsChallenge,
    SavingsGoal,
    SavingsRecord,
    Transaction,
    User,
)
from schemas import (
    ConfirmSavingsSlotRequest,
    FinancialHabitCreate,
    FinancialHabitOut,
    FinancialHabitUpdate,
    HabitLogRequest,
    SavingsChallengeCreate,
    SavingsChallengeOut,
    SavingsChallengeUpdate,
    SavingsRecordOut,
    SmartRecommendationOut,
    SmartSavingsSummaryOut,
)

router = APIRouter(prefix="/api/v1/savings-hub", tags=["Smart Savings Hub"])

DEFAULT_HABITS = [
    ("Record daily expenses", "daily"),
    ("Save a fixed amount every day", "daily"),
    ("Avoid unnecessary purchases", "daily"),
    ("Stay within the daily budget", "daily"),
    ("Review weekly expenses", "weekly"),
    ("Review monthly savings", "monthly"),
    ("Avoid impulse purchases", "daily"),
]


def _parse_cfg(raw: Optional[str]) -> dict:
    if not raw:
        return {}
    try:
        return json.loads(raw)
    except Exception:
        return {}


def _compute_challenge_target(payload: SavingsChallengeCreate) -> tuple[Decimal, dict]:
    ctype = payload.challenge_type
    cfg: dict = {
        "start_date": datetime.now(timezone.utc).strftime("%Y-%m-%d"),
        "goal_id": str(payload.goal_id) if payload.goal_id else None,
    }
    if ctype == "365_day":
        total_slots = payload.total_slots or 365
        cfg["total_slots"] = total_slots
        if payload.mode == "custom" and payload.target_amount:
            target = Decimal(payload.target_amount)
            cfg["daily_amount"] = float(payload.daily_amount or (target / total_slots))
        else:
            # 365 * 366 / 2 = 66,795
            target = Decimal(total_slots * (total_slots + 1) // 2)
        return target.quantize(Decimal("0.01")), cfg

    if ctype == "100_box":
        total_slots = payload.total_slots or 100
        step = Decimal(payload.step_amount or 20)
        cfg["total_slots"] = total_slots
        cfg["step_amount"] = float(step)
        if payload.target_amount and payload.mode == "custom":
            target = Decimal(payload.target_amount)
        else:
            # step * n * (n + 1) / 2 => 20 * 100 * 101 / 2 = 101,000
            target = (step * Decimal(total_slots * (total_slots + 1) // 2)).quantize(Decimal("0.01"))
        return target, cfg

    if ctype == "100_day":
        total_slots = payload.total_slots or 100
        daily_amt = Decimal(payload.daily_amount or 50)
        cfg["total_slots"] = total_slots
        cfg["daily_amount"] = float(daily_amt)
        target = Decimal(payload.target_amount) if (payload.target_amount and payload.mode == "custom") else (daily_amt * total_slots)
        return target.quantize(Decimal("0.01")), cfg

    # digital_box
    cfg["min_amount"] = float(payload.min_amount or 10)
    cfg["max_amount"] = float(payload.max_amount or 500)
    cfg["total_slots"] = payload.total_slots or 30
    target = Decimal(payload.target_amount or 5000)
    return target.quantize(Decimal("0.01")), cfg


def _serialize_challenge(ch: SavingsChallenge, completed_slots: List[int]) -> SavingsChallengeOut:
    cfg = _parse_cfg(ch.config_json)
    target = Decimal(ch.target_amount or 0)
    saved = Decimal(ch.saved_amount or 0)
    pct = round(min(100.0, float((saved / target) * 100)), 2) if target > 0 else 0.0

    missed: List[int] = []
    start_str = cfg.get("start_date")
    total_slots = int(cfg.get("total_slots") or (365 if ch.challenge_type == "365_day" else 100))
    if ch.challenge_type in ("365_day", "100_day") and start_str:
        try:
            start_dt = datetime.fromisoformat(start_str).date()
            elapsed = min(total_slots, max(1, (datetime.now(timezone.utc).date() - start_dt).days + 1))
            done_set = set(completed_slots)
            missed = [d for d in range(1, elapsed) if d not in done_set]
        except Exception:
            missed = []

    return SavingsChallengeOut(
        id=ch.id,
        challenge_type=ch.challenge_type,
        title=ch.title,
        mode=ch.mode,
        status=ch.status,
        target_amount=target,
        saved_amount=saved,
        progress_percent=pct,
        completed_slots=sorted(completed_slots),
        missed_slots=missed[:60],
        config=cfg,
        created_at=ch.created_at,
    )


def _calc_habit_stats(habit: FinancialHabit, logs: List[HabitLog]) -> FinancialHabitOut:
    completed = sorted({l.log_date for l in logs if l.status == "completed"})
    skipped = sorted({l.log_date for l in logs if l.status == "skipped"})
    comp_set = set(completed)
    skip_set = set(skipped)

    today = datetime.now(timezone.utc).date()
    cur_streak = 0
    for offset in range(0, 366):
        d_str = (today - timedelta(days=offset)).strftime("%Y-%m-%d")
        if d_str in comp_set:
            cur_streak += 1
        elif d_str in skip_set or (offset == 0 and d_str not in comp_set):
            # Do not punish user if today isn't logged yet or day was skipped
            continue
        else:
            break

    longest = 0
    running = 0
    if completed:
        start_d = datetime.fromisoformat(completed[0]).date()
        span = min(400, (today - start_d).days + 1)
        for i in range(span):
            d_str = (start_d + timedelta(days=i)).strftime("%Y-%m-%d")
            if d_str in comp_set:
                running += 1
                longest = max(longest, running)
            elif d_str in skip_set:
                continue
            else:
                running = 0

    month_prefix = today.strftime("%Y-%m")
    month_done = sum(1 for d in completed if d.startswith(month_prefix))
    days_elapsed = max(1, today.day)
    monthly_pct = round(min(100.0, (month_done / days_elapsed) * 100), 1)

    return FinancialHabitOut(
        id=habit.id,
        title=habit.title,
        frequency=habit.frequency,
        status=habit.status,
        is_default=bool(habit.is_default),
        current_streak=cur_streak,
        longest_streak=max(longest, cur_streak),
        monthly_completion_percent=monthly_pct,
        completed_dates=completed,
        skipped_dates=skipped,
        created_at=habit.created_at,
    )


async def _ensure_default_habits(db: AsyncSession, user_id: UUID) -> None:
    existing = (
        await db.execute(select(FinancialHabit.id).where(FinancialHabit.user_id == user_id).limit(1))
    ).scalar_one_or_none()
    if existing is None:
        for title, freq in DEFAULT_HABITS:
            db.add(FinancialHabit(user_id=user_id, title=title, frequency=freq, is_default=True))
        await db.commit()


@router.get("/summary", response_model=SmartSavingsSummaryOut)
async def get_savings_summary(
    period: Literal["day", "week", "month", "year"] = Query("month"),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    cache_key = f"shub:{user.id}:{period}"
    cached = cache_get(cache_key)
    if cached is not None:
        return cached
    await _ensure_default_habits(db, user.id)
    now = datetime.now(timezone.utc)

    challenges = (
        await db.execute(
            select(SavingsChallenge)
            .options(selectinload(SavingsChallenge.records))
            .where(SavingsChallenge.user_id == user.id)
        )
    ).scalars().all()
    records = (
        await db.execute(
            select(SavingsRecord)
            .where(SavingsRecord.user_id == user.id, SavingsRecord.status == "confirmed")
            .order_by(SavingsRecord.saved_date.desc())
        )
    ).scalars().all()
    goals = (await db.execute(select(SavingsGoal).where(SavingsGoal.user_id == user.id))).scalars().all()
    habits = (
        await db.execute(
            select(FinancialHabit)
            .options(selectinload(FinancialHabit.logs))
            .where(FinancialHabit.user_id == user.id)
        )
    ).scalars().all()

    total_saved = sum((Decimal(r.amount) for r in records), Decimal("0.00"))
    today_start = now.replace(hour=0, minute=0, second=0, microsecond=0)
    week_start = today_start - timedelta(days=today_start.weekday())
    month_start = today_start.replace(day=1)
    year_start = today_start.replace(month=1, day=1)

    period_start = {"day": today_start, "week": week_start, "month": month_start, "year": year_start}[period]
    period_saved = sum((Decimal(r.amount) for r in records if r.saved_date >= period_start), Decimal("0.00"))
    weekly_saved = sum((Decimal(r.amount) for r in records if r.saved_date >= week_start), Decimal("0.00"))
    monthly_saved = sum((Decimal(r.amount) for r in records if r.saved_date >= month_start), Decimal("0.00"))

    active_challenges = sum(1 for c in challenges if c.status == "active")
    completed_challenges = sum(1 for c in challenges if c.status == "completed")
    remaining_target = sum(
        (max(Decimal("0.00"), Decimal(c.target_amount) - Decimal(c.saved_amount)) for c in challenges if c.status != "completed"),
        Decimal("0.00"),
    )

    # Savings streak (consecutive days with a confirmed record)
    rec_dates = {r.saved_date.strftime("%Y-%m-%d") for r in records}
    streak = 0
    for offset in range(0, 366):
        d_str = (now.date() - timedelta(days=offset)).strftime("%Y-%m-%d")
        if d_str in rec_dates:
            streak += 1
        elif offset == 0:
            continue
        else:
            break

    habit_stats = [_calc_habit_stats(h, h.logs) for h in habits]
    avg_habit_pct = round(sum(h.monthly_completion_percent for h in habit_stats) / len(habit_stats), 1) if habit_stats else 0.0

    # Budget-aware recommendation from this month's actual income & expenses
    m_inc = Decimal(
        (
            await db.execute(
                select(func.coalesce(func.sum(Transaction.amount), 0)).where(
                    Transaction.user_id == user.id,
                    Transaction.type == "income",
                    extract("month", Transaction.tx_date) == now.month,
                    extract("year", Transaction.tx_date) == now.year,
                )
            )
        ).scalar_one()
        or 0
    )
    m_exp = Decimal(
        (
            await db.execute(
                select(func.coalesce(func.sum(Transaction.amount), 0)).where(
                    Transaction.user_id == user.id,
                    Transaction.type == "expense",
                    extract("month", Transaction.tx_date) == now.month,
                    extract("year", Transaction.tx_date) == now.year,
                )
            )
        ).scalar_one()
        or 0
    )
    surplus = max(Decimal("0.00"), m_inc - m_exp)
    rec_monthly = (surplus * Decimal("0.30")).quantize(Decimal("0.01")) if surplus > 0 else Decimal("1500.00")
    rec_weekly = (rec_monthly / Decimal("4")).quantize(Decimal("0.01"))
    rec_daily = (rec_monthly / Decimal("30")).quantize(Decimal("0.01"))

    achievements: List[str] = []
    if total_saved >= 1000:
        achievements.append("First ₹1,000 Saved")
    if total_saved >= 10000:
        achievements.append("₹10,000 Savings Milestone")
    if streak >= 7:
        achievements.append("7-Day Savings Streak")
    if completed_challenges >= 1:
        achievements.append("Challenge Finisher")
    if avg_habit_pct >= 70:
        achievements.append("Consistent Habit Builder")

    ch_map = {c.id: c.title for c in challenges}
    goal_map = {g.id: g.name for g in goals}

    by_challenge = [
        {"title": c.title, "saved": float(c.saved_amount), "target": float(c.target_amount), "status": c.status}
        for c in challenges
    ]
    by_goal = [
        {"name": g.name, "saved": float(g.current_amount), "target": float(g.target_amount)}
        for g in goals
    ]

    # Monthly & weekly series
    monthly_buckets: dict[str, float] = {}
    weekly_buckets: dict[str, float] = {}
    for r in records:
        mk = r.saved_date.strftime("%Y-%m")
        wk = r.saved_date.strftime("%Y-W%W")
        monthly_buckets[mk] = monthly_buckets.get(mk, 0.0) + float(r.amount)
        weekly_buckets[wk] = weekly_buckets.get(wk, 0.0) + float(r.amount)

    recent_out = [
        SavingsRecordOut(
            id=r.id,
            challenge_id=r.challenge_id,
            challenge_title=ch_map.get(r.challenge_id) if r.challenge_id else None,
            goal_id=r.goal_id,
            goal_name=goal_map.get(r.goal_id) if r.goal_id else None,
            slot_index=r.slot_index,
            amount=r.amount,
            saved_date=r.saved_date,
            status=r.status,
            notes=r.notes,
            confirmed_at=r.confirmed_at,
        )
        for r in records[:25]
    ]

    result = SmartSavingsSummaryOut(
        period=period,
        total_saved=total_saved,
        period_saved=period_saved,
        weekly_saved=weekly_saved,
        monthly_saved=monthly_saved,
        active_challenges=active_challenges,
        completed_challenges=completed_challenges,
        total_goals=len(goals),
        remaining_target=remaining_target,
        current_streak=streak,
        habit_completion_percent=avg_habit_pct,
        achievements=achievements,
        recommendation=SmartRecommendationOut(
            suggested_daily=rec_daily,
            suggested_weekly=rec_weekly,
            suggested_monthly=rec_monthly,
            monthly_income=m_inc,
            monthly_expenses=m_exp,
            available_surplus=surplus,
            disclaimer="Estimates based on your logged monthly income and expenses, not guaranteed financial advice.",
        ),
        by_challenge=by_challenge,
        by_goal=by_goal,
        weekly_series=[{"label": k, "amount": v} for k, v in sorted(weekly_buckets.items())[-8:]],
        monthly_series=[{"label": k, "amount": v} for k, v in sorted(monthly_buckets.items())[-12:]],
        recent_records=recent_out,
    )
    return _cache_and_return_summary(cache_key, result)


def _cache_and_return_summary(key: str, val: SmartSavingsSummaryOut) -> SmartSavingsSummaryOut:
    cache_set(key, val, ttl_seconds=20)
    return val


@router.get("/challenges", response_model=List[SavingsChallengeOut])
async def list_challenges(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    rows = (
        await db.execute(
            select(SavingsChallenge)
            .options(selectinload(SavingsChallenge.records))
            .where(SavingsChallenge.user_id == user.id)
            .order_by(SavingsChallenge.created_at.desc())
        )
    ).scalars().all()
    return [
        _serialize_challenge(ch, [r.slot_index for r in ch.records if r.status == "confirmed" and r.slot_index is not None])
        for ch in rows
    ]


@router.post("/challenges", response_model=SavingsChallengeOut, status_code=status.HTTP_201_CREATED)
async def create_challenge(
    payload: SavingsChallengeCreate,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    target, cfg = _compute_challenge_target(payload)
    ch = SavingsChallenge(
        user_id=user.id,
        challenge_type=payload.challenge_type,
        title=payload.title.strip(),
        mode=payload.mode,
        status="active",
        target_amount=target,
        saved_amount=Decimal("0.00"),
        config_json=json.dumps(cfg),
    )
    db.add(ch)
    await db.commit()
    await db.refresh(ch)
    return _serialize_challenge(ch, [])


@router.patch("/challenges/{challenge_id}", response_model=SavingsChallengeOut)
async def update_challenge(
    challenge_id: UUID,
    payload: SavingsChallengeUpdate,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    ch = (
        await db.execute(
            select(SavingsChallenge)
            .options(selectinload(SavingsChallenge.records))
            .where(SavingsChallenge.id == challenge_id, SavingsChallenge.user_id == user.id)
        )
    ).scalar_one_or_none()
    if not ch:
        raise HTTPException(status_code=404, detail="Challenge not found")

    cfg = _parse_cfg(ch.config_json)
    if payload.status is not None:
        ch.status = payload.status
    if payload.target_amount is not None:
        ch.target_amount = payload.target_amount
    if payload.daily_amount is not None:
        cfg["daily_amount"] = float(payload.daily_amount)
    if payload.min_amount is not None:
        cfg["min_amount"] = float(payload.min_amount)
    if payload.max_amount is not None:
        cfg["max_amount"] = float(payload.max_amount)
    if payload.goal_id is not None:
        cfg["goal_id"] = str(payload.goal_id)
    ch.config_json = json.dumps(cfg)
    await db.commit()
    await db.refresh(ch)
    slots = [r.slot_index for r in ch.records if r.status == "confirmed" and r.slot_index is not None]
    return _serialize_challenge(ch, slots)


@router.delete("/challenges/{challenge_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_challenge(
    challenge_id: UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    ch = (
        await db.execute(select(SavingsChallenge).where(SavingsChallenge.id == challenge_id, SavingsChallenge.user_id == user.id))
    ).scalar_one_or_none()
    if not ch:
        raise HTTPException(status_code=404, detail="Challenge not found")
    await db.delete(ch)
    await db.commit()


@router.post("/challenges/{challenge_id}/confirm-slot", response_model=SavingsChallengeOut)
async def confirm_challenge_slot(
    challenge_id: UUID,
    payload: ConfirmSavingsSlotRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    ch = (
        await db.execute(
            select(SavingsChallenge)
            .options(selectinload(SavingsChallenge.records))
            .where(SavingsChallenge.id == challenge_id, SavingsChallenge.user_id == user.id)
        )
    ).scalar_one_or_none()
    if not ch:
        raise HTTPException(status_code=404, detail="Challenge not found")
    if ch.status == "paused":
        raise HTTPException(status_code=400, detail="Challenge is paused. Resume it before saving.")

    existing_slots = {r.slot_index for r in ch.records if r.status == "confirmed" and r.slot_index is not None}
    if payload.slot_index is not None and payload.slot_index in existing_slots:
        raise HTTPException(status_code=409, detail=f"Slot #{payload.slot_index} is already completed")

    now = datetime.now(timezone.utc)
    cfg = _parse_cfg(ch.config_json)
    linked_goal_id = payload.goal_id or (UUID(cfg["goal_id"]) if cfg.get("goal_id") else None)

    rec = SavingsRecord(
        user_id=user.id,
        challenge_id=ch.id,
        goal_id=linked_goal_id,
        slot_index=payload.slot_index,
        amount=payload.amount,
        saved_date=payload.saved_date or now,
        status="confirmed",
        notes=payload.notes or f"{ch.title} savings confirmed",
        confirmed_at=now,
    )
    db.add(rec)
    ch.saved_amount = Decimal(ch.saved_amount or 0) + Decimal(payload.amount)
    if ch.saved_amount >= Decimal(ch.target_amount or 0) and Decimal(ch.target_amount or 0) > 0:
        ch.status = "completed"

    # Optional goal link (self-reported by default unless user explicitly selects a PaymentMethod)
    if linked_goal_id:
        goal = (
            await db.execute(select(SavingsGoal).where(SavingsGoal.id == linked_goal_id, SavingsGoal.user_id == user.id))
        ).scalar_one_or_none()
        if goal:
            goal.current_amount = Decimal(goal.current_amount or 0) + Decimal(payload.amount)

    if payload.payment_method_id:
        acc = (
            await db.execute(
                select(PaymentMethod).where(PaymentMethod.id == payload.payment_method_id, PaymentMethod.user_id == user.id)
            )
        ).scalar_one_or_none()
        if not acc:
            raise HTTPException(status_code=404, detail="Selected payment account not found")
        acc.balance = Decimal(acc.balance) - Decimal(payload.amount)
        db.add(
            Transaction(
                user_id=user.id,
                amount=Decimal(payload.amount),
                type="expense",
                payment_method_id=acc.id,
                tx_date=payload.saved_date or now,
                notes=payload.notes or f"Savings Hub: {ch.title}",
            )
        )

    await db.commit()
    await db.refresh(ch)
    cache_invalidate_prefix(f"shub:{user.id}:")
    if payload.payment_method_id:
        cache_invalidate_prefix(f"dash:{user.id}:")
    slots = list(existing_slots) + ([payload.slot_index] if payload.slot_index is not None else [])
    return _serialize_challenge(ch, slots)


@router.get("/records", response_model=List[SavingsRecordOut])
async def list_savings_records(
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    records = (
        await db.execute(
            select(SavingsRecord)
            .where(SavingsRecord.user_id == user.id)
            .order_by(SavingsRecord.saved_date.desc())
            .offset(offset)
            .limit(limit)
        )
    ).scalars().all()
    challenges = (await db.execute(select(SavingsChallenge).where(SavingsChallenge.user_id == user.id))).scalars().all()
    goals = (await db.execute(select(SavingsGoal).where(SavingsGoal.user_id == user.id))).scalars().all()
    ch_map = {c.id: c.title for c in challenges}
    goal_map = {g.id: g.name for g in goals}
    return [
        SavingsRecordOut(
            id=r.id,
            challenge_id=r.challenge_id,
            challenge_title=ch_map.get(r.challenge_id) if r.challenge_id else None,
            goal_id=r.goal_id,
            goal_name=goal_map.get(r.goal_id) if r.goal_id else None,
            slot_index=r.slot_index,
            amount=r.amount,
            saved_date=r.saved_date,
            status=r.status,
            notes=r.notes,
            confirmed_at=r.confirmed_at,
        )
        for r in records
    ]


@router.get("/records/export/csv")
async def export_savings_csv(user: User = Depends(get_current_user_download), db: AsyncSession = Depends(get_db)):
    records = (
        await db.execute(
            select(SavingsRecord)
            .where(SavingsRecord.user_id == user.id)
            .order_by(SavingsRecord.saved_date.desc())
        )
    ).scalars().all()
    challenges = (await db.execute(select(SavingsChallenge).where(SavingsChallenge.user_id == user.id))).scalars().all()
    ch_map = {c.id: c.title for c in challenges}

    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["Date", "Challenge", "Slot", "Amount", "Status", "Notes"])
    for r in records:
        writer.writerow([
            r.saved_date.strftime("%Y-%m-%d"),
            ch_map.get(r.challenge_id, "Savings") if r.challenge_id else "Savings",
            r.slot_index or "",
            str(r.amount),
            r.status,
            r.notes or "",
        ])
    return Response(
        content=buf.getvalue(),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="varavuselavu-savings-report.csv"'},
    )


@router.get("/habits", response_model=List[FinancialHabitOut])
async def list_habits(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    await _ensure_default_habits(db, user.id)
    habits = (
        await db.execute(
            select(FinancialHabit)
            .options(selectinload(FinancialHabit.logs))
            .where(FinancialHabit.user_id == user.id)
            .order_by(FinancialHabit.created_at.asc())
        )
    ).scalars().all()
    return [_calc_habit_stats(h, h.logs) for h in habits]


@router.post("/habits", response_model=FinancialHabitOut, status_code=status.HTTP_201_CREATED)
async def create_habit(
    payload: FinancialHabitCreate,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    h = FinancialHabit(user_id=user.id, title=payload.title.strip(), frequency=payload.frequency, is_default=False)
    db.add(h)
    await db.commit()
    await db.refresh(h)
    return _calc_habit_stats(h, [])


@router.patch("/habits/{habit_id}", response_model=FinancialHabitOut)
async def update_habit(
    habit_id: UUID,
    payload: FinancialHabitUpdate,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    h = (
        await db.execute(
            select(FinancialHabit)
            .options(selectinload(FinancialHabit.logs))
            .where(FinancialHabit.id == habit_id, FinancialHabit.user_id == user.id)
        )
    ).scalar_one_or_none()
    if not h:
        raise HTTPException(status_code=404, detail="Habit not found")
    if payload.title is not None:
        h.title = payload.title.strip()
    if payload.frequency is not None:
        h.frequency = payload.frequency
    if payload.status is not None:
        h.status = payload.status
    await db.commit()
    await db.refresh(h)
    return _calc_habit_stats(h, h.logs)


@router.delete("/habits/{habit_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_habit(
    habit_id: UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    h = (
        await db.execute(select(FinancialHabit).where(FinancialHabit.id == habit_id, FinancialHabit.user_id == user.id))
    ).scalar_one_or_none()
    if not h:
        raise HTTPException(status_code=404, detail="Habit not found")
    await db.delete(h)
    await db.commit()


@router.post("/habits/{habit_id}/log", response_model=FinancialHabitOut)
async def log_habit(
    habit_id: UUID,
    payload: HabitLogRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    h = (
        await db.execute(
            select(FinancialHabit)
            .options(selectinload(FinancialHabit.logs))
            .where(FinancialHabit.id == habit_id, FinancialHabit.user_id == user.id)
        )
    ).scalar_one_or_none()
    if not h:
        raise HTTPException(status_code=404, detail="Habit not found")

    existing = next((l for l in h.logs if l.log_date == payload.log_date), None)
    if existing:
        existing.status = payload.status
    else:
        db.add(HabitLog(habit_id=h.id, user_id=user.id, log_date=payload.log_date, status=payload.status))
    await db.commit()

    refreshed = (
        await db.execute(
            select(FinancialHabit)
            .options(selectinload(FinancialHabit.logs))
            .where(FinancialHabit.id == habit_id, FinancialHabit.user_id == user.id)
        )
    ).scalar_one()
    return _calc_habit_stats(refreshed, refreshed.logs)

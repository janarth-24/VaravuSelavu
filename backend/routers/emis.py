import calendar
from datetime import datetime, timezone
from decimal import Decimal
from typing import List
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from auth import get_current_user
from cache import cache_invalidate_prefix
from database import get_db
from models import Category, EmiTracker, PaymentMethod, Transaction, User
from schemas import EmiCreate, EmiOut, EmiPayRequest

router = APIRouter(prefix="/api/v1/emis", tags=["EMIs"])


def _advance_one_month(date_str: str) -> str:
    try:
        dt = datetime.strptime(date_str[:10], "%Y-%m-%d")
        y, m, d = dt.year, dt.month + 1, dt.day
        if m > 12:
            m = 1
            y += 1
        max_day = calendar.monthrange(y, m)[1]
        return f"{y:04d}-{m:02d}-{min(d, max_day):02d}"
    except ValueError:
        return date_str


@router.get("", response_model=List[EmiOut])
async def list_emis(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    res = await db.execute(
        select(EmiTracker).where(EmiTracker.user_id == user.id).order_by(EmiTracker.next_due_date.asc())
    )
    return [EmiOut.model_validate(e) for e in res.scalars().all()]


@router.post("", response_model=EmiOut, status_code=status.HTTP_201_CREATED)
async def create_emi(
    payload: EmiCreate,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if payload.months_paid > payload.months_total:
        raise HTTPException(status_code=400, detail="Months paid cannot exceed total months")
    if payload.payment_method_id:
        acc = await db.execute(
            select(PaymentMethod).where(PaymentMethod.id == payload.payment_method_id, PaymentMethod.user_id == user.id)
        )
        if not acc.scalar_one_or_none():
            raise HTTPException(status_code=404, detail="Payment account not found")
    emi = EmiTracker(
        user_id=user.id,
        loan_name=payload.loan_name.strip(),
        monthly_amount=payload.monthly_amount,
        months_total=payload.months_total,
        months_paid=payload.months_paid,
        next_due_date=payload.next_due_date,
        payment_method_id=payload.payment_method_id,
        notes=payload.notes,
    )
    db.add(emi)
    await db.commit()
    await db.refresh(emi)
    return EmiOut.model_validate(emi)


@router.post("/{emi_id}/pay", response_model=EmiOut)
async def pay_emi(
    emi_id: UUID,
    payload: EmiPayRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(EmiTracker).where(EmiTracker.id == emi_id, EmiTracker.user_id == user.id))
    emi = res.scalar_one_or_none()
    if not emi:
        raise HTTPException(status_code=404, detail="EMI not found")
    if emi.months_paid >= emi.months_total:
        raise HTTPException(status_code=400, detail="This EMI is already fully paid")

    acc_id = payload.payment_method_id or emi.payment_method_id
    if not acc_id:
        first_acc = await db.execute(select(PaymentMethod).where(PaymentMethod.user_id == user.id).limit(1))
        acc = first_acc.scalar_one_or_none()
    else:
        acc_res = await db.execute(
            select(PaymentMethod).where(PaymentMethod.id == acc_id, PaymentMethod.user_id == user.id)
        )
        acc = acc_res.scalar_one_or_none()

    if not acc:
        raise HTTPException(status_code=404, detail="Payment account not found")

    cat_res = await db.execute(
        select(Category)
        .where(Category.user_id == user.id, Category.type == "expense", Category.name.ilike("%bill%"))
        .limit(1)
    )
    cat = cat_res.scalar_one_or_none()

    amt = Decimal(emi.monthly_amount)
    acc.balance = Decimal(acc.balance) - amt
    tx = Transaction(
        user_id=user.id,
        amount=amt,
        type="expense",
        category_id=cat.id if cat else None,
        payment_method_id=acc.id,
        tx_date=datetime.now(timezone.utc),
        notes=f"{emi.loan_name} EMI ({emi.months_paid + 1}/{emi.months_total})",
    )
    db.add(tx)

    emi.months_paid += 1
    if emi.months_paid < emi.months_total:
        emi.next_due_date = _advance_one_month(emi.next_due_date)

    await db.commit()
    await db.refresh(emi)
    cache_invalidate_prefix(f"dash:{user.id}:")
    cache_invalidate_prefix(f"shub:{user.id}:")
    return EmiOut.model_validate(emi)


@router.delete("/{emi_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_emi(
    emi_id: UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(EmiTracker).where(EmiTracker.id == emi_id, EmiTracker.user_id == user.id))
    emi = res.scalar_one_or_none()
    if not emi:
        raise HTTPException(status_code=404, detail="EMI not found")
    await db.delete(emi)
    await db.commit()

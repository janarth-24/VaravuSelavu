from datetime import datetime, timezone
from decimal import Decimal
from typing import List
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from auth import get_current_user
from database import get_db
from models import Debt, PaymentMethod, Transaction, User
from schemas import DebtCreate, DebtOut, DebtSettle

router = APIRouter(prefix="/api/v1/debts", tags=["Debts"])


@router.get("", response_model=List[DebtOut])
async def list_debts(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    res = await db.execute(select(Debt).where(Debt.user_id == user.id).order_by(Debt.created_at.desc()))
    return res.scalars().all()


@router.post("", response_model=DebtOut, status_code=status.HTTP_201_CREATED)
async def create_debt(
    payload: DebtCreate,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    debt = Debt(
        user_id=user.id,
        person_name=payload.person_name.strip(),
        direction=payload.direction,
        principal_amount=payload.principal_amount,
        remaining_amount=payload.principal_amount,
        due_date=payload.due_date.replace(tzinfo=None) if payload.due_date else None,
        notes=payload.notes,
    )
    db.add(debt)

    if payload.payment_method_id:
        acc_res = await db.execute(
            select(PaymentMethod).where(PaymentMethod.id == payload.payment_method_id, PaymentMethod.user_id == user.id)
        )
        acc = acc_res.scalar_one_or_none()
        if not acc:
            raise HTTPException(status_code=404, detail="Account not found")
        amt = Decimal(payload.principal_amount)
        if payload.direction == "lent":
            acc.balance = Decimal(acc.balance) - amt
            tx_type = "expense"
            note = f"Lent to {debt.person_name}"
        else:
            acc.balance = Decimal(acc.balance) + amt
            tx_type = "income"
            note = f"Borrowed from {debt.person_name}"
        db.add(
            Transaction(
                user_id=user.id,
                amount=amt,
                type=tx_type,
                payment_method_id=acc.id,
                tx_date=datetime.now(timezone.utc),
                notes=note,
            )
        )

    await db.commit()
    await db.refresh(debt)
    return debt


@router.post("/{debt_id}/settle", response_model=DebtOut)
async def settle_debt(
    debt_id: UUID,
    payload: DebtSettle,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(Debt).where(Debt.id == debt_id, Debt.user_id == user.id))
    debt = res.scalar_one_or_none()
    if not debt:
        raise HTTPException(status_code=404, detail="Debt record not found")

    pay_amt = min(Decimal(payload.amount), Decimal(debt.remaining_amount))
    debt.remaining_amount = max(Decimal("0.00"), Decimal(debt.remaining_amount) - pay_amt)

    if payload.payment_method_id and pay_amt > 0:
        acc_res = await db.execute(
            select(PaymentMethod).where(PaymentMethod.id == payload.payment_method_id, PaymentMethod.user_id == user.id)
        )
        acc = acc_res.scalar_one_or_none()
        if not acc:
            raise HTTPException(status_code=404, detail="Account not found")
        if debt.direction == "lent":
            acc.balance = Decimal(acc.balance) + pay_amt
            tx_type = "income"
            note = f"Debt Repaid by {debt.person_name}"
        else:
            acc.balance = Decimal(acc.balance) - pay_amt
            tx_type = "expense"
            note = f"Debt Paid to {debt.person_name}"
        db.add(
            Transaction(
                user_id=user.id,
                amount=pay_amt,
                type=tx_type,
                payment_method_id=acc.id,
                tx_date=datetime.now(timezone.utc),
                notes=note,
            )
        )

    await db.commit()
    await db.refresh(debt)
    return debt


@router.delete("/{debt_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_debt(
    debt_id: UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(Debt).where(Debt.id == debt_id, Debt.user_id == user.id))
    debt = res.scalar_one_or_none()
    if not debt:
        raise HTTPException(status_code=404, detail="Debt record not found")
    await db.delete(debt)
    await db.commit()

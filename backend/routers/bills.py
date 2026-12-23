from datetime import datetime, timezone
from decimal import Decimal
from typing import List
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from auth import get_current_user
from database import get_db
from models import BillReminder, PaymentMethod, Transaction, User
from schemas import BillReminderCreate, BillReminderOut
from seed import DEFAULT_CATEGORIES

router = APIRouter(prefix="/api/v1/bills", tags=["Bills"])


def serialize_bill(bill: BillReminder, now: datetime) -> BillReminderOut:
    paid = bill.last_paid_month == now.month and bill.last_paid_year == now.year
    return BillReminderOut(
        id=bill.id,
        title=bill.title,
        amount=bill.amount,
        due_day=bill.due_day,
        category_id=bill.category_id,
        category_name=bill.category.name if bill.category else None,
        payment_method_id=bill.payment_method_id,
        payment_method_name=bill.payment_method.name if bill.payment_method else None,
        is_paid_this_month=paid,
    )


@router.get("", response_model=List[BillReminderOut])
async def list_bills(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    now = datetime.now(timezone.utc)
    res = await db.execute(
        select(BillReminder)
        .options(selectinload(BillReminder.category), selectinload(BillReminder.payment_method))
        .where(BillReminder.user_id == user.id)
        .order_by(BillReminder.due_day)
    )
    return [serialize_bill(b, now) for b in res.scalars().all()]


@router.post("", response_model=BillReminderOut, status_code=status.HTTP_201_CREATED)
async def create_bill(
    payload: BillReminderCreate,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    bill = BillReminder(
        user_id=user.id,
        title=payload.title.strip(),
        amount=payload.amount,
        due_day=payload.due_day,
        category_id=payload.category_id,
        payment_method_id=payload.payment_method_id,
    )
    db.add(bill)
    await db.commit()
    res = await db.execute(
        select(BillReminder)
        .options(selectinload(BillReminder.category), selectinload(BillReminder.payment_method))
        .where(BillReminder.id == bill.id)
    )
    return serialize_bill(res.scalar_one(), datetime.now(timezone.utc))


@router.post("/{bill_id}/pay", response_model=BillReminderOut)
async def pay_bill(
    bill_id: UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(
        select(BillReminder)
        .options(selectinload(BillReminder.category), selectinload(BillReminder.payment_method))
        .where(BillReminder.id == bill_id, BillReminder.user_id == user.id)
    )
    bill = res.scalar_one_or_none()
    if not bill:
        raise HTTPException(status_code=404, detail="Bill reminder not found")

    now = datetime.now(timezone.utc)
    if bill.payment_method_id:
        acc_res = await db.execute(
            select(PaymentMethod).where(PaymentMethod.id == bill.payment_method_id, PaymentMethod.user_id == user.id)
        )
        acc = acc_res.scalar_one_or_none()
        if acc:
            acc.balance = Decimal(acc.balance) - Decimal(bill.amount)

    db.add(
        Transaction(
            user_id=user.id,
            amount=bill.amount,
            type="expense",
            category_id=bill.category_id,
            payment_method_id=bill.payment_method_id,
            tx_date=now,
            notes=f"Bill Paid: {bill.title}",
        )
    )
    bill.last_paid_month = now.month
    bill.last_paid_year = now.year
    await db.commit()
    await db.refresh(bill)
    return serialize_bill(bill, now)


@router.delete("/{bill_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_bill(
    bill_id: UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(BillReminder).where(BillReminder.id == bill_id, BillReminder.user_id == user.id))
    bill = res.scalar_one_or_none()
    if not bill:
        raise HTTPException(status_code=404, detail="Bill reminder not found")
    await db.delete(bill)
    await db.commit()

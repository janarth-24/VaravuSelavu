from typing import List
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from auth import get_current_user
from database import get_db
from models import PaymentMethod, User
from schemas import AccountCreate, AccountOut, AccountUpdate

router = APIRouter(prefix="/api/v1/accounts", tags=["Accounts"])


@router.get("", response_model=List[AccountOut])
async def list_accounts(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    result = await db.execute(
        select(PaymentMethod)
        .where(PaymentMethod.user_id == user.id)
        .order_by(PaymentMethod.name)
    )
    return result.scalars().all()


@router.post("", response_model=AccountOut, status_code=status.HTTP_201_CREATED)
async def create_account(
    payload: AccountCreate,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    account = PaymentMethod(
        user_id=user.id,
        name=payload.name.strip(),
        type=payload.type,
        balance=payload.balance,
        credit_limit=payload.credit_limit,
        statement_day=payload.statement_day,
        due_day=payload.due_day,
    )
    db.add(account)
    await db.commit()
    await db.refresh(account)
    return account


@router.patch("/{account_id}", response_model=AccountOut)
async def update_account(
    account_id: UUID,
    payload: AccountUpdate,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(PaymentMethod).where(PaymentMethod.id == account_id, PaymentMethod.user_id == user.id)
    )
    account = result.scalar_one_or_none()
    if not account:
        raise HTTPException(status_code=404, detail="Account not found")

    if payload.name is not None:
        account.name = payload.name.strip()
    if payload.type is not None:
        account.type = payload.type
    if payload.balance is not None:
        account.balance = payload.balance
    if payload.credit_limit is not None:
        account.credit_limit = payload.credit_limit
    if payload.statement_day is not None:
        account.statement_day = payload.statement_day
    if payload.due_day is not None:
        account.due_day = payload.due_day

    await db.commit()
    await db.refresh(account)
    return account


@router.delete("/{account_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_account(
    account_id: UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(PaymentMethod).where(PaymentMethod.id == account_id, PaymentMethod.user_id == user.id)
    )
    account = result.scalar_one_or_none()
    if not account:
        raise HTTPException(status_code=404, detail="Account not found")
    await db.delete(account)
    await db.commit()

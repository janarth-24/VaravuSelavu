from datetime import datetime, timezone
from decimal import Decimal
from typing import List
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from auth import get_current_user
from database import get_db
from models import PaymentMethod, SavingsGoal, Transaction, User
from schemas import GoalContribute, GoalCreate, GoalOut

router = APIRouter(prefix="/api/v1/goals", tags=["Goals"])


@router.get("", response_model=List[GoalOut])
async def list_goals(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    res = await db.execute(
        select(SavingsGoal).where(SavingsGoal.user_id == user.id).order_by(SavingsGoal.created_at.desc())
    )
    return res.scalars().all()


@router.post("", response_model=GoalOut, status_code=status.HTTP_201_CREATED)
async def create_goal(
    payload: GoalCreate,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    goal = SavingsGoal(
        user_id=user.id,
        name=payload.name.strip(),
        target_amount=payload.target_amount,
        current_amount=payload.current_amount,
        target_date=payload.target_date.replace(tzinfo=None) if payload.target_date else None,
    )
    db.add(goal)
    await db.commit()
    await db.refresh(goal)
    return goal


@router.post("/{goal_id}/contribute", response_model=GoalOut)
async def contribute_goal(
    goal_id: UUID,
    payload: GoalContribute,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(SavingsGoal).where(SavingsGoal.id == goal_id, SavingsGoal.user_id == user.id))
    goal = res.scalar_one_or_none()
    if not goal:
        raise HTTPException(status_code=404, detail="Savings goal not found")

    amt = Decimal(payload.amount)
    goal.current_amount = Decimal(goal.current_amount) + amt

    if payload.payment_method_id:
        acc_res = await db.execute(
            select(PaymentMethod).where(
                PaymentMethod.id == payload.payment_method_id,
                PaymentMethod.user_id == user.id,
            )
        )
        acc = acc_res.scalar_one_or_none()
        if not acc:
            raise HTTPException(status_code=404, detail="Account not found")
        acc.balance = Decimal(acc.balance) - amt
        db.add(
            Transaction(
                user_id=user.id,
                amount=amt,
                type="expense",
                payment_method_id=acc.id,
                tx_date=datetime.now(timezone.utc),
                notes=f"Goal Savings: {goal.name}",
            )
        )

    await db.commit()
    await db.refresh(goal)
    return goal


@router.delete("/{goal_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_goal(
    goal_id: UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(SavingsGoal).where(SavingsGoal.id == goal_id, SavingsGoal.user_id == user.id))
    goal = res.scalar_one_or_none()
    if not goal:
        raise HTTPException(status_code=404, detail="Savings goal not found")
    await db.delete(goal)
    await db.commit()

from datetime import datetime, timezone
from decimal import Decimal
from typing import List, Optional
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import extract, func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from auth import get_current_user
from database import get_db
from models import Budget, Category, Transaction, User
from schemas import BudgetCreate, BudgetOut

router = APIRouter(prefix="/api/v1/budgets", tags=["Budgets"])


@router.get("", response_model=List[BudgetOut])
async def list_budgets(
    month: Optional[int] = Query(None, ge=1, le=12),
    year: Optional[int] = Query(None, ge=2000, le=2100),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    now = datetime.now(timezone.utc)
    m = month or now.month
    y = year or now.year

    budgets_res = await db.execute(
        select(Budget)
        .options(selectinload(Budget.category))
        .where(Budget.user_id == user.id, Budget.month == m, Budget.year == y)
    )
    budgets = budgets_res.scalars().all()

    spent_res = await db.execute(
        select(Transaction.category_id, func.coalesce(func.sum(Transaction.amount), 0))
        .where(
            Transaction.user_id == user.id,
            Transaction.type == "expense",
            extract("month", Transaction.tx_date) == m,
            extract("year", Transaction.tx_date) == y,
        )
        .group_by(Transaction.category_id)
    )
    spent_map = {row[0]: Decimal(row[1]) for row in spent_res.all()}

    return [
        BudgetOut(
            id=b.id,
            category_id=b.category_id,
            category_name=b.category.name if b.category else "Unknown",
            category_icon=b.category.icon_name if b.category else None,
            limit_amount=b.limit_amount,
            spent_amount=spent_map.get(b.category_id, Decimal("0.00")),
            month=b.month,
            year=b.year,
        )
        for b in budgets
    ]


@router.post("", response_model=BudgetOut, status_code=status.HTTP_201_CREATED)
async def upsert_budget(
    payload: BudgetCreate,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    cat_res = await db.execute(
        select(Category).where(Category.id == payload.category_id, Category.user_id == user.id)
    )
    cat = cat_res.scalar_one_or_none()
    if not cat:
        raise HTTPException(status_code=404, detail="Category not found")

    existing_res = await db.execute(
        select(Budget).where(
            Budget.user_id == user.id,
            Budget.category_id == payload.category_id,
            Budget.month == payload.month,
            Budget.year == payload.year,
        )
    )
    budget = existing_res.scalar_one_or_none()
    if budget:
        budget.limit_amount = payload.limit_amount
    else:
        budget = Budget(
            user_id=user.id,
            category_id=payload.category_id,
            limit_amount=payload.limit_amount,
            month=payload.month,
            year=payload.year,
        )
        db.add(budget)

    await db.commit()
    await db.refresh(budget)

    spent_res = await db.execute(
        select(func.coalesce(func.sum(Transaction.amount), 0)).where(
            Transaction.user_id == user.id,
            Transaction.type == "expense",
            Transaction.category_id == payload.category_id,
            extract("month", Transaction.tx_date) == payload.month,
            extract("year", Transaction.tx_date) == payload.year,
        )
    )
    spent = Decimal(spent_res.scalar_one() or 0)

    return BudgetOut(
        id=budget.id,
        category_id=budget.category_id,
        category_name=cat.name,
        category_icon=cat.icon_name,
        limit_amount=budget.limit_amount,
        spent_amount=spent,
        month=budget.month,
        year=budget.year,
    )


@router.delete("/{budget_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_budget(
    budget_id: UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(select(Budget).where(Budget.id == budget_id, Budget.user_id == user.id))
    budget = res.scalar_one_or_none()
    if not budget:
        raise HTTPException(status_code=404, detail="Budget not found")
    await db.delete(budget)
    await db.commit()

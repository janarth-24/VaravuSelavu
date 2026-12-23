import csv
import io
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from typing import List, Literal, Optional
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import extract, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from auth import get_current_user, get_current_user_download
from database import get_db
from models import Category, PaymentMethod, Transaction, User
from schemas import TransactionCreate, TransactionOut

router = APIRouter(prefix="/api/v1/transactions", tags=["Transactions"])


def serialize_tx(tx: Transaction) -> TransactionOut:
    return TransactionOut(
        id=tx.id,
        amount=tx.amount,
        type=tx.type,
        category_id=tx.category_id,
        category_name=tx.category.name if tx.category else ("Transfer" if tx.type == "transfer" else None),
        category_icon=tx.category.icon_name if tx.category else ("repeat" if tx.type == "transfer" else None),
        payment_method_id=tx.payment_method_id,
        payment_method_name=tx.payment_method.name if tx.payment_method else None,
        to_payment_method_id=tx.to_payment_method_id,
        to_payment_method_name=tx.to_payment_method.name if tx.to_payment_method else None,
        tx_date=tx.tx_date,
        notes=tx.notes,
        created_at=tx.created_at,
    )


@router.get("", response_model=List[TransactionOut])
async def list_transactions(
    type: Optional[str] = Query(None, pattern="^(income|expense|transfer)$"),
    period: Optional[Literal["day", "week", "month", "year"]] = Query(None),
    month: Optional[int] = Query(None, ge=1, le=12),
    year: Optional[int] = Query(None, ge=2000, le=2100),
    start_date: Optional[str] = Query(None),
    end_date: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
    account_id: Optional[UUID] = None,
    limit: int = Query(100, ge=1, le=500),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    stmt = _build_tx_query(
        user_id=user.id,
        type=type,
        period=period,
        month=month,
        year=year,
        start_date=start_date,
        end_date=end_date,
        search=search,
        account_id=account_id,
    ).limit(limit)
    result = await db.execute(stmt)
    return [serialize_tx(tx) for tx in result.scalars().all()]


def _build_tx_query(
    user_id: UUID,
    type: Optional[str] = None,
    period: Optional[str] = None,
    month: Optional[int] = None,
    year: Optional[int] = None,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    search: Optional[str] = None,
    account_id: Optional[UUID] = None,
):
    stmt = (
        select(Transaction)
        .options(
            selectinload(Transaction.category),
            selectinload(Transaction.payment_method),
            selectinload(Transaction.to_payment_method),
        )
        .where(Transaction.user_id == user_id)
    )
    if type:
        stmt = stmt.where(Transaction.type == type)
    if period:
        now = datetime.now(timezone.utc)
        if period == "day":
            start = now.replace(hour=0, minute=0, second=0, microsecond=0)
        elif period == "week":
            start = (now - timedelta(days=now.weekday())).replace(hour=0, minute=0, second=0, microsecond=0)
        elif period == "month":
            start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
        else:
            start = now.replace(month=1, day=1, hour=0, minute=0, second=0, microsecond=0)
        stmt = stmt.where(Transaction.tx_date >= start)
    if start_date:
        try:
            sd = datetime.fromisoformat(start_date).replace(tzinfo=timezone.utc)
            stmt = stmt.where(Transaction.tx_date >= sd)
        except ValueError:
            pass
    if end_date:
        try:
            ed = datetime.fromisoformat(end_date).replace(hour=23, minute=59, second=59, tzinfo=timezone.utc)
            stmt = stmt.where(Transaction.tx_date <= ed)
        except ValueError:
            pass
    if search and search.strip():
        q = f"%{search.strip()}%"
        stmt = stmt.outerjoin(Category, Transaction.category_id == Category.id).where(
            Transaction.notes.ilike(q) | Category.name.ilike(q)
        )
    if month:
        stmt = stmt.where(extract("month", Transaction.tx_date) == month)
    if year:
        stmt = stmt.where(extract("year", Transaction.tx_date) == year)
    if account_id:
        stmt = stmt.where(
            (Transaction.payment_method_id == account_id)
            | (Transaction.to_payment_method_id == account_id)
        )
    return stmt.order_by(Transaction.tx_date.desc(), Transaction.created_at.desc())


@router.post("", response_model=TransactionOut, status_code=status.HTTP_201_CREATED)
async def create_transaction(
    payload: TransactionCreate,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    src_res = await db.execute(
        select(PaymentMethod).where(PaymentMethod.id == payload.payment_method_id, PaymentMethod.user_id == user.id)
    )
    src_account = src_res.scalar_one_or_none()
    if not src_account:
        raise HTTPException(status_code=404, detail="Source account not found")

    dst_account = None
    if payload.type == "transfer":
        if not payload.to_payment_method_id:
            raise HTTPException(status_code=400, detail="Destination account is required for transfers")
        if payload.to_payment_method_id == payload.payment_method_id:
            raise HTTPException(status_code=400, detail="Source and destination accounts must be different")
        dst_res = await db.execute(
            select(PaymentMethod).where(
                PaymentMethod.id == payload.to_payment_method_id,
                PaymentMethod.user_id == user.id,
            )
        )
        dst_account = dst_res.scalar_one_or_none()
        if not dst_account:
            raise HTTPException(status_code=404, detail="Destination account not found")
    else:
        if payload.category_id:
            cat_res = await db.execute(
                select(Category).where(Category.id == payload.category_id, Category.user_id == user.id)
            )
            if not cat_res.scalar_one_or_none():
                raise HTTPException(status_code=404, detail="Category not found")

    amount = Decimal(payload.amount)
    if payload.type == "income":
        src_account.balance = Decimal(src_account.balance) + amount
    elif payload.type == "expense":
        src_account.balance = Decimal(src_account.balance) - amount
    elif payload.type == "transfer":
        src_account.balance = Decimal(src_account.balance) - amount
        dst_account.balance = Decimal(dst_account.balance) + amount

    tx = Transaction(
        user_id=user.id,
        amount=amount,
        type=payload.type,
        category_id=None if payload.type == "transfer" else payload.category_id,
        payment_method_id=payload.payment_method_id,
        to_payment_method_id=payload.to_payment_method_id if payload.type == "transfer" else None,
        tx_date=payload.tx_date,
        notes=payload.notes,
    )
    db.add(tx)
    await db.commit()

    # Reload with relationships
    res = await db.execute(
        select(Transaction)
        .options(
            selectinload(Transaction.category),
            selectinload(Transaction.payment_method),
            selectinload(Transaction.to_payment_method),
        )
        .where(Transaction.id == tx.id)
    )
    return serialize_tx(res.scalar_one())


@router.delete("/{transaction_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_transaction(
    transaction_id: UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(
        select(Transaction)
        .options(selectinload(Transaction.payment_method), selectinload(Transaction.to_payment_method))
        .where(Transaction.id == transaction_id, Transaction.user_id == user.id)
    )
    tx = res.scalar_one_or_none()
    if not tx:
        raise HTTPException(status_code=404, detail="Transaction not found")

    amount = Decimal(tx.amount)
    if tx.type == "income" and tx.payment_method:
        tx.payment_method.balance = Decimal(tx.payment_method.balance) - amount
    elif tx.type == "expense" and tx.payment_method:
        tx.payment_method.balance = Decimal(tx.payment_method.balance) + amount
    elif tx.type == "transfer":
        if tx.payment_method:
            tx.payment_method.balance = Decimal(tx.payment_method.balance) + amount
        if tx.to_payment_method:
            tx.to_payment_method.balance = Decimal(tx.to_payment_method.balance) - amount

    await db.delete(tx)
    await db.commit()


@router.get("/export/csv")
async def export_transactions_csv(
    type: Optional[str] = Query(None, pattern="^(income|expense|transfer)$"),
    period: Optional[Literal["day", "week", "month", "year"]] = Query(None),
    start_date: Optional[str] = Query(None),
    end_date: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
    user: User = Depends(get_current_user_download),
    db: AsyncSession = Depends(get_db),
):
    stmt = _build_tx_query(
        user_id=user.id,
        type=type,
        period=period,
        start_date=start_date,
        end_date=end_date,
        search=search,
    )
    result = await db.execute(stmt)
    rows = result.scalars().all()

    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["Date", "Type", "Category", "From Account", "To Account", "Amount", "Notes"])
    for tx in rows:
        writer.writerow([
            tx.tx_date.strftime("%Y-%m-%d"),
            tx.type,
            tx.category.name if tx.category else ("Transfer" if tx.type == "transfer" else ""),
            tx.payment_method.name if tx.payment_method else "",
            tx.to_payment_method.name if tx.to_payment_method else "",
            str(tx.amount),
            tx.notes or "",
        ])

    return Response(
        content=buf.getvalue(),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="money-tracker-transactions.csv"'},
    )

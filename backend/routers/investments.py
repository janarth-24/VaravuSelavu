import csv
import io
from datetime import datetime, timezone
from decimal import Decimal
from typing import List, Optional
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from auth import get_current_user, get_current_user_download
from database import get_db
from models import Investment, InvestmentTransaction, PaymentMethod, Transaction, User
from schemas import (
    InvestmentCreate,
    InvestmentOut,
    InvestmentTxCreate,
    InvestmentTxOut,
    InvestmentUpdate,
)

router = APIRouter(prefix="/api/v1/investments", tags=["Investments"])


def serialize_investment(inv: Investment) -> InvestmentOut:
    qty = Decimal(inv.quantity or 0)
    avg_price = Decimal(inv.avg_buy_price or 0)
    cur_price = Decimal(inv.current_price or 0)
    invested_value = (qty * avg_price).quantize(Decimal("0.01"))
    current_value = (qty * cur_price).quantize(Decimal("0.01"))
    unrealized_pnl = (current_value - invested_value).quantize(Decimal("0.01"))
    pnl_percent = float((unrealized_pnl / invested_value) * 100) if invested_value > 0 else 0.0
    return InvestmentOut(
        id=inv.id,
        name=inv.name,
        symbol=inv.symbol,
        asset_type=inv.asset_type,
        quantity=qty,
        avg_buy_price=avg_price,
        current_price=cur_price,
        invested_value=invested_value,
        current_value=current_value,
        unrealized_pnl=unrealized_pnl,
        pnl_percent=round(pnl_percent, 2),
        interest_rate=inv.interest_rate,
        maturity_date=inv.maturity_date,
        notes=inv.notes,
        created_at=inv.created_at,
        updated_at=inv.updated_at,
    )


def serialize_inv_tx(tx: InvestmentTransaction) -> InvestmentTxOut:
    return InvestmentTxOut(
        id=tx.id,
        investment_id=tx.investment_id,
        investment_name=tx.investment.name if tx.investment else "Unknown",
        investment_symbol=tx.investment.symbol if tx.investment else None,
        payment_method_id=tx.payment_method_id,
        payment_method_name=tx.payment_method.name if tx.payment_method else None,
        action=tx.action,
        quantity=tx.quantity,
        price_per_unit=tx.price_per_unit,
        total_amount=tx.total_amount,
        tx_date=tx.tx_date,
        notes=tx.notes,
        created_at=tx.created_at,
    )


@router.get("", response_model=List[InvestmentOut])
async def list_investments(user: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    res = await db.execute(
        select(Investment)
        .where(Investment.user_id == user.id)
        .order_by(Investment.created_at.desc())
    )
    return [serialize_investment(inv) for inv in res.scalars().all()]


@router.post("", response_model=InvestmentOut, status_code=status.HTTP_201_CREATED)
async def create_investment(
    payload: InvestmentCreate,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if payload.current_price is not None:
        current_price = payload.current_price
    elif payload.returns_amount is not None and payload.quantity > 0:
        computed = Decimal(payload.avg_buy_price) + (Decimal(payload.returns_amount) / Decimal(payload.quantity))
        current_price = max(Decimal("0.00"), computed.quantize(Decimal("0.01")))
    else:
        current_price = payload.avg_buy_price

    inv = Investment(
        user_id=user.id,
        name=payload.name.strip(),
        symbol=payload.symbol.strip().upper() if payload.symbol else None,
        asset_type=payload.asset_type,
        quantity=payload.quantity,
        avg_buy_price=payload.avg_buy_price,
        current_price=current_price,
        interest_rate=payload.interest_rate,
        maturity_date=payload.maturity_date.replace(tzinfo=None) if payload.maturity_date else None,
        notes=payload.notes,
    )
    db.add(inv)
    await db.flush()

    total_cost = (Decimal(payload.quantity) * Decimal(payload.avg_buy_price)).quantize(Decimal("0.01"))
    if payload.quantity > 0 and total_cost > 0:
        if payload.payment_method_id:
            acc_res = await db.execute(
                select(PaymentMethod).where(
                    PaymentMethod.id == payload.payment_method_id,
                    PaymentMethod.user_id == user.id,
                )
            )
            account = acc_res.scalar_one_or_none()
            if not account:
                raise HTTPException(status_code=404, detail="Payment account not found")
            account.balance = Decimal(account.balance) - total_cost

        db.add(
            InvestmentTransaction(
                user_id=user.id,
                investment_id=inv.id,
                payment_method_id=payload.payment_method_id,
                action="buy",
                quantity=payload.quantity,
                price_per_unit=payload.avg_buy_price,
                total_amount=total_cost,
                tx_date=datetime.now(timezone.utc),
                notes="Initial holding",
            )
        )
        db.add(
            Transaction(
                user_id=user.id,
                amount=total_cost,
                type="expense",
                payment_method_id=payload.payment_method_id,
                tx_date=datetime.now(timezone.utc),
                notes=f"Investment Buy: {inv.name}",
            )
        )

    if payload.returns_amount is not None and Decimal(payload.returns_amount) != 0:
        ret = Decimal(payload.returns_amount).quantize(Decimal("0.01"))
        db.add(
            Transaction(
                user_id=user.id,
                amount=abs(ret),
                type="income" if ret > 0 else "expense",
                payment_method_id=None,
                tx_date=datetime.now(timezone.utc),
                notes=f"Investment Return: {inv.name}",
            )
        )

    await db.commit()
    await db.refresh(inv)
    return serialize_investment(inv)


@router.patch("/{investment_id}", response_model=InvestmentOut)
async def update_investment(
    investment_id: UUID,
    payload: InvestmentUpdate,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(
        select(Investment).where(Investment.id == investment_id, Investment.user_id == user.id)
    )
    inv = res.scalar_one_or_none()
    if not inv:
        raise HTTPException(status_code=404, detail="Investment not found")

    if payload.name is not None:
        inv.name = payload.name.strip()
    if payload.symbol is not None:
        inv.symbol = payload.symbol.strip().upper() or None
    if payload.asset_type is not None:
        inv.asset_type = payload.asset_type
    if payload.current_price is not None:
        inv.current_price = payload.current_price
    elif payload.returns_amount is not None:
        qty = Decimal(inv.quantity or 0)
        if qty <= 0:
            raise HTTPException(status_code=400, detail="Cannot set returns amount when quantity is zero")
        old_returns = (qty * Decimal(inv.current_price or 0)) - (qty * Decimal(inv.avg_buy_price or 0))
        new_returns = Decimal(payload.returns_amount)
        delta = (new_returns - old_returns).quantize(Decimal("0.01"))
        computed = Decimal(inv.avg_buy_price) + (new_returns / qty)
        inv.current_price = max(Decimal("0.00"), computed.quantize(Decimal("0.01")))
        if delta != 0:
            db.add(
                Transaction(
                    user_id=user.id,
                    amount=abs(delta),
                    type="income" if delta > 0 else "expense",
                    payment_method_id=None,
                    tx_date=datetime.now(timezone.utc),
                    notes=f"Investment Return: {inv.name}",
                )
            )
    if payload.notes is not None:
        inv.notes = payload.notes

    await db.commit()
    await db.refresh(inv)
    return serialize_investment(inv)


@router.delete("/{investment_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_investment(
    investment_id: UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(
        select(Investment).where(Investment.id == investment_id, Investment.user_id == user.id)
    )
    inv = res.scalar_one_or_none()
    if not inv:
        raise HTTPException(status_code=404, detail="Investment not found")
    await db.delete(inv)
    await db.commit()


@router.get("/transactions", response_model=List[InvestmentTxOut])
async def list_investment_transactions(
    investment_id: Optional[UUID] = None,
    limit: int = Query(100, ge=1, le=500),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    stmt = (
        select(InvestmentTransaction)
        .options(
            selectinload(InvestmentTransaction.investment),
            selectinload(InvestmentTransaction.payment_method),
        )
        .where(InvestmentTransaction.user_id == user.id)
    )
    if investment_id:
        stmt = stmt.where(InvestmentTransaction.investment_id == investment_id)
    stmt = stmt.order_by(InvestmentTransaction.tx_date.desc(), InvestmentTransaction.created_at.desc()).limit(limit)
    res = await db.execute(stmt)
    return [serialize_inv_tx(tx) for tx in res.scalars().all()]


@router.post("/transactions", response_model=InvestmentTxOut, status_code=status.HTTP_201_CREATED)
async def record_investment_transaction(
    payload: InvestmentTxCreate,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    inv_res = await db.execute(
        select(Investment).where(Investment.id == payload.investment_id, Investment.user_id == user.id)
    )
    inv = inv_res.scalar_one_or_none()
    if not inv:
        raise HTTPException(status_code=404, detail="Investment not found")

    account = None
    if payload.payment_method_id:
        acc_res = await db.execute(
            select(PaymentMethod).where(
                PaymentMethod.id == payload.payment_method_id,
                PaymentMethod.user_id == user.id,
            )
        )
        account = acc_res.scalar_one_or_none()
        if not account:
            raise HTTPException(status_code=404, detail="Payment account not found")

    qty = Decimal(payload.quantity)
    price = Decimal(payload.price_per_unit)
    total = Decimal(payload.total_amount) if payload.total_amount is not None else (qty * price).quantize(Decimal("0.01"))

    if total <= 0:
        raise HTTPException(status_code=400, detail="Total amount must be greater than zero")

    cur_qty = Decimal(inv.quantity)
    cur_avg = Decimal(inv.avg_buy_price)

    if payload.action == "buy":
        if qty <= 0:
            raise HTTPException(status_code=400, detail="Quantity must be greater than zero for buy")
        new_qty = cur_qty + qty
        new_cost = (cur_qty * cur_avg) + total
        inv.quantity = new_qty
        inv.avg_buy_price = (new_cost / new_qty).quantize(Decimal("0.01")) if new_qty > 0 else Decimal("0.00")
        if price > 0:
            inv.current_price = price
        if account:
            account.balance = Decimal(account.balance) - total
    elif payload.action == "sell":
        if qty <= 0:
            raise HTTPException(status_code=400, detail="Quantity must be greater than zero for sell")
        if qty > cur_qty:
            raise HTTPException(status_code=400, detail="Cannot sell more quantity than currently held")
        inv.quantity = cur_qty - qty
        if price > 0:
            inv.current_price = price
        if account:
            account.balance = Decimal(account.balance) + total
    elif payload.action == "dividend":
        if account:
            account.balance = Decimal(account.balance) + total

    tx = InvestmentTransaction(
        user_id=user.id,
        investment_id=inv.id,
        payment_method_id=payload.payment_method_id,
        action=payload.action,
        quantity=qty,
        price_per_unit=price,
        total_amount=total,
        tx_date=payload.tx_date,
        notes=payload.notes,
    )
    db.add(tx)
    db.add(
        Transaction(
            user_id=user.id,
            amount=total,
            type="expense" if payload.action == "buy" else "income",
            payment_method_id=payload.payment_method_id,
            tx_date=payload.tx_date,
            notes=f"Investment {payload.action.title()}: {inv.name}",
        )
    )
    await db.commit()

    res = await db.execute(
        select(InvestmentTransaction)
        .options(
            selectinload(InvestmentTransaction.investment),
            selectinload(InvestmentTransaction.payment_method),
        )
        .where(InvestmentTransaction.id == tx.id)
    )
    return serialize_inv_tx(res.scalar_one())


@router.get("/export/csv")
async def export_investments_csv(
    user: User = Depends(get_current_user_download),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(
        select(Investment)
        .where(Investment.user_id == user.id)
        .order_by(Investment.created_at.desc())
    )
    items = [serialize_investment(inv) for inv in res.scalars().all()]

    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(
        ["Name", "Symbol", "Type", "Quantity", "Avg Buy Price", "Current Price", "Invested", "Current Value", "P&L", "Return %"]
    )
    for inv in items:
        writer.writerow([
            inv.name,
            inv.symbol or "",
            inv.asset_type,
            str(inv.quantity),
            str(inv.avg_buy_price),
            str(inv.current_price),
            str(inv.invested_value),
            str(inv.current_value),
            str(inv.unrealized_pnl),
            str(inv.pnl_percent),
        ])

    return Response(
        content=buf.getvalue(),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="money-tracker-investments.csv"'},
    )

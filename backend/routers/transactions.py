import csv
import io
import re
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from typing import List, Literal, Optional
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import extract, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from auth import get_current_user, get_current_user_download
from cache import cache_invalidate_prefix
from database import get_db
from models import Category, PaymentMethod, Transaction, User
from schemas import CsvImportOut, CsvImportRequest, ParseTextOut, ParseTextRequest, TransactionCreate, TransactionOut, TransactionUpdate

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
    offset: int = Query(0, ge=0),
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
    ).offset(offset).limit(limit)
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
    cache_invalidate_prefix(f"dash:{user.id}:")
    cache_invalidate_prefix(f"shub:{user.id}:")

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


@router.put("/{transaction_id}", response_model=TransactionOut)
async def update_transaction(
    transaction_id: UUID,
    payload: TransactionUpdate,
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

    old_amt = Decimal(tx.amount)
    if tx.type == "income" and tx.payment_method:
        tx.payment_method.balance = Decimal(tx.payment_method.balance) - old_amt
    elif tx.type == "expense" and tx.payment_method:
        tx.payment_method.balance = Decimal(tx.payment_method.balance) + old_amt
    elif tx.type == "transfer":
        if tx.payment_method:
            tx.payment_method.balance = Decimal(tx.payment_method.balance) + old_amt
        if tx.to_payment_method:
            tx.to_payment_method.balance = Decimal(tx.to_payment_method.balance) - old_amt

    new_type = payload.type or tx.type
    new_amount = Decimal(payload.amount) if payload.amount is not None else old_amt
    new_src_id = payload.payment_method_id or tx.payment_method_id
    new_dst_id = payload.to_payment_method_id if payload.to_payment_method_id is not None else tx.to_payment_method_id

    src_res = await db.execute(
        select(PaymentMethod).where(PaymentMethod.id == new_src_id, PaymentMethod.user_id == user.id)
    )
    src_account = src_res.scalar_one_or_none()
    if not src_account:
        raise HTTPException(status_code=404, detail="Source account not found")

    dst_account = None
    if new_type == "transfer":
        if not new_dst_id:
            raise HTTPException(status_code=400, detail="Destination account is required for transfers")
        if new_dst_id == new_src_id:
            raise HTTPException(status_code=400, detail="Source and destination accounts must be different")
        dst_res = await db.execute(
            select(PaymentMethod).where(PaymentMethod.id == new_dst_id, PaymentMethod.user_id == user.id)
        )
        dst_account = dst_res.scalar_one_or_none()
        if not dst_account:
            raise HTTPException(status_code=404, detail="Destination account not found")
    elif payload.category_id is not None:
        cat_res = await db.execute(
            select(Category).where(Category.id == payload.category_id, Category.user_id == user.id)
        )
        if not cat_res.scalar_one_or_none():
            raise HTTPException(status_code=404, detail="Category not found")

    if new_type == "income":
        src_account.balance = Decimal(src_account.balance) + new_amount
    elif new_type == "expense":
        src_account.balance = Decimal(src_account.balance) - new_amount
    elif new_type == "transfer" and dst_account:
        src_account.balance = Decimal(src_account.balance) - new_amount
        dst_account.balance = Decimal(dst_account.balance) + new_amount

    tx.type = new_type
    tx.amount = new_amount
    tx.payment_method_id = new_src_id
    tx.to_payment_method_id = new_dst_id if new_type == "transfer" else None
    tx.category_id = None if new_type == "transfer" else (payload.category_id if payload.category_id is not None else tx.category_id)
    if payload.tx_date is not None:
        tx.tx_date = payload.tx_date
    if payload.notes is not None:
        tx.notes = payload.notes

    await db.commit()
    cache_invalidate_prefix(f"dash:{user.id}:")
    cache_invalidate_prefix(f"shub:{user.id}:")

    refreshed = await db.execute(
        select(Transaction)
        .options(
            selectinload(Transaction.category),
            selectinload(Transaction.payment_method),
            selectinload(Transaction.to_payment_method),
        )
        .where(Transaction.id == tx.id)
    )
    return serialize_tx(refreshed.scalar_one())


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
    cache_invalidate_prefix(f"dash:{user.id}:")
    cache_invalidate_prefix(f"shub:{user.id}:")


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


@router.post("/parse-text", response_model=ParseTextOut)
async def parse_transaction_text(
    payload: ParseTextRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    txt = payload.text.strip()
    lower = txt.lower()

    m = re.search(r"(?:rs\.?|inr|₹)?\s*(\d+(?:,\d{3})*(?:\.\d{1,2})?)", lower)
    amount = Decimal(m.group(1).replace(",", "")) if m else None

    tx_type = "expense"
    if any(w in lower for w in ("received", "salary", "income", "credited", "earned", "refund", "bonus", "dividend")):
        tx_type = "income"
    elif any(w in lower for w in ("transfer", "moved", "sent to bank")):
        tx_type = "transfer"

    cats = (await db.execute(select(Category).where(Category.user_id == user.id))).scalars().all()
    accs = (await db.execute(select(PaymentMethod).where(PaymentMethod.user_id == user.id))).scalars().all()

    matched_cat = None
    keyword_cat_map = {
        "food": ["food", "lunch", "dinner", "breakfast", "swiggy", "zomato", "tea", "coffee", "hotel", "restaurant"],
        "grocer": ["grocery", "groceries", "milk", "vegetables", "fruits", "zepto", "blinkit", "bigbasket"],
        "transport": ["petrol", "diesel", "uber", "ola", "rapido", "metro", "bus", "train", "auto", "fuel", "travel"],
        "rent": ["rent", "eb", "electricity", "water", "wifi", "recharge", "bill", "gas"],
        "shop": ["amazon", "flipkart", "myntra", "shopping", "clothes", "shoes"],
        "health": ["hospital", "pharmacy", "medicine", "doctor", "medical"],
        "salary": ["salary", "payroll", "stipend"],
        "freelance": ["freelance", "client", "project"],
    }
    for c in cats:
        if c.type == tx_type and c.name.lower() in lower:
            matched_cat = c
            break
    if not matched_cat:
        for kw_group, words in keyword_cat_map.items():
            if any(w in lower for w in words):
                for c in cats:
                    if c.type == tx_type and kw_group in c.name.lower():
                        matched_cat = c
                        break
                if matched_cat:
                    break

    matched_acc = None
    for a in accs:
        if a.name.lower() in lower or (a.type and a.type.lower() in lower):
            matched_acc = a
            break
    if not matched_acc and accs:
        if any(w in lower for w in ("upi", "gpay", "phonepe", "paytm")):
            matched_acc = next((a for a in accs if a.type == "upi"), accs[0])
        elif "cash" in lower:
            matched_acc = next((a for a in accs if a.type == "cash"), accs[0])
        elif "card" in lower:
            matched_acc = next((a for a in accs if a.type == "card"), accs[0])
        else:
            matched_acc = accs[0]

    return ParseTextOut(
        amount=amount,
        type=tx_type,
        category_id=matched_cat.id if matched_cat else None,
        category_name=matched_cat.name if matched_cat else None,
        payment_method_id=matched_acc.id if matched_acc else None,
        payment_method_name=matched_acc.name if matched_acc else None,
        notes=txt,
    )


@router.post("/import/csv", response_model=CsvImportOut)
async def import_transactions_csv(
    payload: CsvImportRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    reader = csv.DictReader(io.StringIO(payload.csv_text.strip()))
    cats = (await db.execute(select(Category).where(Category.user_id == user.id))).scalars().all()
    accs = (await db.execute(select(PaymentMethod).where(PaymentMethod.user_id == user.id))).scalars().all()
    existing_txs = (await db.execute(select(Transaction).where(Transaction.user_id == user.id))).scalars().all()

    cat_by_name = {c.name.lower(): c for c in cats}
    acc_by_name = {a.name.lower(): a for a in accs}
    default_acc = next((a for a in accs if a.id == payload.default_payment_method_id), accs[0] if accs else None)

    seen_keys = {
        (round(float(t.amount), 2), t.type, t.tx_date.strftime("%Y-%m-%d"))
        for t in existing_txs
    }

    imported = 0
    skipped = 0
    for row in reader:
        norm = {str(k or "").strip().lower(): str(v or "").strip() for k, v in row.items()}
        raw_amt = norm.get("amount") or norm.get("amt") or norm.get("debit") or norm.get("credit") or ""
        raw_amt = re.sub(r"[^\d.\-]", "", raw_amt)
        if not raw_amt:
            skipped += 1
            continue
        amt = abs(Decimal(raw_amt))
        if amt <= 0:
            skipped += 1
            continue

        raw_type = (norm.get("type") or "").lower()
        if raw_type not in ("income", "expense", "transfer"):
            raw_type = "income" if norm.get("credit") and not norm.get("debit") else "expense"

        raw_date = norm.get("date") or norm.get("tx_date") or datetime.now(timezone.utc).strftime("%Y-%m-%d")
        try:
            dt = datetime.fromisoformat(raw_date[:10]).replace(tzinfo=timezone.utc)
        except ValueError:
            dt = datetime.now(timezone.utc)

        dedupe_key = (round(float(amt), 2), raw_type, dt.strftime("%Y-%m-%d"))
        if dedupe_key in seen_keys:
            skipped += 1
            continue

        cat_name = (norm.get("category") or "").lower()
        acc_name = (norm.get("from account") or norm.get("account") or "").lower()
        cat = cat_by_name.get(cat_name)
        acc = acc_by_name.get(acc_name) or default_acc
        if not acc:
            skipped += 1
            continue

        if raw_type == "income":
            acc.balance = Decimal(acc.balance) + amt
        elif raw_type == "expense":
            acc.balance = Decimal(acc.balance) - amt

        db.add(
            Transaction(
                user_id=user.id,
                amount=amt,
                type=raw_type,
                category_id=cat.id if cat else None,
                payment_method_id=acc.id,
                tx_date=dt,
                notes=norm.get("notes") or norm.get("description") or "CSV Import",
            )
        )
        seen_keys.add(dedupe_key)
        imported += 1

    await db.commit()
    cache_invalidate_prefix(f"dash:{user.id}:")
    cache_invalidate_prefix(f"shub:{user.id}:")
    return CsvImportOut(imported=imported, skipped=skipped)

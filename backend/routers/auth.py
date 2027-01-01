from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from auth import create_access_token, get_current_user, hash_password, verify_password
from cache import cache_invalidate_prefix
from database import get_db
from models import (
    BillReminder,
    Budget,
    Category,
    Debt,
    EmiTracker,
    FinancialHabit,
    Investment,
    PaymentMethod,
    SavingsChallenge,
    SavingsGoal,
    SavingsRecord,
    Transaction,
    User,
)
from schemas import PasswordChangeRequest, TokenOut, UserLogin, UserOut, UserRegister
from seed import seed_user_defaults

router = APIRouter(prefix="/api/v1/auth", tags=["Auth"])


@router.post("/register", response_model=TokenOut, status_code=status.HTTP_201_CREATED)
async def register(payload: UserRegister, db: AsyncSession = Depends(get_db)):
    login_id = payload.email.strip().lower()
    existing = await db.execute(select(User).where(User.email == login_id))
    if existing.scalar_one_or_none():
        raise HTTPException(status_code=400, detail="An account with this login ID / email already exists")

    user = User(
        email=login_id,
        full_name=payload.full_name.strip() if payload.full_name else None,
        password_hash=hash_password(payload.password),
    )
    db.add(user)
    await db.flush()
    await seed_user_defaults(db, user)
    await db.commit()
    await db.refresh(user)

    token = create_access_token(str(user.id), user.email)
    return TokenOut(access_token=token, user=UserOut.model_validate(user))


@router.post("/login", response_model=TokenOut)
async def login(payload: UserLogin, db: AsyncSession = Depends(get_db)):
    login_id = payload.email.strip().lower()
    res = await db.execute(select(User).where(User.email == login_id))
    user = res.scalar_one_or_none()
    if not user or not user.password_hash or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid login ID or password")

    token = create_access_token(str(user.id), user.email)
    return TokenOut(access_token=token, user=UserOut.model_validate(user))


@router.get("/me", response_model=UserOut)
async def me(user: User = Depends(get_current_user)):
    return UserOut.model_validate(user)


@router.post("/change-password", status_code=status.HTTP_204_NO_CONTENT)
async def change_password(
    payload: PasswordChangeRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if not user.password_hash or not verify_password(payload.current_password, user.password_hash):
        raise HTTPException(status_code=400, detail="Current password is incorrect")
    user.password_hash = hash_password(payload.new_password)
    await db.commit()


@router.delete("/me", status_code=status.HTTP_204_NO_CONTENT)
async def delete_my_account(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    uid = user.id
    await db.delete(user)
    await db.commit()
    cache_invalidate_prefix(f"dash:{uid}:")
    cache_invalidate_prefix(f"shub:{uid}:")


@router.get("/backup")
async def export_online_backup(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    def _ser(rows):
        out = []
        for r in rows:
            d = {}
            for col in r.__table__.columns:
                val = getattr(r, col.name)
                if val is not None and not isinstance(val, (str, int, float, bool)):
                    val = str(val)
                d[col.name] = val
            out.append(d)
        return out

    accs = (await db.execute(select(PaymentMethod).where(PaymentMethod.user_id == user.id))).scalars().all()
    cats = (await db.execute(select(Category).where(Category.user_id == user.id))).scalars().all()
    txs = (await db.execute(select(Transaction).where(Transaction.user_id == user.id))).scalars().all()
    bdgs = (await db.execute(select(Budget).where(Budget.user_id == user.id))).scalars().all()
    invs = (await db.execute(select(Investment).where(Investment.user_id == user.id))).scalars().all()
    bills = (await db.execute(select(BillReminder).where(BillReminder.user_id == user.id))).scalars().all()
    goals = (await db.execute(select(SavingsGoal).where(SavingsGoal.user_id == user.id))).scalars().all()
    debts = (await db.execute(select(Debt).where(Debt.user_id == user.id))).scalars().all()
    emis = (await db.execute(select(EmiTracker).where(EmiTracker.user_id == user.id))).scalars().all()
    chs = (await db.execute(select(SavingsChallenge).where(SavingsChallenge.user_id == user.id))).scalars().all()
    recs = (await db.execute(select(SavingsRecord).where(SavingsRecord.user_id == user.id))).scalars().all()
    habits = (await db.execute(select(FinancialHabit).where(FinancialHabit.user_id == user.id))).scalars().all()

    return {
        "app": "VaravuSelavu",
        "version": "1.1.0",
        "exported_at": datetime.now(timezone.utc).isoformat(),
        "user": {"id": str(user.id), "email": user.email, "full_name": user.full_name},
        "accounts": _ser(accs),
        "categories": _ser(cats),
        "transactions": _ser(txs),
        "budgets": _ser(bdgs),
        "investments": _ser(invs),
        "bills": _ser(bills),
        "goals": _ser(goals),
        "debts": _ser(debts),
        "emis": _ser(emis),
        "savings_challenges": _ser(chs),
        "savings_records": _ser(recs),
        "financial_habits": _ser(habits),
    }

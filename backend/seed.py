from decimal import Decimal
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from models import User, Category, PaymentMethod

DEFAULT_USER_EMAIL = "default@moneytracker.local"

DEFAULT_CATEGORIES = [
    ("Salary", "income", "briefcase"),
    ("Freelance", "income", "laptop"),
    ("Dividends & Interest", "income", "trending-up"),
    ("Other Income", "income", "plus-circle"),
    ("Food & Dining", "expense", "utensils"),
    ("Groceries", "expense", "shopping-cart"),
    ("Transport", "expense", "car"),
    ("Rent & Bills", "expense", "home"),
    ("Shopping", "expense", "shopping-bag"),
    ("Entertainment", "expense", "film"),
    ("Healthcare", "expense", "heart"),
    ("Other Expense", "expense", "tag"),
]

DEFAULT_ACCOUNTS = [
    ("Cash Wallet", "cash", Decimal("0.00")),
    ("Primary Bank", "bank", Decimal("0.00")),
    ("UPI / Digital", "upi", Decimal("0.00")),
]


async def seed_user_defaults(db: AsyncSession, user: User) -> None:
    cat_result = await db.execute(select(Category).where(Category.user_id == user.id))
    if not cat_result.scalars().first():
        for name, ctype, icon in DEFAULT_CATEGORIES:
            db.add(Category(user_id=user.id, name=name, type=ctype, icon_name=icon, is_default=True))

    acc_result = await db.execute(select(PaymentMethod).where(PaymentMethod.user_id == user.id))
    if not acc_result.scalars().first():
        for name, atype, balance in DEFAULT_ACCOUNTS:
            db.add(PaymentMethod(user_id=user.id, name=name, type=atype, balance=balance))


async def ensure_seed_data(db: AsyncSession) -> None:
    # Keep startup check lightweight; per-user defaults are seeded on registration.
    await db.execute(select(User).limit(1))

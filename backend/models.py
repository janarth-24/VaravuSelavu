import uuid
from datetime import datetime, timezone
from sqlalchemy import Column, String, DateTime, Boolean, ForeignKey, Numeric, Integer, Text, Index
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship
from database import Base


class User(Base):
    __tablename__ = "users"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    email = Column(String(255), unique=True, nullable=False)
    full_name = Column(String(100), nullable=True)
    password_hash = Column(String(255), nullable=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

    categories = relationship("Category", back_populates="user", cascade="all, delete-orphan")
    payment_methods = relationship("PaymentMethod", back_populates="user", cascade="all, delete-orphan")
    transactions = relationship("Transaction", back_populates="user", cascade="all, delete-orphan")
    budgets = relationship("Budget", back_populates="user", cascade="all, delete-orphan")
    investments = relationship("Investment", back_populates="user", cascade="all, delete-orphan")
    investment_transactions = relationship("InvestmentTransaction", back_populates="user", cascade="all, delete-orphan")
    bill_reminders = relationship("BillReminder", back_populates="user", cascade="all, delete-orphan")
    savings_goals = relationship("SavingsGoal", back_populates="user", cascade="all, delete-orphan")
    debts = relationship("Debt", back_populates="user", cascade="all, delete-orphan")
    savings_challenges = relationship("SavingsChallenge", back_populates="user", cascade="all, delete-orphan")
    savings_records = relationship("SavingsRecord", back_populates="user", cascade="all, delete-orphan")
    financial_habits = relationship("FinancialHabit", back_populates="user", cascade="all, delete-orphan")
    emis = relationship("EmiTracker", back_populates="user", cascade="all, delete-orphan")


class Category(Base):
    __tablename__ = "categories"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=True)
    name = Column(String(50), nullable=False)
    type = Column(String(15), nullable=False)  # 'income' or 'expense'
    icon_name = Column(String(50), nullable=True)
    is_default = Column(Boolean, default=False)

    user = relationship("User", back_populates="categories")
    transactions = relationship("Transaction", back_populates="category")
    budgets = relationship("Budget", back_populates="category", cascade="all, delete-orphan")


class PaymentMethod(Base):
    __tablename__ = "payment_methods"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=True)
    name = Column(String(50), nullable=False)
    type = Column(String(20), nullable=True)  # 'cash', 'bank', 'upi', 'card', 'wallet'
    balance = Column(Numeric(12, 2), nullable=False, default=0)
    credit_limit = Column(Numeric(12, 2), nullable=True)
    statement_day = Column(Integer, nullable=True)
    due_day = Column(Integer, nullable=True)

    user = relationship("User", back_populates="payment_methods")
    transactions = relationship(
        "Transaction",
        foreign_keys="Transaction.payment_method_id",
        back_populates="payment_method",
    )
    incoming_transfers = relationship(
        "Transaction",
        foreign_keys="Transaction.to_payment_method_id",
        back_populates="to_payment_method",
    )


class Transaction(Base):
    __tablename__ = "transactions"
    __table_args__ = (
        Index("ix_tx_user_date", "user_id", "tx_date"),
        Index("ix_tx_user_type", "user_id", "type"),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=True)
    amount = Column(Numeric(12, 2), nullable=False)
    type = Column(String(15), nullable=False)  # 'income', 'expense', or 'transfer'
    category_id = Column(UUID(as_uuid=True), ForeignKey("categories.id", ondelete="SET NULL"), nullable=True)
    payment_method_id = Column(UUID(as_uuid=True), ForeignKey("payment_methods.id", ondelete="SET NULL"), nullable=True)
    to_payment_method_id = Column(UUID(as_uuid=True), ForeignKey("payment_methods.id", ondelete="SET NULL"), nullable=True)
    tx_date = Column(DateTime(timezone=True), nullable=False)
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

    user = relationship("User", back_populates="transactions")
    category = relationship("Category", back_populates="transactions")
    payment_method = relationship(
        "PaymentMethod",
        foreign_keys=[payment_method_id],
        back_populates="transactions",
    )
    to_payment_method = relationship(
        "PaymentMethod",
        foreign_keys=[to_payment_method_id],
        back_populates="incoming_transfers",
    )


class Budget(Base):
    __tablename__ = "budgets"
    __table_args__ = (Index("ix_budget_user_ym", "user_id", "year", "month"),)

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=True)
    category_id = Column(UUID(as_uuid=True), ForeignKey("categories.id", ondelete="CASCADE"), nullable=True)
    limit_amount = Column(Numeric(12, 2), nullable=False)
    month = Column(Integer, nullable=False)
    year = Column(Integer, nullable=False)

    user = relationship("User", back_populates="budgets")
    category = relationship("Category", back_populates="budgets")


class Investment(Base):
    __tablename__ = "investments"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=True)
    name = Column(String(100), nullable=False)
    symbol = Column(String(20), nullable=True)
    asset_type = Column(String(20), nullable=False)  # stock, mutual_fund, sip, etf, crypto, fd, gold, real_estate, other
    quantity = Column(Numeric(16, 6), nullable=False, default=0)
    avg_buy_price = Column(Numeric(14, 2), nullable=False, default=0)
    current_price = Column(Numeric(14, 2), nullable=False, default=0)
    interest_rate = Column(Numeric(6, 2), nullable=True)
    maturity_date = Column(DateTime(timezone=False), nullable=True)
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    updated_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))

    user = relationship("User", back_populates="investments")
    transactions = relationship("InvestmentTransaction", back_populates="investment", cascade="all, delete-orphan")


class InvestmentTransaction(Base):
    __tablename__ = "investment_transactions"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=True)
    investment_id = Column(UUID(as_uuid=True), ForeignKey("investments.id", ondelete="CASCADE"), nullable=False)
    payment_method_id = Column(UUID(as_uuid=True), ForeignKey("payment_methods.id", ondelete="SET NULL"), nullable=True)
    action = Column(String(15), nullable=False)  # 'buy', 'sell', 'dividend'
    quantity = Column(Numeric(16, 6), nullable=False, default=0)
    price_per_unit = Column(Numeric(14, 2), nullable=False, default=0)
    total_amount = Column(Numeric(12, 2), nullable=False)
    tx_date = Column(DateTime(timezone=True), nullable=False)
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

    user = relationship("User", back_populates="investment_transactions")
    investment = relationship("Investment", back_populates="transactions")
    payment_method = relationship("PaymentMethod")


class BillReminder(Base):
    __tablename__ = "bill_reminders"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=True)
    title = Column(String(100), nullable=False)
    amount = Column(Numeric(12, 2), nullable=False)
    due_day = Column(Integer, nullable=False)
    category_id = Column(UUID(as_uuid=True), ForeignKey("categories.id", ondelete="SET NULL"), nullable=True)
    payment_method_id = Column(UUID(as_uuid=True), ForeignKey("payment_methods.id", ondelete="SET NULL"), nullable=True)
    last_paid_month = Column(Integer, nullable=True)
    last_paid_year = Column(Integer, nullable=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

    user = relationship("User", back_populates="bill_reminders")
    category = relationship("Category")
    payment_method = relationship("PaymentMethod")


class SavingsGoal(Base):
    __tablename__ = "savings_goals"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=True)
    name = Column(String(100), nullable=False)
    target_amount = Column(Numeric(12, 2), nullable=False)
    current_amount = Column(Numeric(12, 2), nullable=False, default=0)
    target_date = Column(DateTime(timezone=False), nullable=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

    user = relationship("User", back_populates="savings_goals")


class Debt(Base):
    __tablename__ = "debts"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=True)
    person_name = Column(String(100), nullable=False)
    direction = Column(String(15), nullable=False)  # 'lent' or 'borrowed'
    principal_amount = Column(Numeric(12, 2), nullable=False)
    remaining_amount = Column(Numeric(12, 2), nullable=False)
    due_date = Column(DateTime(timezone=False), nullable=True)
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

    user = relationship("User", back_populates="debts")


class SavingsChallenge(Base):
    __tablename__ = "savings_challenges"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    challenge_type = Column(String(30), nullable=False)  # digital_box, 365_day, 100_box, 100_day
    title = Column(String(120), nullable=False)
    mode = Column(String(20), nullable=False, default="fixed")  # fixed, flexible, custom
    status = Column(String(20), nullable=False, default="active")  # active, paused, completed
    target_amount = Column(Numeric(12, 2), nullable=False, default=0)
    saved_amount = Column(Numeric(12, 2), nullable=False, default=0)
    config_json = Column(Text, nullable=True)  # JSON: min, max, step, total_slots, custom_amounts, start_date, goal_id
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    updated_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))

    user = relationship("User", back_populates="savings_challenges")
    records = relationship("SavingsRecord", back_populates="challenge", cascade="all, delete-orphan")


class SavingsRecord(Base):
    __tablename__ = "savings_records"
    __table_args__ = (Index("ix_savings_rec_user_date", "user_id", "saved_date"),)

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    challenge_id = Column(UUID(as_uuid=True), ForeignKey("savings_challenges.id", ondelete="CASCADE"), nullable=True)
    goal_id = Column(UUID(as_uuid=True), ForeignKey("savings_goals.id", ondelete="SET NULL"), nullable=True)
    slot_index = Column(Integer, nullable=True)  # 1..365 or 1..100 for duplicate prevention
    amount = Column(Numeric(12, 2), nullable=False)
    saved_date = Column(DateTime(timezone=True), nullable=False)
    status = Column(String(20), nullable=False, default="confirmed")  # confirmed, cancelled
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))
    confirmed_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

    user = relationship("User", back_populates="savings_records")
    challenge = relationship("SavingsChallenge", back_populates="records")


class FinancialHabit(Base):
    __tablename__ = "financial_habits"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    title = Column(String(120), nullable=False)
    frequency = Column(String(20), nullable=False, default="daily")  # daily, weekly, monthly
    status = Column(String(20), nullable=False, default="active")  # active, paused
    is_default = Column(Boolean, default=False)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

    user = relationship("User", back_populates="financial_habits")
    logs = relationship("HabitLog", back_populates="habit", cascade="all, delete-orphan")


class HabitLog(Base):
    __tablename__ = "habit_logs"
    __table_args__ = (Index("ix_habit_log_habit_date", "habit_id", "log_date"),)

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    habit_id = Column(UUID(as_uuid=True), ForeignKey("financial_habits.id", ondelete="CASCADE"), nullable=False)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    log_date = Column(String(10), nullable=False)  # YYYY-MM-DD
    status = Column(String(20), nullable=False, default="completed")  # completed, skipped
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

    habit = relationship("FinancialHabit", back_populates="logs")


class EmiTracker(Base):
    __tablename__ = "emis"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id = Column(UUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    loan_name = Column(String(120), nullable=False)
    monthly_amount = Column(Numeric(12, 2), nullable=False)
    months_total = Column(Integer, nullable=False)
    months_paid = Column(Integer, nullable=False, default=0)
    next_due_date = Column(String(10), nullable=False)  # YYYY-MM-DD
    payment_method_id = Column(UUID(as_uuid=True), ForeignKey("payment_methods.id", ondelete="SET NULL"), nullable=True)
    notes = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))

    user = relationship("User", back_populates="emis")
    payment_method = relationship("PaymentMethod")

from datetime import datetime
from decimal import Decimal
from typing import Literal, Optional, List
from uuid import UUID
from pydantic import BaseModel, ConfigDict, Field


# --- Auth ---
class UserRegister(BaseModel):
    email: str = Field(..., min_length=3, max_length=255)
    password: str = Field(..., min_length=4, max_length=128)
    full_name: Optional[str] = Field(None, max_length=100)


class UserLogin(BaseModel):
    email: str = Field(..., min_length=3, max_length=255)
    password: str = Field(..., min_length=1, max_length=128)


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    email: str
    full_name: Optional[str] = None


class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


class PasswordChangeRequest(BaseModel):
    current_password: str = Field(..., min_length=1, max_length=128)
    new_password: str = Field(..., min_length=4, max_length=128)


# --- Categories ---
class CategoryBase(BaseModel):
    name: str = Field(..., min_length=1, max_length=50)
    type: Literal["income", "expense"]
    icon_name: Optional[str] = None


class CategoryCreate(CategoryBase):
    pass


class CategoryOut(CategoryBase):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    is_default: bool = False


# --- Payment Methods (Accounts) ---
class AccountBase(BaseModel):
    name: str = Field(..., min_length=1, max_length=50)
    type: Literal["cash", "bank", "upi", "card", "wallet"] = "bank"
    balance: Decimal = Decimal("0.00")
    credit_limit: Optional[Decimal] = None
    statement_day: Optional[int] = Field(None, ge=1, le=31)
    due_day: Optional[int] = Field(None, ge=1, le=31)


class AccountCreate(AccountBase):
    pass


class AccountUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=50)
    type: Optional[Literal["cash", "bank", "upi", "card", "wallet"]] = None
    balance: Optional[Decimal] = None
    credit_limit: Optional[Decimal] = None
    statement_day: Optional[int] = Field(None, ge=1, le=31)
    due_day: Optional[int] = Field(None, ge=1, le=31)


class AccountOut(AccountBase):
    model_config = ConfigDict(from_attributes=True)
    id: UUID


# --- Transactions (Income, Expense, Transfer) ---
class TransactionCreate(BaseModel):
    amount: Decimal = Field(..., gt=0)
    type: Literal["income", "expense", "transfer"]
    category_id: Optional[UUID] = None
    payment_method_id: UUID
    to_payment_method_id: Optional[UUID] = None
    tx_date: datetime
    notes: Optional[str] = None


class TransactionUpdate(BaseModel):
    amount: Optional[Decimal] = Field(None, gt=0)
    type: Optional[Literal["income", "expense", "transfer"]] = None
    category_id: Optional[UUID] = None
    payment_method_id: Optional[UUID] = None
    to_payment_method_id: Optional[UUID] = None
    tx_date: Optional[datetime] = None
    notes: Optional[str] = None


class TransactionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    amount: Decimal
    type: Literal["income", "expense", "transfer"]
    category_id: Optional[UUID] = None
    category_name: Optional[str] = None
    category_icon: Optional[str] = None
    payment_method_id: Optional[UUID] = None
    payment_method_name: Optional[str] = None
    to_payment_method_id: Optional[UUID] = None
    to_payment_method_name: Optional[str] = None
    tx_date: datetime
    notes: Optional[str] = None
    created_at: datetime


# --- Budgets ---
class BudgetCreate(BaseModel):
    category_id: UUID
    limit_amount: Decimal = Field(..., gt=0)
    month: int = Field(..., ge=1, le=12)
    year: int = Field(..., ge=2000, le=2100)


class BudgetOut(BaseModel):
    id: UUID
    category_id: UUID
    category_name: str
    category_icon: Optional[str] = None
    limit_amount: Decimal
    spent_amount: Decimal
    month: int
    year: int


# --- Investments ---
AssetType = Literal["stock", "mutual_fund", "sip", "etf", "crypto", "fd", "gold", "real_estate", "other"]
InvestmentAction = Literal["buy", "sell", "dividend"]


class InvestmentCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=100)
    symbol: Optional[str] = Field(None, max_length=20)
    asset_type: AssetType
    quantity: Decimal = Field(default=Decimal("1"), ge=0)
    avg_buy_price: Decimal = Field(default=Decimal("0.00"), ge=0)
    current_price: Optional[Decimal] = Field(default=None, ge=0)
    returns_amount: Optional[Decimal] = None
    payment_method_id: Optional[UUID] = None
    interest_rate: Optional[Decimal] = None
    maturity_date: Optional[datetime] = None
    notes: Optional[str] = None


class InvestmentUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=100)
    symbol: Optional[str] = Field(None, max_length=20)
    asset_type: Optional[AssetType] = None
    current_price: Optional[Decimal] = Field(default=None, ge=0)
    returns_amount: Optional[Decimal] = None
    notes: Optional[str] = None


class InvestmentOut(BaseModel):
    id: UUID
    name: str
    symbol: Optional[str] = None
    asset_type: AssetType
    quantity: Decimal
    avg_buy_price: Decimal
    current_price: Decimal
    invested_value: Decimal
    current_value: Decimal
    unrealized_pnl: Decimal
    pnl_percent: float
    interest_rate: Optional[Decimal] = None
    maturity_date: Optional[datetime] = None
    notes: Optional[str] = None
    created_at: datetime
    updated_at: datetime


class InvestmentTxCreate(BaseModel):
    investment_id: UUID
    payment_method_id: Optional[UUID] = None
    action: InvestmentAction
    quantity: Decimal = Field(default=Decimal("0"), ge=0)
    price_per_unit: Decimal = Field(default=Decimal("0.00"), ge=0)
    total_amount: Optional[Decimal] = Field(default=None, gt=0)
    tx_date: datetime
    notes: Optional[str] = None


class InvestmentTxOut(BaseModel):
    id: UUID
    investment_id: UUID
    investment_name: str
    investment_symbol: Optional[str] = None
    payment_method_id: Optional[UUID] = None
    payment_method_name: Optional[str] = None
    action: InvestmentAction
    quantity: Decimal
    price_per_unit: Decimal
    total_amount: Decimal
    tx_date: datetime
    notes: Optional[str] = None
    created_at: datetime


# --- Dashboard ---
class CategoryBreakdown(BaseModel):
    category_id: Optional[UUID] = None
    category_name: str
    amount: Decimal
    percentage: float


class AssetAllocation(BaseModel):
    asset_type: str
    value: Decimal
    percentage: float


class TimelineBucket(BaseModel):
    label: str
    opening_balance: Decimal = Decimal("0.00")
    income: Decimal
    expense: Decimal
    transfer: Decimal
    net: Decimal
    closing_balance: Decimal = Decimal("0.00")


class DashboardSummary(BaseModel):
    period: str = "month"
    net_worth: Decimal
    total_cash_balance: Decimal
    portfolio_value: Decimal
    total_invested: Decimal
    unrealized_pnl: Decimal
    pnl_percent: float
    carry_forward_balance: Decimal = Decimal("0.00")
    monthly_income: Decimal
    monthly_expense: Decimal
    monthly_net: Decimal
    closing_balance: Decimal = Decimal("0.00")
    expense_breakdown: List[CategoryBreakdown]
    asset_allocation: List[AssetAllocation]
    timeline: List[TimelineBucket] = []
    recent_transactions: List[TransactionOut]


# --- Bill Reminders ---
class BillReminderCreate(BaseModel):
    title: str = Field(..., min_length=1, max_length=100)
    amount: Decimal = Field(..., gt=0)
    due_day: int = Field(..., ge=1, le=31)
    category_id: Optional[UUID] = None
    payment_method_id: Optional[UUID] = None


# --- EMI Tracker ---
class EmiCreate(BaseModel):
    loan_name: str = Field(..., min_length=1, max_length=120)
    monthly_amount: Decimal = Field(..., gt=0)
    months_total: int = Field(..., ge=1, le=600)
    months_paid: int = Field(default=0, ge=0, le=600)
    next_due_date: str = Field(..., min_length=10, max_length=10)
    payment_method_id: Optional[UUID] = None
    notes: Optional[str] = None


class EmiPayRequest(BaseModel):
    payment_method_id: Optional[UUID] = None


class EmiOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    loan_name: str
    monthly_amount: Decimal
    months_total: int
    months_paid: int
    next_due_date: str
    payment_method_id: Optional[UUID] = None
    notes: Optional[str] = None
    created_at: datetime


class BillReminderOut(BaseModel):
    id: UUID
    title: str
    amount: Decimal
    due_day: int
    category_id: Optional[UUID] = None
    category_name: Optional[str] = None
    payment_method_id: Optional[UUID] = None
    payment_method_name: Optional[str] = None
    is_paid_this_month: bool = False


# --- Savings Goals ---
class GoalCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=100)
    target_amount: Decimal = Field(..., gt=0)
    current_amount: Decimal = Field(default=Decimal("0.00"), ge=0)
    target_date: Optional[datetime] = None


class GoalContribute(BaseModel):
    amount: Decimal = Field(..., gt=0)
    payment_method_id: Optional[UUID] = None


class GoalOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    name: str
    target_amount: Decimal
    current_amount: Decimal
    target_date: Optional[datetime] = None
    created_at: datetime


# --- Debts & Loans ---
class DebtCreate(BaseModel):
    person_name: str = Field(..., min_length=1, max_length=100)
    direction: Literal["lent", "borrowed"]
    principal_amount: Decimal = Field(..., gt=0)
    due_date: Optional[datetime] = None
    payment_method_id: Optional[UUID] = None
    notes: Optional[str] = None


class DebtSettle(BaseModel):
    amount: Decimal = Field(..., gt=0)
    payment_method_id: Optional[UUID] = None


class DebtOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    person_name: str
    direction: Literal["lent", "borrowed"]
    principal_amount: Decimal
    remaining_amount: Decimal
    due_date: Optional[datetime] = None
    notes: Optional[str] = None
    created_at: datetime


# --- Smart Text Parse & CSV Import ---
class ParseTextRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=500)


class ParseTextOut(BaseModel):
    amount: Optional[Decimal] = None
    type: Literal["income", "expense", "transfer"] = "expense"
    category_id: Optional[UUID] = None
    category_name: Optional[str] = None
    payment_method_id: Optional[UUID] = None
    payment_method_name: Optional[str] = None
    notes: str


class CsvImportRequest(BaseModel):
    csv_text: str = Field(..., min_length=1)
    default_payment_method_id: Optional[UUID] = None


class CsvImportOut(BaseModel):
    imported: int
    skipped: int


# --- Smart Savings Hub ---
ChallengeType = Literal["digital_box", "365_day", "100_box", "100_day"]
ChallengeMode = Literal["fixed", "flexible", "custom"]
ChallengeStatus = Literal["active", "paused", "completed"]


class SavingsChallengeCreate(BaseModel):
    challenge_type: ChallengeType
    title: str = Field(..., min_length=1, max_length=120)
    mode: ChallengeMode = "fixed"
    target_amount: Optional[Decimal] = Field(default=None, ge=0)
    min_amount: Optional[Decimal] = Field(default=Decimal("10"), ge=1)
    max_amount: Optional[Decimal] = Field(default=Decimal("500"), ge=1)
    step_amount: Optional[Decimal] = Field(default=Decimal("20"), ge=1)
    total_slots: Optional[int] = Field(default=None, ge=1, le=365)
    daily_amount: Optional[Decimal] = Field(default=Decimal("50"), ge=1)
    goal_id: Optional[UUID] = None


class SavingsChallengeUpdate(BaseModel):
    status: Optional[ChallengeStatus] = None
    target_amount: Optional[Decimal] = Field(default=None, gt=0)
    daily_amount: Optional[Decimal] = Field(default=None, gt=0)
    min_amount: Optional[Decimal] = Field(default=None, ge=1)
    max_amount: Optional[Decimal] = Field(default=None, ge=1)
    goal_id: Optional[UUID] = None


class SavingsChallengeOut(BaseModel):
    id: UUID
    challenge_type: str
    title: str
    mode: str
    status: str
    target_amount: Decimal
    saved_amount: Decimal
    progress_percent: float
    completed_slots: List[int] = []
    missed_slots: List[int] = []
    config: dict = {}
    created_at: datetime


class ConfirmSavingsSlotRequest(BaseModel):
    slot_index: Optional[int] = Field(default=None, ge=1, le=365)
    amount: Decimal = Field(..., gt=0)
    goal_id: Optional[UUID] = None
    payment_method_id: Optional[UUID] = None
    saved_date: Optional[datetime] = None
    notes: Optional[str] = None


class SavingsRecordOut(BaseModel):
    id: UUID
    challenge_id: Optional[UUID] = None
    challenge_title: Optional[str] = None
    goal_id: Optional[UUID] = None
    goal_name: Optional[str] = None
    slot_index: Optional[int] = None
    amount: Decimal
    saved_date: datetime
    status: str
    notes: Optional[str] = None
    confirmed_at: datetime


class FinancialHabitCreate(BaseModel):
    title: str = Field(..., min_length=1, max_length=120)
    frequency: Literal["daily", "weekly", "monthly"] = "daily"


class FinancialHabitUpdate(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1, max_length=120)
    frequency: Optional[Literal["daily", "weekly", "monthly"]] = None
    status: Optional[Literal["active", "paused"]] = None


class HabitLogRequest(BaseModel):
    log_date: str = Field(..., pattern=r"^\d{4}-\d{2}-\d{2}$")
    status: Literal["completed", "skipped"] = "completed"


class FinancialHabitOut(BaseModel):
    id: UUID
    title: str
    frequency: str
    status: str
    is_default: bool
    current_streak: int
    longest_streak: int
    monthly_completion_percent: float
    completed_dates: List[str] = []
    skipped_dates: List[str] = []
    created_at: datetime


class SmartRecommendationOut(BaseModel):
    suggested_daily: Decimal
    suggested_weekly: Decimal
    suggested_monthly: Decimal
    monthly_income: Decimal
    monthly_expenses: Decimal
    available_surplus: Decimal
    disclaimer: str


class SmartSavingsSummaryOut(BaseModel):
    period: str
    total_saved: Decimal
    period_saved: Decimal
    weekly_saved: Decimal
    monthly_saved: Decimal
    active_challenges: int
    completed_challenges: int
    total_goals: int
    remaining_target: Decimal
    current_streak: int
    habit_completion_percent: float
    achievements: List[str] = []
    recommendation: SmartRecommendationOut
    by_challenge: List[dict] = []
    by_goal: List[dict] = []
    weekly_series: List[dict] = []
    monthly_series: List[dict] = []
    recent_records: List[SavingsRecordOut] = []

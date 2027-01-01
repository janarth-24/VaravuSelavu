export type TxType = 'income' | 'expense' | 'transfer';

export interface AuthUser {
  id: string;
  email: string;
  full_name?: string | null;
}

export interface AuthResponse {
  access_token: string;
  token_type: string;
  user: AuthUser;
}
export type AccountType = 'cash' | 'bank' | 'upi' | 'card' | 'wallet';
export type AssetType = 'stock' | 'mutual_fund' | 'sip' | 'etf' | 'crypto' | 'fd' | 'gold' | 'real_estate' | 'other';
export type InvestmentAction = 'buy' | 'sell' | 'dividend';

export interface Account {
  id: string;
  name: string;
  type: AccountType;
  balance: string;
  credit_limit?: string | null;
  statement_day?: number | null;
  due_day?: number | null;
}

export interface Category {
  id: string;
  name: string;
  type: 'income' | 'expense';
  icon_name?: string;
}

export interface Transaction {
  id: string;
  amount: string;
  type: TxType;
  category_id?: string | null;
  category_name?: string | null;
  payment_method_id?: string | null;
  payment_method_name?: string | null;
  to_payment_method_id?: string | null;
  to_payment_method_name?: string | null;
  tx_date: string;
  notes?: string | null;
}

export interface Budget {
  id: string;
  category_id: string;
  category_name: string;
  limit_amount: string;
  spent_amount: string;
  month: number;
  year: number;
}

export interface Investment {
  id: string;
  name: string;
  symbol?: string | null;
  asset_type: AssetType;
  quantity: string;
  avg_buy_price: string;
  current_price: string;
  invested_value: string;
  current_value: string;
  unrealized_pnl: string;
  pnl_percent: number;
  sip_day?: number | null;
  sip_amount?: string | null;
  sip_account_id?: string | null;
  sip_last_paid_month?: string | null;
  is_sip_due?: boolean;
  interest_rate?: string | null;
  maturity_date?: string | null;
}

export type Period = 'day' | 'week' | 'month' | 'year';

export interface TimelineBucket {
  label: string;
  opening_balance: string;
  income: string;
  expense: string;
  transfer: string;
  net: string;
  closing_balance: string;
}

export interface DashboardSummary {
  period: Period;
  net_worth: string;
  total_cash_balance: string;
  portfolio_value: string;
  total_invested: string;
  unrealized_pnl: string;
  pnl_percent: number;
  carry_forward_balance: string;
  monthly_income: string;
  monthly_expense: string;
  monthly_net: string;
  closing_balance: string;
  timeline: TimelineBucket[];
  recent_transactions: Transaction[];
}

export interface SavingsGoal {
  id: string;
  name: string;
  target_amount: string;
  current_amount: string;
  created_at: string;
}

export interface BillReminder {
  id: string;
  title: string;
  amount: string;
  due_day: number;
  category_id?: string | null;
  category_name?: string | null;
  payment_method_id?: string | null;
  payment_method_name?: string | null;
  is_paid_this_month: boolean;
  repeat_days?: number | null;
  next_due_date?: string | null;
}

export interface Debt {
  id: string;
  person_name: string;
  direction: 'lent' | 'borrowed';
  principal_amount: string;
  remaining_amount: string;
  due_date?: string | null;
  notes?: string | null;
  created_at: string;
}

export type ChallengeType = 'digital_box' | '365_day' | '100_box' | '100_day';
export type ChallengeMode = 'fixed' | 'flexible' | 'custom';
export type ChallengeStatus = 'active' | 'paused' | 'completed';

export interface SavingsChallenge {
  id: string;
  challenge_type: ChallengeType;
  title: string;
  mode: ChallengeMode;
  status: ChallengeStatus;
  target_amount: string;
  saved_amount: string;
  progress_percent: number;
  completed_slots: number[];
  missed_slots: number[];
  config: Record<string, unknown>;
  created_at: string;
}

export interface SavingsRecord {
  id: string;
  challenge_id?: string | null;
  challenge_title?: string | null;
  goal_id?: string | null;
  goal_name?: string | null;
  slot_index?: number | null;
  amount: string;
  saved_date: string;
  status: string;
  notes?: string | null;
  confirmed_at: string;
}

export interface FinancialHabit {
  id: string;
  title: string;
  frequency: 'daily' | 'weekly' | 'monthly';
  status: 'active' | 'paused';
  is_default: boolean;
  current_streak: number;
  longest_streak: number;
  monthly_completion_percent: number;
  completed_dates: string[];
  skipped_dates: string[];
  created_at: string;
}

export interface SmartSavingsSummary {
  period: Period;
  total_saved: string;
  period_saved: string;
  weekly_saved: string;
  monthly_saved: string;
  active_challenges: number;
  completed_challenges: number;
  total_goals: number;
  remaining_target: string;
  current_streak: number;
  habit_completion_percent: number;
  achievements: string[];
  recommendation: {
    suggested_daily: string;
    suggested_weekly: string;
    suggested_monthly: string;
    monthly_income: string;
    monthly_expenses: string;
    available_surplus: string;
    disclaimer: string;
  };
  recent_records: SavingsRecord[];
}

export interface EmiItem {
  id: string;
  loan_name: string;
  monthly_amount: string;
  months_total: number;
  months_paid: number;
  next_due_date: string;
  payment_method_id?: string | null;
  notes?: string | null;
  created_at: string;
}

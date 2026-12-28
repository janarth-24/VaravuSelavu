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
  is_default: boolean;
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
  created_at: string;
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
  interest_rate?: string | null;
  maturity_date?: string | null;
  notes?: string | null;
}

export interface InvestmentTx {
  id: string;
  investment_id: string;
  investment_name: string;
  investment_symbol?: string | null;
  payment_method_id?: string | null;
  payment_method_name?: string | null;
  action: InvestmentAction;
  quantity: string;
  price_per_unit: string;
  total_amount: string;
  tx_date: string;
  notes?: string | null;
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
  expense_breakdown: { category_name: string; amount: string; percentage: number }[];
  asset_allocation: { asset_type: string; value: string; percentage: number }[];
  timeline: TimelineBucket[];
  recent_transactions: Transaction[];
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
}

export interface SavingsGoal {
  id: string;
  name: string;
  target_amount: string;
  current_amount: string;
  created_at: string;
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

export interface ParseTextResult {
  amount?: string | null;
  type: TxType;
  category_id?: string | null;
  category_name?: string | null;
  payment_method_id?: string | null;
  payment_method_name?: string | null;
  notes: string;
}

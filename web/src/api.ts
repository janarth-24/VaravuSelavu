import type {
  Account,
  AccountType,
  AssetType,
  AuthResponse,
  AuthUser,
  BillReminder,
  Budget,
  Category,
  ChallengeMode,
  ChallengeStatus,
  ChallengeType,
  DashboardSummary,
  Debt,
  EmiItem,
  FinancialHabit,
  Investment,
  InvestmentAction,
  InvestmentTx,
  ParseTextResult,
  Period,
  SavingsChallenge,
  SavingsGoal,
  SavingsRecord,
  SmartSavingsSummary,
  Transaction,
  TxType,
} from './types';

export const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '') + '/api/v1';
const TOKEN_KEY = 'mt_access_token';
const USER_KEY = 'mt_user';

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function getStoredUser(): AuthUser | null {
  const raw = localStorage.getItem(USER_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as AuthUser;
  } catch {
    return null;
  }
}

export function saveAuth(auth: AuthResponse) {
  localStorage.setItem(TOKEN_KEY, auth.access_token);
  localStorage.setItem(USER_KEY, JSON.stringify(auth.user));
}

export function clearAuth() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
}

async function fetchWithRetry(url: string, init: RequestInit): Promise<Response> {
  const delays = [2500, 5000, 8000];
  let lastErr: unknown;
  for (let i = 0; i <= delays.length; i++) {
    try {
      const res = await fetch(url, init);
      if (res.status >= 502 && res.status <= 504 && i < delays.length) {
        await new Promise((r) => setTimeout(r, delays[i]));
        continue;
      }
      return res;
    } catch (err) {
      lastErr = err;
      if (i < delays.length) {
        await new Promise((r) => setTimeout(r, delays[i]));
        continue;
      }
    }
  }
  throw new Error(
    lastErr instanceof Error && /fetch/i.test(lastErr.message)
      ? 'Server is waking up (Render free tier). Please wait a few seconds and tap Refresh.'
      : lastErr instanceof Error
        ? lastErr.message
        : 'Network request failed'
  );
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const token = getStoredToken();
  const res = await fetchWithRetry(`${API_BASE}${path}`, {
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options?.headers || {}),
    },
    ...options,
  });
  if (!res.ok) {
    if (res.status === 401) {
      clearAuth();
    }
    let detail = `Request failed (${res.status})`;
    try {
      const body = await res.json();
      if (body?.detail) detail = typeof body.detail === 'string' ? body.detail : JSON.stringify(body.detail);
    } catch {
      // ignore
    }
    throw new Error(detail);
  }
  if (res.status === 204) return undefined as T;
  return res.json();
}

export const api = {
  register: async (data: { email: string; password: string; full_name?: string }) => {
    const res = await request<AuthResponse>('/auth/register', { method: 'POST', body: JSON.stringify(data) });
    saveAuth(res);
    return res;
  },
  login: async (data: { email: string; password: string }) => {
    const res = await request<AuthResponse>('/auth/login', { method: 'POST', body: JSON.stringify(data) });
    saveAuth(res);
    return res;
  },
  logout: () => clearAuth(),
  changePassword: (current_password: string, new_password: string) =>
    request<void>('/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ current_password, new_password }),
    }),
  deleteMyUserAccount: () => request<void>('/auth/me', { method: 'DELETE' }),
  getDashboard: (period: Period = 'month', month?: number, year?: number) => {
    const params = new URLSearchParams();
    params.set('period', period);
    if (month) params.set('month', String(month));
    if (year) params.set('year', String(year));
    return request<DashboardSummary>(`/dashboard?${params.toString()}`);
  },

  listAccounts: () => request<Account[]>('/accounts'),
  createAccount: (data: {
    name: string;
    type: AccountType;
    balance: number;
    credit_limit?: number | null;
    statement_day?: number | null;
    due_day?: number | null;
  }) => request<Account>('/accounts', { method: 'POST', body: JSON.stringify(data) }),
  updateAccount: (
    id: string,
    data: {
      name?: string;
      type?: AccountType;
      balance?: number;
      credit_limit?: number | null;
      statement_day?: number | null;
      due_day?: number | null;
    }
  ) => request<Account>(`/accounts/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteAccount: (id: string) => request<void>(`/accounts/${id}`, { method: 'DELETE' }),

  listCategories: () => request<Category[]>('/categories'),
  createCategory: (data: { name: string; type: 'income' | 'expense' }) =>
    request<Category>('/categories', { method: 'POST', body: JSON.stringify(data) }),

  listTransactions: (filters?: {
    type?: TxType;
    period?: Period;
    start_date?: string;
    end_date?: string;
    search?: string;
  }) => {
    const params = new URLSearchParams();
    if (filters?.type) params.set('type', filters.type);
    if (filters?.period) params.set('period', filters.period);
    if (filters?.start_date) params.set('start_date', filters.start_date);
    if (filters?.end_date) params.set('end_date', filters.end_date);
    if (filters?.search) params.set('search', filters.search);
    const q = params.toString();
    return request<Transaction[]>(`/transactions${q ? `?${q}` : ''}`);
  },
  createTransaction: (data: {
    amount: number;
    type: TxType;
    category_id?: string | null;
    payment_method_id: string;
    to_payment_method_id?: string | null;
    tx_date: string;
    notes?: string;
  }) => request<Transaction>('/transactions', { method: 'POST', body: JSON.stringify(data) }),
  updateTransaction: (
    id: string,
    data: {
      amount?: number;
      type?: TxType;
      category_id?: string | null;
      payment_method_id?: string;
      to_payment_method_id?: string | null;
      tx_date?: string;
      notes?: string;
    }
  ) => request<Transaction>(`/transactions/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteTransaction: (id: string) => request<void>(`/transactions/${id}`, { method: 'DELETE' }),
  parseText: (text: string) =>
    request<ParseTextResult>('/transactions/parse-text', { method: 'POST', body: JSON.stringify({ text }) }),
  importCsv: (csv_text: string, default_payment_method_id?: string | null) =>
    request<{ imported: number; skipped: number }>('/transactions/import/csv', {
      method: 'POST',
      body: JSON.stringify({ csv_text, default_payment_method_id }),
    }),

  listBudgets: (month: number, year: number) =>
    request<Budget[]>(`/budgets?month=${month}&year=${year}`),
  upsertBudget: (data: { category_id: string; limit_amount: number; month: number; year: number }) =>
    request<Budget>('/budgets', { method: 'POST', body: JSON.stringify(data) }),
  deleteBudget: (id: string) => request<void>(`/budgets/${id}`, { method: 'DELETE' }),

  listInvestments: () => request<Investment[]>('/investments'),
  createInvestment: (data: {
    name: string;
    symbol?: string;
    asset_type: AssetType;
    quantity: number;
    avg_buy_price: number;
    current_price?: number;
    returns_amount?: number;
    payment_method_id?: string | null;
    interest_rate?: number | null;
    maturity_date?: string | null;
    notes?: string;
  }) => request<Investment>('/investments', { method: 'POST', body: JSON.stringify(data) }),
  updateInvestment: (id: string, data: { current_price?: number; returns_amount?: number; name?: string }) =>
    request<Investment>(`/investments/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteInvestment: (id: string) => request<void>(`/investments/${id}`, { method: 'DELETE' }),

  listInvestmentTxs: () => request<InvestmentTx[]>('/investments/transactions'),
  recordInvestmentTx: (data: {
    investment_id: string;
    payment_method_id?: string | null;
    action: InvestmentAction;
    quantity: number;
    price_per_unit: number;
    total_amount?: number;
    tx_date: string;
    notes?: string;
  }) => request<InvestmentTx>('/investments/transactions', { method: 'POST', body: JSON.stringify(data) }),

  listBills: () => request<BillReminder[]>('/bills'),
  createBill: (data: {
    title: string;
    amount: number;
    due_day: number;
    category_id?: string | null;
    payment_method_id?: string | null;
  }) => request<BillReminder>('/bills', { method: 'POST', body: JSON.stringify(data) }),
  payBill: (id: string) => request<BillReminder>(`/bills/${id}/pay`, { method: 'POST' }),
  deleteBill: (id: string) => request<void>(`/bills/${id}`, { method: 'DELETE' }),

  listGoals: () => request<SavingsGoal[]>('/goals'),
  createGoal: (data: { name: string; target_amount: number; current_amount?: number; target_date?: string | null }) =>
    request<SavingsGoal>('/goals', { method: 'POST', body: JSON.stringify(data) }),
  contributeGoal: (id: string, data: { amount: number; payment_method_id?: string | null }) =>
    request<SavingsGoal>(`/goals/${id}/contribute`, { method: 'POST', body: JSON.stringify(data) }),
  deleteGoal: (id: string) => request<void>(`/goals/${id}`, { method: 'DELETE' }),

  listDebts: () => request<Debt[]>('/debts'),
  createDebt: (data: {
    person_name: string;
    direction: 'lent' | 'borrowed';
    principal_amount: number;
    due_date?: string | null;
    payment_method_id?: string | null;
    notes?: string;
  }) => request<Debt>('/debts', { method: 'POST', body: JSON.stringify(data) }),
  settleDebt: (id: string, data: { amount: number; payment_method_id?: string | null }) =>
    request<Debt>(`/debts/${id}/settle`, { method: 'POST', body: JSON.stringify(data) }),
  deleteDebt: (id: string) => request<void>(`/debts/${id}`, { method: 'DELETE' }),

  // --- EMI Tracker ---
  listEmis: () => request<EmiItem[]>('/emis'),
  createEmi: (data: {
    loan_name: string;
    monthly_amount: number;
    months_total: number;
    months_paid?: number;
    next_due_date: string;
    payment_method_id?: string | null;
    notes?: string;
  }) => request<EmiItem>('/emis', { method: 'POST', body: JSON.stringify(data) }),
  payEmi: (id: string, payment_method_id?: string | null) =>
    request<EmiItem>(`/emis/${id}/pay`, { method: 'POST', body: JSON.stringify({ payment_method_id }) }),
  deleteEmi: (id: string) => request<void>(`/emis/${id}`, { method: 'DELETE' }),

  // --- Smart Savings Hub ---
  getSavingsSummary: (period: Period = 'month') =>
    request<SmartSavingsSummary>(`/savings-hub/summary?period=${period}`),
  listSavingsChallenges: () => request<SavingsChallenge[]>('/savings-hub/challenges'),
  createSavingsChallenge: (data: {
    challenge_type: ChallengeType;
    title: string;
    mode?: ChallengeMode;
    target_amount?: number;
    min_amount?: number;
    max_amount?: number;
    step_amount?: number;
    total_slots?: number;
    daily_amount?: number;
    goal_id?: string | null;
  }) => request<SavingsChallenge>('/savings-hub/challenges', { method: 'POST', body: JSON.stringify(data) }),
  updateSavingsChallenge: (
    id: string,
    data: { status?: ChallengeStatus; target_amount?: number; daily_amount?: number; min_amount?: number; max_amount?: number; goal_id?: string | null }
  ) => request<SavingsChallenge>(`/savings-hub/challenges/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteSavingsChallenge: (id: string) => request<void>(`/savings-hub/challenges/${id}`, { method: 'DELETE' }),
  confirmSavingsSlot: (
    challengeId: string,
    data: { slot_index?: number | null; amount: number; goal_id?: string | null; payment_method_id?: string | null; notes?: string }
  ) => request<SavingsChallenge>(`/savings-hub/challenges/${challengeId}/confirm-slot`, { method: 'POST', body: JSON.stringify(data) }),
  listSavingsRecords: () => request<SavingsRecord[]>('/savings-hub/records'),
  listHabits: () => request<FinancialHabit[]>('/savings-hub/habits'),
  createHabit: (data: { title: string; frequency: 'daily' | 'weekly' | 'monthly' }) =>
    request<FinancialHabit>('/savings-hub/habits', { method: 'POST', body: JSON.stringify(data) }),
  updateHabit: (id: string, data: { title?: string; frequency?: 'daily' | 'weekly' | 'monthly'; status?: 'active' | 'paused' }) =>
    request<FinancialHabit>(`/savings-hub/habits/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteHabit: (id: string) => request<void>(`/savings-hub/habits/${id}`, { method: 'DELETE' }),
  logHabit: (id: string, data: { log_date: string; status: 'completed' | 'skipped' }) =>
    request<FinancialHabit>(`/savings-hub/habits/${id}/log`, { method: 'POST', body: JSON.stringify(data) }),
};

export async function downloadCsv(
  endpoint: string,
  filename: string,
  params: Record<string, string> = {}
): Promise<void> {
  const token = getStoredToken();
  const qs = new URLSearchParams(params).toString();
  const url = `${API_BASE}${endpoint}${qs ? `?${qs}` : ''}`;
  const res = await fetch(url, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) {
    throw new Error(`Export failed (${res.status})`);
  }
  const blob = await res.blob();
  const objUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(objUrl);
}

export function fmtMoney(val: string | number | undefined | null): string {
  const num = Number(val ?? 0);
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(Number.isFinite(num) ? num : 0);
}

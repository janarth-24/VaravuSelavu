import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type {
  Account,
  AccountType,
  AssetType,
  AuthResponse,
  AuthUser,
  Budget,
  Category,
  DashboardSummary,
  Investment,
  InvestmentAction,
  Period,
  SavingsGoal,
  Transaction,
  TxType,
} from './types';

let baseUrl = Platform.OS === 'android' ? 'http://192.168.1.108:8000/api/v1' : 'http://127.0.0.1:8000/api/v1';
let authToken: string | null = null;

const TOKEN_KEY = 'mt_access_token';
const USER_KEY = 'mt_user';
const URL_KEY = 'mt_api_url';

export function getApiBaseUrl() {
  return baseUrl;
}

export async function setApiBaseUrl(url: string) {
  baseUrl = url.replace(/\/+$/, '');
  await AsyncStorage.setItem(URL_KEY, baseUrl);
}

export function setAuthToken(token: string | null) {
  authToken = token;
}

export async function restoreSession(): Promise<AuthUser | null> {
  try {
    const savedUrl = await AsyncStorage.getItem(URL_KEY);
    if (savedUrl) baseUrl = savedUrl;
    const [token, rawUser] = await Promise.all([
      AsyncStorage.getItem(TOKEN_KEY),
      AsyncStorage.getItem(USER_KEY),
    ]);
    if (token && rawUser) {
      authToken = token;
      return JSON.parse(rawUser) as AuthUser;
    }
  } catch {
    // ignore corrupted storage
  }
  return null;
}

async function saveSession(res: AuthResponse) {
  authToken = res.access_token;
  await Promise.all([
    AsyncStorage.setItem(TOKEN_KEY, res.access_token),
    AsyncStorage.setItem(USER_KEY, JSON.stringify(res.user)),
  ]);
}

async function clearSession() {
  authToken = null;
  await Promise.all([AsyncStorage.removeItem(TOKEN_KEY), AsyncStorage.removeItem(USER_KEY)]);
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${baseUrl}${path}`, {
    headers: {
      'Content-Type': 'application/json',
      ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      ...(options?.headers || {}),
    },
    ...options,
  });
  if (!res.ok) {
    if (res.status === 401) {
      await clearSession();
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
    await saveSession(res);
    return res;
  },
  login: async (data: { email: string; password: string }) => {
    const res = await request<AuthResponse>('/auth/login', { method: 'POST', body: JSON.stringify(data) });
    await saveSession(res);
    return res;
  },
  logout: async () => {
    await clearSession();
  },
  getDashboard: (period: Period = 'month', month?: number, year?: number) => {
    const params = new URLSearchParams();
    params.set('period', period);
    if (month) params.set('month', String(month));
    if (year) params.set('year', String(year));
    return request<DashboardSummary>(`/dashboard?${params.toString()}`);
  },

  listAccounts: () => request<Account[]>('/accounts'),
  createAccount: (data: { name: string; type: AccountType; balance: number }) =>
    request<Account>('/accounts', { method: 'POST', body: JSON.stringify(data) }),
  updateAccount: (id: string, data: { name?: string; type?: AccountType; balance?: number }) =>
    request<Account>(`/accounts/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteAccount: (id: string) => request<void>(`/accounts/${id}`, { method: 'DELETE' }),

  listCategories: () => request<Category[]>('/categories'),
  createCategory: (data: { name: string; type: 'income' | 'expense' }) =>
    request<Category>('/categories', { method: 'POST', body: JSON.stringify(data) }),

  listTransactions: (filters?: {
    period?: Period;
    search?: string;
    start_date?: string;
    end_date?: string;
  }) => {
    const params = new URLSearchParams();
    if (filters?.period) params.set('period', filters.period);
    if (filters?.search) params.set('search', filters.search);
    if (filters?.start_date) params.set('start_date', filters.start_date);
    if (filters?.end_date) params.set('end_date', filters.end_date);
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
  deleteTransaction: (id: string) => request<void>(`/transactions/${id}`, { method: 'DELETE' }),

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
  }) => request<Investment>('/investments', { method: 'POST', body: JSON.stringify(data) }),
  updateInvestment: (id: string, data: { current_price?: number; returns_amount?: number }) =>
    request<Investment>(`/investments/${id}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteInvestment: (id: string) => request<void>(`/investments/${id}`, { method: 'DELETE' }),
  recordInvestmentTx: (data: {
    investment_id: string;
    payment_method_id?: string | null;
    action: InvestmentAction;
    quantity: number;
    price_per_unit: number;
    total_amount?: number;
    tx_date: string;
  }) => request('/investments/transactions', { method: 'POST', body: JSON.stringify(data) }),
  listGoals: () => request<SavingsGoal[]>('/goals'),
  createGoal: (data: { name: string; target_amount: number; current_amount?: number }) =>
    request<SavingsGoal>('/goals', { method: 'POST', body: JSON.stringify(data) }),
  contributeGoal: (id: string, data: { amount: number; payment_method_id?: string | null }) =>
    request<SavingsGoal>(`/goals/${id}/contribute`, { method: 'POST', body: JSON.stringify(data) }),
  deleteGoal: (id: string) => request<void>(`/goals/${id}`, { method: 'DELETE' }),
};

export function fmtMoney(val: string | number | undefined | null): string {
  const num = Number(val ?? 0);
  const sign = num < 0 ? '-' : '';
  return `${sign}₹${Math.abs(Number.isFinite(num) ? num : 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

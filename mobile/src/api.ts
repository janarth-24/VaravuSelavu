import AsyncStorage from '@react-native-async-storage/async-storage';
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
  Period,
  SavingsChallenge,
  SavingsGoal,
  SavingsRecord,
  SmartSavingsSummary,
  TimelineBucket,
  Transaction,
  TxType,
} from './types';

const DB_KEY = 'vs_offline_db_v1';
const SESSION_KEY = 'vs_offline_session_v1';
const SIGNED_OUT_KEY = 'vs_offline_signed_out_v1';
const CLOUD_CFG_KEY = 'vs_cloud_sync_cfg_v1';
const CLOUD_MAP_KEY = 'vs_cloud_sync_map_v1';
const AUTO_INCOME_KEY = 'vs_auto_income_v1';
const AUTO_BILLS_KEY = 'vs_auto_bills_v1';
const AUTO_SIPS_KEY = 'vs_auto_sips_v1';
const CAT_RULES_KEY = 'vs_cat_rules_v1';
const SAVINGS_HUB_KEY = 'vs_savings_hub_v1';
const DEFAULT_CLOUD_URL = 'https://money-tracker-api-ir5s.onrender.com';

interface StoredChallenge {
  id: string;
  user_id: string;
  challenge_type: ChallengeType;
  title: string;
  mode: ChallengeMode;
  status: ChallengeStatus;
  target_amount: number;
  saved_amount: number;
  config: Record<string, unknown>;
  created_at: string;
}

interface StoredSavingsRecord {
  id: string;
  user_id: string;
  challenge_id?: string | null;
  goal_id?: string | null;
  slot_index?: number | null;
  amount: number;
  saved_date: string;
  status: 'confirmed' | 'cancelled';
  notes?: string | null;
  confirmed_at: string;
}

interface StoredHabit {
  id: string;
  user_id: string;
  title: string;
  frequency: 'daily' | 'weekly' | 'monthly';
  status: 'active' | 'paused';
  is_default: boolean;
  logs: { log_date: string; status: 'completed' | 'skipped' }[];
  created_at: string;
}

interface SavingsHubDB {
  challenges: StoredChallenge[];
  records: StoredSavingsRecord[];
  habits: StoredHabit[];
}

const DEFAULT_HABITS: [string, 'daily' | 'weekly' | 'monthly'][] = [
  ['Record daily expenses', 'daily'],
  ['Save a fixed amount every day', 'daily'],
  ['Avoid unnecessary purchases', 'daily'],
  ['Stay within the daily budget', 'daily'],
  ['Review weekly expenses', 'weekly'],
  ['Review monthly savings', 'monthly'],
  ['Avoid impulse purchases', 'daily'],
];

async function loadHubDB(userId: string): Promise<SavingsHubDB> {
  try {
    const raw = await AsyncStorage.getItem(SAVINGS_HUB_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SavingsHubDB>;
      const db: SavingsHubDB = {
        challenges: parsed.challenges || [],
        records: parsed.records || [],
        habits: parsed.habits || [],
      };
      if (!db.habits.some((h) => h.user_id === userId)) {
        for (const [title, frequency] of DEFAULT_HABITS) {
          db.habits.push({
            id: uid(),
            user_id: userId,
            title,
            frequency,
            status: 'active',
            is_default: true,
            logs: [],
            created_at: new Date().toISOString(),
          });
        }
        await AsyncStorage.setItem(SAVINGS_HUB_KEY, JSON.stringify(db));
      }
      return db;
    }
  } catch {
    // ignore
  }
  const fresh: SavingsHubDB = {
    challenges: [],
    records: [],
    habits: DEFAULT_HABITS.map(([title, frequency]) => ({
      id: uid(),
      user_id: userId,
      title,
      frequency,
      status: 'active',
      is_default: true,
      logs: [],
      created_at: new Date().toISOString(),
    })),
  };
  await AsyncStorage.setItem(SAVINGS_HUB_KEY, JSON.stringify(fresh));
  return fresh;
}

async function saveHubDB(hub: SavingsHubDB): Promise<void> {
  await AsyncStorage.setItem(SAVINGS_HUB_KEY, JSON.stringify(hub));
}

export interface AutoIncomeRule {
  id: string;
  user_id: string;
  title: string;
  amount: number;
  day_of_month: number;
  payment_method_id: string;
  category_id?: string | null;
  last_credited_month?: string | null;
}

export interface CloudSyncConfig {
  email: string;
  password?: string;
  token: string;
  apiUrl: string;
  lastSyncAt?: string;
}

async function fetchWithWakeRetry(url: string, init?: RequestInit, retries = 4): Promise<Response> {
  let lastErr: unknown = null;
  for (let i = 0; i <= retries; i++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    try {
      const res = await fetch(url, { ...init, signal: controller.signal });
      clearTimeout(timer);
      if (res.status === 502 || res.status === 503 || res.status === 504) {
        if (i < retries) {
          await new Promise((r) => setTimeout(r, 4000));
          continue;
        }
      }
      return res;
    } catch (e) {
      clearTimeout(timer);
      lastErr = e;
      if (i < retries) {
        await new Promise((r) => setTimeout(r, 4000));
        continue;
      }
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Server is waking up. Please try again in 20 seconds.');
}

async function wakeCloudServer(base: string): Promise<void> {
  await fetchWithWakeRetry(`${base}/api/v1/health`, { method: 'GET' }, 4);
}

interface SyncIdMap {
  accounts: Record<string, string>;
  categories: Record<string, string>;
  transactions: Record<string, string>;
  investments: Record<string, string>;
  budgets: Record<string, string>;
  goals: Record<string, string>;
  bills?: Record<string, string>;
  debts?: Record<string, string>;
  emis?: Record<string, string>;
}

interface StoredUser extends AuthUser {
  password: string;
}

interface StoredBudget {
  id: string;
  user_id: string;
  category_id: string;
  limit_amount: number;
  month: number;
  year: number;
}

interface StoredInvestment {
  id: string;
  user_id: string;
  name: string;
  symbol?: string | null;
  asset_type: AssetType;
  quantity: number;
  avg_buy_price: number;
  current_price: number;
  sip_day?: number | null;
  sip_amount?: number | null;
  sip_account_id?: string | null;
  sip_last_paid_month?: string | null;
  interest_rate?: number | null;
  maturity_date?: string | null;
  created_at: string;
}

interface StoredAccount {
  id: string;
  user_id: string;
  name: string;
  type: AccountType;
  balance: number;
  credit_limit?: number | null;
  statement_day?: number | null;
  due_day?: number | null;
}

interface StoredDebt {
  id: string;
  user_id: string;
  person_name: string;
  direction: 'lent' | 'borrowed';
  principal_amount: number;
  remaining_amount: number;
  due_date?: string | null;
  notes?: string | null;
  created_at: string;
}

interface StoredEmi {
  id: string;
  user_id: string;
  loan_name: string;
  monthly_amount: number;
  months_total: number;
  months_paid: number;
  next_due_date: string;
  payment_method_id?: string | null;
  notes?: string | null;
  created_at: string;
}

interface StoredCategory {
  id: string;
  user_id: string;
  name: string;
  type: 'income' | 'expense';
}

interface StoredTransaction {
  id: string;
  user_id: string;
  amount: number;
  type: TxType;
  category_id?: string | null;
  payment_method_id?: string | null;
  to_payment_method_id?: string | null;
  tx_date: string;
  notes?: string | null;
}

interface StoredGoal {
  id: string;
  user_id: string;
  name: string;
  target_amount: number;
  current_amount: number;
  created_at: string;
}

interface StoredBill {
  id: string;
  user_id: string;
  title: string;
  amount: number;
  due_day: number;
  category_id?: string | null;
  payment_method_id?: string | null;
  last_paid_month?: string | null; // YYYY-MM
  repeat_days?: number | null;
  last_paid_date?: string | null; // YYYY-MM-DD
}

interface OfflineDB {
  users: StoredUser[];
  accounts: StoredAccount[];
  categories: StoredCategory[];
  transactions: StoredTransaction[];
  budgets: StoredBudget[];
  investments: StoredInvestment[];
  goals: StoredGoal[];
  bills: StoredBill[];
  debts?: StoredDebt[];
  emis?: StoredEmi[];
}

const DEFAULT_CATEGORIES: { name: string; type: 'income' | 'expense' }[] = [
  { name: 'Salary', type: 'income' },
  { name: 'Freelance', type: 'income' },
  { name: 'Dividends & Interest', type: 'income' },
  { name: 'Other Income', type: 'income' },
  { name: 'Food & Dining', type: 'expense' },
  { name: 'Groceries', type: 'expense' },
  { name: 'Transport', type: 'expense' },
  { name: 'Rent & Bills', type: 'expense' },
  { name: 'Shopping', type: 'expense' },
  { name: 'Entertainment', type: 'expense' },
  { name: 'Healthcare', type: 'expense' },
  { name: 'Other Expense', type: 'expense' },
];

const DEFAULT_ACCOUNTS: { name: string; type: AccountType; balance: number }[] = [
  { name: 'Cash Wallet', type: 'cash', balance: 0 },
  { name: 'Primary Bank', type: 'bank', balance: 0 },
  { name: 'UPI / Digital', type: 'upi', balance: 0 },
];

let currentUserId: string | null = null;

function uid(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

async function loadDB(): Promise<OfflineDB> {
  try {
    const raw = await AsyncStorage.getItem(DB_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<OfflineDB>;
      return {
        users: parsed.users || [],
        accounts: parsed.accounts || [],
        categories: parsed.categories || [],
        transactions: parsed.transactions || [],
        budgets: parsed.budgets || [],
        investments: parsed.investments || [],
        goals: parsed.goals || [],
        bills: parsed.bills || [],
        debts: parsed.debts || [],
      };
    }
  } catch {
    // ignore corrupted data
  }
  return { users: [], accounts: [], categories: [], transactions: [], budgets: [], investments: [], goals: [], bills: [], debts: [] };
}

async function saveDB(db: OfflineDB): Promise<void> {
  await AsyncStorage.setItem(DB_KEY, JSON.stringify(db));
}

function requireUserId(): string {
  if (!currentUserId) throw new Error('Please sign in first');
  return currentUserId;
}

function periodStartDate(now: Date, period: Period): Date {
  const d = new Date(now);
  if (period === 'day') {
    d.setHours(0, 0, 0, 0);
    return d;
  }
  if (period === 'week') {
    const day = (d.getDay() + 6) % 7; // Monday = 0
    d.setDate(d.getDate() - day);
    d.setHours(0, 0, 0, 0);
    return d;
  }
  if (period === 'year') {
    return new Date(d.getFullYear(), 0, 1, 0, 0, 0, 0);
  }
  return new Date(d.getFullYear(), d.getMonth(), 1, 0, 0, 0, 0);
}

function bucketInfo(dt: Date, period: Period): { key: string; label: string } {
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const day = String(dt.getDate()).padStart(2, '0');
  if (period === 'day') {
    return {
      key: `${y}-${m}-${day}`,
      label: dt.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }),
    };
  }
  if (period === 'week') {
    const jan1 = new Date(y, 0, 1);
    const week = Math.ceil(((dt.getTime() - jan1.getTime()) / 86400000 + jan1.getDay() + 1) / 7);
    return { key: `${y}-W${String(week).padStart(2, '0')}`, label: `Week ${week}, ${y}` };
  }
  if (period === 'year') {
    return { key: `${y}`, label: `${y}` };
  }
  return {
    key: `${y}-${m}`,
    label: dt.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' }),
  };
}

function serializeTx(tx: StoredTransaction, db: OfflineDB): Transaction {
  const cat = db.categories.find((c) => c.id === tx.category_id);
  const src = db.accounts.find((a) => a.id === tx.payment_method_id);
  const dst = db.accounts.find((a) => a.id === tx.to_payment_method_id);
  return {
    id: tx.id,
    amount: tx.amount.toFixed(2),
    type: tx.type,
    category_id: tx.category_id ?? null,
    category_name: cat ? cat.name : tx.type === 'transfer' ? 'Transfer' : null,
    payment_method_id: tx.payment_method_id ?? null,
    payment_method_name: src ? src.name : null,
    to_payment_method_id: tx.to_payment_method_id ?? null,
    to_payment_method_name: dst ? dst.name : null,
    tx_date: tx.tx_date,
    notes: tx.notes ?? null,
  };
}

function serializeInvestment(inv: StoredInvestment): Investment {
  const invested = inv.quantity * inv.avg_buy_price;
  const current = inv.quantity * inv.current_price;
  const pnl = current - invested;
  const pnlPct = invested > 0 ? Math.round((pnl / invested) * 10000) / 100 : 0;
  const now = new Date();
  const curMonth = now.toISOString().slice(0, 7);
  const isSipDue =
    inv.asset_type === 'sip' &&
    typeof inv.sip_day === 'number' &&
    inv.sip_day >= 1 &&
    now.getDate() >= inv.sip_day &&
    inv.sip_last_paid_month !== curMonth;
  return {
    id: inv.id,
    name: inv.name,
    symbol: inv.symbol ?? null,
    asset_type: inv.asset_type,
    quantity: String(inv.quantity),
    avg_buy_price: inv.avg_buy_price.toFixed(2),
    current_price: inv.current_price.toFixed(2),
    invested_value: invested.toFixed(2),
    current_value: current.toFixed(2),
    unrealized_pnl: pnl.toFixed(2),
    pnl_percent: pnlPct,
    sip_day: inv.sip_day ?? null,
    sip_amount: inv.sip_amount !== undefined && inv.sip_amount !== null ? inv.sip_amount.toFixed(2) : null,
    sip_account_id: inv.sip_account_id ?? null,
    sip_last_paid_month: inv.sip_last_paid_month ?? null,
    is_sip_due: isSipDue,
    interest_rate: inv.interest_rate !== undefined && inv.interest_rate !== null ? String(inv.interest_rate) : null,
    maturity_date: inv.maturity_date ?? null,
  };
}

export async function restoreSession(): Promise<AuthUser | null> {
  try {
    const raw = await AsyncStorage.getItem(SESSION_KEY);
    if (raw) {
      const user = JSON.parse(raw) as AuthUser;
      currentUserId = user.id;
      return user;
    }
    const signedOut = await AsyncStorage.getItem(SIGNED_OUT_KEY);
    if (!signedOut) {
      const db = await loadDB();
      if (db.users.length === 1) {
        const u = db.users[0];
        const publicUser: AuthUser = { id: u.id, email: u.email, full_name: u.full_name };
        currentUserId = publicUser.id;
        await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(publicUser));
        return publicUser;
      }
    }
  } catch {
    // ignore
  }
  return null;
}

export const api = {
  quickSetup: async (fullName: string, email?: string): Promise<AuthResponse> => {
    const cleanName = fullName.trim();
    if (!cleanName) {
      throw new Error('Please enter your name to continue');
    }
    const db = await loadDB();
    const loginId = (email?.trim() || cleanName.replace(/\s+/g, '.').toLowerCase()).toLowerCase();
    const existing = db.users.find((u) => u.email === loginId);
    if (existing) {
      const publicUser: AuthUser = { id: existing.id, email: existing.email, full_name: existing.full_name || cleanName };
      currentUserId = publicUser.id;
      await AsyncStorage.removeItem(SIGNED_OUT_KEY);
      await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(publicUser));
      return { access_token: 'offline-local', token_type: 'bearer', user: publicUser };
    }
    const newUser: StoredUser = {
      id: uid(),
      email: loginId,
      full_name: cleanName,
      password: '',
    };
    db.users.push(newUser);
    for (const c of DEFAULT_CATEGORIES) {
      db.categories.push({ id: uid(), user_id: newUser.id, name: c.name, type: c.type });
    }
    for (const a of DEFAULT_ACCOUNTS) {
      db.accounts.push({ id: uid(), user_id: newUser.id, name: a.name, type: a.type, balance: a.balance });
    }
    await saveDB(db);
    const publicUser: AuthUser = { id: newUser.id, email: newUser.email, full_name: newUser.full_name };
    currentUserId = publicUser.id;
    await AsyncStorage.removeItem(SIGNED_OUT_KEY);
    await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(publicUser));
    return { access_token: 'offline-local', token_type: 'bearer', user: publicUser };
  },
  register: async (data: { email: string; password: string; full_name?: string }): Promise<AuthResponse> => {
    const db = await loadDB();
    const loginId = data.email.trim().toLowerCase();
    if (db.users.some((u) => u.email === loginId)) {
      throw new Error('An account with this login ID / email already exists');
    }
    const newUser: StoredUser = {
      id: uid(),
      email: loginId,
      full_name: data.full_name?.trim() || null,
      password: data.password,
    };
    db.users.push(newUser);
    for (const c of DEFAULT_CATEGORIES) {
      db.categories.push({ id: uid(), user_id: newUser.id, name: c.name, type: c.type });
    }
    for (const a of DEFAULT_ACCOUNTS) {
      db.accounts.push({ id: uid(), user_id: newUser.id, name: a.name, type: a.type, balance: a.balance });
    }
    await saveDB(db);
    const publicUser: AuthUser = { id: newUser.id, email: newUser.email, full_name: newUser.full_name };
    currentUserId = publicUser.id;
    await AsyncStorage.removeItem(SIGNED_OUT_KEY);
    await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(publicUser));
    return { access_token: 'offline-local', token_type: 'bearer', user: publicUser };
  },

  login: async (data: { email: string; password: string }): Promise<AuthResponse> => {
    const db = await loadDB();
    const loginId = data.email.trim().toLowerCase();
    const user = db.users.find((u) => u.email === loginId && u.password === data.password);
    if (!user) {
      throw new Error('Invalid login ID or password');
    }
    const publicUser: AuthUser = { id: user.id, email: user.email, full_name: user.full_name };
    currentUserId = publicUser.id;
    await AsyncStorage.removeItem(SIGNED_OUT_KEY);
    await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(publicUser));
    return { access_token: 'offline-local', token_type: 'bearer', user: publicUser };
  },

  logout: async () => {
    currentUserId = null;
    await AsyncStorage.setItem(SIGNED_OUT_KEY, '1');
    await AsyncStorage.removeItem(SESSION_KEY);
    await AsyncStorage.removeItem(CLOUD_CFG_KEY);
  },

  deleteMyUserAccount: async (): Promise<void> => {
    const uid = currentUserId;
    try {
      const rawCfg = await AsyncStorage.getItem(CLOUD_CFG_KEY);
      if (rawCfg) {
        const cfg = JSON.parse(rawCfg) as CloudSyncConfig;
        const base = (cfg?.apiUrl || DEFAULT_CLOUD_URL).replace(/\/+$/, '');
        if (cfg?.token) {
          await fetch(`${base}/api/v1/auth/me`, {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${cfg.token}` },
          });
        }
      }
    } catch {
      // Proceed with local erasure even if offline
    }
    if (uid) {
      const db = await loadDB();
      db.users = db.users.filter((u) => u.id !== uid);
      db.accounts = db.accounts.filter((a) => a.user_id !== uid);
      db.categories = db.categories.filter((c) => c.user_id !== uid);
      db.transactions = db.transactions.filter((t) => t.user_id !== uid);
      db.budgets = db.budgets.filter((b) => b.user_id !== uid);
      db.investments = db.investments.filter((i) => i.user_id !== uid);
      db.bills = db.bills.filter((b) => b.user_id !== uid);
      db.goals = db.goals.filter((g) => g.user_id !== uid);
      if (db.debts) {
        db.debts = db.debts.filter((d) => d.user_id !== uid);
      }
      if (db.emis) {
        db.emis = db.emis.filter((e) => e.user_id !== uid);
      }
      await saveDB(db);

      const hub = await loadHubDB(uid);
      hub.challenges = hub.challenges.filter((c) => c.user_id !== uid);
      hub.records = hub.records.filter((r) => r.user_id !== uid);
      hub.habits = hub.habits.filter((h) => h.user_id !== uid);
      await saveHubDB(hub);
    }
    currentUserId = null;
    await AsyncStorage.removeItem(CLOUD_CFG_KEY);
    await AsyncStorage.removeItem(SESSION_KEY);
    await AsyncStorage.setItem(SIGNED_OUT_KEY, '1');
  },

  getDashboard: async (period: Period = 'month'): Promise<DashboardSummary> => {
    const userId = requireUserId();
    const db = await loadDB();
    const now = new Date();
    const startDt = periodStartDate(now, period);

    const accounts = db.accounts.filter((a) => a.user_id === userId);
    const totalCash = accounts.reduce((sum, a) => sum + Number(a.balance || 0), 0);

    const investments = db.investments.filter((i) => i.user_id === userId);
    const totalInvested = investments.reduce((sum, i) => sum + i.quantity * i.avg_buy_price, 0);
    const portfolioVal = investments.reduce((sum, i) => sum + i.quantity * i.current_price, 0);
    const unrealizedPnl = portfolioVal - totalInvested;
    const pnlPercent = totalInvested > 0 ? Math.round((unrealizedPnl / totalInvested) * 10000) / 100 : 0;

    const userTxs = db.transactions
      .filter((t) => t.user_id === userId)
      .sort((a, b) => new Date(b.tx_date).getTime() - new Date(a.tx_date).getTime());

    let periodIncome = 0;
    let periodExpense = 0;
    let priorNet = 0;
    let allTxsNet = 0;
    const buckets: Record<string, { label: string; income: number; expense: number; transfer: number }> = {};

    for (const tx of userTxs) {
      const dt = new Date(tx.tx_date);
      if (tx.type === 'income') allTxsNet += tx.amount;
      else if (tx.type === 'expense') allTxsNet -= tx.amount;

      const b = bucketInfo(dt, period);
      if (!buckets[b.key]) {
        buckets[b.key] = { label: b.label, income: 0, expense: 0, transfer: 0 };
      }
      if (tx.type === 'income') buckets[b.key].income += tx.amount;
      else if (tx.type === 'expense') buckets[b.key].expense += tx.amount;
      else if (tx.type === 'transfer') buckets[b.key].transfer += tx.amount;

      if (dt >= startDt) {
        if (tx.type === 'income') periodIncome += tx.amount;
        else if (tx.type === 'expense') periodExpense += tx.amount;
      } else {
        if (tx.type === 'income') priorNet += tx.amount;
        else if (tx.type === 'expense') priorNet -= tx.amount;
      }
    }

    const initialOpening = totalCash - allTxsNet;
    const carryFwd = initialOpening + priorNet;
    const periodNet = periodIncome - periodExpense;
    const closingBal = carryFwd + periodNet;

    let running = initialOpening;
    const chronological: TimelineBucket[] = Object.keys(buckets)
      .sort()
      .map((k) => {
        const b = buckets[k];
        const net = b.income - b.expense;
        const opening = running;
        const closing = opening + net;
        running = closing;
        return {
          label: b.label,
          opening_balance: opening.toFixed(2),
          income: b.income.toFixed(2),
          expense: b.expense.toFixed(2),
          transfer: b.transfer.toFixed(2),
          net: net.toFixed(2),
          closing_balance: closing.toFixed(2),
        };
      });

    return {
      period,
      net_worth: (totalCash + portfolioVal).toFixed(2),
      total_cash_balance: totalCash.toFixed(2),
      portfolio_value: portfolioVal.toFixed(2),
      total_invested: totalInvested.toFixed(2),
      unrealized_pnl: unrealizedPnl.toFixed(2),
      pnl_percent: pnlPercent,
      carry_forward_balance: carryFwd.toFixed(2),
      monthly_income: periodIncome.toFixed(2),
      monthly_expense: periodExpense.toFixed(2),
      monthly_net: periodNet.toFixed(2),
      closing_balance: closingBal.toFixed(2),
      timeline: chronological.reverse().slice(0, 12),
      recent_transactions: userTxs.slice(0, 8).map((tx) => serializeTx(tx, db)),
    };
  },

  listAccounts: async (): Promise<Account[]> => {
    const userId = requireUserId();
    const db = await loadDB();
    return db.accounts
      .filter((a) => a.user_id === userId)
      .map((a) => ({
        id: a.id,
        name: a.name,
        type: a.type,
        balance: a.balance.toFixed(2),
        credit_limit: a.credit_limit != null ? a.credit_limit.toFixed(2) : null,
        statement_day: a.statement_day ?? null,
        due_day: a.due_day ?? null,
      }));
  },

  createAccount: async (data: {
    name: string;
    type: AccountType;
    balance: number;
    credit_limit?: number | null;
    statement_day?: number | null;
    due_day?: number | null;
  }): Promise<Account> => {
    const userId = requireUserId();
    const db = await loadDB();
    const acc: StoredAccount = {
      id: uid(),
      user_id: userId,
      name: data.name.trim(),
      type: data.type,
      balance: data.balance,
      credit_limit: data.credit_limit ?? null,
      statement_day: data.statement_day ?? null,
      due_day: data.due_day ?? null,
    };
    db.accounts.push(acc);
    await saveDB(db);
    return {
      id: acc.id,
      name: acc.name,
      type: acc.type,
      balance: acc.balance.toFixed(2),
      credit_limit: acc.credit_limit != null ? acc.credit_limit.toFixed(2) : null,
      statement_day: acc.statement_day ?? null,
      due_day: acc.due_day ?? null,
    };
  },

  updateAccount: async (
    id: string,
    data: {
      name?: string;
      type?: AccountType;
      balance?: number;
      credit_limit?: number | null;
      statement_day?: number | null;
      due_day?: number | null;
    }
  ): Promise<Account> => {
    const userId = requireUserId();
    const db = await loadDB();
    const acc = db.accounts.find((a) => a.id === id && a.user_id === userId);
    if (!acc) throw new Error('Account not found');
    if (data.name !== undefined) acc.name = data.name.trim();
    if (data.type !== undefined) acc.type = data.type;
    if (data.balance !== undefined) acc.balance = data.balance;
    if (data.credit_limit !== undefined) acc.credit_limit = data.credit_limit;
    if (data.statement_day !== undefined) acc.statement_day = data.statement_day;
    if (data.due_day !== undefined) acc.due_day = data.due_day;
    await saveDB(db);
    return {
      id: acc.id,
      name: acc.name,
      type: acc.type,
      balance: acc.balance.toFixed(2),
      credit_limit: acc.credit_limit != null ? acc.credit_limit.toFixed(2) : null,
      statement_day: acc.statement_day ?? null,
      due_day: acc.due_day ?? null,
    };
  },

  deleteAccount: async (id: string): Promise<void> => {
    const userId = requireUserId();
    const db = await loadDB();
    db.accounts = db.accounts.filter((a) => !(a.id === id && a.user_id === userId));
    await saveDB(db);
  },

  listCategories: async (): Promise<Category[]> => {
    const userId = requireUserId();
    const db = await loadDB();
    return db.categories
      .filter((c) => c.user_id === userId)
      .map((c) => ({ id: c.id, name: c.name, type: c.type }));
  },

  createCategory: async (data: { name: string; type: 'income' | 'expense' }): Promise<Category> => {
    const userId = requireUserId();
    const db = await loadDB();
    const cat: StoredCategory = { id: uid(), user_id: userId, name: data.name.trim(), type: data.type };
    db.categories.push(cat);
    await saveDB(db);
    return { id: cat.id, name: cat.name, type: cat.type };
  },

  listTransactions: async (filters?: {
    period?: Period;
    search?: string;
    start_date?: string;
    end_date?: string;
  }): Promise<Transaction[]> => {
    const userId = requireUserId();
    const db = await loadDB();
    let list = db.transactions.filter((t) => t.user_id === userId);

    if (filters?.period) {
      const start = periodStartDate(new Date(), filters.period);
      list = list.filter((t) => new Date(t.tx_date) >= start);
    }
    if (filters?.start_date) {
      const sd = new Date(`${filters.start_date}T00:00:00`);
      if (!Number.isNaN(sd.getTime())) list = list.filter((t) => new Date(t.tx_date) >= sd);
    }
    if (filters?.end_date) {
      const ed = new Date(`${filters.end_date}T23:59:59`);
      if (!Number.isNaN(ed.getTime())) list = list.filter((t) => new Date(t.tx_date) <= ed);
    }
    if (filters?.search?.trim()) {
      const q = filters.search.trim().toLowerCase();
      list = list.filter((t) => {
        const cat = db.categories.find((c) => c.id === t.category_id)?.name.toLowerCase() || '';
        const acc = db.accounts.find((a) => a.id === t.payment_method_id)?.name.toLowerCase() || '';
        const notes = (t.notes || '').toLowerCase();
        const amt = String(t.amount || '');
        const typ = (t.type || '').toLowerCase();
        return cat.includes(q) || acc.includes(q) || notes.includes(q) || amt.includes(q) || typ.includes(q);
      });
    }

    return list
      .sort((a, b) => new Date(b.tx_date).getTime() - new Date(a.tx_date).getTime())
      .map((t) => serializeTx(t, db));
  },

  createTransaction: async (data: {
    amount: number;
    type: TxType;
    category_id?: string | null;
    payment_method_id: string;
    to_payment_method_id?: string | null;
    tx_date: string;
    notes?: string;
  }): Promise<Transaction> => {
    const userId = requireUserId();
    const db = await loadDB();
    const src = db.accounts.find((a) => a.id === data.payment_method_id && a.user_id === userId);
    if (!src) throw new Error('Source account not found');

    if (data.type === 'transfer') {
      if (!data.to_payment_method_id || data.to_payment_method_id === data.payment_method_id) {
        throw new Error('Select a different destination account');
      }
      const dst = db.accounts.find((a) => a.id === data.to_payment_method_id && a.user_id === userId);
      if (!dst) throw new Error('Destination account not found');
      src.balance -= data.amount;
      dst.balance += data.amount;
    } else if (data.type === 'income') {
      src.balance += data.amount;
    } else {
      src.balance -= data.amount;
    }

    const tx: StoredTransaction = {
      id: uid(),
      user_id: userId,
      amount: data.amount,
      type: data.type,
      category_id: data.type === 'transfer' ? null : data.category_id ?? null,
      payment_method_id: data.payment_method_id,
      to_payment_method_id: data.type === 'transfer' ? data.to_payment_method_id ?? null : null,
      tx_date: data.tx_date,
      notes: data.notes ?? null,
    };
    db.transactions.push(tx);
    await saveDB(db);
    if (data.category_id && data.notes) {
      const words = data.notes
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 3 && !/^\d+$/.test(w));
      if (words.length > 0) {
        try {
          const rawRules = await AsyncStorage.getItem(CAT_RULES_KEY);
          const rules: Record<string, string> = rawRules ? JSON.parse(rawRules) : {};
          for (const w of words.slice(0, 3)) {
            rules[w] = data.category_id;
          }
          await AsyncStorage.setItem(CAT_RULES_KEY, JSON.stringify(rules));
        } catch {
          // ignore
        }
      }
    }
    return serializeTx(tx, db);
  },

  updateTransaction: async (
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
  ): Promise<Transaction> => {
    const userId = requireUserId();
    const db = await loadDB();
    const tx = db.transactions.find((t) => t.id === id && t.user_id === userId);
    if (!tx) throw new Error('Transaction not found');

    const oldSrc = db.accounts.find((a) => a.id === tx.payment_method_id && a.user_id === userId);
    const oldDst = db.accounts.find((a) => a.id === tx.to_payment_method_id && a.user_id === userId);
    if (tx.type === 'income' && oldSrc) oldSrc.balance -= tx.amount;
    else if (tx.type === 'expense' && oldSrc) oldSrc.balance += tx.amount;
    else if (tx.type === 'transfer') {
      if (oldSrc) oldSrc.balance += tx.amount;
      if (oldDst) oldDst.balance -= tx.amount;
    }

    const newType = data.type ?? tx.type;
    const newAmt = data.amount !== undefined ? data.amount : tx.amount;
    const newSrcId = data.payment_method_id ?? tx.payment_method_id;
    const newDstId = data.to_payment_method_id !== undefined ? data.to_payment_method_id : tx.to_payment_method_id;
    const newSrc = db.accounts.find((a) => a.id === newSrcId && a.user_id === userId);
    const newDst = newDstId ? db.accounts.find((a) => a.id === newDstId && a.user_id === userId) : undefined;
    if (!newSrc) throw new Error('Source account not found');
    if (newType === 'transfer' && (!newDst || newDst.id === newSrc.id)) {
      throw new Error('Select a different destination account');
    }

    if (newType === 'income') newSrc.balance += newAmt;
    else if (newType === 'expense') newSrc.balance -= newAmt;
    else if (newType === 'transfer' && newDst) {
      newSrc.balance -= newAmt;
      newDst.balance += newAmt;
    }

    tx.type = newType;
    tx.amount = newAmt;
    tx.payment_method_id = newSrc.id;
    tx.to_payment_method_id = newType === 'transfer' ? newDstId ?? null : null;
    tx.category_id = newType === 'transfer' ? null : data.category_id !== undefined ? data.category_id : tx.category_id;
    if (data.tx_date !== undefined) tx.tx_date = data.tx_date;
    if (data.notes !== undefined) tx.notes = data.notes;
    await saveDB(db);
    return serializeTx(tx, db);
  },

  deleteTransaction: async (id: string): Promise<void> => {
    const userId = requireUserId();
    const db = await loadDB();
    const tx = db.transactions.find((t) => t.id === id && t.user_id === userId);
    if (!tx) return;

    const src = db.accounts.find((a) => a.id === tx.payment_method_id);
    const dst = db.accounts.find((a) => a.id === tx.to_payment_method_id);
    if (tx.type === 'income' && src) src.balance -= tx.amount;
    else if (tx.type === 'expense' && src) src.balance += tx.amount;
    else if (tx.type === 'transfer') {
      if (src) src.balance += tx.amount;
      if (dst) dst.balance -= tx.amount;
    }

    db.transactions = db.transactions.filter((t) => t.id !== id);
    await saveDB(db);
  },

  listBudgets: async (month: number, year: number): Promise<Budget[]> => {
    const userId = requireUserId();
    const db = await loadDB();
    const userBudgets = db.budgets.filter((b) => b.user_id === userId && b.month === month && b.year === year);
    return userBudgets.map((b) => {
      const cat = db.categories.find((c) => c.id === b.category_id);
      const spent = db.transactions
        .filter((t) => {
          if (t.user_id !== userId || t.type !== 'expense' || t.category_id !== b.category_id) return false;
          const dt = new Date(t.tx_date);
          return dt.getMonth() + 1 === month && dt.getFullYear() === year;
        })
        .reduce((sum, t) => sum + t.amount, 0);
      return {
        id: b.id,
        category_id: b.category_id,
        category_name: cat ? cat.name : 'Category',
        limit_amount: b.limit_amount.toFixed(2),
        spent_amount: spent.toFixed(2),
        month: b.month,
        year: b.year,
      };
    });
  },

  upsertBudget: async (data: { category_id: string; limit_amount: number; month: number; year: number }): Promise<Budget> => {
    const userId = requireUserId();
    const db = await loadDB();
    let b = db.budgets.find(
      (x) => x.user_id === userId && x.category_id === data.category_id && x.month === data.month && x.year === data.year
    );
    if (b) {
      b.limit_amount = data.limit_amount;
    } else {
      b = { id: uid(), user_id: userId, category_id: data.category_id, limit_amount: data.limit_amount, month: data.month, year: data.year };
      db.budgets.push(b);
    }
    await saveDB(db);
    const list = await api.listBudgets(data.month, data.year);
    return list.find((x) => x.id === b!.id)!;
  },

  deleteBudget: async (id: string): Promise<void> => {
    const userId = requireUserId();
    const db = await loadDB();
    db.budgets = db.budgets.filter((b) => !(b.id === id && b.user_id === userId));
    await saveDB(db);
  },

  listInvestments: async (): Promise<Investment[]> => {
    const userId = requireUserId();
    const db = await loadDB();
    return db.investments.filter((i) => i.user_id === userId).map(serializeInvestment);
  },

  createInvestment: async (data: {
    name: string;
    symbol?: string;
    asset_type: AssetType;
    quantity: number;
    avg_buy_price: number;
    current_price?: number;
    returns_amount?: number;
    payment_method_id?: string | null;
    sip_day?: number | null;
    sip_amount?: number | null;
    interest_rate?: number | null;
    maturity_date?: string | null;
  }): Promise<Investment> => {
    const userId = requireUserId();
    const db = await loadDB();
    let curPrice = data.avg_buy_price;
    if (data.current_price !== undefined) curPrice = data.current_price;
    else if (data.returns_amount !== undefined && data.quantity > 0) {
      curPrice = Math.max(0, data.avg_buy_price + data.returns_amount / data.quantity);
    }

    const totalCost = data.quantity * data.avg_buy_price;
    const isSip = data.asset_type === 'sip';
    const curMonth = new Date().toISOString().slice(0, 7);
    const inv: StoredInvestment = {
      id: uid(),
      user_id: userId,
      name: data.name.trim(),
      symbol: data.symbol?.trim().toUpperCase() || null,
      asset_type: data.asset_type,
      quantity: data.quantity,
      avg_buy_price: data.avg_buy_price,
      current_price: curPrice,
      sip_day: isSip ? Math.min(28, Math.max(1, Math.round(data.sip_day || 5))) : null,
      sip_amount: isSip ? (data.sip_amount && data.sip_amount > 0 ? data.sip_amount : totalCost) : null,
      sip_account_id: isSip ? (data.payment_method_id ?? null) : null,
      sip_last_paid_month: isSip && totalCost > 0 ? curMonth : null,
      interest_rate: data.interest_rate ?? null,
      maturity_date: data.maturity_date ?? null,
      created_at: new Date().toISOString(),
    };
    db.investments.push(inv);
    if (totalCost > 0) {
      if (data.payment_method_id) {
        const acc = db.accounts.find((a) => a.id === data.payment_method_id && a.user_id === userId);
        if (acc) acc.balance -= totalCost;
      }
      db.transactions.push({
        id: uid(),
        user_id: userId,
        amount: totalCost,
        type: 'expense',
        payment_method_id: data.payment_method_id ?? null,
        tx_date: new Date().toISOString(),
        notes: `Investment Buy: ${inv.name}`,
      });
    }
    if (data.returns_amount !== undefined && data.returns_amount !== 0) {
      db.transactions.push({
        id: uid(),
        user_id: userId,
        amount: Math.abs(data.returns_amount),
        type: data.returns_amount > 0 ? 'income' : 'expense',
        tx_date: new Date().toISOString(),
        notes: `Investment Return: ${inv.name}`,
      });
    }

    await saveDB(db);
    return serializeInvestment(inv);
  },

  paySipInstallment: async (investmentId: string, accountId?: string | null): Promise<Investment> => {
    const userId = requireUserId();
    const db = await loadDB();
    const inv = db.investments.find((i) => i.id === investmentId && i.user_id === userId);
    if (!inv) throw new Error('SIP investment not found');
    const sipAmt = inv.sip_amount && inv.sip_amount > 0 ? inv.sip_amount : inv.avg_buy_price;
    const accId = accountId !== undefined ? accountId : inv.sip_account_id ?? null;
    if (accId) {
      const acc = db.accounts.find((a) => a.id === accId && a.user_id === userId);
      if (acc) acc.balance -= sipAmt;
    }
    if (inv.avg_buy_price > 0) {
      inv.quantity += sipAmt / inv.avg_buy_price;
    } else {
      inv.quantity += 1;
      inv.avg_buy_price = sipAmt;
      inv.current_price = sipAmt;
    }
    inv.sip_last_paid_month = new Date().toISOString().slice(0, 7);
    db.transactions.push({
      id: uid(),
      user_id: userId,
      amount: sipAmt,
      type: 'expense',
      payment_method_id: accId,
      tx_date: new Date().toISOString(),
      notes: `SIP Installment: ${inv.name}`,
    });
    await saveDB(db);
    return serializeInvestment(inv);
  },

  updateInvestment: async (id: string, data: { current_price?: number; returns_amount?: number }): Promise<Investment> => {
    const userId = requireUserId();
    const db = await loadDB();
    const inv = db.investments.find((i) => i.id === id && i.user_id === userId);
    if (!inv) throw new Error('Investment not found');

    if (data.current_price !== undefined) {
      inv.current_price = data.current_price;
    } else if (data.returns_amount !== undefined && inv.quantity > 0) {
      const oldRet = inv.quantity * inv.current_price - inv.quantity * inv.avg_buy_price;
      const delta = data.returns_amount - oldRet;
      inv.current_price = Math.max(0, inv.avg_buy_price + data.returns_amount / inv.quantity);
      if (delta !== 0) {
        db.transactions.push({
          id: uid(),
          user_id: userId,
          amount: Math.abs(delta),
          type: delta > 0 ? 'income' : 'expense',
          tx_date: new Date().toISOString(),
          notes: `Investment Return: ${inv.name}`,
        });
      }
    }

    await saveDB(db);
    return serializeInvestment(inv);
  },

  deleteInvestment: async (id: string): Promise<void> => {
    const userId = requireUserId();
    const db = await loadDB();
    db.investments = db.investments.filter((i) => !(i.id === id && i.user_id === userId));
    await saveDB(db);
  },

  recordInvestmentTx: async (data: {
    investment_id: string;
    payment_method_id?: string | null;
    action: InvestmentAction;
    quantity: number;
    price_per_unit: number;
    total_amount?: number;
    tx_date: string;
  }): Promise<void> => {
    const userId = requireUserId();
    const db = await loadDB();
    const inv = db.investments.find((i) => i.id === data.investment_id && i.user_id === userId);
    if (!inv) throw new Error('Investment not found');

    const total = data.total_amount ?? data.quantity * data.price_per_unit;
    const acc = data.payment_method_id
      ? db.accounts.find((a) => a.id === data.payment_method_id && a.user_id === userId)
      : undefined;

    if (data.action === 'buy') {
      const newQty = inv.quantity + data.quantity;
      const newCost = inv.quantity * inv.avg_buy_price + total;
      inv.quantity = newQty;
      inv.avg_buy_price = newQty > 0 ? newCost / newQty : 0;
      if (data.price_per_unit > 0) inv.current_price = data.price_per_unit;
      if (acc) acc.balance -= total;
    } else if (data.action === 'sell') {
      if (data.quantity > inv.quantity) throw new Error('Cannot sell more than held');
      inv.quantity -= data.quantity;
      if (data.price_per_unit > 0) inv.current_price = data.price_per_unit;
      if (acc) acc.balance += total;
    } else if (data.action === 'dividend') {
      if (acc) acc.balance += total;
    }

    db.transactions.push({
      id: uid(),
      user_id: userId,
      amount: total,
      type: data.action === 'buy' ? 'expense' : 'income',
      payment_method_id: data.payment_method_id ?? null,
      tx_date: data.tx_date,
      notes: `Investment ${data.action}: ${inv.name}`,
    });

    await saveDB(db);
  },

  listGoals: async (): Promise<SavingsGoal[]> => {
    const userId = requireUserId();
    const db = await loadDB();
    return db.goals
      .filter((g) => g.user_id === userId)
      .map((g) => ({
        id: g.id,
        name: g.name,
        target_amount: g.target_amount.toFixed(2),
        current_amount: g.current_amount.toFixed(2),
        created_at: g.created_at,
      }));
  },

  createGoal: async (data: { name: string; target_amount: number; current_amount?: number }): Promise<SavingsGoal> => {
    const userId = requireUserId();
    const db = await loadDB();
    const g: StoredGoal = {
      id: uid(),
      user_id: userId,
      name: data.name.trim(),
      target_amount: data.target_amount,
      current_amount: data.current_amount ?? 0,
      created_at: new Date().toISOString(),
    };
    db.goals.push(g);
    await saveDB(db);
    return {
      id: g.id,
      name: g.name,
      target_amount: g.target_amount.toFixed(2),
      current_amount: g.current_amount.toFixed(2),
      created_at: g.created_at,
    };
  },

  contributeGoal: async (id: string, data: { amount: number; payment_method_id?: string | null }): Promise<SavingsGoal> => {
    const userId = requireUserId();
    const db = await loadDB();
    const g = db.goals.find((x) => x.id === id && x.user_id === userId);
    if (!g) throw new Error('Goal not found');
    g.current_amount += data.amount;

    if (data.payment_method_id) {
      const acc = db.accounts.find((a) => a.id === data.payment_method_id && a.user_id === userId);
      if (acc) acc.balance -= data.amount;
      db.transactions.push({
        id: uid(),
        user_id: userId,
        amount: data.amount,
        type: 'expense',
        payment_method_id: data.payment_method_id,
        tx_date: new Date().toISOString(),
        notes: `Goal Savings: ${g.name}`,
      });
    }

    await saveDB(db);
    return {
      id: g.id,
      name: g.name,
      target_amount: g.target_amount.toFixed(2),
      current_amount: g.current_amount.toFixed(2),
      created_at: g.created_at,
    };
  },

  deleteGoal: async (id: string): Promise<void> => {
    const userId = requireUserId();
    const db = await loadDB();
    db.goals = db.goals.filter((g) => !(g.id === id && g.user_id === userId));
    await saveDB(db);
  },

  listBills: async (): Promise<BillReminder[]> => {
    const userId = requireUserId();
    const db = await loadDB();
    const now = new Date();
    const curMonth = now.toISOString().slice(0, 7);
    const todayIso = now.toISOString().slice(0, 10);
    const catMap = Object.fromEntries(db.categories.filter((c) => c.user_id === userId).map((c) => [c.id, c.name]));
    const accMap = Object.fromEntries(db.accounts.filter((a) => a.user_id === userId).map((a) => [a.id, a.name]));
    return db.bills
      .filter((b) => b.user_id === userId)
      .sort((a, b) => a.due_day - b.due_day)
      .map((b) => {
        let nextDue: string | null = null;
        let isPaid = b.last_paid_month === curMonth;
        if (b.repeat_days && b.repeat_days > 0) {
          if (b.last_paid_date) {
            const d = new Date(`${b.last_paid_date}T00:00:00Z`);
            d.setUTCDate(d.getUTCDate() + b.repeat_days);
            nextDue = d.toISOString().slice(0, 10);
            isPaid = todayIso < nextDue;
          } else {
            isPaid = false;
          }
        }
        return {
          id: b.id,
          title: b.title,
          amount: b.amount.toFixed(2),
          due_day: b.due_day,
          category_id: b.category_id || null,
          category_name: b.category_id ? catMap[b.category_id] || null : null,
          payment_method_id: b.payment_method_id || null,
          payment_method_name: b.payment_method_id ? accMap[b.payment_method_id] || null : null,
          is_paid_this_month: isPaid,
          repeat_days: b.repeat_days ?? null,
          next_due_date: nextDue,
        };
      });
  },

  createBill: async (data: {
    title: string;
    amount: number;
    due_day: number;
    repeat_days?: number | null;
    category_id?: string | null;
    payment_method_id?: string | null;
  }): Promise<BillReminder> => {
    const userId = requireUserId();
    const db = await loadDB();
    const b: StoredBill = {
      id: uid(),
      user_id: userId,
      title: data.title.trim(),
      amount: data.amount,
      due_day: Math.min(28, Math.max(1, Math.round(data.due_day))),
      repeat_days: data.repeat_days && data.repeat_days > 0 ? Math.round(data.repeat_days) : null,
      category_id: data.category_id || null,
      payment_method_id: data.payment_method_id || null,
      last_paid_month: null,
      last_paid_date: null,
    };
    db.bills.push(b);
    await saveDB(db);
    return {
      id: b.id,
      title: b.title,
      amount: b.amount.toFixed(2),
      due_day: b.due_day,
      category_id: b.category_id,
      payment_method_id: b.payment_method_id,
      is_paid_this_month: false,
      repeat_days: b.repeat_days ?? null,
      next_due_date: null,
    };
  },

  payBill: async (id: string): Promise<BillReminder> => {
    const userId = requireUserId();
    const db = await loadDB();
    const b = db.bills.find((x) => x.id === id && x.user_id === userId);
    if (!b) throw new Error('Bill reminder not found');
    const now = new Date();
    const curMonth = now.toISOString().slice(0, 7);
    b.last_paid_month = curMonth;
    b.last_paid_date = now.toISOString().slice(0, 10);
    if (b.payment_method_id) {
      const acc = db.accounts.find((a) => a.id === b.payment_method_id && a.user_id === userId);
      if (acc) acc.balance -= b.amount;
    }
    db.transactions.push({
      id: uid(),
      user_id: userId,
      amount: b.amount,
      type: 'expense',
      category_id: b.category_id || null,
      payment_method_id: b.payment_method_id || null,
      tx_date: now.toISOString(),
      notes: `Bill Paid: ${b.title}`,
    });
    await saveDB(db);
    let nextDue: string | null = null;
    if (b.repeat_days && b.repeat_days > 0) {
      const d = new Date(`${b.last_paid_date}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() + b.repeat_days);
      nextDue = d.toISOString().slice(0, 10);
    }
    return {
      id: b.id,
      title: b.title,
      amount: b.amount.toFixed(2),
      due_day: b.due_day,
      category_id: b.category_id || null,
      payment_method_id: b.payment_method_id || null,
      is_paid_this_month: true,
      repeat_days: b.repeat_days ?? null,
      next_due_date: nextDue,
    };
  },

  deleteBill: async (id: string): Promise<void> => {
    const userId = requireUserId();
    const db = await loadDB();
    db.bills = db.bills.filter((b) => !(b.id === id && b.user_id === userId));
    await saveDB(db);
  },

  listDebts: async (): Promise<Debt[]> => {
    const userId = requireUserId();
    const db = await loadDB();
    return (db.debts || [])
      .filter((d) => d.user_id === userId)
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      .map((d) => ({
        id: d.id,
        person_name: d.person_name,
        direction: d.direction,
        principal_amount: d.principal_amount.toFixed(2),
        remaining_amount: d.remaining_amount.toFixed(2),
        due_date: d.due_date ?? null,
        notes: d.notes ?? null,
        created_at: d.created_at,
      }));
  },

  createDebt: async (data: {
    person_name: string;
    direction: 'lent' | 'borrowed';
    principal_amount: number;
    due_date?: string | null;
    payment_method_id?: string | null;
    notes?: string;
  }): Promise<Debt> => {
    const userId = requireUserId();
    const db = await loadDB();
    db.debts = db.debts || [];
    const debt: StoredDebt = {
      id: uid(),
      user_id: userId,
      person_name: data.person_name.trim(),
      direction: data.direction,
      principal_amount: data.principal_amount,
      remaining_amount: data.principal_amount,
      due_date: data.due_date ?? null,
      notes: data.notes ?? null,
      created_at: new Date().toISOString(),
    };
    db.debts.push(debt);
    if (data.payment_method_id) {
      const acc = db.accounts.find((a) => a.id === data.payment_method_id && a.user_id === userId);
      if (acc) {
        acc.balance += data.direction === 'lent' ? -data.principal_amount : data.principal_amount;
      }
      db.transactions.push({
        id: uid(),
        user_id: userId,
        amount: data.principal_amount,
        type: data.direction === 'lent' ? 'expense' : 'income',
        payment_method_id: data.payment_method_id,
        tx_date: new Date().toISOString(),
        notes: `${data.direction === 'lent' ? 'Lent to' : 'Borrowed from'} ${debt.person_name}`,
      });
    }
    await saveDB(db);
    return {
      id: debt.id,
      person_name: debt.person_name,
      direction: debt.direction,
      principal_amount: debt.principal_amount.toFixed(2),
      remaining_amount: debt.remaining_amount.toFixed(2),
      due_date: debt.due_date ?? null,
      notes: debt.notes ?? null,
      created_at: debt.created_at,
    };
  },

  listEmis: async (): Promise<EmiItem[]> => {
    const userId = requireUserId();
    const db = await loadDB();
    return (db.emis || [])
      .filter((e) => e.user_id === userId)
      .sort((a, b) => a.next_due_date.localeCompare(b.next_due_date))
      .map((e) => ({
        id: e.id,
        loan_name: e.loan_name,
        monthly_amount: e.monthly_amount.toFixed(2),
        months_total: e.months_total,
        months_paid: e.months_paid,
        next_due_date: e.next_due_date,
        payment_method_id: e.payment_method_id ?? null,
        notes: e.notes ?? null,
        created_at: e.created_at,
      }));
  },

  createEmi: async (data: {
    loan_name: string;
    monthly_amount: number;
    months_total: number;
    months_paid?: number;
    next_due_date: string;
    payment_method_id?: string | null;
    notes?: string;
  }): Promise<EmiItem> => {
    const userId = requireUserId();
    const db = await loadDB();
    db.emis = db.emis || [];
    const emi: StoredEmi = {
      id: uid(),
      user_id: userId,
      loan_name: data.loan_name.trim(),
      monthly_amount: data.monthly_amount,
      months_total: data.months_total,
      months_paid: data.months_paid || 0,
      next_due_date: data.next_due_date,
      payment_method_id: data.payment_method_id ?? null,
      notes: data.notes ?? null,
      created_at: new Date().toISOString(),
    };
    db.emis.push(emi);
    await saveDB(db);
    return {
      id: emi.id,
      loan_name: emi.loan_name,
      monthly_amount: emi.monthly_amount.toFixed(2),
      months_total: emi.months_total,
      months_paid: emi.months_paid,
      next_due_date: emi.next_due_date,
      payment_method_id: emi.payment_method_id ?? null,
      notes: emi.notes ?? null,
      created_at: emi.created_at,
    };
  },

  payEmi: async (id: string, payment_method_id?: string | null): Promise<EmiItem> => {
    const userId = requireUserId();
    const db = await loadDB();
    db.emis = db.emis || [];
    const emi = db.emis.find((e) => e.id === id && e.user_id === userId);
    if (!emi) throw new Error('EMI not found');
    if (emi.months_paid >= emi.months_total) throw new Error('EMI already completed');

    const accId = payment_method_id || emi.payment_method_id || db.accounts.find((a) => a.user_id === userId)?.id;
    const acc = accId ? db.accounts.find((a) => a.id === accId && a.user_id === userId) : undefined;
    if (acc) {
      acc.balance -= emi.monthly_amount;
      const billCat = db.categories.find((c) => c.user_id === userId && c.type === 'expense' && /bill/i.test(c.name));
      db.transactions.push({
        id: uid(),
        user_id: userId,
        amount: emi.monthly_amount,
        type: 'expense',
        category_id: billCat?.id ?? null,
        payment_method_id: acc.id,
        tx_date: new Date().toISOString(),
        notes: `${emi.loan_name} EMI (${emi.months_paid + 1}/${emi.months_total})`,
      });
    }
    emi.months_paid += 1;
    if (emi.months_paid < emi.months_total) {
      const dt = new Date(`${emi.next_due_date}T12:00:00`);
      const next = new Date(dt.getFullYear(), dt.getMonth() + 1, Math.min(dt.getDate(), new Date(dt.getFullYear(), dt.getMonth() + 2, 0).getDate()), 12);
      emi.next_due_date = next.toISOString().slice(0, 10);
    }
    await saveDB(db);
    return {
      id: emi.id,
      loan_name: emi.loan_name,
      monthly_amount: emi.monthly_amount.toFixed(2),
      months_total: emi.months_total,
      months_paid: emi.months_paid,
      next_due_date: emi.next_due_date,
      payment_method_id: emi.payment_method_id ?? null,
      notes: emi.notes ?? null,
      created_at: emi.created_at,
    };
  },

  deleteEmi: async (id: string): Promise<void> => {
    const userId = requireUserId();
    const db = await loadDB();
    db.emis = (db.emis || []).filter((e) => !(e.id === id && e.user_id === userId));
    await saveDB(db);
  },

  settleDebt: async (id: string, data: { amount: number; payment_method_id?: string | null }): Promise<Debt> => {
    const userId = requireUserId();
    const db = await loadDB();
    db.debts = db.debts || [];
    const debt = db.debts.find((d) => d.id === id && d.user_id === userId);
    if (!debt) throw new Error('Debt record not found');
    const payAmt = Math.min(data.amount, debt.remaining_amount);
    debt.remaining_amount = Math.max(0, debt.remaining_amount - payAmt);
    if (data.payment_method_id && payAmt > 0) {
      const acc = db.accounts.find((a) => a.id === data.payment_method_id && a.user_id === userId);
      if (acc) {
        acc.balance += debt.direction === 'lent' ? payAmt : -payAmt;
      }
      db.transactions.push({
        id: uid(),
        user_id: userId,
        amount: payAmt,
        type: debt.direction === 'lent' ? 'income' : 'expense',
        payment_method_id: data.payment_method_id,
        tx_date: new Date().toISOString(),
        notes: `${debt.direction === 'lent' ? 'Debt Repaid by' : 'Debt Paid to'} ${debt.person_name}`,
      });
    }
    await saveDB(db);
    return {
      id: debt.id,
      person_name: debt.person_name,
      direction: debt.direction,
      principal_amount: debt.principal_amount.toFixed(2),
      remaining_amount: debt.remaining_amount.toFixed(2),
      due_date: debt.due_date ?? null,
      notes: debt.notes ?? null,
      created_at: debt.created_at,
    };
  },

  deleteDebt: async (id: string): Promise<void> => {
    const userId = requireUserId();
    const db = await loadDB();
    db.debts = (db.debts || []).filter((d) => !(d.id === id && d.user_id === userId));
    await saveDB(db);
  },

  parseTransactionText: async (text: string): Promise<{
    amount: number | null;
    type: TxType;
    category_id: string | null;
    payment_method_id: string | null;
    notes: string;
  }> => {
    const userId = requireUserId();
    const db = await loadDB();
    const lower = text.trim().toLowerCase();
    const m = lower.match(/(?:rs\.?|inr|₹)?\s*(\d+(?:,\d{3})*(?:\.\d{1,2})?)/);
    const amount = m ? Number(m[1].replace(/,/g, '')) : null;
    let type: TxType = 'expense';
    if (/(received|salary|income|credited|earned|refund|bonus|dividend)/.test(lower)) type = 'income';
    else if (/(transfer|moved|sent to bank)/.test(lower)) type = 'transfer';

    const cats = db.categories.filter((c) => c.user_id === userId && c.type === type);
    const accs = db.accounts.filter((a) => a.user_id === userId);
    const kwMap: Record<string, string[]> = {
      food: ['food', 'lunch', 'dinner', 'breakfast', 'swiggy', 'zomato', 'tea', 'coffee', 'hotel'],
      grocer: ['grocery', 'groceries', 'milk', 'vegetables', 'zepto', 'blinkit'],
      transport: ['petrol', 'diesel', 'uber', 'ola', 'rapido', 'metro', 'bus', 'train', 'auto', 'fuel'],
      rent: ['rent', 'eb', 'electricity', 'water', 'wifi', 'recharge', 'bill'],
      shop: ['amazon', 'flipkart', 'myntra', 'shopping', 'clothes'],
      health: ['hospital', 'pharmacy', 'medicine', 'doctor'],
      salary: ['salary', 'payroll', 'stipend'],
    };
    let matchedCat = cats.find((c) => lower.includes(c.name.toLowerCase()));
    if (!matchedCat) {
      try {
        const rawRules = await AsyncStorage.getItem(CAT_RULES_KEY);
        const rules: Record<string, string> = rawRules ? JSON.parse(rawRules) : {};
        for (const [kw, catId] of Object.entries(rules)) {
          if (lower.includes(kw)) {
            matchedCat = cats.find((c) => c.id === catId);
            if (matchedCat) break;
          }
        }
      } catch {
        // ignore
      }
    }
    if (!matchedCat) {
      for (const [grp, words] of Object.entries(kwMap)) {
        if (words.some((w) => lower.includes(w))) {
          matchedCat = cats.find((c) => c.name.toLowerCase().includes(grp));
          if (matchedCat) break;
        }
      }
    }
    let matchedAcc = accs.find((a) => lower.includes(a.name.toLowerCase()) || lower.includes(a.type));
    if (!matchedAcc && accs.length > 0) {
      if (/(upi|gpay|phonepe|paytm)/.test(lower)) matchedAcc = accs.find((a) => a.type === 'upi') || accs[0];
      else if (lower.includes('cash')) matchedAcc = accs.find((a) => a.type === 'cash') || accs[0];
      else if (lower.includes('card')) matchedAcc = accs.find((a) => a.type === 'card') || accs[0];
      else matchedAcc = accs[0];
    }
    return {
      amount,
      type,
      category_id: matchedCat?.id ?? null,
      payment_method_id: matchedAcc?.id ?? null,
      notes: text.trim(),
    };
  },

  exportOfflineBackupJson: async (): Promise<string> => {
    const userId = requireUserId();
    const db = await loadDB();
    const payload = {
      app: 'VaravuSelavu',
      version: 1,
      exported_at: new Date().toISOString(),
      accounts: db.accounts.filter((a) => a.user_id === userId),
      categories: db.categories.filter((c) => c.user_id === userId),
      transactions: db.transactions.filter((t) => t.user_id === userId),
      budgets: db.budgets.filter((b) => b.user_id === userId),
      investments: db.investments.filter((i) => i.user_id === userId),
      goals: db.goals.filter((g) => g.user_id === userId),
      bills: db.bills.filter((b) => b.user_id === userId),
    };
    return JSON.stringify(payload, null, 2);
  },

  importOfflineBackupJson: async (rawJson: string): Promise<{ restored: number }> => {
    const userId = requireUserId();
    const parsed = JSON.parse(rawJson) as Partial<{
      accounts: StoredAccount[];
      categories: StoredCategory[];
      transactions: StoredTransaction[];
      budgets: StoredBudget[];
      investments: StoredInvestment[];
      goals: StoredGoal[];
      bills: StoredBill[];
    }>;
    if (!parsed || typeof parsed !== 'object' || (!Array.isArray(parsed.accounts) && !Array.isArray(parsed.transactions))) {
      throw new Error('Invalid VaravuSelavu backup JSON');
    }
    const db = await loadDB();
    let restored = 0;

    const mergeList = <T extends { id: string; user_id: string }>(existing: T[], incoming?: T[]) => {
      if (!Array.isArray(incoming)) return existing;
      const seen = new Set(existing.filter((x) => x.user_id === userId).map((x) => x.id));
      for (const item of incoming) {
        if (!item?.id || seen.has(item.id)) continue;
        existing.push({ ...item, user_id: userId });
        seen.add(item.id);
        restored++;
      }
      return existing;
    };

    mergeList(db.accounts, parsed.accounts);
    mergeList(db.categories, parsed.categories);
    mergeList(db.transactions, parsed.transactions);
    mergeList(db.budgets, parsed.budgets);
    mergeList(db.investments, parsed.investments);
    mergeList(db.goals, parsed.goals);
    mergeList(db.bills, parsed.bills);
    await saveDB(db);
    return { restored };
  },

  listAutoIncomes: async (): Promise<AutoIncomeRule[]> => {
    const userId = requireUserId();
    try {
      const raw = await AsyncStorage.getItem(AUTO_INCOME_KEY);
      const all = raw ? (JSON.parse(raw) as AutoIncomeRule[]) : [];
      return all.filter((r) => r.user_id === userId);
    } catch {
      return [];
    }
  },

  createAutoIncome: async (data: {
    title: string;
    amount: number;
    day_of_month: number;
    payment_method_id: string;
    category_id?: string | null;
  }): Promise<AutoIncomeRule> => {
    const userId = requireUserId();
    const raw = await AsyncStorage.getItem(AUTO_INCOME_KEY);
    const all = raw ? (JSON.parse(raw) as AutoIncomeRule[]) : [];
    const rule: AutoIncomeRule = {
      id: uid(),
      user_id: userId,
      title: data.title.trim(),
      amount: data.amount,
      day_of_month: Math.min(28, Math.max(1, Math.round(data.day_of_month))),
      payment_method_id: data.payment_method_id,
      category_id: data.category_id ?? null,
      last_credited_month: null,
    };
    all.push(rule);
    await AsyncStorage.setItem(AUTO_INCOME_KEY, JSON.stringify(all));
    return rule;
  },

  deleteAutoIncome: async (id: string): Promise<void> => {
    const userId = requireUserId();
    const raw = await AsyncStorage.getItem(AUTO_INCOME_KEY);
    const all = raw ? (JSON.parse(raw) as AutoIncomeRule[]) : [];
    await AsyncStorage.setItem(
      AUTO_INCOME_KEY,
      JSON.stringify(all.filter((r) => !(r.id === id && r.user_id === userId)))
    );
  },

  getAutoBillIds: async (): Promise<string[]> => {
    try {
      const raw = await AsyncStorage.getItem(AUTO_BILLS_KEY);
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  },

  toggleAutoBill: async (billId: string): Promise<string[]> => {
    const ids = await api.getAutoBillIds();
    const next = ids.includes(billId) ? ids.filter((x) => x !== billId) : [...ids, billId];
    await AsyncStorage.setItem(AUTO_BILLS_KEY, JSON.stringify(next));
    return next;
  },

  getAutoSipIds: async (): Promise<string[]> => {
    try {
      const raw = await AsyncStorage.getItem(AUTO_SIPS_KEY);
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  },

  toggleAutoSip: async (invId: string): Promise<string[]> => {
    const ids = await api.getAutoSipIds();
    const next = ids.includes(invId) ? ids.filter((x) => x !== invId) : [...ids, invId];
    await AsyncStorage.setItem(AUTO_SIPS_KEY, JSON.stringify(next));
    return next;
  },

  runDailyAutomations: async (): Promise<string[]> => {
    const userId = requireUserId();
    const now = new Date();
    const todayDay = now.getDate();
    const curMonth = now.toISOString().slice(0, 7);
    const logs: string[] = [];

    // 1. Auto-Pay Bills
    const autoBillIds = await api.getAutoBillIds();
    const bills = await api.listBills();
    for (const b of bills) {
      const isDue = b.repeat_days ? !b.is_paid_this_month : todayDay >= b.due_day && !b.is_paid_this_month;
      if (autoBillIds.includes(b.id) && isDue) {
        await api.payBill(b.id);
        logs.push(`Auto-paid Bill: ${b.title} (${fmtMoney(b.amount)})`);
      }
    }

    // 2. Auto-Pay SIPs
    const autoSipIds = await api.getAutoSipIds();
    const invs = await api.listInvestments();
    for (const inv of invs) {
      if (inv.asset_type === 'sip' && autoSipIds.includes(inv.id) && inv.is_sip_due) {
        await api.paySipInstallment(inv.id);
        logs.push(`Auto-paid SIP: ${inv.name} (${fmtMoney(inv.sip_amount || inv.avg_buy_price)})`);
      }
    }

    // 3. Auto-Credit Salary / Recurring Income
    const rawInc = await AsyncStorage.getItem(AUTO_INCOME_KEY);
    const rules = rawInc ? (JSON.parse(rawInc) as AutoIncomeRule[]) : [];
    let rulesChanged = false;
    for (const r of rules) {
      if (r.user_id === userId && todayDay >= r.day_of_month && r.last_credited_month !== curMonth) {
        await api.createTransaction({
          amount: r.amount,
          type: 'income',
          category_id: r.category_id ?? null,
          payment_method_id: r.payment_method_id,
          tx_date: now.toISOString(),
          notes: `Auto-Credit: ${r.title}`,
        });
        r.last_credited_month = curMonth;
        rulesChanged = true;
        logs.push(`Auto-credited Income: ${r.title} (${fmtMoney(r.amount)})`);
      }
    }
    if (rulesChanged) {
      await AsyncStorage.setItem(AUTO_INCOME_KEY, JSON.stringify(rules));
    }
    return logs;
  },

  getCloudSyncStatus: async (): Promise<CloudSyncConfig | null> => {
    try {
      const raw = await AsyncStorage.getItem(CLOUD_CFG_KEY);
      return raw ? (JSON.parse(raw) as CloudSyncConfig) : null;
    } catch {
      return null;
    }
  },

  disconnectCloudSync: async (): Promise<void> => {
    await AsyncStorage.removeItem(CLOUD_CFG_KEY);
  },

  // --- Smart Savings Hub (Offline-First) ---
  getSavingsSummary: async (period: Period = 'month'): Promise<SmartSavingsSummary> => {
    const userId = requireUserId();
    const hub = await loadHubDB(userId);
    const db = await loadDB();
    const now = new Date();
    const startDt = periodStartDate(now, period);
    const weekStart = periodStartDate(now, 'week');
    const monthStart = periodStartDate(now, 'month');

    const recs = hub.records
      .filter((r) => r.user_id === userId && r.status === 'confirmed')
      .sort((a, b) => new Date(b.saved_date).getTime() - new Date(a.saved_date).getTime());
    const chs = hub.challenges.filter((c) => c.user_id === userId);
    const goals = db.goals.filter((g) => g.user_id === userId);
    const habits = await api.listHabits();

    const totalSaved = recs.reduce((s, r) => s + r.amount, 0);
    const periodSaved = recs.filter((r) => new Date(r.saved_date) >= startDt).reduce((s, r) => s + r.amount, 0);
    const weeklySaved = recs.filter((r) => new Date(r.saved_date) >= weekStart).reduce((s, r) => s + r.amount, 0);
    const monthlySaved = recs.filter((r) => new Date(r.saved_date) >= monthStart).reduce((s, r) => s + r.amount, 0);
    const remainingTarget = chs
      .filter((c) => c.status !== 'completed')
      .reduce((s, c) => s + Math.max(0, c.target_amount - c.saved_amount), 0);

    const recDates = new Set(recs.map((r) => r.saved_date.slice(0, 10)));
    let streak = 0;
    for (let i = 0; i < 366; i++) {
      const d = new Date(now);
      d.setDate(d.getDate() - i);
      const dStr = d.toISOString().slice(0, 10);
      if (recDates.has(dStr)) streak++;
      else if (i === 0) continue;
      else break;
    }

    const avgHabitPct = habits.length > 0 ? Math.round((habits.reduce((s, h) => s + h.monthly_completion_percent, 0) / habits.length) * 10) / 10 : 0;
    const monthTxs = db.transactions.filter((t) => t.user_id === userId && new Date(t.tx_date) >= monthStart);
    const mInc = monthTxs.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0);
    const mExp = monthTxs.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0);
    const surplus = Math.max(0, mInc - mExp);
    const recMonthly = surplus > 0 ? surplus * 0.3 : 1500;
    const achievements: string[] = [];
    if (totalSaved >= 1000) achievements.push('First ₹1,000 Saved');
    if (totalSaved >= 10000) achievements.push('₹10,000 Milestone');
    if (streak >= 7) achievements.push('7-Day Streak');
    if (chs.some((c) => c.status === 'completed')) achievements.push('Challenge Finisher');

    const chMap = Object.fromEntries(chs.map((c) => [c.id, c.title]));
    const gMap = Object.fromEntries(goals.map((g) => [g.id, g.name]));

    return {
      period,
      total_saved: totalSaved.toFixed(2),
      period_saved: periodSaved.toFixed(2),
      weekly_saved: weeklySaved.toFixed(2),
      monthly_saved: monthlySaved.toFixed(2),
      active_challenges: chs.filter((c) => c.status === 'active').length,
      completed_challenges: chs.filter((c) => c.status === 'completed').length,
      total_goals: goals.length,
      remaining_target: remainingTarget.toFixed(2),
      current_streak: streak,
      habit_completion_percent: avgHabitPct,
      achievements,
      recommendation: {
        suggested_daily: (recMonthly / 30).toFixed(2),
        suggested_weekly: (recMonthly / 4).toFixed(2),
        suggested_monthly: recMonthly.toFixed(2),
        monthly_income: mInc.toFixed(2),
        monthly_expenses: mExp.toFixed(2),
        available_surplus: surplus.toFixed(2),
        disclaimer: 'Estimates based on your logged monthly income and expenses, not guaranteed financial advice.',
      },
      recent_records: recs.slice(0, 25).map((r) => ({
        id: r.id,
        challenge_id: r.challenge_id ?? null,
        challenge_title: r.challenge_id ? chMap[r.challenge_id] || null : null,
        goal_id: r.goal_id ?? null,
        goal_name: r.goal_id ? gMap[r.goal_id] || null : null,
        slot_index: r.slot_index ?? null,
        amount: r.amount.toFixed(2),
        saved_date: r.saved_date,
        status: r.status,
        notes: r.notes ?? null,
        confirmed_at: r.confirmed_at,
      })),
    };
  },

  listSavingsChallenges: async (): Promise<SavingsChallenge[]> => {
    const userId = requireUserId();
    const hub = await loadHubDB(userId);
    return hub.challenges
      .filter((c) => c.user_id === userId)
      .map((c) => {
        const done = hub.records
          .filter((r) => r.challenge_id === c.id && r.status === 'confirmed' && r.slot_index != null)
          .map((r) => r.slot_index as number);
        const totalSlots = Number(c.config?.total_slots || (c.challenge_type === '365_day' ? 365 : 100));
        const pct = c.target_amount > 0 ? Math.min(100, Math.round((c.saved_amount / c.target_amount) * 10000) / 100) : 0;
        let missed: number[] = [];
        const startStr = typeof c.config?.start_date === 'string' ? c.config.start_date : null;
        if ((c.challenge_type === '365_day' || c.challenge_type === '100_day') && startStr) {
          const elapsed = Math.min(totalSlots, Math.max(1, Math.floor((Date.now() - new Date(startStr).getTime()) / 86400000) + 1));
          const doneSet = new Set(done);
          for (let d = 1; d < elapsed; d++) if (!doneSet.has(d)) missed.push(d);
        }
        return {
          id: c.id,
          challenge_type: c.challenge_type,
          title: c.title,
          mode: c.mode,
          status: c.status,
          target_amount: c.target_amount.toFixed(2),
          saved_amount: c.saved_amount.toFixed(2),
          progress_percent: pct,
          completed_slots: done.sort((a, b) => a - b),
          missed_slots: missed.slice(0, 60),
          config: c.config,
          created_at: c.created_at,
        };
      });
  },

  createSavingsChallenge: async (data: {
    challenge_type: ChallengeType;
    title: string;
    mode?: ChallengeMode;
    target_amount?: number;
    min_amount?: number;
    max_amount?: number;
    step_amount?: number;
    total_slots?: number;
    daily_amount?: number;
  }): Promise<SavingsChallenge> => {
    const userId = requireUserId();
    const hub = await loadHubDB(userId);
    const mode = data.mode || 'fixed';
    const totalSlots = data.total_slots || (data.challenge_type === '365_day' ? 365 : data.challenge_type === 'digital_box' ? 30 : 100);
    let target = 0;
    const cfg: Record<string, unknown> = { start_date: new Date().toISOString().slice(0, 10), total_slots: totalSlots };
    if (data.challenge_type === '365_day') {
      target = mode === 'custom' && data.target_amount ? data.target_amount : (totalSlots * (totalSlots + 1)) / 2;
      cfg.daily_amount = data.daily_amount || 50;
    } else if (data.challenge_type === '100_box') {
      const step = data.step_amount || 20;
      cfg.step_amount = step;
      target = mode === 'custom' && data.target_amount ? data.target_amount : (step * totalSlots * (totalSlots + 1)) / 2;
    } else if (data.challenge_type === '100_day') {
      const daily = data.daily_amount || 50;
      cfg.daily_amount = daily;
      target = mode === 'custom' && data.target_amount ? data.target_amount : daily * totalSlots;
    } else {
      cfg.min_amount = data.min_amount || 10;
      cfg.max_amount = data.max_amount || 500;
      target = data.target_amount || 5000;
    }
    const ch: StoredChallenge = {
      id: uid(),
      user_id: userId,
      challenge_type: data.challenge_type,
      title: data.title.trim(),
      mode,
      status: 'active',
      target_amount: target,
      saved_amount: 0,
      config: cfg,
      created_at: new Date().toISOString(),
    };
    hub.challenges.push(ch);
    await saveHubDB(hub);
    const list = await api.listSavingsChallenges();
    return list.find((x) => x.id === ch.id)!;
  },

  updateSavingsChallenge: async (id: string, data: { status?: ChallengeStatus }): Promise<void> => {
    const userId = requireUserId();
    const hub = await loadHubDB(userId);
    const ch = hub.challenges.find((c) => c.id === id && c.user_id === userId);
    if (!ch) throw new Error('Challenge not found');
    if (data.status) ch.status = data.status;
    await saveHubDB(hub);
  },

  deleteSavingsChallenge: async (id: string): Promise<void> => {
    const userId = requireUserId();
    const hub = await loadHubDB(userId);
    hub.challenges = hub.challenges.filter((c) => !(c.id === id && c.user_id === userId));
    hub.records = hub.records.filter((r) => r.challenge_id !== id);
    await saveHubDB(hub);
  },

  confirmSavingsSlot: async (
    challengeId: string,
    data: { slot_index?: number | null; amount: number; goal_id?: string | null; payment_method_id?: string | null; notes?: string }
  ): Promise<void> => {
    const userId = requireUserId();
    const hub = await loadHubDB(userId);
    const ch = hub.challenges.find((c) => c.id === challengeId && c.user_id === userId);
    if (!ch) throw new Error('Challenge not found');
    if (ch.status === 'paused') throw new Error('Challenge is paused. Resume it first.');
    if (
      data.slot_index != null &&
      hub.records.some((r) => r.challenge_id === challengeId && r.status === 'confirmed' && r.slot_index === data.slot_index)
    ) {
      throw new Error(`Slot #${data.slot_index} is already completed`);
    }
    const nowIso = new Date().toISOString();
    hub.records.push({
      id: uid(),
      user_id: userId,
      challenge_id: challengeId,
      goal_id: data.goal_id ?? null,
      slot_index: data.slot_index ?? null,
      amount: data.amount,
      saved_date: nowIso,
      status: 'confirmed',
      notes: data.notes || `${ch.title} confirmed`,
      confirmed_at: nowIso,
    });
    ch.saved_amount += data.amount;
    if (ch.saved_amount >= ch.target_amount && ch.target_amount > 0) ch.status = 'completed';
    await saveHubDB(hub);

    if (data.goal_id || data.payment_method_id) {
      const db = await loadDB();
      if (data.goal_id) {
        const g = db.goals.find((x) => x.id === data.goal_id && x.user_id === userId);
        if (g) g.current_amount += data.amount;
      }
      if (data.payment_method_id) {
        const acc = db.accounts.find((a) => a.id === data.payment_method_id && a.user_id === userId);
        if (acc) {
          acc.balance -= data.amount;
          db.transactions.push({
            id: uid(),
            user_id: userId,
            amount: data.amount,
            type: 'expense',
            payment_method_id: acc.id,
            tx_date: nowIso,
            notes: data.notes || `Savings Hub: ${ch.title}`,
          });
        }
      }
      await saveDB(db);
    }

    // Optional Goal association (NEVER modifies actual PaymentMethod bank balance)
    if (data.goal_id) {
      const db = await loadDB();
      const goal = db.goals.find((g) => g.id === data.goal_id && g.user_id === userId);
      if (goal) {
        goal.current_amount += data.amount;
        await saveDB(db);
      }
    }
  },

  listHabits: async (): Promise<FinancialHabit[]> => {
    const userId = requireUserId();
    const hub = await loadHubDB(userId);
    const today = new Date();
    const monthPrefix = today.toISOString().slice(0, 7);
    const daysElapsed = Math.max(1, today.getDate());
    return hub.habits
      .filter((h) => h.user_id === userId)
      .map((h) => {
        const completed = Array.from(new Set(h.logs.filter((l) => l.status === 'completed').map((l) => l.log_date))).sort();
        const skipped = Array.from(new Set(h.logs.filter((l) => l.status === 'skipped').map((l) => l.log_date))).sort();
        const compSet = new Set(completed);
        const skipSet = new Set(skipped);
        let cur = 0;
        for (let i = 0; i < 366; i++) {
          const d = new Date(today);
          d.setDate(d.getDate() - i);
          const s = d.toISOString().slice(0, 10);
          if (compSet.has(s)) cur++;
          else if (skipSet.has(s) || i === 0) continue;
          else break;
        }
        const mDone = completed.filter((d) => d.startsWith(monthPrefix)).length;
        return {
          id: h.id,
          title: h.title,
          frequency: h.frequency,
          status: h.status,
          is_default: h.is_default,
          current_streak: cur,
          longest_streak: Math.max(cur, completed.length > 0 ? cur : 0),
          monthly_completion_percent: Math.min(100, Math.round((mDone / daysElapsed) * 1000) / 10),
          completed_dates: completed,
          skipped_dates: skipped,
          created_at: h.created_at,
        };
      });
  },

  createHabit: async (data: { title: string; frequency: 'daily' | 'weekly' | 'monthly' }): Promise<void> => {
    const userId = requireUserId();
    const hub = await loadHubDB(userId);
    hub.habits.push({
      id: uid(),
      user_id: userId,
      title: data.title.trim(),
      frequency: data.frequency,
      status: 'active',
      is_default: false,
      logs: [],
      created_at: new Date().toISOString(),
    });
    await saveHubDB(hub);
  },

  updateHabit: async (id: string, data: { status?: 'active' | 'paused' }): Promise<void> => {
    const userId = requireUserId();
    const hub = await loadHubDB(userId);
    const h = hub.habits.find((x) => x.id === id && x.user_id === userId);
    if (h && data.status) h.status = data.status;
    await saveHubDB(hub);
  },

  deleteHabit: async (id: string): Promise<void> => {
    const userId = requireUserId();
    const hub = await loadHubDB(userId);
    hub.habits = hub.habits.filter((x) => !(x.id === id && x.user_id === userId));
    await saveHubDB(hub);
  },

  logHabit: async (id: string, data: { log_date: string; status: 'completed' | 'skipped' }): Promise<void> => {
    const userId = requireUserId();
    const hub = await loadHubDB(userId);
    const h = hub.habits.find((x) => x.id === id && x.user_id === userId);
    if (!h) return;
    const ex = h.logs.find((l) => l.log_date === data.log_date);
    if (ex) ex.status = data.status;
    else h.logs.push({ log_date: data.log_date, status: data.status });
    await saveHubDB(hub);
  },

  connectCloudAndSync: async (opts: {
    email: string;
    password: string;
    fullName?: string;
    mode: 'login' | 'register';
    apiUrl?: string;
  }): Promise<{ pushed: number; pulled: number; lastSyncAt: string }> => {
    const base = (opts.apiUrl?.trim() || DEFAULT_CLOUD_URL).replace(/\/+$/, '');
    await wakeCloudServer(base);
    const endpoint = opts.mode === 'register' ? '/api/v1/auth/register' : '/api/v1/auth/login';
    const res = await fetchWithWakeRetry(`${base}${endpoint}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: opts.email.trim().toLowerCase(),
        password: opts.password,
        ...(opts.mode === 'register' && opts.fullName ? { full_name: opts.fullName.trim() } : {}),
      }),
    });
    if (!res.ok) {
      if (res.status === 502 || res.status === 503 || res.status === 504) {
        throw new Error('Server is still waking up. Please wait 15 seconds and tap Connect & Sync again.');
      }
      let msg = `Cloud login failed (${res.status})`;
      try {
        const b = await res.json();
        if (b?.detail) msg = typeof b.detail === 'string' ? b.detail : JSON.stringify(b.detail);
      } catch {
        // ignore
      }
      throw new Error(msg);
    }
    const auth = (await res.json()) as AuthResponse;
    const cfg: CloudSyncConfig = {
      email: auth.user.email,
      password: opts.password,
      token: auth.access_token,
      apiUrl: base,
    };
    await AsyncStorage.setItem(CLOUD_CFG_KEY, JSON.stringify(cfg));
    return api.syncWithCloud();
  },

  syncWithCloud: async (): Promise<{ pushed: number; pulled: number; lastSyncAt: string }> => {
    const userId = requireUserId();
    const rawCfg = await AsyncStorage.getItem(CLOUD_CFG_KEY);
    if (!rawCfg) {
      throw new Error('Please link your Website account first');
    }
    const cfg = JSON.parse(rawCfg) as CloudSyncConfig;
    const base = (cfg.apiUrl || DEFAULT_CLOUD_URL).replace(/\/+$/, '');
    await wakeCloudServer(base);

    async function cloudReq<T>(path: string, init?: RequestInit, retriedAuth = false): Promise<T> {
      const r = await fetchWithWakeRetry(`${base}/api/v1${path}`, {
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${cfg.token}`,
          ...(init?.headers || {}),
        },
        ...init,
      });
      if (!r.ok) {
        if (r.status === 401) {
          if (!retriedAuth && cfg.password) {
            const loginRes = await fetchWithWakeRetry(`${base}/api/v1/auth/login`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ email: cfg.email, password: cfg.password }),
            });
            if (loginRes.ok) {
              const auth = (await loginRes.json()) as AuthResponse;
              cfg.token = auth.access_token;
              await AsyncStorage.setItem(CLOUD_CFG_KEY, JSON.stringify(cfg));
              return cloudReq<T>(path, init, true);
            }
          }
          await AsyncStorage.removeItem(CLOUD_CFG_KEY);
          throw new Error('Website session expired. Please sign in again.');
        }
        let msg = `Sync error (${r.status})`;
        try {
          const b = await r.json();
          if (b?.detail) msg = typeof b.detail === 'string' ? b.detail : JSON.stringify(b.detail);
        } catch {
          // ignore
        }
        throw new Error(msg);
      }
      if (r.status === 204) return undefined as T;
      return r.json();
    }

    const mapKey = `${CLOUD_MAP_KEY}_${userId}_${cfg.email}`;
    let syncMap: SyncIdMap = {
      accounts: {},
      categories: {},
      transactions: {},
      investments: {},
      budgets: {},
      goals: {},
    };
    try {
      const rawMap = await AsyncStorage.getItem(mapKey);
      if (rawMap) syncMap = { ...syncMap, ...JSON.parse(rawMap) };
    } catch {
      // ignore
    }

    const db = await loadDB();
    let pushed = 0;
    let pulled = 0;

    // 1. Fetch existing cloud state
    const now = new Date();
    const curMonth = now.getMonth() + 1;
    const curYear = now.getFullYear();
    const [cloudAccs, cloudCats, cloudTxs, cloudInvs, cloudBudgets, cloudGoals, cloudBills, cloudEmis] = await Promise.all([
      cloudReq<Account[]>('/accounts'),
      cloudReq<Category[]>('/categories'),
      cloudReq<Transaction[]>('/transactions'),
      cloudReq<Investment[]>('/investments'),
      cloudReq<Budget[]>(`/budgets?month=${curMonth}&year=${curYear}`),
      cloudReq<SavingsGoal[]>('/goals'),
      cloudReq<BillReminder[]>('/bills').catch(() => [] as BillReminder[]),
      cloudReq<EmiItem[]>('/emis').catch(() => [] as EmiItem[]),
    ]);

    // 2. Map/Push Accounts
    const localAccs = db.accounts.filter((a) => a.user_id === userId);
    for (const acc of localAccs) {
      let cloudId = syncMap.accounts[acc.id];
      if (!cloudId) {
        const match = cloudAccs.find(
          (ca) => ca.name.trim().toLowerCase() === acc.name.trim().toLowerCase() && ca.type === acc.type
        );
        if (match) {
          cloudId = match.id;
          syncMap.accounts[acc.id] = cloudId;
        } else {
          const created = await cloudReq<Account>('/accounts', {
            method: 'POST',
            body: JSON.stringify({ name: acc.name, type: acc.type, balance: acc.balance }),
          });
          cloudId = created.id;
          syncMap.accounts[acc.id] = cloudId;
          cloudAccs.push(created);
          pushed++;
        }
      }
    }

    // 3. Map/Push Categories
    const localCats = db.categories.filter((c) => c.user_id === userId);
    for (const cat of localCats) {
      let cloudId = syncMap.categories[cat.id];
      if (!cloudId) {
        const match = cloudCats.find(
          (cc) => cc.name.trim().toLowerCase() === cat.name.trim().toLowerCase() && cc.type === cat.type
        );
        if (match) {
          cloudId = match.id;
          syncMap.categories[cat.id] = cloudId;
        } else {
          const created = await cloudReq<Category>('/categories', {
            method: 'POST',
            body: JSON.stringify({ name: cat.name, type: cat.type }),
          });
          cloudId = created.id;
          syncMap.categories[cat.id] = cloudId;
          cloudCats.push(created);
          pushed++;
        }
      }
    }

    // 4. Push unsynced Transactions
    const localTxs = db.transactions
      .filter((t) => t.user_id === userId)
      .sort((a, b) => new Date(a.tx_date).getTime() - new Date(b.tx_date).getTime());
    for (const tx of localTxs) {
      if (syncMap.transactions[tx.id]) continue;
      const cloudPmId = tx.payment_method_id ? syncMap.accounts[tx.payment_method_id] : undefined;
      if (!cloudPmId) continue;
      const cloudToPmId = tx.to_payment_method_id ? syncMap.accounts[tx.to_payment_method_id] || null : null;
      const cloudCatId = tx.category_id ? syncMap.categories[tx.category_id] || null : null;
      const created = await cloudReq<Transaction>('/transactions', {
        method: 'POST',
        body: JSON.stringify({
          amount: tx.amount,
          type: tx.type,
          category_id: cloudCatId,
          payment_method_id: cloudPmId,
          to_payment_method_id: cloudToPmId,
          tx_date: tx.tx_date,
          notes: tx.notes || undefined,
        }),
      });
      syncMap.transactions[tx.id] = created.id;
      pushed++;
    }

    // Keep exact local account balances synced to cloud if any new txs were pushed
    if (pushed > 0) {
      for (const acc of localAccs) {
        const cloudId = syncMap.accounts[acc.id];
        if (cloudId) {
          await cloudReq<Account>(`/accounts/${cloudId}`, {
            method: 'PATCH',
            body: JSON.stringify({ balance: acc.balance }),
          });
        }
      }
    }

    // 5. Push unsynced Investments
    const localInvs = db.investments.filter((i) => i.user_id === userId);
    for (const inv of localInvs) {
      if (syncMap.investments[inv.id]) continue;
      const created = await cloudReq<Investment>('/investments', {
        method: 'POST',
        body: JSON.stringify({
          name: inv.name,
          symbol: inv.symbol || undefined,
          asset_type: inv.asset_type,
          quantity: inv.quantity,
          avg_buy_price: inv.avg_buy_price,
          current_price: inv.current_price,
        }),
      });
      syncMap.investments[inv.id] = created.id;
      pushed++;
    }

    // 6. Push unsynced Budgets
    const localBudgets = db.budgets.filter((b) => b.user_id === userId);
    for (const b of localBudgets) {
      if (syncMap.budgets[b.id]) continue;
      const cloudCatId = syncMap.categories[b.category_id];
      if (!cloudCatId) continue;
      const created = await cloudReq<Budget>('/budgets', {
        method: 'POST',
        body: JSON.stringify({
          category_id: cloudCatId,
          limit_amount: b.limit_amount,
          month: b.month,
          year: b.year,
        }),
      });
      syncMap.budgets[b.id] = created.id;
      pushed++;
    }

    // 7. Push unsynced Goals
    const localGoals = db.goals.filter((g) => g.user_id === userId);
    for (const g of localGoals) {
      if (syncMap.goals[g.id]) continue;
      const created = await cloudReq<SavingsGoal>('/goals', {
        method: 'POST',
        body: JSON.stringify({
          name: g.name,
          target_amount: g.target_amount,
          current_amount: g.current_amount,
        }),
      });
      syncMap.goals[g.id] = created.id;
      pushed++;
    }

    // 7b. Push unsynced Bills
    syncMap.bills = syncMap.bills || {};
    const localBills = db.bills.filter((b) => b.user_id === userId);
    for (const b of localBills) {
      if (syncMap.bills[b.id]) continue;
      const created = await cloudReq<BillReminder>('/bills', {
        method: 'POST',
        body: JSON.stringify({
          title: b.title,
          amount: b.amount,
          due_day: b.due_day,
          category_id: b.category_id ? syncMap.categories[b.category_id] || null : null,
          payment_method_id: b.payment_method_id ? syncMap.accounts[b.payment_method_id] || null : null,
        }),
      }).catch(() => null);
      if (created) {
        syncMap.bills[b.id] = created.id;
        pushed++;
      }
    }

    // 8. Pull any new Cloud items back to local OfflineDB
    const reverseMap = (m: Record<string, string>) => {
      const r: Record<string, string> = {};
      for (const [k, v] of Object.entries(m)) r[v] = k;
      return r;
    };

    const revAccs = reverseMap(syncMap.accounts);
    for (const ca of cloudAccs) {
      if (!revAccs[ca.id]) {
        const localId = uid();
        db.accounts.push({
          id: localId,
          user_id: userId,
          name: ca.name,
          type: ca.type,
          balance: Number(ca.balance),
        });
        syncMap.accounts[localId] = ca.id;
        revAccs[ca.id] = localId;
        pulled++;
      } else if (pushed === 0) {
        // Pull updated cloud balance when nothing new was pushed from phone
        const localAcc = db.accounts.find((a) => a.id === revAccs[ca.id] && a.user_id === userId);
        if (localAcc) localAcc.balance = Number(ca.balance);
      }
    }

    const revCats = reverseMap(syncMap.categories);
    for (const cc of cloudCats) {
      if (!revCats[cc.id]) {
        const localId = uid();
        db.categories.push({ id: localId, user_id: userId, name: cc.name, type: cc.type });
        syncMap.categories[localId] = cc.id;
        revCats[cc.id] = localId;
        pulled++;
      }
    }

    const revTxs = reverseMap(syncMap.transactions);
    for (const ct of cloudTxs) {
      if (!revTxs[ct.id]) {
        const localId = uid();
        db.transactions.push({
          id: localId,
          user_id: userId,
          amount: Number(ct.amount),
          type: ct.type,
          category_id: ct.category_id ? revCats[ct.category_id] || null : null,
          payment_method_id: ct.payment_method_id ? revAccs[ct.payment_method_id] || null : null,
          to_payment_method_id: ct.to_payment_method_id ? revAccs[ct.to_payment_method_id] || null : null,
          tx_date: ct.tx_date,
          notes: ct.notes || null,
        });
        syncMap.transactions[localId] = ct.id;
        pulled++;
      }
    }

    const revInvs = reverseMap(syncMap.investments);
    for (const ci of cloudInvs) {
      if (!revInvs[ci.id]) {
        const localId = uid();
        db.investments.push({
          id: localId,
          user_id: userId,
          name: ci.name,
          symbol: ci.symbol || null,
          asset_type: ci.asset_type,
          quantity: Number(ci.quantity),
          avg_buy_price: Number(ci.avg_buy_price),
          current_price: Number(ci.current_price),
          created_at: new Date().toISOString(),
        });
        syncMap.investments[localId] = ci.id;
        pulled++;
      }
    }

    const revBudgets = reverseMap(syncMap.budgets);
    for (const cb of cloudBudgets) {
      if (!revBudgets[cb.id] && revCats[cb.category_id]) {
        const localId = uid();
        db.budgets.push({
          id: localId,
          user_id: userId,
          category_id: revCats[cb.category_id],
          limit_amount: Number(cb.limit_amount),
          month: cb.month,
          year: cb.year,
        });
        syncMap.budgets[localId] = cb.id;
        pulled++;
      }
    }

    const revGoals = reverseMap(syncMap.goals);
    for (const cg of cloudGoals) {
      if (!revGoals[cg.id]) {
        const localId = uid();
        db.goals.push({
          id: localId,
          user_id: userId,
          name: cg.name,
          target_amount: Number(cg.target_amount),
          current_amount: Number(cg.current_amount),
          created_at: cg.created_at,
        });
        syncMap.goals[localId] = cg.id;
        pulled++;
      }
    }

    const revBills = reverseMap(syncMap.bills || {});
    for (const cb of cloudBills) {
      if (!revBills[cb.id]) {
        const localId = uid();
        db.bills.push({
          id: localId,
          user_id: userId,
          title: cb.title,
          amount: Number(cb.amount),
          due_day: cb.due_day,
          category_id: cb.category_id ? revCats[cb.category_id] || null : null,
          payment_method_id: cb.payment_method_id ? revAccs[cb.payment_method_id] || null : null,
          last_paid_month: cb.is_paid_this_month ? new Date().toISOString().slice(0, 7) : null,
        });
        syncMap.bills[localId] = cb.id;
        pulled++;
      }
    }

    syncMap.emis = syncMap.emis || {};
    db.emis = db.emis || [];
    for (const emi of db.emis.filter((e) => e.user_id === userId)) {
      let cid = syncMap.emis[emi.id];
      if (!cid) {
        const match = cloudEmis.find((ce) => ce.loan_name.trim().toLowerCase() === emi.loan_name.trim().toLowerCase());
        if (match) {
          cid = match.id;
        } else {
          const created = await cloudReq<EmiItem>('/emis', {
            method: 'POST',
            body: JSON.stringify({
              loan_name: emi.loan_name,
              monthly_amount: emi.monthly_amount,
              months_total: emi.months_total,
              months_paid: emi.months_paid,
              next_due_date: emi.next_due_date,
              payment_method_id: emi.payment_method_id ? syncMap.accounts[emi.payment_method_id] || null : null,
              notes: emi.notes || undefined,
            }),
          });
          cid = created.id;
          pushed++;
        }
        syncMap.emis[emi.id] = cid;
      }
    }
    const revEmis = reverseMap(syncMap.emis);
    for (const ce of cloudEmis) {
      if (!revEmis[ce.id]) {
        const localId = uid();
        db.emis.push({
          id: localId,
          user_id: userId,
          loan_name: ce.loan_name,
          monthly_amount: Number(ce.monthly_amount),
          months_total: ce.months_total,
          months_paid: ce.months_paid,
          next_due_date: ce.next_due_date,
          payment_method_id: ce.payment_method_id ? revAccs[ce.payment_method_id] || null : null,
          notes: ce.notes ?? null,
          created_at: ce.created_at,
        });
        syncMap.emis[localId] = ce.id;
        pulled++;
      }
    }

    await saveDB(db);
    await AsyncStorage.setItem(mapKey, JSON.stringify(syncMap));
    const lastSyncAt = new Date().toISOString();
    cfg.lastSyncAt = lastSyncAt;
    await AsyncStorage.setItem(CLOUD_CFG_KEY, JSON.stringify(cfg));
    return { pushed, pulled, lastSyncAt };
  },
};

export function fmtMoney(val: string | number | undefined | null): string {
  const num = Number(val ?? 0);
  const sign = num < 0 ? '-' : '';
  return `${sign}₹${Math.abs(Number.isFinite(num) ? num : 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

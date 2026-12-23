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
  TimelineBucket,
  Transaction,
  TxType,
} from './types';

const DB_KEY = 'vs_offline_db_v1';
const SESSION_KEY = 'vs_offline_session_v1';
const SIGNED_OUT_KEY = 'vs_offline_signed_out_v1';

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
  created_at: string;
}

interface StoredAccount {
  id: string;
  user_id: string;
  name: string;
  type: AccountType;
  balance: number;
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

interface OfflineDB {
  users: StoredUser[];
  accounts: StoredAccount[];
  categories: StoredCategory[];
  transactions: StoredTransaction[];
  budgets: StoredBudget[];
  investments: StoredInvestment[];
  goals: StoredGoal[];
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
      };
    }
  } catch {
    // ignore corrupted data
  }
  return { users: [], accounts: [], categories: [], transactions: [], budgets: [], investments: [], goals: [] };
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
      .map((a) => ({ id: a.id, name: a.name, type: a.type, balance: a.balance.toFixed(2) }));
  },

  createAccount: async (data: { name: string; type: AccountType; balance: number }): Promise<Account> => {
    const userId = requireUserId();
    const db = await loadDB();
    const acc: StoredAccount = { id: uid(), user_id: userId, name: data.name.trim(), type: data.type, balance: data.balance };
    db.accounts.push(acc);
    await saveDB(db);
    return { id: acc.id, name: acc.name, type: acc.type, balance: acc.balance.toFixed(2) };
  },

  updateAccount: async (id: string, data: { name?: string; type?: AccountType; balance?: number }): Promise<Account> => {
    const userId = requireUserId();
    const db = await loadDB();
    const acc = db.accounts.find((a) => a.id === id && a.user_id === userId);
    if (!acc) throw new Error('Account not found');
    if (data.name !== undefined) acc.name = data.name.trim();
    if (data.type !== undefined) acc.type = data.type;
    if (data.balance !== undefined) acc.balance = data.balance;
    await saveDB(db);
    return { id: acc.id, name: acc.name, type: acc.type, balance: acc.balance.toFixed(2) };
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
        const notes = (t.notes || '').toLowerCase();
        return cat.includes(q) || notes.includes(q);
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
  }): Promise<Investment> => {
    const userId = requireUserId();
    const db = await loadDB();
    let curPrice = data.avg_buy_price;
    if (data.current_price !== undefined) curPrice = data.current_price;
    else if (data.returns_amount !== undefined && data.quantity > 0) {
      curPrice = Math.max(0, data.avg_buy_price + data.returns_amount / data.quantity);
    }

    const inv: StoredInvestment = {
      id: uid(),
      user_id: userId,
      name: data.name.trim(),
      symbol: data.symbol?.trim().toUpperCase() || null,
      asset_type: data.asset_type,
      quantity: data.quantity,
      avg_buy_price: data.avg_buy_price,
      current_price: curPrice,
      created_at: new Date().toISOString(),
    };
    db.investments.push(inv);

    const totalCost = data.quantity * data.avg_buy_price;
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
};

export function fmtMoney(val: string | number | undefined | null): string {
  const num = Number(val ?? 0);
  const sign = num < 0 ? '-' : '';
  return `${sign}₹${Math.abs(Number.isFinite(num) ? num : 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

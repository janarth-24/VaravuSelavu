import { useCallback, useEffect, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  BarChart3,
  Briefcase,
  Calendar,
  Download,
  Eye,
  EyeOff,
  HelpCircle,
  LayoutDashboard,
  LogOut,
  PieChart,
  PiggyBank,
  Plus,
  RefreshCw,
  Settings,
  ShieldCheck,
  Sparkles,
  Trash2,
  TrendingUp,
  Upload,
  Wallet,
  X,
} from 'lucide-react';
import { api, downloadCsv, fmtMoney, getStoredToken, getStoredUser } from './api';
import { SmartSavingsHub } from './components/SmartSavingsHub';
import type {
  Account,
  AccountType,
  AssetType,
  AuthUser,
  BillReminder,
  Budget,
  Category,
  DashboardSummary,
  Debt,
  EmiItem,
  Investment,
  InvestmentAction,
  InvestmentTx,
  Period,
  SavingsGoal,
  Transaction,
  TxType,
} from './types';

type Page = 'dashboard' | 'transactions' | 'calendar' | 'investments' | 'savings_hub' | 'accounts' | 'budgets';
const PERIOD_LABELS: Record<Period, string> = {
  day: 'Today (Day)',
  week: 'This Week',
  month: 'This Month',
  year: 'This Year',
};

const ASSET_LABELS: Record<AssetType, string> = {
  stock: 'Stocks',
  mutual_fund: 'Mutual Funds',
  sip: 'SIP',
  etf: 'ETFs',
  crypto: 'Crypto',
  fd: 'Fixed Deposit',
  gold: 'Gold',
  real_estate: 'Real Estate',
  other: 'Other',
};

interface WebSipMeta {
  sipDay: number;
  sipAmount: number;
  accountId: string | null;
  lastPaidMonth?: string | null;
}

const WEB_SIP_KEY = 'vs_web_sip_meta_v1';
function getWebSipMap(): Record<string, WebSipMeta> {
  try {
    const raw = localStorage.getItem(WEB_SIP_KEY);
    return raw ? (JSON.parse(raw) as Record<string, WebSipMeta>) : {};
  } catch {
    return {};
  }
}
function saveWebSipMeta(invId: string, meta: WebSipMeta) {
  const m = getWebSipMap();
  m[invId] = meta;
  localStorage.setItem(WEB_SIP_KEY, JSON.stringify(m));
}
function isWebSipDue(inv: Investment, meta?: WebSipMeta): boolean {
  if (inv.asset_type !== 'sip' || !meta?.sipDay) return false;
  const now = new Date();
  const curMonth = now.toISOString().slice(0, 7);
  return now.getDate() >= meta.sipDay && meta.lastPaidMonth !== curMonth;
}

interface WebBillRepeatMeta {
  repeatDays: number;
  lastPaidDate?: string | null;
}
const WEB_BILL_REPEAT_KEY = 'vs_web_bill_repeat_v1';
function getWebBillRepeatMap(): Record<string, WebBillRepeatMeta> {
  try {
    const raw = localStorage.getItem(WEB_BILL_REPEAT_KEY);
    return raw ? (JSON.parse(raw) as Record<string, WebBillRepeatMeta>) : {};
  } catch {
    return {};
  }
}
function saveWebBillRepeat(billId: string, meta: WebBillRepeatMeta) {
  const m = getWebBillRepeatMap();
  m[billId] = meta;
  localStorage.setItem(WEB_BILL_REPEAT_KEY, JSON.stringify(m));
}

export default function App() {
  const [user, setUser] = useState<AuthUser | null>(() => (getStoredToken() ? getStoredUser() : null));
  const [page, setPage] = useState<Page>('dashboard');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [dashboard, setDashboard] = useState<DashboardSummary | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [investments, setInvestments] = useState<Investment[]>([]);
  const [investmentTxs, setInvestmentTxs] = useState<InvestmentTx[]>([]);
  const [budgets, setBudgets] = useState<Budget[]>([]);
  const [bills, setBills] = useState<BillReminder[]>([]);
  const [goals, setGoals] = useState<SavingsGoal[]>([]);
  const [showBillModal, setShowBillModal] = useState(false);
  const [showGoalModal, setShowGoalModal] = useState(false);
  const [contributeGoalTarget, setContributeGoalTarget] = useState<SavingsGoal | null>(null);
  const [dismissedSipPrompt, setDismissedSipPrompt] = useState(false);
  const [sipMap, setSipMap] = useState<Record<string, WebSipMeta>>(() => getWebSipMap());
  const [debts, setDebts] = useState<Debt[]>([]);
  const [emis, setEmis] = useState<EmiItem[]>([]);
  const [showEmiModal, setShowEmiModal] = useState(false);
  const [showChangePwModal, setShowChangePwModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [budgetAlertPct, setBudgetAlertPct] = useState<number>(() => {
    const raw = Number(localStorage.getItem('vs_budget_alert_pct_v1') || '80');
    return Number.isFinite(raw) && raw >= 10 && raw <= 100 ? raw : 80;
  });
  const [hideBalances, setHideBalances] = useState(false);
  const [quickText, setQuickText] = useState('');
  const [quickBusy, setQuickBusy] = useState(false);
  const [showCsvImport, setShowCsvImport] = useState(false);
  const [showDebtModal, setShowDebtModal] = useState(false);
  const [settleDebtTarget, setSettleDebtTarget] = useState<Debt | null>(null);
  const [defaultInvType, setDefaultInvType] = useState<AssetType>('stock');
  const [billRepeatMap, setBillRepeatMap] = useState<Record<string, WebBillRepeatMeta>>(() => getWebBillRepeatMap());
  const [showGuideModal, setShowGuideModal] = useState(() => localStorage.getItem('vs_seen_guide_v1') !== '1');
  const [showPrivacyModal, setShowPrivacyModal] = useState(() => window.location.pathname === '/privacy');
  const [showDeleteAccountModal, setShowDeleteAccountModal] = useState(
    () => window.location.pathname === '/delete-account'
  );
  const [deleteAccountBusy, setDeleteAccountBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [defaultTxType, setDefaultTxType] = useState<TxType>('expense');
  const [txVisibleCount, setTxVisibleCount] = useState(50);

  function showToast(msg: string) {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 2800);
  }

  const now = new Date();
  const [budgetMonth] = useState(now.getMonth() + 1);
  const [budgetYear] = useState(now.getFullYear());
  const [period, setPeriod] = useState<Period>('month');
  const [txPeriod, setTxPeriod] = useState<'all' | Period>('all');
  const [txSearch, setTxSearch] = useState('');
  const [txStartDate, setTxStartDate] = useState('');
  const [txEndDate, setTxEndDate] = useState('');

  // Filters & Modals
  const [txFilter, setTxFilter] = useState<'all' | TxType>('all');
  const [showTxModal, setShowTxModal] = useState(false);
  const [showAccountModal, setShowAccountModal] = useState(false);
  const [editAccountTarget, setEditAccountTarget] = useState<Account | null>(null);
  const [showInvModal, setShowInvModal] = useState(false);
  const [tradeTarget, setTradeTarget] = useState<Investment | null>(null);
  const [priceTarget, setPriceTarget] = useState<Investment | null>(null);
  const [showBudgetModal, setShowBudgetModal] = useState(false);

  const loadAll = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError(null);
    try {
      const [dash, accs, cats, txs, invs, invTxs, bdgs, bls, gls, dbts, emiList] = await Promise.all([
        api.getDashboard(period, budgetMonth, budgetYear),
        api.listAccounts(),
        api.listCategories(),
        api.listTransactions({
          period: txPeriod === 'all' ? undefined : txPeriod,
          start_date: txStartDate || undefined,
          end_date: txEndDate || undefined,
          search: txSearch || undefined,
        }),
        api.listInvestments(),
        api.listInvestmentTxs(),
        api.listBudgets(budgetMonth, budgetYear),
        api.listBills(),
        api.listGoals(),
        api.listDebts().catch(() => [] as Debt[]),
        api.listEmis().catch(() => [] as EmiItem[]),
      ]);
      setDashboard(dash);
      setAccounts(accs);
      setCategories(cats);
      setTransactions(txs);
      setInvestments(invs);
      setInvestmentTxs(invTxs);
      setBudgets(bdgs);
      setBills(bls);
      setGoals(gls);
      setDebts(dbts);
      setEmis(emiList);
    } catch (e: unknown) {
      if (!getStoredToken()) {
        setUser(null);
      } else {
        setError(e instanceof Error ? e.message : 'Failed to load data');
      }
    } finally {
      setLoading(false);
    }
  }, [user, period, txPeriod, txStartDate, txEndDate, txSearch, budgetMonth, budgetYear]);

  useEffect(() => {
    if (!user) {
      setDashboard(null);
      setAccounts([]);
      setCategories([]);
      setTransactions([]);
      setInvestments([]);
      setInvestmentTxs([]);
      setBudgets([]);
      setBills([]);
      setGoals([]);
      setDebts([]);
      setEmis([]);
      setPage('dashboard');
      setError(null);
      return;
    }
    loadAll();
    const onVisible = () => {
      if (document.visibilityState === 'visible') loadAll();
    };
    const onOnline = () => loadAll();
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onOnline);
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') loadAll();
    }, 30000);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onOnline);
      window.clearInterval(timer);
    };
  }, [user, loadAll]);

  if (!user) {
    if (showPrivacyModal) {
      return (
        <PrivacyPolicyModal
          onClose={() => {
            setShowPrivacyModal(false);
            if (window.location.pathname === '/privacy') window.history.replaceState(null, '', '/');
          }}
        />
      );
    }
    if (showDeleteAccountModal) {
      return (
        <DeleteAccountModal
          signedIn={false}
          busy={false}
          onConfirm={async () => {}}
          onClose={() => {
            setShowDeleteAccountModal(false);
            if (window.location.pathname === '/delete-account') window.history.replaceState(null, '', '/');
          }}
        />
      );
    }
    return <AuthScreen onAuthenticated={(u) => setUser(u)} />;
  }

  const filteredTransactions = transactions.filter((t) => {
    if (txFilter !== 'all' && t.type !== txFilter) return false;
    if (txSearch.trim()) {
      const q = txSearch.trim().toLowerCase();
      const hay = `${t.category_name || ''} ${t.payment_method_name || ''} ${t.to_payment_method_name || ''} ${t.notes || ''} ${t.amount} ${t.type}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    const dStr = new Date(t.tx_date).toISOString().slice(0, 10);
    if (txStartDate && dStr < txStartDate) return false;
    if (txEndDate && dStr > txEndDate) return false;
    return true;
  });

  const budgetWarnings = budgets.filter((b) => {
    const lim = Number(b.limit_amount);
    const spent = Number(b.spent_amount);
    return lim > 0 && (spent / lim) * 100 >= budgetAlertPct;
  });

  return (
    <>
      <div className="app-shell">
      <aside className="sidebar">
        <div className="sidebar-top-row">
          <div className="brand">
            <img
              src="/favicon.png"
              alt="VaravuSelavu logo"
              style={{ width: 38, height: 38, borderRadius: 10, objectFit: 'cover' }}
            />
            <div>
              <h1>VaravuSelavu</h1>
              <p>வரவு செலவு · Wealth</p>
            </div>
          </div>
          <div className="mobile-quick-actions">
            <button
              className="btn btn-primary btn-sm"
              onClick={() => setShowTxModal(true)}
              aria-label="New transaction"
            >
              <Plus size={15} /> Add
            </button>
            <button
              className="btn btn-secondary btn-sm"
              onClick={() => setHideBalances((v) => !v)}
              aria-label={hideBalances ? 'Show balances' : 'Hide balances'}
              title={hideBalances ? 'Show balances' : 'Hide balances'}
            >
              {hideBalances ? <Eye size={15} /> : <EyeOff size={15} />}
            </button>
            <button
              className="btn btn-secondary btn-sm"
              onClick={() => setShowSettingsModal(true)}
              aria-label="Account and settings"
              title="Account & Settings"
            >
              <Settings size={15} />
            </button>
          </div>
        </div>

        <nav className="nav-list" aria-label="Main navigation">
          <button className={`nav-btn ${page === 'dashboard' ? 'active' : ''}`} onClick={() => setPage('dashboard')}>
            <LayoutDashboard size={18} /> Dashboard
          </button>
          <button className={`nav-btn ${page === 'transactions' ? 'active' : ''}`} onClick={() => setPage('transactions')}>
            <ArrowLeftRight size={18} /> Transactions
          </button>
          <button className={`nav-btn ${page === 'calendar' ? 'active' : ''}`} onClick={() => setPage('calendar')}>
            <Calendar size={18} /> Calendar
          </button>
          <button className={`nav-btn ${page === 'investments' ? 'active' : ''}`} onClick={() => setPage('investments')}>
            <TrendingUp size={18} /> Investments
          </button>
          <button className={`nav-btn ${page === 'savings_hub' ? 'active' : ''}`} onClick={() => setPage('savings_hub')}>
            <PiggyBank size={18} /> Smart Savings Hub
          </button>
          <button className={`nav-btn ${page === 'accounts' ? 'active' : ''}`} onClick={() => setPage('accounts')}>
            <Wallet size={18} /> Accounts &amp; Debts
          </button>
          <button className={`nav-btn ${page === 'budgets' ? 'active' : ''}`} onClick={() => setPage('budgets')}>
            <PieChart size={18} /> Budgets &amp; Bills
          </button>
        </nav>

        <div className="sidebar-footer">
          <div className="profile-chip">
            <div className="profile-avatar">
              {(user.full_name || user.email || 'V').charAt(0).toUpperCase()}
            </div>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontSize: '0.84rem', fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {user.full_name || user.email}
              </div>
              <div style={{ fontSize: '0.72rem', color: 'var(--muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {user.email}
              </div>
            </div>
            <button
              className="btn btn-secondary btn-sm"
              style={{ padding: '6px 8px' }}
              onClick={() => setHideBalances((v) => !v)}
              title={hideBalances ? 'Show Balances' : 'Hide Balances'}
              aria-label={hideBalances ? 'Show Balances' : 'Hide Balances'}
            >
              {hideBalances ? <Eye size={14} /> : <EyeOff size={14} />}
            </button>
          </div>
          <div className="sidebar-actions-grid" style={{ marginBottom: 0 }}>
            <button
              className="btn btn-secondary btn-sm"
              style={{ fontSize: '0.78rem' }}
              onClick={() => setShowSettingsModal(true)}
            >
              <Settings size={14} /> Settings
            </button>
            <button
              className="btn btn-secondary btn-sm"
              style={{ fontSize: '0.78rem' }}
              onClick={() => {
                api.logout();
                setUser(null);
              }}
            >
              <LogOut size={14} /> Sign Out
            </button>
          </div>
        </div>
      </aside>

      <main className="main-content">
        {error && <div className="alert-error">{error}</div>}

        {page === 'dashboard' && (
          <>
            <div className="page-header">
              <div>
                <h2 className="page-title">Financial Overview</h2>
                <p className="page-subtitle">Income, expenses, transfers &amp; investment net worth</p>
              </div>
              <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                <div className="tabs">
                  {(['day', 'week', 'month', 'year'] as const).map((p) => (
                    <button key={p} className={`tab-btn ${period === p ? 'active' : ''}`} onClick={() => setPeriod(p)}>
                      {p.charAt(0).toUpperCase() + p.slice(1)}
                    </button>
                  ))}
                </div>
                <button className="btn btn-secondary" onClick={loadAll}>
                  <RefreshCw size={16} /> Refresh
                </button>
                {dashboard && (
                  <button
                    className="btn btn-secondary"
                    onClick={() => printMonthlyStatement(user, dashboard, transactions)}
                  >
                    <Download size={16} /> PDF Statement
                  </button>
                )}
                <button className="btn btn-primary" onClick={() => setShowTxModal(true)}>
                  <Plus size={16} /> Add Transaction
                </button>
              </div>
            </div>

            {dashboard && (
              <>
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 18 }}>
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      setDefaultTxType('expense');
                      setShowTxModal(true);
                    }}
                  >
                    + Quick Expense
                  </button>
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      setDefaultTxType('income');
                      setShowTxModal(true);
                    }}
                  >
                    + Quick Income
                  </button>
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      setDefaultTxType('transfer');
                      setShowTxModal(true);
                    }}
                  >
                    ⇄ Transfer
                  </button>
                  <button className="btn btn-primary btn-sm" onClick={() => setPage('savings_hub')}>
                    <PiggyBank size={14} /> Open Smart Savings Hub
                  </button>
                </div>

                <SmartQuickEntryBar
                  value={quickText}
                  onChange={setQuickText}
                  busy={quickBusy}
                  accounts={accounts}
                  categories={categories}
                  onQuickAdd={async (text) => {
                    if (!text.trim() || accounts.length === 0) return;
                    setQuickBusy(true);
                    try {
                      const parsed = await api.parseText(text.trim());
                      const amt = Number(parsed.amount || 0);
                      if (!(amt > 0)) {
                        setError('Could not detect an amount. Try e.g. "Spent 250 on food via UPI"');
                        return;
                      }
                      await api.createTransaction({
                        amount: amt,
                        type: parsed.type,
                        category_id: parsed.category_id || null,
                        payment_method_id: parsed.payment_method_id || accounts[0].id,
                        tx_date: new Date().toISOString(),
                        notes: parsed.notes,
                      });
                      setQuickText('');
                      await loadAll();
                      showToast(`Saved ${fmtMoney(amt)} (${parsed.type})`);
                    } catch (e: unknown) {
                      setError(e instanceof Error ? e.message : 'Quick entry failed');
                    } finally {
                      setQuickBusy(false);
                    }
                  }}
                />

                {(accounts.some((a) => a.type !== 'card' && Number(a.balance) < 1000) ||
                  debts.some((d) => Number(d.remaining_amount) > 0 && d.due_date && (new Date(d.due_date).getTime() - Date.now()) / 86400000 <= 3) ||
                  investments.some((i) => i.asset_type === 'fd' && i.maturity_date && (new Date(i.maturity_date).getTime() - Date.now()) / 86400000 <= 3) ||
                  budgetWarnings.length > 0) && (
                  <div
                    className="card"
                    style={{
                      marginBottom: 16,
                      padding: '10px 14px',
                      borderColor: 'rgba(255, 181, 71, 0.7)',
                      fontSize: '0.86rem',
                    }}
                  >
                    <strong style={{ color: '#fbbf24' }}>Smart Alerts:</strong>{' '}
                    {[
                      ...budgetWarnings.map((b) => {
                        const pct = Math.round((Number(b.spent_amount) / Number(b.limit_amount)) * 100);
                        return `Budget ${b.category_name}: ${pct}% used`;
                      }),
                      ...accounts
                        .filter((a) => a.type !== 'card' && Number(a.balance) < 1000)
                        .map((a) => `${a.name} low (${fmtMoney(a.balance)})`),
                      ...debts
                        .filter((d) => Number(d.remaining_amount) > 0 && d.due_date && (new Date(d.due_date).getTime() - Date.now()) / 86400000 <= 3)
                        .map((d) => `Debt due: ${d.person_name}`),
                      ...investments
                        .filter((i) => i.asset_type === 'fd' && i.maturity_date && (new Date(i.maturity_date).getTime() - Date.now()) / 86400000 <= 3)
                        .map((i) => `FD maturing: ${i.name}`),
                    ].join(' · ')}
                  </div>
                )}

                {budgets.some((b) => Number(b.limit_amount) > 0 && Number(b.spent_amount) / Number(b.limit_amount) >= 0.8) && (
                  <div
                    className="card"
                    style={{
                      marginBottom: 16,
                      padding: '10px 14px',
                      borderColor: 'rgba(244, 63, 94, 0.5)',
                      fontSize: '0.86rem',
                    }}
                  >
                    <strong className="text-expense">Budget Warning:</strong>{' '}
                    {budgets
                      .filter((b) => Number(b.limit_amount) > 0 && Number(b.spent_amount) / Number(b.limit_amount) >= 0.8)
                      .map((b) => `${b.category_name} (${Math.round((Number(b.spent_amount) / Number(b.limit_amount)) * 100)}%)`)
                      .join(', ')}
                  </div>
                )}

                <div className="grid-4">
                  <div className="card hero-card">
                    <div className="stat-label">
                      <span>Net Worth</span>
                      <Briefcase size={16} />
                    </div>
                    <div className="stat-value">{hideBalances ? '₹••••••' : fmtMoney(dashboard.net_worth)}</div>
                    <div className="stat-sub">Cash + Investments</div>
                  </div>

                  <div className="card">
                    <div className="stat-label">
                      <span>Cash &amp; Bank Balance</span>
                      <Wallet size={16} />
                    </div>
                    <div className="stat-value">{hideBalances ? '₹••••••' : fmtMoney(dashboard.total_cash_balance)}</div>
                    <div className="stat-sub">
                      {accounts.length} active accounts · Safe/day:{' '}
                      {hideBalances
                        ? '••••'
                        : fmtMoney(
                            Math.max(
                              0,
                              (Number(dashboard.total_cash_balance) -
                                bills.filter((b) => !b.is_paid_this_month).reduce((s, b) => s + Number(b.amount), 0)) /
                                Math.max(1, new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() - now.getDate() + 1)
                            )
                          )}
                    </div>
                  </div>

                  <div className="card">
                    <div className="stat-label">
                      <span>Investment Portfolio</span>
                      <TrendingUp size={16} />
                    </div>
                    <div className="stat-value">{hideBalances ? '₹••••••' : fmtMoney(dashboard.portfolio_value)}</div>
                    <div className={`stat-sub ${Number(dashboard.unrealized_pnl) >= 0 ? 'text-income' : 'text-expense'}`}>
                      P&amp;L: {hideBalances ? '••••' : fmtMoney(dashboard.unrealized_pnl)} ({dashboard.pnl_percent >= 0 ? '+' : ''}
                      {dashboard.pnl_percent}%)
                    </div>
                  </div>

                  <div className="card">
                    <div className="stat-label">
                      <span>{PERIOD_LABELS[period]} Cashflow</span>
                      <BarChart3 size={16} />
                    </div>
                    <div className={`stat-value ${Number(dashboard.monthly_net) >= 0 ? 'text-income' : 'text-expense'}`}>
                      {hideBalances ? '₹••••••' : fmtMoney(dashboard.monthly_net)}
                    </div>
                    <div className="stat-sub">
                      In {hideBalances ? '••••' : fmtMoney(dashboard.monthly_income)} / Out{' '}
                      {hideBalances ? '••••' : fmtMoney(dashboard.monthly_expense)}
                    </div>
                    <div className="stat-sub">
                      Carry Fwd {hideBalances ? '••••' : fmtMoney(dashboard.carry_forward_balance)} → Closing{' '}
                      {hideBalances ? '••••' : fmtMoney(dashboard.closing_balance)}
                    </div>
                  </div>
                </div>

                <div className="card" style={{ marginBottom: 24 }}>
                  <h3 style={{ marginBottom: 12, fontSize: '1.05rem' }}>
                    {period === 'day'
                      ? 'Day-wise Summary'
                      : period === 'week'
                      ? 'Week-wise Summary'
                      : period === 'year'
                      ? 'Yearly Summary'
                      : 'Monthly Summary'}
                  </h3>
                  {dashboard.timeline.length === 0 ? (
                    <p className="page-subtitle">No transactions recorded yet.</p>
                  ) : (
                    <div className="table-wrap">
                      <table>
                        <thead>
                          <tr>
                            <th>Period</th>
                            <th>Carry Forward</th>
                            <th>Income</th>
                            <th>Expense</th>
                            <th>Transfers</th>
                            <th>Net</th>
                            <th>Closing Balance</th>
                          </tr>
                        </thead>
                        <tbody>
                          {dashboard.timeline.map((row) => (
                            <tr key={row.label}>
                              <td><strong>{row.label}</strong></td>
                              <td>{fmtMoney(row.opening_balance)}</td>
                              <td className="text-income">{fmtMoney(row.income)}</td>
                              <td className="text-expense">{fmtMoney(row.expense)}</td>
                              <td className="text-transfer">{fmtMoney(row.transfer)}</td>
                              <td className={Number(row.net) >= 0 ? 'text-income' : 'text-expense'} style={{ fontWeight: 600 }}>
                                {fmtMoney(row.net)}
                              </td>
                              <td style={{ fontWeight: 600 }}>{fmtMoney(row.closing_balance)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <div className="grid-2">
                  <div className="card">
                    <h3 style={{ marginBottom: 14, fontSize: '1.05rem' }}>Monthly Expense Breakdown</h3>
                    {dashboard.expense_breakdown.length === 0 ? (
                      <p className="page-subtitle">No expenses recorded this month.</p>
                    ) : (
                      <>
                        <SvgDonutChart
                          slices={dashboard.expense_breakdown.slice(0, 6).map((item, idx) => ({
                            label: item.category_name,
                            value: Number(item.amount),
                            color: ['#f43f5e', '#f59e0b', '#6366f1', '#10b981', '#06b6d4', '#a855f7'][idx % 6],
                          }))}
                        />
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
                          {dashboard.expense_breakdown.map((item) => (
                            <div key={item.category_name}>
                              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.88rem' }}>
                                <span>{item.category_name}</span>
                                <span>
                                  {fmtMoney(item.amount)} ({item.percentage}%)
                                </span>
                              </div>
                              <div className="progress-track">
                                <div
                                  className="progress-fill"
                                  style={{ width: `${Math.min(item.percentage, 100)}%`, background: 'var(--expense)' }}
                                />
                              </div>
                            </div>
                          ))}
                        </div>
                      </>
                    )}
                  </div>

                  <div className="card">
                    <h3 style={{ marginBottom: 14, fontSize: '1.05rem' }}>Portfolio Allocation</h3>
                    {dashboard.asset_allocation.length === 0 ? (
                      <p className="page-subtitle">No investments added yet.</p>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
                        {dashboard.asset_allocation.map((item) => (
                          <div key={item.asset_type}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.88rem' }}>
                              <span>{ASSET_LABELS[item.asset_type as AssetType] || item.asset_type}</span>
                              <span>
                                {fmtMoney(item.value)} ({item.percentage}%)
                              </span>
                            </div>
                            <div className="progress-track">
                              <div
                                className="progress-fill"
                                style={{ width: `${Math.min(item.percentage, 100)}%`, background: 'var(--primary)' }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div className="card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                    <h3 style={{ fontSize: '1.05rem' }}>Recent Transactions</h3>
                    <button className="btn btn-secondary btn-sm" onClick={() => setPage('transactions')}>
                      View All
                    </button>
                  </div>
                  <TransactionTable
                    transactions={dashboard.recent_transactions}
                    onDelete={async (id) => {
                      await api.deleteTransaction(id);
                      await loadAll();
                    }}
                  />
                </div>
              </>
            )}
          </>
        )}

        {page === 'transactions' && (
          <>
            <div className="page-header">
              <div>
                <h2 className="page-title">Transactions</h2>
                <p className="page-subtitle">Track income, expenses, and transfers between accounts</p>
              </div>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <button className="btn btn-secondary" onClick={() => window.print()}>
                  <Download size={16} /> Export PDF
                </button>
                <button
                  className="btn btn-secondary"
                  onClick={() =>
                    downloadCsv('/transactions/export/csv', 'money-tracker-transactions.csv', {
                      ...(txFilter !== 'all' ? { type: txFilter } : {}),
                      ...(txPeriod !== 'all' ? { period: txPeriod } : {}),
                      ...(txStartDate ? { start_date: txStartDate } : {}),
                      ...(txEndDate ? { end_date: txEndDate } : {}),
                      ...(txSearch ? { search: txSearch } : {}),
                    }).catch((e) => setError(e instanceof Error ? e.message : 'Export failed'))
                  }
                >
                  <Download size={16} /> Download CSV
                </button>
                <button className="btn btn-secondary" onClick={() => setShowCsvImport(true)}>
                  <Upload size={16} /> Import CSV
                </button>
                <button className="btn btn-primary" onClick={() => setShowTxModal(true)}>
                  <Plus size={16} /> New Transaction
                </button>
              </div>
            </div>

            <div style={{ marginBottom: 16, display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
              <div className="tabs">
                {(['all', 'income', 'expense', 'transfer'] as const).map((t) => (
                  <button key={t} className={`tab-btn ${txFilter === t ? 'active' : ''}`} onClick={() => setTxFilter(t)}>
                    {t.charAt(0).toUpperCase() + t.slice(1)}
                  </button>
                ))}
              </div>
              <div className="tabs">
                {(['all', 'day', 'week', 'month', 'year'] as const).map((p) => (
                  <button key={p} className={`tab-btn ${txPeriod === p ? 'active' : ''}`} onClick={() => setTxPeriod(p)}>
                    {p === 'all' ? 'All Time' : p.charAt(0).toUpperCase() + p.slice(1)}
                  </button>
                ))}
              </div>
              <input
                placeholder="Search notes or category..."
                value={txSearch}
                onChange={(e) => setTxSearch(e.target.value)}
                style={{
                  background: 'var(--surface)',
                  border: '1px solid var(--border)',
                  borderRadius: 9,
                  padding: '7px 12px',
                  fontSize: '0.85rem',
                  minWidth: 180,
                }}
              />
              <input
                type="date"
                value={txStartDate}
                onChange={(e) => setTxStartDate(e.target.value)}
                title="From date"
                style={{
                  background: 'var(--surface)',
                  border: '1px solid var(--border)',
                  borderRadius: 9,
                  padding: '7px 10px',
                  fontSize: '0.84rem',
                }}
              />
              <input
                type="date"
                value={txEndDate}
                onChange={(e) => setTxEndDate(e.target.value)}
                title="To date"
                style={{
                  background: 'var(--surface)',
                  border: '1px solid var(--border)',
                  borderRadius: 9,
                  padding: '7px 10px',
                  fontSize: '0.84rem',
                }}
              />
            </div>

            <div className="card">
              <TransactionTable
                transactions={filteredTransactions.slice(0, txVisibleCount)}
                onDelete={async (id) => {
                  await api.deleteTransaction(id);
                  await loadAll();
                  showToast('Transaction deleted');
                }}
              />
              {filteredTransactions.length > txVisibleCount && (
                <div style={{ display: 'flex', justifyContent: 'center', marginTop: 14 }}>
                  <button className="btn btn-secondary btn-sm" onClick={() => setTxVisibleCount((c) => c + 50)}>
                    Load More ({filteredTransactions.length - txVisibleCount} remaining)
                  </button>
                </div>
              )}
            </div>
          </>
        )}

        {page === 'calendar' && (
          <FinancialCalendarPage transactions={transactions} bills={bills} investments={investments} sipMap={sipMap} />
        )}

        {page === 'savings_hub' && (
          <SmartSavingsHub goals={goals} hideBalances={hideBalances} onGoalsChanged={loadAll} />
        )}

        {page === 'investments' && (
          <>
            <div className="page-header">
              <div>
                <h2 className="page-title">Investments &amp; Portfolio</h2>
                <p className="page-subtitle">Track stocks, mutual funds, ETFs, crypto, gold &amp; fixed deposits</p>
              </div>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <button className="btn btn-secondary" onClick={() => window.print()}>
                  <Download size={16} /> Export PDF
                </button>
                <button
                  className="btn btn-secondary"
                  onClick={() =>
                    downloadCsv('/investments/export/csv', 'money-tracker-investments.csv').catch((e) =>
                      setError(e instanceof Error ? e.message : 'Export failed')
                    )
                  }
                >
                  <Download size={16} /> Download CSV
                </button>
                <button className="btn btn-primary" onClick={() => setShowInvModal(true)}>
                  <Plus size={16} /> Add Asset
                </button>
              </div>
            </div>

            {dashboard && (
              <div className="grid-4">
                <div className="card">
                  <div className="stat-label">Total Invested</div>
                  <div className="stat-value">{hideBalances ? '₹••••••' : fmtMoney(dashboard.total_invested)}</div>
                </div>
                <div className="card">
                  <div className="stat-label">Current Value</div>
                  <div className="stat-value">{hideBalances ? '₹••••••' : fmtMoney(dashboard.portfolio_value)}</div>
                </div>
                <div className="card">
                  <div className="stat-label">Unrealized P&amp;L</div>
                  <div className={`stat-value ${Number(dashboard.unrealized_pnl) >= 0 ? 'text-income' : 'text-expense'}`}>
                    {hideBalances ? '••••' : fmtMoney(dashboard.unrealized_pnl)}
                  </div>
                </div>
                <div className="card">
                  <div className="stat-label">Return % / Est. XIRR</div>
                  <div className={`stat-value ${dashboard.pnl_percent >= 0 ? 'text-income' : 'text-expense'}`}>
                    {dashboard.pnl_percent >= 0 ? '+' : ''}
                    {dashboard.pnl_percent}%
                  </div>
                  <div className="stat-sub">
                    Dividends: {hideBalances ? '••••' : fmtMoney(investmentTxs.filter((t) => t.action === 'dividend').reduce((s, t) => s + Number(t.total_amount), 0))}
                  </div>
                </div>
              </div>
            )}

            {investments.some((i) => i.asset_type === 'sip' && sipMap[i.id]) && (
              <div className="card" style={{ marginBottom: 18, padding: '12px 16px', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
                <div>
                  <strong style={{ color: '#818cf8' }}>Active Monthly SIPs:</strong>{' '}
                  {investments.filter((i) => i.asset_type === 'sip' && sipMap[i.id]).length} SIP(s) · Total Commitment:{' '}
                  <strong>
                    {fmtMoney(
                      investments
                        .filter((i) => i.asset_type === 'sip' && sipMap[i.id])
                        .reduce((s, i) => s + Number(sipMap[i.id]?.sipAmount || 0), 0)
                    )}
                    /mo
                  </strong>
                </div>
                <div className="page-subtitle">
                  Next due days:{' '}
                  {investments
                    .filter((i) => i.asset_type === 'sip' && sipMap[i.id])
                    .map((i) => `${i.name} (${sipMap[i.id].sipDay}th)`)
                    .join(', ')}
                </div>
              </div>
            )}

            {dashboard && dashboard.asset_allocation.length > 0 && (
              <div className="card" style={{ marginBottom: 18 }}>
                <h3 style={{ marginBottom: 12, fontSize: '1.05rem' }}>Portfolio Allocation</h3>
                <SvgDonutChart
                  slices={dashboard.asset_allocation.map((a, idx) => ({
                    label: ASSET_LABELS[a.asset_type as AssetType] || a.asset_type,
                    value: Number(a.value),
                    color: ['#6366f1', '#10b981', '#f59e0b', '#06b6d4', '#f43f5e', '#a855f7'][idx % 6],
                  }))}
                />
              </div>
            )}

            <div className="card" style={{ marginBottom: 20 }}>
              <h3 style={{ marginBottom: 14, fontSize: '1.05rem' }}>Holdings</h3>
              {investments.length === 0 ? (
                <div>
                  <p className="page-subtitle" style={{ marginBottom: 12 }}>
                    No holdings yet. Pick a starter option to build your portfolio:
                  </p>
                  <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                    <button
                      className="btn btn-primary btn-sm"
                      onClick={() => {
                        setDefaultInvType('sip');
                        setShowInvModal(true);
                      }}
                    >
                      + Start Monthly SIP
                    </button>
                    <button
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        setDefaultInvType('fd');
                        setShowInvModal(true);
                      }}
                    >
                      + Add Fixed Deposit (FD)
                    </button>
                    <button
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        setDefaultInvType('gold');
                        setShowInvModal(true);
                      }}
                    >
                      + Add Gold / Stocks
                    </button>
                  </div>
                </div>
              ) : (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Asset</th>
                        <th>Type</th>
                        <th>Qty</th>
                        <th>Avg Buy</th>
                        <th>Current Price</th>
                        <th>Value</th>
                        <th>P&amp;L</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {investments.map((inv) => {
                        const pnlPos = Number(inv.unrealized_pnl) >= 0;
                        const sMeta = sipMap[inv.id];
                        const curMonth = new Date().toISOString().slice(0, 7);
                        return (
                          <tr key={inv.id}>
                            <td>
                              <strong>{inv.name}</strong>
                              {inv.symbol && <span className="page-subtitle" style={{ marginLeft: 6 }}>({inv.symbol})</span>}
                              {inv.asset_type === 'sip' && sMeta && (
                                <div className="page-subtitle" style={{ fontSize: '0.75rem', marginTop: 2 }}>
                                  SIP Day {sMeta.sipDay} · {fmtMoney(sMeta.sipAmount)}/mo{' '}
                                  {sMeta.lastPaidMonth === curMonth ? '· Paid' : ''}
                                </div>
                              )}
                              {inv.asset_type === 'fd' && (inv.interest_rate || inv.maturity_date) && (
                                <div className="page-subtitle" style={{ fontSize: '0.75rem', marginTop: 2 }}>
                                  {inv.interest_rate ? `${inv.interest_rate}% p.a.` : ''}
                                  {inv.maturity_date
                                    ? ` · Matures ${new Date(inv.maturity_date).toLocaleDateString()} (${Math.max(
                                        0,
                                        Math.ceil((new Date(inv.maturity_date).getTime() - Date.now()) / 86400000)
                                      )}d)`
                                    : ''}
                                </div>
                              )}
                            </td>
                            <td>
                              <span className="badge badge-neutral">{ASSET_LABELS[inv.asset_type]}</span>
                            </td>
                            <td>{Number(inv.quantity).toLocaleString()}</td>
                            <td>{fmtMoney(inv.avg_buy_price)}</td>
                            <td>{fmtMoney(inv.current_price)}</td>
                            <td>{fmtMoney(inv.current_value)}</td>
                            <td className={pnlPos ? 'text-income' : 'text-expense'}>
                              {fmtMoney(inv.unrealized_pnl)} ({inv.pnl_percent >= 0 ? '+' : ''}
                              {inv.pnl_percent}%)
                            </td>
                            <td>
                              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                                {inv.asset_type === 'sip' && sMeta && sMeta.lastPaidMonth !== curMonth && (
                                  <button
                                    className="btn btn-primary btn-sm"
                                    onClick={async () => {
                                      const amt = sMeta.sipAmount || Number(inv.avg_buy_price);
                                      const unitPrice = Number(inv.avg_buy_price) > 0 ? Number(inv.avg_buy_price) : amt;
                                      const qty = unitPrice > 0 ? amt / unitPrice : 1;
                                      await api.recordInvestmentTx({
                                        investment_id: inv.id,
                                        payment_method_id: sMeta.accountId || null,
                                        action: 'buy',
                                        quantity: qty,
                                        price_per_unit: unitPrice,
                                        total_amount: amt,
                                        tx_date: new Date().toISOString(),
                                        notes: `SIP Installment: ${inv.name}`,
                                      });
                                      saveWebSipMeta(inv.id, { ...sMeta, lastPaidMonth: curMonth });
                                      setSipMap(getWebSipMap());
                                      await loadAll();
                                    }}
                                  >
                                    Pay SIP
                                  </button>
                                )}
                                <button className="btn btn-secondary btn-sm" onClick={() => setTradeTarget(inv)}>
                                  Buy / Sell
                                </button>
                                <button className="btn btn-secondary btn-sm" onClick={() => setPriceTarget(inv)}>
                                  Returns / Price
                                </button>
                                <button
                                  className="btn btn-danger"
                                  onClick={async () => {
                                    await api.deleteInvestment(inv.id);
                                    await loadAll();
                                  }}
                                >
                                  <Trash2 size={14} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="card">
              <h3 style={{ marginBottom: 14, fontSize: '1.05rem' }}>Investment Activity</h3>
              {investmentTxs.length === 0 ? (
                <p className="page-subtitle">No buy, sell, or dividend transactions yet.</p>
              ) : (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Asset</th>
                        <th>Action</th>
                        <th>Qty</th>
                        <th>Price</th>
                        <th>Total</th>
                        <th>Account</th>
                      </tr>
                    </thead>
                    <tbody>
                      {investmentTxs.map((tx) => (
                        <tr key={tx.id}>
                          <td>{new Date(tx.tx_date).toLocaleDateString()}</td>
                          <td>{tx.investment_name}</td>
                          <td>
                            <span
                              className={`badge ${
                                tx.action === 'buy'
                                  ? 'badge-transfer'
                                  : tx.action === 'sell'
                                  ? 'badge-expense'
                                  : 'badge-income'
                              }`}
                            >
                              {tx.action}
                            </span>
                          </td>
                          <td>{Number(tx.quantity).toLocaleString()}</td>
                          <td>{fmtMoney(tx.price_per_unit)}</td>
                          <td>{fmtMoney(tx.total_amount)}</td>
                          <td>{tx.payment_method_name || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}

        {page === 'accounts' && (
          <>
            <div className="page-header">
              <div>
                <h2 className="page-title">Accounts &amp; Wallets</h2>
                <p className="page-subtitle">Manage bank accounts, cash, UPI, cards &amp; wallets</p>
              </div>
              <button className="btn btn-primary" onClick={() => setShowAccountModal(true)}>
                <Plus size={16} /> Add Account
              </button>
            </div>

            <div className="grid-4">
              {accounts.map((acc) => (
                <div key={acc.id} className="card">
                  <div className="stat-label">
                    <span className="badge badge-neutral">{acc.type}</span>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button className="btn btn-secondary btn-sm" onClick={() => setEditAccountTarget(acc)}>
                        Edit
                      </button>
                      <button
                        className="btn btn-danger"
                        onClick={async () => {
                          await api.deleteAccount(acc.id);
                          await loadAll();
                        }}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                  <div style={{ fontWeight: 600, marginTop: 10 }}>{acc.name}</div>
                  <div className="stat-value" style={{ fontSize: '1.4rem' }}>
                    {hideBalances ? '₹••••••' : fmtMoney(acc.balance)}
                  </div>
                  {acc.type === 'card' && acc.credit_limit && Number(acc.credit_limit) > 0 && (
                    <div style={{ marginTop: 8 }}>
                      <div className="stat-sub">
                        Limit: {fmtMoney(acc.credit_limit)}
                        {acc.due_day ? ` · Due Day ${acc.due_day}` : ''}
                      </div>
                      <div className="progress-track">
                        <div
                          className="progress-fill"
                          style={{
                            width: `${Math.min(100, Math.round((Math.abs(Number(acc.balance)) / Number(acc.credit_limit)) * 100))}%`,
                            background: '#f59e0b',
                          }}
                        />
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div className="page-header" style={{ marginTop: 28 }}>
              <div>
                <h2 className="page-title" style={{ fontSize: '1.25rem' }}>
                  Debts &amp; Loans (Udhaar / கடன்)
                </h2>
                <p className="page-subtitle">Track money lent to friends or borrowed loans</p>
              </div>
              <button className="btn btn-primary" onClick={() => setShowDebtModal(true)}>
                <Plus size={16} /> Add Debt / Loan
              </button>
            </div>

            <div className="card">
              {debts.length === 0 ? (
                <p className="page-subtitle">No lent or borrowed records yet.</p>
              ) : (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Person</th>
                        <th>Type</th>
                        <th>Principal</th>
                        <th>Remaining</th>
                        <th>Due Date</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {debts.map((d) => (
                        <tr key={d.id}>
                          <td>
                            <strong>{d.person_name}</strong>
                            {d.notes && <div className="page-subtitle">{d.notes}</div>}
                          </td>
                          <td>
                            <span className={`badge ${d.direction === 'lent' ? 'badge-income' : 'badge-expense'}`}>
                              {d.direction === 'lent' ? 'Lent (To Receive)' : 'Borrowed (To Pay)'}
                            </span>
                          </td>
                          <td>{fmtMoney(d.principal_amount)}</td>
                          <td style={{ fontWeight: 600 }}>{fmtMoney(d.remaining_amount)}</td>
                          <td>{d.due_date ? new Date(d.due_date).toLocaleDateString() : '—'}</td>
                          <td>
                            <div style={{ display: 'flex', gap: 6 }}>
                              {Number(d.remaining_amount) > 0 && (
                                <button className="btn btn-primary btn-sm" onClick={() => setSettleDebtTarget(d)}>
                                  Settle
                                </button>
                              )}
                              <button
                                className="btn btn-danger"
                                onClick={async () => {
                                  await api.deleteDebt(d.id);
                                  await loadAll();
                                }}
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}

        {page === 'budgets' && (
          <>
            <div className="page-header">
              <div>
                <h2 className="page-title">Budgets &amp; Bill Reminders</h2>
                <p className="page-subtitle">
                  Monthly limits &amp; due bills for {budgetMonth}/{budgetYear}
                </p>
              </div>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                <label style={{ fontSize: '0.82rem', color: 'var(--muted)', display: 'flex', alignItems: 'center', gap: 6 }}>
                  Alert at %
                  <input
                    type="number"
                    min={10}
                    max={100}
                    value={budgetAlertPct}
                    onChange={(e) => {
                      const val = Math.min(100, Math.max(10, Number(e.target.value) || 80));
                      setBudgetAlertPct(val);
                      localStorage.setItem('vs_budget_alert_pct_v1', String(val));
                    }}
                    style={{ width: 64, padding: '6px 8px', borderRadius: 8, background: 'var(--surface)', border: '1px solid var(--border)' }}
                  />
                </label>
                <button className="btn btn-secondary" onClick={() => setShowEmiModal(true)}>
                  <Plus size={16} /> Add EMI
                </button>
                <button className="btn btn-secondary" onClick={() => setShowGoalModal(true)}>
                  <Plus size={16} /> New Goal
                </button>
                <button className="btn btn-secondary" onClick={() => setShowBillModal(true)}>
                  <Plus size={16} /> Add Bill Reminder
                </button>
                <button className="btn btn-primary" onClick={() => setShowBudgetModal(true)}>
                  <Plus size={16} /> Set Budget
                </button>
              </div>
            </div>

            <DailyReminderBanner
              transactions={transactions}
              onAddTransaction={() => setShowTxModal(true)}
            />

            <div className="card" style={{ marginBottom: 20 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                <h3 style={{ fontSize: '1.05rem' }}>EMI Tracker</h3>
                <button className="btn btn-secondary btn-sm" onClick={() => setShowEmiModal(true)}>
                  <Plus size={14} /> Add EMI
                </button>
              </div>
              {emis.length === 0 ? (
                <p className="page-subtitle">No EMIs yet. Add a loan EMI to track monthly installments &amp; remaining tenure.</p>
              ) : (
                <div className="grid-2" style={{ marginBottom: 0 }}>
                  {emis.map((emi) => {
                    const left = Math.max(0, emi.months_total - emi.months_paid);
                    const pct = emi.months_total > 0 ? Math.min(100, Math.round((emi.months_paid / emi.months_total) * 100)) : 0;
                    const remAmt = left * Number(emi.monthly_amount);
                    return (
                      <div key={emi.id} className="card" style={{ background: 'var(--bg)' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                          <div>
                            <strong>{emi.loan_name}</strong>
                            <div className="page-subtitle">
                              {fmtMoney(emi.monthly_amount)}/mo · {emi.months_paid}/{emi.months_total} paid · {fmtMoney(remAmt)} left
                            </div>
                            <div className="page-subtitle">
                              {left > 0 ? `Next due: ${emi.next_due_date}` : 'Completed'}
                            </div>
                          </div>
                          <div style={{ display: 'flex', gap: 6 }}>
                            {left > 0 && (
                              <button
                                className="btn btn-primary btn-sm"
                                onClick={async () => {
                                  await api.payEmi(emi.id, emi.payment_method_id || accounts[0]?.id || null);
                                  await loadAll();
                                  showToast(`Paid ${emi.loan_name} EMI`);
                                }}
                              >
                                Pay EMI
                              </button>
                            )}
                            <button
                              className="btn btn-danger"
                              onClick={async () => {
                                await api.deleteEmi(emi.id);
                                await loadAll();
                              }}
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </div>
                        <div className="progress-track">
                          <div className="progress-fill" style={{ width: `${pct}%`, background: 'var(--income)' }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="card" style={{ marginBottom: 20 }}>
              <h3 style={{ marginBottom: 12, fontSize: '1.05rem' }}>Savings Goals</h3>
              {goals.length === 0 ? (
                <p className="page-subtitle">No savings goals yet (e.g. Emergency Fund, Vacation, Bike).</p>
              ) : (
                <div className="grid-2" style={{ marginBottom: 0 }}>
                  {goals.map((g) => {
                    const target = Number(g.target_amount);
                    const saved = Number(g.current_amount);
                    const pct = target > 0 ? Math.min(Math.round((saved / target) * 100), 100) : 0;
                    return (
                      <div key={g.id} className="card" style={{ background: 'var(--bg)' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <strong>{g.name}</strong>
                          <div style={{ display: 'flex', gap: 6 }}>
                            <button className="btn btn-secondary btn-sm" onClick={() => setContributeGoalTarget(g)}>
                              + Add Savings
                            </button>
                            <button
                              className="btn btn-danger"
                              onClick={async () => {
                                await api.deleteGoal(g.id);
                                await loadAll();
                              }}
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 8, fontSize: '0.88rem' }}>
                          <span className="text-income">{fmtMoney(saved)} saved</span>
                          <span className="page-subtitle">of {fmtMoney(target)} ({pct}%)</span>
                        </div>
                        <div className="progress-track">
                          <div className="progress-fill" style={{ width: `${pct}%`, background: 'var(--income)' }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <DailyReminderBanner
              transactions={transactions}
              onAddTransaction={() => setShowTxModal(true)}
            />

            <div className="card" style={{ marginBottom: 20 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                <h3 style={{ fontSize: '1.05rem' }}>EMI Tracker</h3>
                <button className="btn btn-secondary btn-sm" onClick={() => setShowEmiModal(true)}>
                  <Plus size={14} /> Add EMI
                </button>
              </div>
              {emis.length === 0 ? (
                <p className="page-subtitle">No EMIs yet. Add a loan EMI to track monthly installments &amp; remaining tenure.</p>
              ) : (
                <div className="grid-2" style={{ marginBottom: 0 }}>
                  {emis.map((emi) => {
                    const left = Math.max(0, emi.months_total - emi.months_paid);
                    const pct = emi.months_total > 0 ? Math.min(100, Math.round((emi.months_paid / emi.months_total) * 100)) : 0;
                    const remAmt = left * Number(emi.monthly_amount);
                    return (
                      <div key={emi.id} className="card" style={{ background: 'var(--bg)' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                          <div>
                            <strong>{emi.loan_name}</strong>
                            <div className="page-subtitle">
                              {fmtMoney(emi.monthly_amount)}/mo · {emi.months_paid}/{emi.months_total} paid · {fmtMoney(remAmt)} left
                            </div>
                            <div className="page-subtitle">
                              {left > 0 ? `Next due: ${emi.next_due_date}` : 'Completed'}
                            </div>
                          </div>
                          <div style={{ display: 'flex', gap: 6 }}>
                            {left > 0 && (
                              <button
                                className="btn btn-primary btn-sm"
                                onClick={async () => {
                                  await api.payEmi(emi.id, emi.payment_method_id || accounts[0]?.id || null);
                                  await loadAll();
                                  showToast(`Paid ${emi.loan_name} EMI`);
                                }}
                              >
                                Pay EMI
                              </button>
                            )}
                            <button
                              className="btn btn-danger"
                              onClick={async () => {
                                await api.deleteEmi(emi.id);
                                await loadAll();
                              }}
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </div>
                        <div className="progress-track">
                          <div className="progress-fill" style={{ width: `${pct}%`, background: 'var(--income)' }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="card" style={{ marginBottom: 20 }}>
              <h3 style={{ marginBottom: 12, fontSize: '1.05rem' }}>Monthly Bill Reminders</h3>
              {bills.length === 0 ? (
                <p className="page-subtitle">No bill reminders yet (e.g. Rent, Electricity, Wi-Fi, SIP).</p>
              ) : (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Bill</th>
                        <th>Due Day</th>
                        <th>Amount</th>
                        <th>Account</th>
                        <th>Status</th>
                        <th></th>
                      </tr>
                    </thead>
                    <tbody>
                      {bills.map((bill) => {
                        const rMeta = billRepeatMap[bill.id];
                        let nextDueStr: string | null = null;
                        let paidStatus = bill.is_paid_this_month;
                        if (rMeta?.repeatDays && rMeta.repeatDays > 0) {
                          if (rMeta.lastPaidDate) {
                            const d = new Date(`${rMeta.lastPaidDate}T00:00:00Z`);
                            d.setUTCDate(d.getUTCDate() + rMeta.repeatDays);
                            nextDueStr = d.toISOString().slice(0, 10);
                            paidStatus = new Date().toISOString().slice(0, 10) < nextDueStr;
                          } else {
                            paidStatus = false;
                          }
                        }
                        return (
                          <tr key={bill.id}>
                            <td><strong>{bill.title}</strong></td>
                            <td>
                              {rMeta?.repeatDays
                                ? `Every ${rMeta.repeatDays}d${nextDueStr ? ` (Next: ${nextDueStr})` : ''}`
                                : `Every ${bill.due_day}th`}
                            </td>
                            <td>{fmtMoney(bill.amount)}</td>
                            <td>{bill.payment_method_name || '—'}</td>
                            <td>
                              <span className={`badge ${paidStatus ? 'badge-income' : 'badge-expense'}`}>
                                {paidStatus ? 'Paid' : 'Due'}
                              </span>
                            </td>
                            <td>
                              <div style={{ display: 'flex', gap: 6 }}>
                                {!paidStatus && (
                                  <button
                                    className="btn btn-primary btn-sm"
                                    onClick={async () => {
                                      await api.payBill(bill.id);
                                      if (rMeta?.repeatDays) {
                                        saveWebBillRepeat(bill.id, {
                                          ...rMeta,
                                          lastPaidDate: new Date().toISOString().slice(0, 10),
                                        });
                                        setBillRepeatMap(getWebBillRepeatMap());
                                      }
                                      await loadAll();
                                    }}
                                  >
                                    Pay Now
                                  </button>
                                )}
                                <button
                                  className="btn btn-danger"
                                  onClick={async () => {
                                    await api.deleteBill(bill.id);
                                    await loadAll();
                                  }}
                                >
                                  <Trash2 size={14} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {budgets.length === 0 ? (
              <div className="card">
                <p className="page-subtitle">No budgets set for this month. Click &ldquo;Set Budget&rdquo; to add one.</p>
              </div>
            ) : (
              <div className="grid-2">
                {budgets.map((b) => {
                  const limit = Number(b.limit_amount);
                  const spent = Number(b.spent_amount);
                  const pct = limit > 0 ? Math.round((spent / limit) * 100) : 0;
                  const over = spent > limit;
                  return (
                    <div key={b.id} className="card">
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <strong>{b.category_name}</strong>
                        <button
                          className="btn btn-danger"
                          onClick={async () => {
                            await api.deleteBudget(b.id);
                            await loadAll();
                          }}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 10, fontSize: '0.9rem' }}>
                        <span className={over ? 'text-expense' : ''}>{fmtMoney(spent)} spent</span>
                        <span className="page-subtitle">of {fmtMoney(limit)} ({pct}%)</span>
                      </div>
                      <div className="progress-track">
                        <div
                          className="progress-fill"
                          style={{
                            width: `${Math.min(pct, 100)}%`,
                            background: over ? 'var(--expense)' : pct > 80 ? 'var(--warning)' : 'var(--income)',
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}

        {loading && <p className="page-subtitle" style={{ marginTop: 12 }}>Syncing data...</p>}
      </main>

      {showTxModal && (
        <TransactionModal
          accounts={accounts}
          categories={categories}
          defaultType={defaultTxType}
          onClose={() => setShowTxModal(false)}
          onSaved={async () => {
            setShowTxModal(false);
            await loadAll();
            showToast('Transaction saved');
          }}
        />
      )}

      {(showAccountModal || editAccountTarget) && (
        <AccountModal
          account={editAccountTarget}
          onClose={() => {
            setShowAccountModal(false);
            setEditAccountTarget(null);
          }}
          onSaved={async () => {
            setShowAccountModal(false);
            setEditAccountTarget(null);
            await loadAll();
          }}
        />
      )}

      {showInvModal && (
        <InvestmentModal
          accounts={accounts}
          defaultType={defaultInvType}
          onClose={() => setShowInvModal(false)}
          onSaved={async () => {
            setShowInvModal(false);
            setSipMap(getWebSipMap());
            await loadAll();
          }}
        />
      )}

      {showCsvImport && (
        <CsvImportModal
          accounts={accounts}
          onClose={() => setShowCsvImport(false)}
          onImported={async () => {
            setShowCsvImport(false);
            await loadAll();
          }}
        />
      )}

      {showDebtModal && (
        <DebtModal
          accounts={accounts}
          onClose={() => setShowDebtModal(false)}
          onSaved={async () => {
            setShowDebtModal(false);
            await loadAll();
          }}
        />
      )}

      {settleDebtTarget && (
        <SettleDebtModal
          debt={settleDebtTarget}
          accounts={accounts}
          onClose={() => setSettleDebtTarget(null)}
          onSaved={async () => {
            setSettleDebtTarget(null);
            await loadAll();
          }}
        />
      )}

      {showEmiModal && (
        <AddEmiModal
          accounts={accounts}
          onClose={() => setShowEmiModal(false)}
          onSaved={async () => {
            setShowEmiModal(false);
            await loadAll();
            showToast('EMI added');
          }}
        />
      )}

      {showChangePwModal && (
        <ChangePasswordModal
          onClose={() => setShowChangePwModal(false)}
          onSaved={() => {
            setShowChangePwModal(false);
            showToast('Password updated');
          }}
        />
      )}

      {showSettingsModal && (
        <SettingsModal
          user={user}
          hideBalances={hideBalances}
          onToggleHide={() => setHideBalances((v) => !v)}
          onOpenGuide={() => {
            setShowSettingsModal(false);
            setShowGuideModal(true);
          }}
          onDownloadBackup={() => {
            downloadCsv('/auth/backup', 'varavuselavu-online-backup.json')
              .then(() => showToast('Online backup downloaded'))
              .catch((e) => setError(e instanceof Error ? e.message : 'Backup failed'));
          }}
          onOpenChangePassword={() => {
            setShowSettingsModal(false);
            setShowChangePwModal(true);
          }}
          onOpenPrivacy={() => {
            setShowSettingsModal(false);
            setShowPrivacyModal(true);
          }}
          onOpenDeleteAccount={() => {
            setShowSettingsModal(false);
            setShowDeleteAccountModal(true);
          }}
          onSignOut={() => {
            setShowSettingsModal(false);
            api.logout();
            setUser(null);
          }}
          onClose={() => setShowSettingsModal(false)}
        />
      )}

      {showGuideModal && (
        <AppGuideModal
          onClose={() => {
            localStorage.setItem('vs_seen_guide_v1', '1');
            setShowGuideModal(false);
          }}
        />
      )}

      {showPrivacyModal && (
        <PrivacyPolicyModal
          onClose={() => {
            setShowPrivacyModal(false);
            if (window.location.pathname === '/privacy') window.history.replaceState(null, '', '/');
          }}
        />
      )}

      {showDeleteAccountModal && (
        <DeleteAccountModal
          signedIn={Boolean(user)}
          busy={deleteAccountBusy}
          onConfirm={async () => {
            setDeleteAccountBusy(true);
            try {
              await api.deleteMyUserAccount();
              api.logout();
              setUser(null);
              setShowDeleteAccountModal(false);
            } catch (e: unknown) {
              setError(e instanceof Error ? e.message : 'Failed to delete account');
            } finally {
              setDeleteAccountBusy(false);
            }
          }}
          onClose={() => {
            setShowDeleteAccountModal(false);
            if (window.location.pathname === '/delete-account') window.history.replaceState(null, '', '/');
          }}
        />
      )}

      {toast && (
        <div
          style={{
            position: 'fixed',
            bottom: 24,
            right: 24,
            background: '#10D99B',
            color: '#070B14',
            padding: '10px 18px',
            borderRadius: 999,
            fontWeight: 700,
            fontSize: '0.88rem',
            zIndex: 80,
            boxShadow: '0 10px 28px rgba(16, 217, 155, 0.35)',
          }}
        >
          ✓ {toast}
        </div>
      )}

      {!dismissedSipPrompt && investments.some((i) => isWebSipDue(i, sipMap[i.id])) && (
        <WebSipDueModal
          dueSips={investments.filter((i) => isWebSipDue(i, sipMap[i.id]))}
          sipMap={sipMap}
          accounts={accounts}
          onPay={async (inv, accId) => {
            const meta = sipMap[inv.id];
            const amt = meta?.sipAmount || Number(inv.avg_buy_price);
            const unitPrice = Number(inv.avg_buy_price) > 0 ? Number(inv.avg_buy_price) : amt;
            const qty = unitPrice > 0 ? amt / unitPrice : 1;
            await api.recordInvestmentTx({
              investment_id: inv.id,
              payment_method_id: accId || null,
              action: 'buy',
              quantity: qty,
              price_per_unit: unitPrice,
              total_amount: amt,
              tx_date: new Date().toISOString(),
              notes: `SIP Installment: ${inv.name}`,
            });
            saveWebSipMeta(inv.id, {
              ...meta,
              lastPaidMonth: new Date().toISOString().slice(0, 7),
            });
            setSipMap(getWebSipMap());
            await loadAll();
          }}
          onClose={() => setDismissedSipPrompt(true)}
        />
      )}

      {tradeTarget && (
        <TradeModal
          investment={tradeTarget}
          accounts={accounts}
          onClose={() => setTradeTarget(null)}
          onSaved={async () => {
            setTradeTarget(null);
            await loadAll();
          }}
        />
      )}

      {priceTarget && (
        <PriceModal
          investment={priceTarget}
          onClose={() => setPriceTarget(null)}
          onSaved={async () => {
            setPriceTarget(null);
            await loadAll();
          }}
        />
      )}

      {showBudgetModal && (
        <BudgetModal
          categories={categories.filter((c) => c.type === 'expense')}
          month={budgetMonth}
          year={budgetYear}
          onClose={() => setShowBudgetModal(false)}
          onSaved={async () => {
            setShowBudgetModal(false);
            await loadAll();
          }}
        />
      )}

      {showBillModal && (
        <BillModal
          categories={categories.filter((c) => c.type === 'expense')}
          accounts={accounts}
          onClose={() => setShowBillModal(false)}
          onSaved={async () => {
            setShowBillModal(false);
            setBillRepeatMap(getWebBillRepeatMap());
            await loadAll();
          }}
        />
      )}

      {showGoalModal && (
        <GoalModal
          onClose={() => setShowGoalModal(false)}
          onSaved={async () => {
            setShowGoalModal(false);
            await loadAll();
          }}
        />
      )}

      {contributeGoalTarget && (
        <GoalContributeModal
          goal={contributeGoalTarget}
          accounts={accounts}
          onClose={() => setContributeGoalTarget(null)}
          onSaved={async () => {
            setContributeGoalTarget(null);
            await loadAll();
          }}
        />
      )}
    </div>

      <div id="print-report">
        <h2>VaravuSelavu Financial Statement</h2>
        <p>
          Account: {user.full_name || user.email} · Generated: {new Date().toLocaleDateString('en-IN')}
        </p>
        {dashboard && (
          <p>
            <strong>Net Worth:</strong> {fmtMoney(dashboard.net_worth)} |{' '}
            <strong>Income:</strong> {fmtMoney(dashboard.monthly_income)} |{' '}
            <strong>Expenses:</strong> {fmtMoney(dashboard.monthly_expense)} |{' '}
            <strong>Net:</strong> {fmtMoney(dashboard.monthly_net)}
          </p>
        )}
        <h3>Transactions ({filteredTransactions.length})</h3>
        <table>
          <thead>
            <tr>
              <th>Date</th>
              <th>Type</th>
              <th>Category</th>
              <th>Notes</th>
              <th>Amount</th>
            </tr>
          </thead>
          <tbody>
            {filteredTransactions.slice(0, 200).map((t) => (
              <tr key={t.id}>
                <td>{new Date(t.tx_date).toLocaleDateString('en-IN')}</td>
                <td>{t.type}</td>
                <td>{t.category_name || '—'}</td>
                <td>{t.notes || '—'}</td>
                <td>{t.type === 'income' ? '+' : '-'}{fmtMoney(t.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function DailyReminderBanner({
  transactions,
  onAddTransaction,
}: {
  transactions: Transaction[];
  onAddTransaction: () => void;
}) {
  const todayStr = new Date().toISOString().slice(0, 10);
  const hasTxToday = transactions.some((tx) => new Date(tx.tx_date).toISOString().slice(0, 10) === todayStr);
  const [dismissed, setDismissed] = useState(false);
  const [notifEnabled, setNotifEnabled] = useState(() => localStorage.getItem('mt_daily_notif') === '1');
  const [reminderTime, setReminderTime] = useState(() => localStorage.getItem('mt_daily_notif_time') || '21:00');

  useEffect(() => {
    if (!notifEnabled || typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    const timer = setInterval(() => {
      const now = new Date();
      const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      const lastSent = localStorage.getItem('mt_last_notif_date');
      if (hhmm === reminderTime && lastSent !== todayStr && !hasTxToday) {
        new Notification('Money Tracker — Daily Reminder', {
          body: 'Update your daily income, expenses, and transfers for today.',
        });
        localStorage.setItem('mt_last_notif_date', todayStr);
      }
    }, 30000);
    return () => clearInterval(timer);
  }, [notifEnabled, reminderTime, todayStr, hasTxToday]);

  async function toggleReminder() {
    if (typeof Notification === 'undefined') return;
    if (!notifEnabled) {
      const perm = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
      if (perm === 'granted') {
        localStorage.setItem('mt_daily_notif', '1');
        setNotifEnabled(true);
        new Notification('Money Tracker — Daily Reminder Enabled', {
          body: `We will remind you daily at ${reminderTime} to update your transactions.`,
        });
      }
    } else {
      localStorage.setItem('mt_daily_notif', '0');
      setNotifEnabled(false);
    }
  }

  if (dismissed && hasTxToday) return null;

  return (
    <div
      className="card"
      style={{
        marginBottom: 20,
        padding: '12px 16px',
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        gap: 12,
        flexWrap: 'wrap',
        borderColor: !hasTxToday ? 'rgba(245, 158, 11, 0.45)' : 'var(--border)',
      }}
    >
      <div style={{ fontSize: '0.88rem' }}>
        {!hasTxToday ? (
          <>
            <strong className="text-warning">Daily Reminder:</strong> You haven&apos;t updated any transactions today.
          </>
        ) : (
          <span className="page-subtitle">Today&apos;s transactions are up to date.</span>
        )}
      </div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <input
          type="time"
          value={reminderTime}
          onChange={(e) => {
            setReminderTime(e.target.value);
            localStorage.setItem('mt_daily_notif_time', e.target.value);
          }}
          style={{
            background: 'var(--bg)',
            border: '1px solid var(--border)',
            borderRadius: 8,
            padding: '5px 8px',
            fontSize: '0.8rem',
          }}
          title="Daily notification time"
        />
        <button type="button" className="btn btn-secondary btn-sm" onClick={toggleReminder}>
          {notifEnabled ? 'Daily Alert: ON' : 'Enable Daily Alert'}
        </button>
        {!hasTxToday && (
          <button type="button" className="btn btn-primary btn-sm" onClick={onAddTransaction}>
            <Plus size={14} /> Update Today
          </button>
        )}
        {!hasTxToday && (
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setDismissed(true)}>
            <X size={14} />
          </button>
        )}
      </div>
    </div>
  );
}

function AuthScreen({ onAuthenticated }: { onAuthenticated: (user: AuthUser) => void }) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setSubmitting(true);
    try {
      const res =
        mode === 'login'
          ? await api.login({ email, password })
          : await api.register({ email, password, full_name: fullName || undefined });
      onAuthenticated(res.user);
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Authentication failed');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
      <div className="card" style={{ width: '100%', maxWidth: 420, padding: 28 }}>
        <div className="brand" style={{ padding: 0, marginBottom: 20 }}>
          <img
            src="/favicon.png"
            alt="VaravuSelavu logo"
            style={{ width: 44, height: 44, borderRadius: 12, objectFit: 'cover' }}
          />
          <div>
            <h1>VaravuSelavu</h1>
            <p>வரவு செலவு · Cashflow &amp; Investments</p>
          </div>
        </div>

        <div className="tabs" style={{ width: '100%', marginBottom: 18 }}>
          <button
            type="button"
            className={`tab-btn ${mode === 'login' ? 'active' : ''}`}
            style={{ flex: 1 }}
            onClick={() => setMode('login')}
          >
            Sign In
          </button>
          <button
            type="button"
            className={`tab-btn ${mode === 'register' ? 'active' : ''}`}
            style={{ flex: 1 }}
            onClick={() => setMode('register')}
          >
            Create Account
          </button>
        </div>

        {err && <div className="alert-error">{err}</div>}

        <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {mode === 'register' && (
            <div className="field">
              <label>Full Name (optional)</label>
              <input value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Alex" />
            </div>
          )}
          <div className="field">
            <label>Login ID / Email</label>
            <input
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="alex@example.com"
              autoComplete="username"
            />
          </div>
          <div className="field">
            <label>Password</label>
            <input
              type="password"
              required
              minLength={mode === 'register' ? 4 : 1}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••"
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            />
          </div>
          <button className="btn btn-primary" disabled={submitting} style={{ marginTop: 4 }}>
            {submitting ? 'Please wait...' : mode === 'login' ? 'Sign In' : 'Create Account'}
          </button>
          {mode === 'login' && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() =>
                setErr(
                  'To change your password while signed in, use "Change Password" in the sidebar. If locked out, contact support with your registered email.'
                )
              }
            >
              Forgot password?
            </button>
          )}
        </form>
      </div>
    </div>
  );
}

function TransactionTable({
  transactions,
  onDelete,
}: {
  transactions: Transaction[];
  onDelete: (id: string) => Promise<void>;
}) {
  if (transactions.length === 0) {
    return <p className="page-subtitle">No transactions found.</p>;
  }
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Date</th>
            <th>Type</th>
            <th>Category / Route</th>
            <th>Account</th>
            <th>Notes</th>
            <th>Amount</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {transactions.map((tx) => (
            <tr key={tx.id}>
              <td>{new Date(tx.tx_date).toLocaleDateString()}</td>
              <td>
                <span className={`badge badge-${tx.type}`}>
                  {tx.type === 'income' && <ArrowDownLeft size={12} />}
                  {tx.type === 'expense' && <ArrowUpRight size={12} />}
                  {tx.type === 'transfer' && <ArrowLeftRight size={12} />}
                  {tx.type}
                </span>
              </td>
              <td>
                {tx.type === 'transfer'
                  ? `${tx.payment_method_name || '?'} → ${tx.to_payment_method_name || '?'}`
                  : tx.category_name || 'Uncategorized'}
              </td>
              <td>{tx.payment_method_name || '—'}</td>
              <td className="page-subtitle">{tx.notes || '—'}</td>
              <td
                className={
                  tx.type === 'income' ? 'text-income' : tx.type === 'expense' ? 'text-expense' : 'text-transfer'
                }
                style={{ fontWeight: 600 }}
              >
                {tx.type === 'income' ? '+' : tx.type === 'expense' ? '-' : ''}
                {fmtMoney(tx.amount)}
              </td>
              <td>
                <button className="btn btn-danger" onClick={() => onDelete(tx.id)}>
                  <Trash2 size={14} />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TransactionModal({
  accounts,
  categories,
  defaultType = 'expense',
  onClose,
  onSaved,
}: {
  accounts: Account[];
  categories: Category[];
  defaultType?: TxType;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [type, setType] = useState<TxType>(defaultType);
  const [amount, setAmount] = useState('');
  const [accountId, setAccountId] = useState(accounts[0]?.id || '');
  const [toAccountId, setToAccountId] = useState(accounts[1]?.id || accounts[0]?.id || '');
  const filteredCats = categories.filter((c) => c.type === (type === 'income' ? 'income' : 'expense'));
  const [categoryId, setCategoryId] = useState(filteredCats[0]?.id || '');
  const [txDate, setTxDate] = useState(new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const matching = categories.filter((c) => c.type === (type === 'income' ? 'income' : 'expense'));
    setCategoryId(matching[0]?.id || '');
  }, [type, categories]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setSubmitting(true);
    try {
      await api.createTransaction({
        amount: Number(amount),
        type,
        category_id: type === 'transfer' ? null : categoryId || null,
        payment_method_id: accountId,
        to_payment_method_id: type === 'transfer' ? toAccountId : null,
        tx_date: new Date(`${txDate}T12:00:00Z`).toISOString(),
        notes: notes || undefined,
      });
      await onSaved();
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Failed to save transaction');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="modal-backdrop">
      <div className="modal">
        <div className="modal-header">
          <h3>New Transaction</h3>
          <button className="btn btn-secondary btn-sm" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        {err && <div className="alert-error">{err}</div>}
        <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="tabs">
            {(['expense', 'income', 'transfer'] as const).map((t) => (
              <button
                type="button"
                key={t}
                className={`tab-btn ${type === t ? 'active' : ''}`}
                onClick={() => setType(t)}
              >
                {t.charAt(0).toUpperCase() + t.slice(1)}
              </button>
            ))}
          </div>

          <div className="form-grid">
            <div className="field">
              <label>Amount</label>
              <input type="number" step="0.01" min="0.01" required value={amount} onChange={(e) => setAmount(e.target.value)} />
            </div>
            <div className="field">
              <label>Date</label>
              <input type="date" required value={txDate} onChange={(e) => setTxDate(e.target.value)} />
            </div>
          </div>

          <div className="field">
            <label>{type === 'transfer' ? 'From Account' : 'Account'}</label>
            <select value={accountId} onChange={(e) => setAccountId(e.target.value)} required>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({fmtMoney(a.balance)})
                </option>
              ))}
            </select>
          </div>

          {type === 'transfer' ? (
            <div className="field">
              <label>To Account</label>
              <select value={toAccountId} onChange={(e) => setToAccountId(e.target.value)} required>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({fmtMoney(a.balance)})
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="field">
              <label>Category</label>
              <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                {filteredCats.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="field">
            <label>Notes (optional)</label>
            <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Dinner, rent, salary..." />
          </div>

          <button className="btn btn-primary" disabled={submitting}>
            {submitting ? 'Saving...' : 'Save Transaction'}
          </button>
        </form>
      </div>
    </div>
  );
}

function AccountModal({
  account,
  onClose,
  onSaved,
}: {
  account?: Account | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [name, setName] = useState(account?.name || '');
  const [type, setType] = useState<AccountType>(account?.type || 'bank');
  const [balance, setBalance] = useState(account ? String(account.balance) : '0');
  const [creditLimit, setCreditLimit] = useState(account?.credit_limit ? String(account.credit_limit) : '');
  const [statementDay, setStatementDay] = useState(account?.statement_day ? String(account.statement_day) : '');
  const [dueDay, setDueDay] = useState(account?.due_day ? String(account.due_day) : '');
  const [err, setErr] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    try {
      const cardFields =
        type === 'card'
          ? {
              credit_limit: creditLimit ? Number(creditLimit) : null,
              statement_day: statementDay ? Number(statementDay) : null,
              due_day: dueDay ? Number(dueDay) : null,
            }
          : {};
      if (account) {
        await api.updateAccount(account.id, { name, type, balance: Number(balance), ...cardFields });
      } else {
        await api.createAccount({ name, type, balance: Number(balance), ...cardFields });
      }
      await onSaved();
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Failed');
    }
  }

  return (
    <div className="modal-backdrop">
      <div className="modal">
        <div className="modal-header">
          <h3>{account ? 'Edit Account' : 'Add Account'}</h3>
          <button className="btn btn-secondary btn-sm" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        {err && <div className="alert-error">{err}</div>}
        <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="field">
            <label>Account Name</label>
            <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="HDFC Savings" />
          </div>
          <div className="form-grid">
            <div className="field">
              <label>Type</label>
              <select value={type} onChange={(e) => setType(e.target.value as AccountType)}>
                <option value="bank">Bank</option>
                <option value="cash">Cash</option>
                <option value="upi">UPI</option>
                <option value="card">Card</option>
                <option value="wallet">Wallet</option>
              </select>
            </div>
            <div className="field">
              <label>{account ? 'Current Balance' : 'Opening Balance'}</label>
              <input type="number" step="0.01" required value={balance} onChange={(e) => setBalance(e.target.value)} />
            </div>
          </div>
          {type === 'card' && (
            <div className="form-grid">
              <div className="field">
                <label>Credit Limit (₹)</label>
                <input type="number" step="0.01" value={creditLimit} onChange={(e) => setCreditLimit(e.target.value)} />
              </div>
              <div className="field">
                <label>Due Day (1–31)</label>
                <input type="number" min="1" max="31" value={dueDay} onChange={(e) => setDueDay(e.target.value)} />
              </div>
            </div>
          )}
          <button className="btn btn-primary">{account ? 'Save Changes' : 'Create Account'}</button>
        </form>
      </div>
    </div>
  );
}

function InvestmentModal({
  accounts,
  defaultType = 'stock',
  onClose,
  onSaved,
}: {
  accounts: Account[];
  defaultType?: AssetType;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [symbol, setSymbol] = useState('');
  const [assetType, setAssetType] = useState<AssetType>(defaultType);
  const [quantity, setQuantity] = useState('1');
  const [avgBuyPrice, setAvgBuyPrice] = useState('');
  const [returnsAmount, setReturnsAmount] = useState('');
  const [currentPrice, setCurrentPrice] = useState('');
  const [accountId, setAccountId] = useState('');
  const [sipDay, setSipDay] = useState('5');
  const [sipAmount, setSipAmount] = useState('');
  const [interestRate, setInterestRate] = useState('');
  const [maturityDate, setMaturityDate] = useState('');
  const [err, setErr] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    try {
      const created = await api.createInvestment({
        name,
        symbol: symbol || undefined,
        asset_type: assetType,
        quantity: Number(quantity),
        avg_buy_price: Number(avgBuyPrice),
        current_price: currentPrice !== '' ? Number(currentPrice) : undefined,
        returns_amount: currentPrice === '' && returnsAmount !== '' ? Number(returnsAmount) : undefined,
        payment_method_id: accountId || null,
        interest_rate: interestRate ? Number(interestRate) : null,
        maturity_date: maturityDate ? `${maturityDate}T00:00:00Z` : null,
      });
      if (assetType === 'sip') {
        const amt = sipAmount ? Number(sipAmount) : Number(quantity) * Number(avgBuyPrice);
        saveWebSipMeta(created.id, {
          sipDay: Math.min(28, Math.max(1, Math.round(Number(sipDay || 5)))),
          sipAmount: amt > 0 ? amt : Number(avgBuyPrice),
          accountId: accountId || null,
          lastPaidMonth: Number(quantity) * Number(avgBuyPrice) > 0 ? new Date().toISOString().slice(0, 7) : null,
        });
      }
      await onSaved();
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Failed');
    }
  }

  return (
    <div className="modal-backdrop">
      <div className="modal">
        <div className="modal-header">
          <h3>Add Investment</h3>
          <button className="btn btn-secondary btn-sm" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        {err && <div className="alert-error">{err}</div>}
        <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="form-grid">
            <div className="field">
              <label>Asset Name</label>
              <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Nifty 50 Index" />
            </div>
            <div className="field">
              <label>Symbol (optional)</label>
              <input value={symbol} onChange={(e) => setSymbol(e.target.value)} placeholder="NIFTY50" />
            </div>
          </div>

          <div className="field">
            <label>Asset Type</label>
            <select value={assetType} onChange={(e) => setAssetType(e.target.value as AssetType)}>
              {Object.entries(ASSET_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </div>

          {assetType === 'sip' && (
            <div className="form-grid">
              <div className="field">
                <label>Monthly SIP Date (1–28)</label>
                <input type="number" min="1" max="28" value={sipDay} onChange={(e) => setSipDay(e.target.value)} />
              </div>
              <div className="field">
                <label>Monthly SIP Amount (₹)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  placeholder="Auto from Buy Price × Qty"
                  value={sipAmount}
                  onChange={(e) => setSipAmount(e.target.value)}
                />
              </div>
            </div>
          )}

          {assetType === 'fd' && (
            <div className="form-grid">
              <div className="field">
                <label>Interest Rate (% p.a.)</label>
                <input type="number" step="0.01" value={interestRate} onChange={(e) => setInterestRate(e.target.value)} placeholder="7.25" />
              </div>
              <div className="field">
                <label>Maturity Date</label>
                <input type="date" value={maturityDate} onChange={(e) => setMaturityDate(e.target.value)} />
              </div>
            </div>
          )}

          <div className="form-grid">
            <div className="field">
              <label>Quantity</label>
              <input type="number" step="any" min="0" required value={quantity} onChange={(e) => setQuantity(e.target.value)} />
            </div>
            <div className="field">
              <label>Buy Price / Unit</label>
              <input type="number" step="0.01" min="0" required value={avgBuyPrice} onChange={(e) => setAvgBuyPrice(e.target.value)} />
            </div>
          </div>

          <div className="form-grid">
            <div className="field">
              <label>Returns Amount (optional, + or -)</label>
              <input
                type="number"
                step="0.01"
                value={returnsAmount}
                onChange={(e) => {
                  setReturnsAmount(e.target.value);
                  if (e.target.value !== '') setCurrentPrice('');
                }}
                placeholder="e.g. 1500 or -300"
              />
            </div>
            <div className="field">
              <label>Or Current Price / Unit</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={currentPrice}
                onChange={(e) => {
                  setCurrentPrice(e.target.value);
                  if (e.target.value !== '') setReturnsAmount('');
                }}
              />
            </div>
          </div>

          <div className="field">
            <label>Debit Account (optional)</label>
            <select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
              <option value="">Do not debit account</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </div>

          <button className="btn btn-primary">Add Holding</button>
        </form>
      </div>
    </div>
  );
}

function TradeModal({
  investment,
  accounts,
  onClose,
  onSaved,
}: {
  investment: Investment;
  accounts: Account[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [action, setAction] = useState<InvestmentAction>('buy');
  const [quantity, setQuantity] = useState('1');
  const [price, setPrice] = useState(investment.current_price);
  const [totalAmount, setTotalAmount] = useState('');
  const [accountId, setAccountId] = useState(accounts[0]?.id || '');
  const [err, setErr] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.recordInvestmentTx({
        investment_id: investment.id,
        payment_method_id: accountId || null,
        action,
        quantity: action === 'dividend' ? 0 : Number(quantity),
        price_per_unit: action === 'dividend' ? 0 : Number(price),
        total_amount: action === 'dividend' ? Number(totalAmount) : undefined,
        tx_date: new Date().toISOString(),
      });
      await onSaved();
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Failed');
    }
  }

  return (
    <div className="modal-backdrop">
      <div className="modal">
        <div className="modal-header">
          <h3>{investment.name} — Trade / Dividend</h3>
          <button className="btn btn-secondary btn-sm" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        {err && <div className="alert-error">{err}</div>}
        <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="tabs">
            {(['buy', 'sell', 'dividend'] as const).map((a) => (
              <button type="button" key={a} className={`tab-btn ${action === a ? 'active' : ''}`} onClick={() => setAction(a)}>
                {a.charAt(0).toUpperCase() + a.slice(1)}
              </button>
            ))}
          </div>

          {action === 'dividend' ? (
            <div className="field">
              <label>Dividend Amount</label>
              <input type="number" step="0.01" min="0.01" required value={totalAmount} onChange={(e) => setTotalAmount(e.target.value)} />
            </div>
          ) : (
            <div className="form-grid">
              <div className="field">
                <label>Quantity</label>
                <input type="number" step="any" min="0.0001" required value={quantity} onChange={(e) => setQuantity(e.target.value)} />
              </div>
              <div className="field">
                <label>Price per Unit</label>
                <input type="number" step="0.01" min="0.01" required value={price} onChange={(e) => setPrice(e.target.value)} />
              </div>
            </div>
          )}

          <div className="field">
            <label>{action === 'buy' ? 'Debit Account' : 'Credit Account'}</label>
            <select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
              <option value="">None (track only)</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({fmtMoney(a.balance)})
                </option>
              ))}
            </select>
          </div>

          <button className="btn btn-primary">Record {action}</button>
        </form>
      </div>
    </div>
  );
}

function PriceModal({
  investment,
  onClose,
  onSaved,
}: {
  investment: Investment;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [mode, setMode] = useState<'returns' | 'price'>('returns');
  const [returnsAmount, setReturnsAmount] = useState(investment.unrealized_pnl);
  const [price, setPrice] = useState(investment.current_price);
  const [err, setErr] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.updateInvestment(
        investment.id,
        mode === 'returns' ? { returns_amount: Number(returnsAmount) } : { current_price: Number(price) }
      );
      await onSaved();
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Failed');
    }
  }

  return (
    <div className="modal-backdrop">
      <div className="modal">
        <div className="modal-header">
          <h3>Update Returns / Price — {investment.name}</h3>
          <button className="btn btn-secondary btn-sm" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        {err && <div className="alert-error">{err}</div>}
        <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="tabs">
            <button
              type="button"
              className={`tab-btn ${mode === 'returns' ? 'active' : ''}`}
              onClick={() => setMode('returns')}
            >
              Returns Amount
            </button>
            <button
              type="button"
              className={`tab-btn ${mode === 'price' ? 'active' : ''}`}
              onClick={() => setMode('price')}
            >
              Market Price
            </button>
          </div>

          {mode === 'returns' ? (
            <div className="field">
              <label>Total Returns Amount (+ profit or - loss)</label>
              <input
                type="number"
                step="0.01"
                required
                value={returnsAmount}
                onChange={(e) => setReturnsAmount(e.target.value)}
              />
            </div>
          ) : (
            <div className="field">
              <label>Current Market Price / Unit</label>
              <input type="number" step="0.01" min="0" required value={price} onChange={(e) => setPrice(e.target.value)} />
            </div>
          )}

          <button className="btn btn-primary">Save</button>
        </form>
      </div>
    </div>
  );
}

function BudgetModal({
  categories,
  month,
  year,
  onClose,
  onSaved,
}: {
  categories: Category[];
  month: number;
  year: number;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [categoryId, setCategoryId] = useState(categories[0]?.id || '');
  const [limit, setLimit] = useState('');
  const [err, setErr] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.upsertBudget({ category_id: categoryId, limit_amount: Number(limit), month, year });
      await onSaved();
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Failed');
    }
  }

  return (
    <div className="modal-backdrop">
      <div className="modal">
        <div className="modal-header">
          <h3>Set Monthly Budget</h3>
          <button className="btn btn-secondary btn-sm" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        {err && <div className="alert-error">{err}</div>}
        <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="field">
            <label>Expense Category</label>
            <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} required>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>Monthly Limit</label>
            <input type="number" step="0.01" min="1" required value={limit} onChange={(e) => setLimit(e.target.value)} />
          </div>
          <button className="btn btn-primary">Save Budget</button>
        </form>
      </div>
    </div>
  );
}

function BillModal({
  categories,
  accounts,
  onClose,
  onSaved,
}: {
  categories: Category[];
  accounts: Account[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [dueDay, setDueDay] = useState('5');
  const [repeatDays, setRepeatDays] = useState('');
  const [categoryId, setCategoryId] = useState(categories[0]?.id || '');
  const [accountId, setAccountId] = useState(accounts[0]?.id || '');
  const [err, setErr] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    try {
      const created = await api.createBill({
        title,
        amount: Number(amount),
        due_day: Number(dueDay),
        category_id: categoryId || null,
        payment_method_id: accountId || null,
      });
      if (repeatDays && Number(repeatDays) > 0) {
        saveWebBillRepeat(created.id, { repeatDays: Math.round(Number(repeatDays)), lastPaidDate: null });
      }
      await onSaved();
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Failed');
    }
  }

  return (
    <div className="modal-backdrop">
      <div className="modal">
        <div className="modal-header">
          <h3>Add Bill Reminder</h3>
          <button className="btn btn-secondary btn-sm" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        {err && <div className="alert-error">{err}</div>}
        <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="field">
            <label>Bill Name</label>
            <input required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Home Rent / Electricity / Wi-Fi" />
          </div>
          <div className="form-grid">
            <div className="field">
              <label>Amount (₹)</label>
              <input type="number" step="0.01" min="1" required value={amount} onChange={(e) => setAmount(e.target.value)} />
            </div>
            <div className="field">
              <label>Due Day (1–31)</label>
              <input type="number" min="1" max="31" required value={dueDay} onChange={(e) => setDueDay(e.target.value)} />
            </div>
          </div>
          <div className="field">
            <label>Repeat Cycle (for Recharge: 28 / 84 / 93 / 365 days, leave blank for Monthly)</label>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 6 }}>
              {[
                { label: 'Monthly', val: '' },
                { label: '28d', val: '28' },
                { label: '84d', val: '84' },
                { label: '93d', val: '93' },
                { label: '365d', val: '365' },
              ].map((opt) => (
                <button
                  key={opt.label}
                  type="button"
                  className={`btn btn-sm ${repeatDays === opt.val ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => setRepeatDays(opt.val)}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <input
              type="number"
              min="1"
              placeholder="Custom repeat days (e.g. 93)"
              value={repeatDays}
              onChange={(e) => setRepeatDays(e.target.value)}
            />
          </div>
          <div className="form-grid">
            <div className="field">
              <label>Category</label>
              <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label>Pay From Account</label>
              <select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>{a.name}</option>
                ))}
              </select>
            </div>
          </div>
          <button className="btn btn-primary">Save Reminder</button>
        </form>
      </div>
    </div>
  );
}

function GoalModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => Promise<void> }) {
  const [name, setName] = useState('');
  const [target, setTarget] = useState('');
  const [saved, setSaved] = useState('0');
  const [err, setErr] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.createGoal({ name, target_amount: Number(target), current_amount: Number(saved || 0) });
      await onSaved();
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Failed');
    }
  }

  return (
    <div className="modal-backdrop">
      <div className="modal">
        <div className="modal-header">
          <h3>New Savings Goal</h3>
          <button className="btn btn-secondary btn-sm" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        {err && <div className="alert-error">{err}</div>}
        <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="field">
            <label>Goal Name</label>
            <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Emergency Fund / Bike / Trip" />
          </div>
          <div className="form-grid">
            <div className="field">
              <label>Target Amount (₹)</label>
              <input type="number" step="0.01" min="1" required value={target} onChange={(e) => setTarget(e.target.value)} />
            </div>
            <div className="field">
              <label>Already Saved (₹)</label>
              <input type="number" step="0.01" min="0" value={saved} onChange={(e) => setSaved(e.target.value)} />
            </div>
          </div>
          <button className="btn btn-primary">Create Goal</button>
        </form>
      </div>
    </div>
  );
}

function GoalContributeModal({
  goal,
  accounts,
  onClose,
  onSaved,
}: {
  goal: SavingsGoal;
  accounts: Account[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [amount, setAmount] = useState('');
  const [accountId, setAccountId] = useState(accounts[0]?.id || '');
  const [err, setErr] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.contributeGoal(goal.id, { amount: Number(amount), payment_method_id: accountId || null });
      await onSaved();
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Failed');
    }
  }

  return (
    <div className="modal-backdrop">
      <div className="modal">
        <div className="modal-header">
          <h3>Add Savings — {goal.name}</h3>
          <button className="btn btn-secondary btn-sm" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        {err && <div className="alert-error">{err}</div>}
        <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="field">
            <label>Amount (₹)</label>
            <input type="number" step="0.01" min="1" required value={amount} onChange={(e) => setAmount(e.target.value)} />
          </div>
          <div className="field">
            <label>Debit Account (optional)</label>
            <select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
              <option value="">Track only (do not debit)</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({fmtMoney(a.balance)})
                </option>
              ))}
            </select>
          </div>
          <button className="btn btn-primary">Add to Goal</button>
        </form>
      </div>
    </div>
  );
}

function printMonthlyStatement(user: AuthUser, dashboard: DashboardSummary, transactions: Transaction[]) {
  const win = window.open('', '_blank', 'width=900,height=700');
  if (!win) return;
  const rowsHtml = transactions
    .slice(0, 50)
    .map(
      (tx) =>
        `<tr><td>${new Date(tx.tx_date).toLocaleDateString()}</td><td>${tx.type}</td><td>${
          tx.category_name || '—'
        }</td><td>${tx.payment_method_name || '—'}</td><td>${tx.notes || ''}</td><td style="text-align:right">${fmtMoney(
          tx.amount
        )}</td></tr>`
    )
    .join('');
  win.document.write(`
    <html><head><title>Money Tracker Statement</title>
    <style>
      body { font-family: Arial, sans-serif; padding: 28px; color: #111827; }
      h1 { margin: 0 0 4px; } .sub { color: #6b7280; margin-bottom: 20px; }
      .grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-bottom: 20px; }
      .box { border: 1px solid #d1d5db; border-radius: 8px; padding: 12px; }
      table { width: 100%; border-collapse: collapse; margin-top: 12px; }
      th, td { border-bottom: 1px solid #e5e7eb; padding: 8px; text-align: left; font-size: 13px; }
      th { background: #f3f4f6; }
    </style></head><body>
      <h1>Money Tracker — Financial Statement</h1>
      <div class="sub">${user.full_name || user.email} · Generated ${new Date().toLocaleDateString()}</div>
      <div class="grid">
        <div class="box"><div>Net Worth</div><strong>${fmtMoney(dashboard.net_worth)}</strong></div>
        <div class="box"><div>Cash &amp; Bank</div><strong>${fmtMoney(dashboard.total_cash_balance)}</strong></div>
        <div class="box"><div>Investments</div><strong>${fmtMoney(dashboard.portfolio_value)}</strong></div>
        <div class="box"><div>Period Net</div><strong>${fmtMoney(dashboard.monthly_net)}</strong></div>
      </div>
      <h3>Transactions</h3>
      <table><thead><tr><th>Date</th><th>Type</th><th>Category</th><th>Account</th><th>Notes</th><th style="text-align:right">Amount</th></tr></thead>
      <tbody>${rowsHtml || '<tr><td colspan="6">No transactions</td></tr>'}</tbody></table>
      <script>window.print();</script>
    </body></html>
  `);
  win.document.close();
}

function SmartQuickEntryBar({
  value,
  onChange,
  busy,
  accounts,
  categories,
  onQuickAdd,
}: {
  value: string;
  onChange: (v: string) => void;
  busy: boolean;
  accounts: Account[];
  categories: Category[];
  onQuickAdd: (text: string) => Promise<void>;
}) {
  const presets = ['Tea 30 cash', 'Petrol 200 upi', 'Groceries 500 upi'];
  return (
    <div className="card" style={{ marginBottom: 18, padding: '12px 16px' }}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onQuickAdd(value);
        }}
        style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}
      >
        <Sparkles size={18} color="#818cf8" />
        <input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder='Smart Quick Add: e.g. "Spent 250 on Swiggy via UPI" or "Received 50000 salary in bank"'
          style={{
            flex: 1,
            minWidth: 220,
            background: 'var(--bg)',
            border: '1px solid var(--border)',
            borderRadius: 8,
            padding: '8px 12px',
            color: 'var(--text)',
          }}
        />
        <button className="btn btn-primary btn-sm" disabled={busy || accounts.length === 0 || categories.length === 0}>
          {busy ? 'Adding...' : 'Quick Add'}
        </button>
      </form>
      <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <span className="page-subtitle" style={{ fontSize: '0.75rem' }}>
          1-Tap Templates:
        </span>
        {presets.map((p) => (
          <button
            key={p}
            type="button"
            className="btn btn-secondary btn-sm"
            style={{ fontSize: '0.74rem', padding: '3px 8px' }}
            onClick={() => onQuickAdd(p)}
          >
            + {p}
          </button>
        ))}
      </div>
    </div>
  );
}

function SvgDonutChart({ slices }: { slices: { label: string; value: number; color: string }[] }) {
  const total = slices.reduce((s, x) => s + x.value, 0);
  if (total <= 0) return null;
  let offset = 0;
  const r = 42;
  const circ = 2 * Math.PI * r;
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 18, flexWrap: 'wrap' }}>
      <svg width="110" height="110" viewBox="0 0 110 110">
        <circle cx="55" cy="55" r={r} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="14" />
        {slices.map((s) => {
          const len = (s.value / total) * circ;
          const el = (
            <circle
              key={s.label}
              cx="55"
              cy="55"
              r={r}
              fill="none"
              stroke={s.color}
              strokeWidth="14"
              strokeDasharray={`${len} ${circ - len}`}
              strokeDashoffset={-offset}
              transform="rotate(-90 55 55)"
            />
          );
          offset += len;
          return el;
        })}
      </svg>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.8rem' }}>
        {slices.map((s) => (
          <div key={s.label} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ width: 10, height: 10, borderRadius: 3, background: s.color, display: 'inline-block' }} />
            <span>
              {s.label}: {Math.round((s.value / total) * 100)}%
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function FinancialCalendarPage({
  transactions,
  bills,
  investments,
  sipMap,
}: {
  transactions: Transaction[];
  bills: BillReminder[];
  investments: Investment[];
  sipMap: Record<string, WebSipMeta>;
}) {
  const now = new Date();
  const [selectedDay, setSelectedDay] = useState<number>(now.getDate());
  const year = now.getFullYear();
  const month = now.getMonth();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const firstWeekday = new Date(year, month, 1).getDay();

  const dayTxs = (day: number) =>
    transactions.filter((t) => {
      const d = new Date(t.tx_date);
      return d.getFullYear() === year && d.getMonth() === month && d.getDate() === day;
    });

  const selectedList = dayTxs(selectedDay);

  return (
    <>
      <div className="page-header">
        <div>
          <h2 className="page-title">Financial Calendar</h2>
          <p className="page-subtitle">
            {now.toLocaleString('en-IN', { month: 'long', year: 'numeric' })} · See your daily income (+), spending (-), and upcoming Bills/SIPs by date. Tap any day to inspect details.
          </p>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 20 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 6, textAlign: 'center' }}>
          {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
            <div key={d} className="page-subtitle" style={{ fontWeight: 600 }}>
              {d}
            </div>
          ))}
          {Array.from({ length: firstWeekday }).map((_, i) => (
            <div key={`empty-${i}`} />
          ))}
          {Array.from({ length: daysInMonth }, (_, i) => i + 1).map((day) => {
            const list = dayTxs(day);
            const inc = list.filter((t) => t.type === 'income').reduce((s, t) => s + Number(t.amount), 0);
            const exp = list.filter((t) => t.type === 'expense').reduce((s, t) => s + Number(t.amount), 0);
            const hasDue =
              bills.some((b) => b.due_day === day && !b.is_paid_this_month) ||
              investments.some((inv) => sipMap[inv.id]?.sipDay === day);
            return (
              <button
                key={day}
                type="button"
                onClick={() => setSelectedDay(day)}
                style={{
                  background: selectedDay === day ? 'rgba(99,102,241,0.22)' : 'var(--bg)',
                  border: `1px solid ${selectedDay === day ? '#6366f1' : 'var(--border)'}`,
                  borderRadius: 10,
                  padding: '8px 4px',
                  minHeight: 62,
                  color: 'var(--text)',
                  cursor: 'pointer',
                }}
              >
                <div style={{ fontWeight: 700, fontSize: '0.85rem' }}>
                  {day} {hasDue ? '•' : ''}
                </div>
                {inc > 0 && <div className="text-income" style={{ fontSize: '0.68rem' }}>+{Math.round(inc)}</div>}
                {exp > 0 && <div className="text-expense" style={{ fontSize: '0.68rem' }}>-{Math.round(exp)}</div>}
              </button>
            );
          })}
        </div>
      </div>

      <div className="card">
        <h3 style={{ marginBottom: 10, fontSize: '1.05rem' }}>
          Day {selectedDay} Activity ({selectedList.length})
        </h3>
        {selectedList.length === 0 ? (
          <p className="page-subtitle">No transactions on day {selectedDay}.</p>
        ) : (
          selectedList.map((t) => (
            <div key={t.id} style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid var(--border)' }}>
              <span>
                {t.category_name || t.type} {t.notes ? `· ${t.notes}` : ''}
              </span>
              <strong className={t.type === 'income' ? 'text-income' : 'text-expense'}>
                {t.type === 'income' ? '+' : '-'}
                {fmtMoney(t.amount)}
              </strong>
            </div>
          ))
        )}
      </div>
    </>
  );
}

function CsvImportModal({
  accounts,
  onClose,
  onImported,
}: {
  accounts: Account[];
  onClose: () => void;
  onImported: () => Promise<void>;
}) {
  const [csvText, setCsvText] = useState('');
  const [accId, setAccId] = useState(accounts[0]?.id || '');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const res = await api.importCsv(csvText, accId || null);
      setMsg(`Imported ${res.imported} row(s), skipped ${res.skipped} duplicate/invalid row(s).`);
      setTimeout(() => {
        onImported();
      }, 900);
    } catch (err: unknown) {
      setMsg(err instanceof Error ? err.message : 'Import failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop">
      <div className="modal">
        <div className="modal-header">
          <h3>Import Transactions (CSV)</h3>
          <button className="btn btn-secondary btn-sm" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        <p className="page-subtitle" style={{ marginBottom: 10 }}>
          Paste CSV with columns: <code>Date,Type,Category,Account,Amount,Notes</code> (duplicates are auto-skipped).
        </p>
        {msg && <div className="card" style={{ padding: 10, marginBottom: 10 }}>{msg}</div>}
        <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="field">
            <label>Default Account</label>
            <select value={accId} onChange={(e) => setAccId(e.target.value)}>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>CSV Content</label>
            <textarea
              rows={6}
              required
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              placeholder={'Date,Type,Category,Account,Amount,Notes\n2026-12-28,expense,Food & Dining,UPI / Digital,250,Lunch'}
            />
          </div>
          <button className="btn btn-primary" disabled={busy}>
            {busy ? 'Importing...' : 'Import CSV'}
          </button>
        </form>
      </div>
    </div>
  );
}

function DebtModal({
  accounts,
  onClose,
  onSaved,
}: {
  accounts: Account[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [personName, setPersonName] = useState('');
  const [direction, setDirection] = useState<'lent' | 'borrowed'>('lent');
  const [amount, setAmount] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [accId, setAccId] = useState('');
  const [notes, setNotes] = useState('');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    await api.createDebt({
      person_name: personName,
      direction,
      principal_amount: Number(amount),
      due_date: dueDate ? `${dueDate}T00:00:00Z` : null,
      payment_method_id: accId || null,
      notes: notes || undefined,
    });
    await onSaved();
  }

  return (
    <div className="modal-backdrop">
      <div className="modal">
        <div className="modal-header">
          <h3>Add Debt / Loan (Udhaar)</h3>
          <button className="btn btn-secondary btn-sm" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="tabs">
            <button type="button" className={`tab-btn ${direction === 'lent' ? 'active' : ''}`} onClick={() => setDirection('lent')}>
              Lent (To Receive)
            </button>
            <button type="button" className={`tab-btn ${direction === 'borrowed' ? 'active' : ''}`} onClick={() => setDirection('borrowed')}>
              Borrowed (To Pay)
            </button>
          </div>
          <div className="field">
            <label>Person / Lender Name</label>
            <input required value={personName} onChange={(e) => setPersonName(e.target.value)} placeholder="e.g. Karthik" />
          </div>
          <div className="form-grid">
            <div className="field">
              <label>Amount (₹)</label>
              <input type="number" step="0.01" min="1" required value={amount} onChange={(e) => setAmount(e.target.value)} />
            </div>
            <div className="field">
              <label>Due Date (optional)</label>
              <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
            </div>
          </div>
          <div className="field">
            <label>Account (optional, updates balance)</label>
            <select value={accId} onChange={(e) => setAccId(e.target.value)}>
              <option value="">None</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>Notes</label>
            <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional note" />
          </div>
          <button className="btn btn-primary">Save Record</button>
        </form>
      </div>
    </div>
  );
}

function SettleDebtModal({
  debt,
  accounts,
  onClose,
  onSaved,
}: {
  debt: Debt;
  accounts: Account[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [amount, setAmount] = useState(String(debt.remaining_amount));
  const [accId, setAccId] = useState(accounts[0]?.id || '');

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    await api.settleDebt(debt.id, { amount: Number(amount), payment_method_id: accId || null });
    await onSaved();
  }

  return (
    <div className="modal-backdrop">
      <div className="modal">
        <div className="modal-header">
          <h3>Settle: {debt.person_name}</h3>
          <button className="btn btn-secondary btn-sm" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="field">
            <label>Amount to Settle (₹)</label>
            <input type="number" step="0.01" min="1" required value={amount} onChange={(e) => setAmount(e.target.value)} />
          </div>
          <div className="field">
            <label>Account</label>
            <select value={accId} onChange={(e) => setAccId(e.target.value)}>
              <option value="">None</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </div>
          <button className="btn btn-primary">Confirm Settlement</button>
        </form>
      </div>
    </div>
  );
}

function AppGuideModal({ onClose }: { onClose: () => void }) {
  const items = [
    ['Dashboard & Carry-Forward', 'Tracks Net Worth, Safe-to-Spend Today, and automatically carries your closing balance forward across Day, Week, Month, and Year views.'],
    ['Smart Quick Add', 'Type naturally like "Spent 250 on Swiggy via UPI" or tap a 1-tap preset chip. It learns your category choices automatically.'],
    ['Calendar', 'Visual monthly grid showing daily income, expenses, and upcoming Bill/SIP due dates.'],
    ['Investments & Monthly SIP', 'Track Stocks, Mutual Funds, Monthly SIPs (with automatic due popup), FDs (interest rate & maturity countdown), Gold, and Dividends.'],
    ['Smart Savings Hub', 'Digital Savings Box, 365-Day Challenge (₹66,795), 100-Box (₹1,01,000), 100-Day Mini Challenge, Financial Habits, and Reports. Savings records stay separate from your bank balance.'],
    ['Accounts, Cards & Debts', 'Manage Bank, Cash, UPI, Credit Cards (limit & due day), and Udhaar / Debts (money lent or borrowed).'],
    ['Budgets & Recharge Bills', 'Set monthly budgets (with 80%/100% alerts) and bill reminders—including 28, 84, 93, or 365-day mobile recharge cycles.'],
  ];
  return (
    <div className="modal-backdrop">
      <div className="modal">
        <div className="modal-header">
          <h3>How VaravuSelavu Works</h3>
          <button className="btn btn-secondary btn-sm" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {items.map(([title, desc]) => (
            <div key={title} className="card" style={{ padding: 12 }}>
              <div style={{ fontWeight: 700, marginBottom: 4, color: '#DDD6FE' }}>{title}</div>
              <div className="page-subtitle" style={{ fontSize: '0.82rem' }}>{desc}</div>
            </div>
          ))}
        </div>
        <button className="btn btn-primary" style={{ width: '100%', marginTop: 16 }} onClick={onClose}>
          Got It, Let&apos;s Start
        </button>
      </div>
    </div>
  );
}

function WebSipDueModal({
  dueSips,
  sipMap,
  accounts,
  onPay,
  onClose,
}: {
  dueSips: Investment[];
  sipMap: Record<string, WebSipMeta>;
  accounts: Account[];
  onPay: (inv: Investment, accId: string) => Promise<void>;
  onClose: () => void;
}) {
  const sip = dueSips[0];
  const meta = sipMap[sip.id];
  const [accId, setAccId] = useState(meta?.accountId || accounts[0]?.id || '');
  const [busy, setBusy] = useState(false);

  return (
    <div className="modal-backdrop">
      <div className="modal">
        <div className="modal-header">
          <h3 className="text-warning">SIP Installment Due</h3>
          <button className="btn btn-secondary btn-sm" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        <p className="page-subtitle" style={{ marginBottom: 12 }}>
          Your monthly SIP for <strong>{sip.name}</strong> (Day {meta?.sipDay}) is due.
        </p>
        <div style={{ fontSize: '1.6rem', fontWeight: 700, marginBottom: 14 }}>
          {fmtMoney(meta?.sipAmount || sip.avg_buy_price)}
        </div>
        <div className="field" style={{ marginBottom: 16 }}>
          <label>Debit Account</label>
          <select value={accId} onChange={(e) => setAccId(e.target.value)}>
            <option value="">None</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} ({fmtMoney(a.balance)})
              </option>
            ))}
          </select>
        </div>
        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
          <button className="btn btn-secondary" onClick={onClose} disabled={busy}>
            Remind Later
          </button>
          <button
            className="btn btn-primary"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onPay(sip, accId);
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? 'Paying...' : 'Pay SIP Now'}
          </button>
        </div>
      </div>
    </div>
  );
}

function PrivacyPolicyModal({ onClose }: { onClose: () => void }) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>VaravuSelavu Privacy Policy</h3>
          <button className="btn btn-secondary btn-sm" onClick={onClose}>
            <X size={15} />
          </button>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: '0.88rem', color: 'var(--muted)' }}>
          <p>
            <strong style={{ color: 'var(--text)' }}>1. Data We Collect:</strong> When you create an account, we store your email/login ID, optional display name, and the personal finance records you enter (accounts, transactions, budgets, bills, investments, goals, debts, and savings challenges).
          </p>
          <p>
            <strong style={{ color: 'var(--text)' }}>2. How Data Is Used:</strong> Your data is used solely to display your balances, analytics, and sync your records between the mobile app and website. We do not sell your data or share it with third-party advertisers.
          </p>
          <p>
            <strong style={{ color: 'var(--text)' }}>3. Security:</strong> Passwords are hashed using PBKDF2-SHA256. All cloud communication uses HTTPS encryption.
          </p>
          <p>
            <strong style={{ color: 'var(--text)' }}>4. Offline Mode &amp; Deletion:</strong> Offline mobile data stays on your device until you choose to sync. You can permanently delete your cloud account and all associated records at any time from the <em>Delete Account</em> option in the app or at <code>/delete-account</code>.
          </p>
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 18 }}>
          <button className="btn btn-primary" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}

function DeleteAccountModal({
  signedIn,
  busy,
  onConfirm,
  onClose,
}: {
  signedIn: boolean;
  busy: boolean;
  onConfirm: () => Promise<void>;
  onClose: () => void;
}) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3 style={{ color: 'var(--expense)' }}>Delete Account &amp; Data</h3>
          <button className="btn btn-secondary btn-sm" onClick={onClose}>
            <X size={15} />
          </button>
        </div>
        {signedIn ? (
          <>
            <p className="page-subtitle" style={{ marginBottom: 14 }}>
              This will permanently delete your VaravuSelavu account and all synced transactions, accounts, budgets, bills, investments, debts, goals, and Smart Savings Hub records. This action cannot be undone.
            </p>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button className="btn btn-secondary" onClick={onClose} disabled={busy}>Cancel</button>
              <button className="btn btn-danger" onClick={onConfirm} disabled={busy}>
                {busy ? 'Deleting...' : 'Permanently Delete Account'}
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="page-subtitle" style={{ marginBottom: 14 }}>
              To delete your VaravuSelavu cloud account and all associated data:
            </p>
            <ol style={{ paddingLeft: 18, fontSize: '0.88rem', color: 'var(--muted)', display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 16 }}>
              <li>Sign in to your account on the VaravuSelavu web app or mobile app.</li>
              <li>Click <strong>Delete Account</strong> in the sidebar (Web) or in the <strong>Accounts</strong> tab (Mobile).</li>
              <li>Confirm permanent deletion—your user record and all linked financial data are erased immediately.</li>
            </ol>
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button className="btn btn-primary" onClick={onClose}>Back to Sign In</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function AddEmiModal({
  accounts,
  onClose,
  onSaved,
}: {
  accounts: Account[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [loanName, setLoanName] = useState('');
  const [monthlyAmount, setMonthlyAmount] = useState('');
  const [monthsTotal, setMonthsTotal] = useState('12');
  const [monthsPaid, setMonthsPaid] = useState('0');
  const [nextDueDate, setNextDueDate] = useState(new Date().toISOString().slice(0, 10));
  const [accountId, setAccountId] = useState(accounts[0]?.id || '');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      await api.createEmi({
        loan_name: loanName.trim(),
        monthly_amount: Number(monthlyAmount),
        months_total: Number(monthsTotal),
        months_paid: Number(monthsPaid) || 0,
        next_due_date: nextDueDate,
        payment_method_id: accountId || null,
      });
      await onSaved();
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Failed to save EMI');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Add Loan EMI</h3>
          <button className="btn btn-secondary btn-sm" onClick={onClose}><X size={15} /></button>
        </div>
        {err && <div className="alert-error">{err}</div>}
        <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="field">
            <label>Loan Name</label>
            <input required value={loanName} onChange={(e) => setLoanName(e.target.value)} placeholder="Home Loan / Bike EMI" />
          </div>
          <div className="form-grid">
            <div className="field">
              <label>Monthly EMI (₹)</label>
              <input type="number" step="0.01" min="1" required value={monthlyAmount} onChange={(e) => setMonthlyAmount(e.target.value)} />
            </div>
            <div className="field">
              <label>Total Months</label>
              <input type="number" min="1" max="600" required value={monthsTotal} onChange={(e) => setMonthsTotal(e.target.value)} />
            </div>
          </div>
          <div className="form-grid">
            <div className="field">
              <label>Months Already Paid</label>
              <input type="number" min="0" max="600" value={monthsPaid} onChange={(e) => setMonthsPaid(e.target.value)} />
            </div>
            <div className="field">
              <label>Next Due Date</label>
              <input type="date" required value={nextDueDate} onChange={(e) => setNextDueDate(e.target.value)} />
            </div>
          </div>
          {accounts.length > 0 && (
            <div className="field">
              <label>Payment Account</label>
              <select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </div>
          )}
          <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
            <button className="btn btn-primary" disabled={busy}>{busy ? 'Saving...' : 'Save EMI'}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

function ChangePasswordModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [curPw, setCurPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      await api.changePassword(curPw, newPw);
      onSaved();
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Failed to change password');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>Change Password</h3>
          <button className="btn btn-secondary btn-sm" onClick={onClose}><X size={15} /></button>
        </div>
        {err && <div className="alert-error">{err}</div>}
        <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="field">
            <label>Current Password</label>
            <input type="password" required value={curPw} onChange={(e) => setCurPw(e.target.value)} />
          </div>
          <div className="field">
            <label>New Password (min 4 characters)</label>
            <input type="password" required minLength={4} value={newPw} onChange={(e) => setNewPw(e.target.value)} />
          </div>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
            <button className="btn btn-primary" disabled={busy}>{busy ? 'Updating...' : 'Update Password'}</button>
          </div>
        </form>
      </div>
    </div>
  );
}

function SettingsModal({
  user,
  hideBalances,
  onToggleHide,
  onOpenGuide,
  onDownloadBackup,
  onOpenChangePassword,
  onOpenPrivacy,
  onOpenDeleteAccount,
  onSignOut,
  onClose,
}: {
  user: AuthUser;
  hideBalances: boolean;
  onToggleHide: () => void;
  onOpenGuide: () => void;
  onDownloadBackup: () => void;
  onOpenChangePassword: () => void;
  onOpenPrivacy: () => void;
  onOpenDeleteAccount: () => void;
  onSignOut: () => void;
  onClose: () => void;
}) {
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div className="profile-avatar">
              {(user.full_name || user.email || 'V').charAt(0).toUpperCase()}
            </div>
            <div>
              <h3 style={{ fontSize: '1.05rem' }}>{user.full_name || 'Account'}</h3>
              <p className="page-subtitle" style={{ marginTop: 0 }}>{user.email}</p>
            </div>
          </div>
          <button className="btn btn-secondary btn-sm" onClick={onClose} aria-label="Close settings">
            <X size={15} />
          </button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="settings-section">
            <div className="settings-section-title">Preferences &amp; Help</div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button className="btn btn-secondary btn-sm" style={{ flex: 1 }} onClick={onToggleHide}>
                {hideBalances ? <Eye size={14} /> : <EyeOff size={14} />}
                {hideBalances ? 'Show Balances' : 'Hide Balances'}
              </button>
              <button className="btn btn-secondary btn-sm" style={{ flex: 1 }} onClick={onOpenGuide}>
                <HelpCircle size={14} /> How It Works
              </button>
            </div>
          </div>

          <div className="settings-section">
            <div className="settings-section-title">Online Cloud Backup</div>
            <p className="page-subtitle" style={{ marginTop: 0 }}>
              Download a full JSON backup of your synced accounts, transactions, budgets, investments, EMIs, and savings challenges.
            </p>
            <button className="btn btn-primary btn-sm" onClick={onDownloadBackup}>
              <Download size={14} /> Download Online Backup (.json)
            </button>
          </div>

          <div className="settings-section">
            <div className="settings-section-title">Security &amp; Legal</div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button className="btn btn-secondary btn-sm" style={{ flex: 1 }} onClick={onOpenChangePassword}>
                <ShieldCheck size={14} /> Change Password
              </button>
              <button className="btn btn-secondary btn-sm" style={{ flex: 1 }} onClick={onOpenPrivacy}>
                Privacy Policy
              </button>
            </div>
          </div>

          <div className="settings-section" style={{ borderColor: 'rgba(255, 92, 122, 0.25)' }}>
            <div className="settings-section-title" style={{ color: 'var(--expense)' }}>Account Actions</div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button className="btn btn-secondary btn-sm" style={{ flex: 1 }} onClick={onSignOut}>
                <LogOut size={14} /> Sign Out
              </button>
              <button className="btn btn-danger btn-sm" style={{ flex: 1 }} onClick={onOpenDeleteAccount}>
                <Trash2 size={14} /> Delete Account
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

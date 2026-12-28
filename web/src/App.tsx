import { useCallback, useEffect, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  BarChart3,
  Briefcase,
  Download,
  LayoutDashboard,
  LogOut,
  PieChart,
  Plus,
  RefreshCw,
  Trash2,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import { API_BASE, api, fmtMoney, getStoredToken, getStoredUser } from './api';
import type {
  Account,
  AccountType,
  AssetType,
  AuthUser,
  BillReminder,
  Budget,
  Category,
  DashboardSummary,
  Investment,
  InvestmentAction,
  InvestmentTx,
  Period,
  SavingsGoal,
  Transaction,
  TxType,
} from './types';

type Page = 'dashboard' | 'transactions' | 'investments' | 'accounts' | 'budgets';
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
      const [dash, accs, cats, txs, invs, invTxs, bdgs, bls, gls] = await Promise.all([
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
    if (user) loadAll();
  }, [user, loadAll]);

  if (!user) {
    return <AuthScreen onAuthenticated={(u) => setUser(u)} />;
  }

  const filteredTransactions =
    txFilter === 'all' ? transactions : transactions.filter((t) => t.type === txFilter);

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <img
            src="/favicon.png"
            alt="VaravuSelavu logo"
            style={{ width: 40, height: 40, borderRadius: 10, objectFit: 'cover' }}
          />
          <div>
            <h1>VaravuSelavu</h1>
            <p>வரவு செலவு · Wealth</p>
          </div>
        </div>

        <nav className="nav-list">
          <button className={`nav-btn ${page === 'dashboard' ? 'active' : ''}`} onClick={() => setPage('dashboard')}>
            <LayoutDashboard size={18} /> Dashboard
          </button>
          <button className={`nav-btn ${page === 'transactions' ? 'active' : ''}`} onClick={() => setPage('transactions')}>
            <ArrowLeftRight size={18} /> Transactions
          </button>
          <button className={`nav-btn ${page === 'investments' ? 'active' : ''}`} onClick={() => setPage('investments')}>
            <TrendingUp size={18} /> Investments
          </button>
          <button className={`nav-btn ${page === 'accounts' ? 'active' : ''}`} onClick={() => setPage('accounts')}>
            <Wallet size={18} /> Accounts
          </button>
          <button className={`nav-btn ${page === 'budgets' ? 'active' : ''}`} onClick={() => setPage('budgets')}>
            <PieChart size={18} /> Budgets &amp; Bills
          </button>
        </nav>

        <div style={{ marginTop: 'auto', borderTop: '1px solid var(--border)', paddingTop: 14 }}>
          <div style={{ fontSize: '0.82rem', fontWeight: 600, marginBottom: 2 }}>
            {user.full_name || user.email}
          </div>
          <div style={{ fontSize: '0.74rem', color: 'var(--muted)', marginBottom: 10, wordBreak: 'break-all' }}>
            {user.email}
          </div>
          <button
            className="btn btn-secondary btn-sm"
            style={{ width: '100%' }}
            onClick={() => {
              api.logout();
              setUser(null);
            }}
          >
            <LogOut size={14} /> Sign Out
          </button>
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
                <div className="grid-4">
                  <div className="card">
                    <div className="stat-label">
                      <span>Net Worth</span>
                      <Briefcase size={16} />
                    </div>
                    <div className="stat-value">{fmtMoney(dashboard.net_worth)}</div>
                    <div className="stat-sub">Cash + Investments</div>
                  </div>

                  <div className="card">
                    <div className="stat-label">
                      <span>Cash &amp; Bank Balance</span>
                      <Wallet size={16} />
                    </div>
                    <div className="stat-value">{fmtMoney(dashboard.total_cash_balance)}</div>
                    <div className="stat-sub">{accounts.length} active accounts</div>
                  </div>

                  <div className="card">
                    <div className="stat-label">
                      <span>Investment Portfolio</span>
                      <TrendingUp size={16} />
                    </div>
                    <div className="stat-value">{fmtMoney(dashboard.portfolio_value)}</div>
                    <div className={`stat-sub ${Number(dashboard.unrealized_pnl) >= 0 ? 'text-income' : 'text-expense'}`}>
                      P&amp;L: {fmtMoney(dashboard.unrealized_pnl)} ({dashboard.pnl_percent >= 0 ? '+' : ''}
                      {dashboard.pnl_percent}%)
                    </div>
                  </div>

                  <div className="card">
                    <div className="stat-label">
                      <span>{PERIOD_LABELS[period]} Cashflow</span>
                      <BarChart3 size={16} />
                    </div>
                    <div className={`stat-value ${Number(dashboard.monthly_net) >= 0 ? 'text-income' : 'text-expense'}`}>
                      {fmtMoney(dashboard.monthly_net)}
                    </div>
                    <div className="stat-sub">
                      In {fmtMoney(dashboard.monthly_income)} / Out {fmtMoney(dashboard.monthly_expense)}
                    </div>
                    <div className="stat-sub">
                      Carry Fwd {fmtMoney(dashboard.carry_forward_balance)} → Closing {fmtMoney(dashboard.closing_balance)}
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
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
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
              <div style={{ display: 'flex', gap: 10 }}>
                <a
                  className="btn btn-secondary"
                  style={{ textDecoration: 'none' }}
                  href={`${API_BASE}/transactions/export/csv?${new URLSearchParams({
                    token: getStoredToken() || '',
                    ...(txFilter !== 'all' ? { type: txFilter } : {}),
                    ...(txPeriod !== 'all' ? { period: txPeriod } : {}),
                    ...(txStartDate ? { start_date: txStartDate } : {}),
                    ...(txEndDate ? { end_date: txEndDate } : {}),
                    ...(txSearch ? { search: txSearch } : {}),
                  }).toString()}`}
                  download="money-tracker-transactions.csv"
                >
                  <Download size={16} /> Download CSV
                </a>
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
                transactions={filteredTransactions}
                onDelete={async (id) => {
                  await api.deleteTransaction(id);
                  await loadAll();
                }}
              />
            </div>
          </>
        )}

        {page === 'investments' && (
          <>
            <div className="page-header">
              <div>
                <h2 className="page-title">Investments &amp; Portfolio</h2>
                <p className="page-subtitle">Track stocks, mutual funds, ETFs, crypto, gold &amp; fixed deposits</p>
              </div>
              <div style={{ display: 'flex', gap: 10 }}>
                <a
                  className="btn btn-secondary"
                  style={{ textDecoration: 'none' }}
                  href={`${API_BASE}/investments/export/csv?${new URLSearchParams({
                    token: getStoredToken() || '',
                  }).toString()}`}
                  download="money-tracker-investments.csv"
                >
                  <Download size={16} /> Download CSV
                </a>
                <button className="btn btn-primary" onClick={() => setShowInvModal(true)}>
                  <Plus size={16} /> Add Asset
                </button>
              </div>
            </div>

            {dashboard && (
              <div className="grid-4">
                <div className="card">
                  <div className="stat-label">Total Invested</div>
                  <div className="stat-value">{fmtMoney(dashboard.total_invested)}</div>
                </div>
                <div className="card">
                  <div className="stat-label">Current Value</div>
                  <div className="stat-value">{fmtMoney(dashboard.portfolio_value)}</div>
                </div>
                <div className="card">
                  <div className="stat-label">Unrealized P&amp;L</div>
                  <div className={`stat-value ${Number(dashboard.unrealized_pnl) >= 0 ? 'text-income' : 'text-expense'}`}>
                    {fmtMoney(dashboard.unrealized_pnl)}
                  </div>
                </div>
                <div className="card">
                  <div className="stat-label">Return %</div>
                  <div className={`stat-value ${dashboard.pnl_percent >= 0 ? 'text-income' : 'text-expense'}`}>
                    {dashboard.pnl_percent >= 0 ? '+' : ''}
                    {dashboard.pnl_percent}%
                  </div>
                </div>
              </div>
            )}

            <div className="card" style={{ marginBottom: 20 }}>
              <h3 style={{ marginBottom: 14, fontSize: '1.05rem' }}>Holdings</h3>
              {investments.length === 0 ? (
                <p className="page-subtitle">No holdings yet. Click &ldquo;Add Asset&rdquo; to start tracking your portfolio.</p>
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
                    {fmtMoney(acc.balance)}
                  </div>
                </div>
              ))}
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
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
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
                      {bills.map((bill) => (
                        <tr key={bill.id}>
                          <td><strong>{bill.title}</strong></td>
                          <td>Every {bill.due_day}th</td>
                          <td>{fmtMoney(bill.amount)}</td>
                          <td>{bill.payment_method_name || '—'}</td>
                          <td>
                            <span className={`badge ${bill.is_paid_this_month ? 'badge-income' : 'badge-expense'}`}>
                              {bill.is_paid_this_month ? 'Paid' : 'Due'}
                            </span>
                          </td>
                          <td>
                            <div style={{ display: 'flex', gap: 6 }}>
                              {!bill.is_paid_this_month && (
                                <button
                                  className="btn btn-primary btn-sm"
                                  onClick={async () => {
                                    await api.payBill(bill.id);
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
                      ))}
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
          onClose={() => setShowTxModal(false)}
          onSaved={async () => {
            setShowTxModal(false);
            await loadAll();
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
          onClose={() => setShowInvModal(false)}
          onSaved={async () => {
            setShowInvModal(false);
            setSipMap(getWebSipMap());
            await loadAll();
          }}
        />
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
  onClose,
  onSaved,
}: {
  accounts: Account[];
  categories: Category[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [type, setType] = useState<TxType>('expense');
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
  const [err, setErr] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    try {
      if (account) {
        await api.updateAccount(account.id, { name, type, balance: Number(balance) });
      } else {
        await api.createAccount({ name, type, balance: Number(balance) });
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
          <button className="btn btn-primary">{account ? 'Save Changes' : 'Create Account'}</button>
        </form>
      </div>
    </div>
  );
}

function InvestmentModal({
  accounts,
  onClose,
  onSaved,
}: {
  accounts: Account[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [symbol, setSymbol] = useState('');
  const [assetType, setAssetType] = useState<AssetType>('stock');
  const [quantity, setQuantity] = useState('1');
  const [avgBuyPrice, setAvgBuyPrice] = useState('');
  const [returnsAmount, setReturnsAmount] = useState('');
  const [currentPrice, setCurrentPrice] = useState('');
  const [accountId, setAccountId] = useState('');
  const [sipDay, setSipDay] = useState('5');
  const [sipAmount, setSipAmount] = useState('');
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
  const [categoryId, setCategoryId] = useState(categories[0]?.id || '');
  const [accountId, setAccountId] = useState(accounts[0]?.id || '');
  const [err, setErr] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.createBill({
        title,
        amount: Number(amount),
        due_day: Number(dueDay),
        category_id: categoryId || null,
        payment_method_id: accountId || null,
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

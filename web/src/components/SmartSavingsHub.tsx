import { useCallback, useEffect, useState } from 'react';
import {
  Award,
  Bell,
  Box,
  Calendar,
  CheckCircle2,
  Download,
  Flame,
  Grid,
  Pause,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Target,
  Trash2,
} from 'lucide-react';
import { API_BASE, api, fmtMoney, getStoredToken } from '../api';
import type {
  Account,
  ChallengeMode,
  FinancialHabit,
  Period,
  SavingsChallenge,
  SavingsGoal,
  SavingsRecord,
  SmartSavingsSummary,
} from '../types';

type HubPage =
  | 'overview'
  | 'digital_box'
  | '365_day'
  | '100_box'
  | '100_day'
  | 'habits'
  | 'goals'
  | 'history'
  | 'reports';

const HUB_TABS: { key: HubPage; label: string }[] = [
  { key: 'overview', label: 'Savings Overview' },
  { key: 'digital_box', label: 'Digital Savings Box' },
  { key: '365_day', label: '365-Day Challenge' },
  { key: '100_box', label: '100-Box Challenge' },
  { key: '100_day', label: '100-Day Challenge' },
  { key: 'habits', label: 'Financial Habit Tracker' },
  { key: 'goals', label: 'Savings Goals' },
  { key: 'history', label: 'Savings History' },
  { key: 'reports', label: 'Savings Reports' },
];

export function SmartSavingsHub({
  goals,
  hideBalances,
  onGoalsChanged,
}: {
  goals: SavingsGoal[];
  hideBalances: boolean;
  onGoalsChanged: () => Promise<void>;
}) {
  const [subPage, setSubPage] = useState<HubPage>('overview');
  const [period, setPeriod] = useState<Period>('month');
  const [summary, setSummary] = useState<SmartSavingsSummary | null>(null);
  const [challenges, setChallenges] = useState<SavingsChallenge[]>([]);
  const [habits, setHabits] = useState<FinancialHabit[]>([]);
  const [records, setRecords] = useState<SavingsRecord[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notifCfg, setNotifCfg] = useState(() => {
    try {
      const raw = localStorage.getItem('vs_savings_notif_v1');
      return raw ? JSON.parse(raw) : { enabled: false, time: '20:30', daily: true, weekly: true, missed: true };
    } catch {
      return { enabled: false, time: '20:30', daily: true, weekly: true, missed: true };
    }
  });

  const mask = (v: string | number) => (hideBalances ? '₹••••••' : fmtMoney(v));

  const loadHub = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [sum, chs, hbs, recs, accs] = await Promise.all([
        api.getSavingsSummary(period),
        api.listSavingsChallenges(),
        api.listHabits(),
        api.listSavingsRecords(),
        api.listAccounts(),
      ]);
      setSummary(sum);
      setChallenges(chs);
      setHabits(hbs);
      setRecords(recs);
      setAccounts(accs);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Unable to load Smart Savings Hub');
    } finally {
      setLoading(false);
    }
  }, [period]);

  useEffect(() => {
    loadHub();
  }, [loadHub]);

  function saveNotifCfg(next: typeof notifCfg) {
    setNotifCfg(next);
    localStorage.setItem('vs_savings_notif_v1', JSON.stringify(next));
  }

  return (
    <>
      <div className="page-header">
        <div>
          <h2 className="page-title">Smart Savings Hub</h2>
          <p className="page-subtitle">
            Interactive savings challenges, digital box, financial habits &amp; goal tracking
          </p>
        </div>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <div className="tabs">
            {(['day', 'week', 'month', 'year'] as const).map((p) => (
              <button key={p} className={`tab-btn ${period === p ? 'active' : ''}`} onClick={() => setPeriod(p)}>
                {p.charAt(0).toUpperCase() + p.slice(1)}
              </button>
            ))}
          </div>
          <button className="btn btn-secondary" onClick={loadHub} disabled={loading}>
            <RefreshCw size={16} /> Refresh
          </button>
        </div>
      </div>

      <div
        className="card"
        style={{
          marginBottom: 18,
          padding: '10px 14px',
          display: 'flex',
          gap: 8,
          flexWrap: 'wrap',
          alignItems: 'center',
        }}
      >
        {HUB_TABS.map((t) => (
          <button
            key={t.key}
            className={`btn btn-sm ${subPage === t.key ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => setSubPage(t.key)}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div
        className="card"
        style={{
          marginBottom: 18,
          padding: '10px 14px',
          borderColor: 'rgba(124, 92, 255, 0.35)',
          fontSize: '0.82rem',
          display: 'flex',
          alignItems: 'center',
          gap: 8,
        }}
      >
        <ShieldCheck size={16} color="#10D99B" />
        <span className="page-subtitle" style={{ margin: 0 }}>
          Confirmed savings entries are self-reported savings records and are kept separate from your actual bank/cash account balances.
        </span>
      </div>

      {error && <div className="alert-error">{error}</div>}

      {subPage === 'overview' && summary && (
        <>
          <div className="grid-4">
            <div className="card">
              <div className="stat-label">
                <span>Total Confirmed Saved</span>
                <Sparkles size={16} />
              </div>
              <div className="stat-value text-income">{mask(summary.total_saved)}</div>
              <div className="stat-sub">
                This {period}: {mask(summary.period_saved)}
              </div>
            </div>
            <div className="card">
              <div className="stat-label">
                <span>Monthly / Weekly Progress</span>
                <Calendar size={16} />
              </div>
              <div className="stat-value">{mask(summary.monthly_saved)}</div>
              <div className="stat-sub">This week: {mask(summary.weekly_saved)}</div>
            </div>
            <div className="card">
              <div className="stat-label">
                <span>Challenges &amp; Goals</span>
                <Target size={16} />
              </div>
              <div className="stat-value">
                {summary.active_challenges} Active / {summary.completed_challenges} Done
              </div>
              <div className="stat-sub">
                {summary.total_goals} goals · Remaining: {mask(summary.remaining_target)}
              </div>
            </div>
            <div className="card">
              <div className="stat-label">
                <span>Savings Streak &amp; Habits</span>
                <Flame size={16} color="#FBBF24" />
              </div>
              <div className="stat-value">{summary.current_streak} Days</div>
              <div className="stat-sub">Habit score: {summary.habit_completion_percent}% this month</div>
            </div>
          </div>

          <div className="grid-2">
            <div className="card">
              <h3 style={{ marginBottom: 10, fontSize: '1.05rem' }}>Smart Budget-Aware Recommendations</h3>
              <div className="grid-2" style={{ marginBottom: 10, gap: 10 }}>
                <div className="card" style={{ padding: 12 }}>
                  <div className="stat-label">Suggested Daily</div>
                  <div className="stat-value text-income" style={{ fontSize: '1.2rem' }}>
                    {mask(summary.recommendation.suggested_daily)}
                  </div>
                </div>
                <div className="card" style={{ padding: 12 }}>
                  <div className="stat-label">Suggested Weekly</div>
                  <div className="stat-value text-income" style={{ fontSize: '1.2rem' }}>
                    {mask(summary.recommendation.suggested_weekly)}
                  </div>
                </div>
              </div>
              <p className="page-subtitle" style={{ fontSize: '0.84rem', marginBottom: 6 }}>
                Suggested Monthly: <strong>{mask(summary.recommendation.suggested_monthly)}</strong> · Available Monthly Surplus:{' '}
                <strong>{mask(summary.recommendation.available_surplus)}</strong>
              </p>
              <p className="page-subtitle" style={{ fontSize: '0.75rem' }}>
                {summary.recommendation.disclaimer}
              </p>
            </div>

            <div className="card">
              <h3 style={{ marginBottom: 10, fontSize: '1.05rem' }}>Achievements &amp; Reminders</h3>
              {summary.achievements.length === 0 ? (
                <p className="page-subtitle" style={{ marginBottom: 12 }}>
                  Confirm your first savings record to unlock milestone badges!
                </p>
              ) : (
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
                  {summary.achievements.map((a) => (
                    <span key={a} className="badge badge-income">
                      <Award size={12} /> {a}
                    </span>
                  ))}
                </div>
              )}
              <div style={{ borderTop: '1px solid var(--border)', paddingTop: 10, display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                <Bell size={16} color="#FBBF24" />
                <input
                  type="time"
                  value={notifCfg.time}
                  onChange={(e) => saveNotifCfg({ ...notifCfg, time: e.target.value })}
                  style={{ background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 8, padding: '4px 8px', fontSize: '0.8rem' }}
                />
                <button
                  className={`btn btn-sm ${notifCfg.enabled ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={async () => {
                    if (!notifCfg.enabled && 'Notification' in window) {
                      await Notification.requestPermission();
                    }
                    saveNotifCfg({ ...notifCfg, enabled: !notifCfg.enabled });
                  }}
                >
                  {notifCfg.enabled ? 'Savings Reminders: ON' : 'Enable Savings Reminders'}
                </button>
              </div>
            </div>
          </div>

          <div className="card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 style={{ fontSize: '1.05rem' }}>Recent Confirmed Savings</h3>
              <button className="btn btn-secondary btn-sm" onClick={() => setSubPage('history')}>
                View Full History
              </button>
            </div>
            {summary.recent_records.length === 0 ? (
              <p className="page-subtitle">No savings confirmed yet. Try Digital Savings Box or 365-Day Challenge!</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Challenge / Goal</th>
                      <th>Slot</th>
                      <th>Amount</th>
                      <th>Notes</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.recent_records.slice(0, 8).map((r) => (
                      <tr key={r.id}>
                        <td>{new Date(r.saved_date).toLocaleDateString()}</td>
                        <td>{r.challenge_title || r.goal_name || 'Savings'}</td>
                        <td>{r.slot_index ? `#${r.slot_index}` : '—'}</td>
                        <td className="text-income" style={{ fontWeight: 600 }}>
                          +{mask(r.amount)}
                        </td>
                        <td className="page-subtitle">{r.notes || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {subPage === 'digital_box' && (
        <DigitalSavingsBoxSection
          challenges={challenges.filter((c) => c.challenge_type === 'digital_box')}
          goals={goals}
          accounts={accounts}
          recommendedDaily={summary?.recommendation.suggested_daily || '100'}
          onRefresh={loadHub}
          onGoalsChanged={onGoalsChanged}
        />
      )}

      {subPage === '365_day' && (
        <ChallengeGridSection
          challengeType="365_day"
          defaultTitle="365-Day Savings Challenge"
          rulesText="Original Formula: 365 × 366 / 2 = ₹66,795. Pick one amount per day (Fixed, Flexible, or Custom mode). Supports missed-day recovery and pause/resume."
          challenges={challenges.filter((c) => c.challenge_type === '365_day')}
          goals={goals}
          accounts={accounts}
          onRefresh={loadHub}
          onGoalsChanged={onGoalsChanged}
        />
      )}

      {subPage === '100_box' && (
        <ChallengeGridSection
          challengeType="100_box"
          defaultTitle="100-Box Savings Challenge"
          rulesText="Original: 100 boxes from ₹20 to ₹2,000 (step ₹20) = ₹1,01,000. Select 2 boxes per week—or create a beginner-friendly custom denomination grid."
          challenges={challenges.filter((c) => c.challenge_type === '100_box')}
          goals={goals}
          accounts={accounts}
          onRefresh={loadHub}
          onGoalsChanged={onGoalsChanged}
        />
      )}

      {subPage === '100_day' && (
        <ChallengeGridSection
          challengeType="100_day"
          defaultTitle="100-Day Mini Savings Challenge"
          rulesText="Beginner-friendly 100-day grid! Configure your daily denomination (e.g. ₹20, ₹50, ₹100) and target is calculated dynamically from your configuration."
          challenges={challenges.filter((c) => c.challenge_type === '100_day')}
          goals={goals}
          accounts={accounts}
          onRefresh={loadHub}
          onGoalsChanged={onGoalsChanged}
        />
      )}

      {subPage === 'habits' && <FinancialHabitsSection habits={habits} onRefresh={loadHub} />}

      {subPage === 'goals' && (
        <SavingsGoalsSection goals={goals} records={records} onGoalsChanged={onGoalsChanged} />
      )}

      {subPage === 'history' && (
        <div className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
            <h3 style={{ fontSize: '1.05rem' }}>Confirmed Savings History ({records.length})</h3>
            <a
              className="btn btn-secondary btn-sm"
              style={{ textDecoration: 'none' }}
              href={`${API_BASE}/savings-hub/records/export/csv?${new URLSearchParams({ token: getStoredToken() || '' }).toString()}`}
              download="varavuselavu-savings-report.csv"
            >
              <Download size={14} /> Export CSV
            </a>
          </div>
          {records.length === 0 ? (
            <p className="page-subtitle">No confirmed savings records yet.</p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Challenge</th>
                    <th>Goal</th>
                    <th>Slot</th>
                    <th>Amount</th>
                    <th>Status</th>
                    <th>Notes</th>
                  </tr>
                </thead>
                <tbody>
                  {records.map((r) => (
                    <tr key={r.id}>
                      <td>{new Date(r.saved_date).toLocaleDateString()}</td>
                      <td>{r.challenge_title || '—'}</td>
                      <td>{r.goal_name || '—'}</td>
                      <td>{r.slot_index ? `#${r.slot_index}` : '—'}</td>
                      <td className="text-income" style={{ fontWeight: 600 }}>{mask(r.amount)}</td>
                      <td><span className="badge badge-income">{r.status}</span></td>
                      <td className="page-subtitle">{r.notes || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {subPage === 'reports' && summary && (
        <div className="grid-2">
          <div className="card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 style={{ fontSize: '1.05rem' }}>Savings by Challenge</h3>
              <a
                className="btn btn-secondary btn-sm"
                style={{ textDecoration: 'none' }}
                href={`${API_BASE}/savings-hub/records/export/csv?${new URLSearchParams({ token: getStoredToken() || '' }).toString()}`}
                download="varavuselavu-savings-report.csv"
              >
                <Download size={14} /> CSV Report
              </a>
            </div>
            {summary.by_challenge.length === 0 ? (
              <p className="page-subtitle">No challenges created yet.</p>
            ) : (
              summary.by_challenge.map((c) => {
                const pct = c.target > 0 ? Math.min(100, Math.round((c.saved / c.target) * 100)) : 0;
                return (
                  <div key={c.title} style={{ marginBottom: 12 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.86rem' }}>
                      <span>{c.title} ({c.status})</span>
                      <span>{mask(c.saved)} / {mask(c.target)} ({pct}%)</span>
                    </div>
                    <div className="progress-track">
                      <div className="progress-fill" style={{ width: `${pct}%`, background: 'var(--income)' }} />
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="card">
            <h3 style={{ marginBottom: 12, fontSize: '1.05rem' }}>Monthly Savings Growth</h3>
            {summary.monthly_series.length === 0 ? (
              <p className="page-subtitle">No monthly savings data yet.</p>
            ) : (
              summary.monthly_series.map((m) => (
                <div key={m.label} style={{ display: 'flex', justifyContent: 'space-between', padding: '7px 0', borderBottom: '1px solid var(--border)' }}>
                  <span>{m.label}</span>
                  <strong className="text-income">{mask(m.amount)}</strong>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </>
  );
}

function DigitalSavingsBoxSection({
  challenges,
  goals,
  accounts,
  recommendedDaily,
  onRefresh,
  onGoalsChanged,
}: {
  challenges: SavingsChallenge[];
  goals: SavingsGoal[];
  accounts: Account[];
  recommendedDaily: string;
  onRefresh: () => Promise<void>;
  onGoalsChanged: () => Promise<void>;
}) {
  const box = challenges[0] || null;
  const [minAmt, setMinAmt] = useState('10');
  const [maxAmt, setMaxAmt] = useState('500');
  const [targetAmt, setTargetAmt] = useState('5000');
  const [pendingAmount, setPendingAmount] = useState<number | null>(null);
  const [selectedGoalId, setSelectedGoalId] = useState('');
  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [busy, setBusy] = useState(false);

  async function createBox() {
    setBusy(true);
    try {
      await api.createSavingsChallenge({
        challenge_type: 'digital_box',
        title: 'Digital Savings Box',
        mode: 'flexible',
        min_amount: Number(minAmt || 10),
        max_amount: Number(maxAmt || 500),
        target_amount: Number(targetAmt || 5000),
        total_slots: 30,
      });
      await onRefresh();
    } finally {
      setBusy(false);
    }
  }

  function pickRandom() {
    const min = Number(box?.config?.min_amount ?? minAmt ?? 10);
    const max = Number(box?.config?.max_amount ?? maxAmt ?? 500);
    const val = Math.floor(Math.random() * (Math.max(min, max) - min + 1) + min);
    setPendingAmount(val);
  }

  async function confirmSave() {
    if (!box || !pendingAmount) return;
    setBusy(true);
    try {
      const nextSlot = (box.completed_slots.length ? Math.max(...box.completed_slots) : 0) + 1;
      await api.confirmSavingsSlot(box.id, {
        slot_index: nextSlot,
        amount: pendingAmount,
        goal_id: selectedGoalId || null,
        payment_method_id: selectedAccountId || null,
        notes: `Digital Savings Box #${nextSlot}`,
      });
      setPendingAmount(null);
      await onRefresh();
      await onGoalsChanged();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 10 }}>
        <div>
          <h3 style={{ fontSize: '1.1rem', display: 'flex', alignItems: 'center', gap: 8 }}>
            <Box size={18} color="#7C5CFF" /> Digital Savings Box
          </h3>
          <p className="page-subtitle">
            Pick a random or quick amount, then explicitly confirm you have saved it. Budget-aware suggestion: <strong>{fmtMoney(recommendedDaily)}/day</strong>
          </p>
        </div>
      </div>

      {!box ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 480 }}>
          <div className="form-grid">
            <div className="field">
              <label>Min Amount (₹)</label>
              <input type="number" min="1" value={minAmt} onChange={(e) => setMinAmt(e.target.value)} />
            </div>
            <div className="field">
              <label>Max Amount (₹)</label>
              <input type="number" min="1" value={maxAmt} onChange={(e) => setMaxAmt(e.target.value)} />
            </div>
            <div className="field">
              <label>Box Target (₹)</label>
              <input type="number" min="100" value={targetAmt} onChange={(e) => setTargetAmt(e.target.value)} />
            </div>
          </div>
          <button className="btn btn-primary" onClick={createBox} disabled={busy}>
            <Plus size={16} /> Create Digital Savings Box
          </button>
        </div>
      ) : (
        <>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
            <span>Saved: <strong className="text-income">{fmtMoney(box.saved_amount)}</strong> / {fmtMoney(box.target_amount)}</span>
            <span>Remaining: <strong>{fmtMoney(Math.max(0, Number(box.target_amount) - Number(box.saved_amount)))}</strong> ({box.progress_percent}%)</span>
          </div>
          <div className="progress-track" style={{ marginBottom: 16 }}>
            <div className="progress-fill" style={{ width: `${box.progress_percent}%`, background: 'var(--income)' }} />
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>
            <button className="btn btn-primary" onClick={pickRandom}>
              <Sparkles size={15} /> Pick Random Amount
            </button>
            {[10, 20, 50, 100, 200, 500].map((amt) => (
              <button key={amt} className="btn btn-secondary btn-sm" onClick={() => setPendingAmount(amt)}>
                ₹{amt}
              </button>
            ))}
          </div>

          {pendingAmount !== null && (
            <div className="card" style={{ marginBottom: 16, borderColor: 'var(--accent)', background: 'rgba(124, 92, 255, 0.08)' }}>
              <div style={{ fontSize: '1.1rem', fontWeight: 700, marginBottom: 8 }}>
                Selected Amount: <span className="text-income">{fmtMoney(pendingAmount)}</span>
              </div>
              <div className="form-grid" style={{ maxWidth: 560, marginBottom: 10 }}>
                <div className="field">
                  <label>Link to Goal (optional)</label>
                  <select value={selectedGoalId} onChange={(e) => setSelectedGoalId(e.target.value)}>
                    <option value="">None</option>
                    {goals.map((g) => (
                      <option key={g.id} value={g.id}>{g.name}</option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label>Deduct from Account &amp; Log in Cashflow (optional)</label>
                  <select value={selectedAccountId} onChange={(e) => setSelectedAccountId(e.target.value)}>
                    <option value="">None (Self-reported only)</option>
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>{a.name} ({fmtMoney(a.balance)})</option>
                    ))}
                  </select>
                </div>
              </div>
              <div style={{ display: 'flex', gap: 10 }}>
                <button className="btn btn-primary btn-sm" onClick={confirmSave} disabled={busy}>
                  <CheckCircle2 size={14} /> Confirm Saved
                </button>
                <button className="btn btn-secondary btn-sm" onClick={() => setPendingAmount(null)} disabled={busy}>
                  Cancel
                </button>
              </div>
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(64px, 1fr))', gap: 8 }}>
            {Array.from({ length: Math.max(30, box.completed_slots.length + 6) }, (_, i) => i + 1).map((slot) => {
              const done = box.completed_slots.includes(slot);
              return (
                <div
                  key={slot}
                  style={{
                    padding: '10px 6px',
                    borderRadius: 10,
                    textAlign: 'center',
                    fontSize: '0.78rem',
                    fontWeight: 700,
                    background: done ? 'rgba(16, 217, 155, 0.2)' : 'var(--bg)',
                    border: `1px solid ${done ? '#10D99B' : 'var(--border)'}`,
                    color: done ? '#10D99B' : 'var(--muted)',
                  }}
                >
                  #{slot} {done ? '✓' : ''}
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

function ChallengeGridSection({
  challengeType,
  defaultTitle,
  rulesText,
  challenges,
  goals,
  accounts,
  onRefresh,
  onGoalsChanged,
}: {
  challengeType: '365_day' | '100_box' | '100_day';
  defaultTitle: string;
  rulesText: string;
  challenges: SavingsChallenge[];
  goals: SavingsGoal[];
  accounts: Account[];
  onRefresh: () => Promise<void>;
  onGoalsChanged: () => Promise<void>;
}) {
  const ch = challenges[0] || null;
  const [mode, setMode] = useState<ChallengeMode>('fixed');
  const [stepAmount, setStepAmount] = useState('20');
  const [dailyAmount, setDailyAmount] = useState('50');
  const [customTarget, setCustomTarget] = useState('');
  const [confirmSlot, setConfirmSlot] = useState<{ slot: number; amount: number } | null>(null);
  const [customSlotAmt, setCustomSlotAmt] = useState('');
  const [goalId, setGoalId] = useState('');
  const [accountId, setAccountId] = useState('');
  const [busy, setBusy] = useState(false);

  const totalSlots = Number(ch?.config?.total_slots || (challengeType === '365_day' ? 365 : 100));
  const step = Number(ch?.config?.step_amount || 20);
  const fixedDaily = Number(ch?.config?.daily_amount || 50);

  function slotAmount(slot: number): number {
    if (challengeType === '365_day') return ch?.mode === 'custom' ? fixedDaily : slot;
    if (challengeType === '100_box') return slot * step;
    return fixedDaily;
  }

  async function startChallenge() {
    setBusy(true);
    try {
      await api.createSavingsChallenge({
        challenge_type: challengeType,
        title: defaultTitle,
        mode,
        step_amount: challengeType === '100_box' ? Number(stepAmount || 20) : undefined,
        daily_amount: challengeType !== '100_box' ? Number(dailyAmount || 50) : undefined,
        target_amount: customTarget ? Number(customTarget) : undefined,
        total_slots: challengeType === '365_day' ? 365 : 100,
      });
      await onRefresh();
    } finally {
      setBusy(false);
    }
  }

  async function confirmSlotSave() {
    if (!ch || !confirmSlot) return;
    setBusy(true);
    try {
      const amt = ch.mode !== 'fixed' && customSlotAmt ? Number(customSlotAmt) : confirmSlot.amount;
      await api.confirmSavingsSlot(ch.id, {
        slot_index: confirmSlot.slot,
        amount: amt,
        goal_id: goalId || null,
        payment_method_id: accountId || null,
        notes: `${ch.title} #${confirmSlot.slot}`,
      });
      setConfirmSlot(null);
      setCustomSlotAmt('');
      await onRefresh();
      await onGoalsChanged();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card">
      <div style={{ marginBottom: 14 }}>
        <h3 style={{ fontSize: '1.1rem', display: 'flex', alignItems: 'center', gap: 8 }}>
          <Grid size={18} color="#7C5CFF" /> {defaultTitle}
        </h3>
        <p className="page-subtitle" style={{ marginTop: 4 }}>{rulesText}</p>
      </div>

      {!ch ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 520 }}>
          <div className="tabs">
            {(['fixed', 'flexible', 'custom'] as const).map((m) => (
              <button key={m} className={`tab-btn ${mode === m ? 'active' : ''}`} onClick={() => setMode(m)}>
                {m.charAt(0).toUpperCase() + m.slice(1)} Mode
              </button>
            ))}
          </div>
          <div className="form-grid">
            {challengeType === '100_box' && (
              <div className="field">
                <label>Box Step (₹20 = ₹1,01,000; ₹10 = ₹50,500)</label>
                <input type="number" min="1" value={stepAmount} onChange={(e) => setStepAmount(e.target.value)} />
              </div>
            )}
            {(challengeType === '100_day' || (challengeType === '365_day' && mode === 'custom')) && (
              <div className="field">
                <label>Daily Amount (₹)</label>
                <input type="number" min="1" value={dailyAmount} onChange={(e) => setDailyAmount(e.target.value)} />
              </div>
            )}
            {mode === 'custom' && (
              <div className="field">
                <label>Custom Target (₹, optional)</label>
                <input type="number" min="100" value={customTarget} onChange={(e) => setCustomTarget(e.target.value)} />
              </div>
            )}
          </div>
          <button className="btn btn-primary" onClick={startChallenge} disabled={busy}>
            <Plus size={16} /> Start {defaultTitle}
          </button>
        </div>
      ) : (
        <>
          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, marginBottom: 10 }}>
            <div>
              Saved: <strong className="text-income">{fmtMoney(ch.saved_amount)}</strong> / {fmtMoney(ch.target_amount)} ({ch.progress_percent}%) ·{' '}
              <span className="badge badge-neutral">{ch.status}</span> · {ch.completed_slots.length}/{totalSlots} completed
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                className="btn btn-secondary btn-sm"
                onClick={async () => {
                  await api.updateSavingsChallenge(ch.id, { status: ch.status === 'paused' ? 'active' : 'paused' });
                  await onRefresh();
                }}
              >
                {ch.status === 'paused' ? <Play size={14} /> : <Pause size={14} />}
                {ch.status === 'paused' ? 'Resume' : 'Pause'}
              </button>
              <button
                className="btn btn-danger"
                onClick={async () => {
                  await api.deleteSavingsChallenge(ch.id);
                  await onRefresh();
                }}
              >
                <Trash2 size={14} />
              </button>
            </div>
          </div>

          <div className="progress-track" style={{ marginBottom: 14 }}>
            <div className="progress-fill" style={{ width: `${ch.progress_percent}%`, background: 'var(--income)' }} />
          </div>

          {ch.missed_slots.length > 0 && (
            <div className="card" style={{ marginBottom: 14, padding: '10px 14px', borderColor: 'rgba(251, 191, 36, 0.5)' }}>
              <strong className="text-warning">Missed-Day Recovery:</strong> {ch.missed_slots.length} incomplete earlier day(s) ({ch.missed_slots.slice(0, 6).map((s) => `#${s}`).join(', ')}
              {ch.missed_slots.length > 6 ? '...' : ''}). Click any amber slot below to catch up anytime!
            </div>
          )}

          {confirmSlot && (
            <div className="card" style={{ marginBottom: 14, borderColor: 'var(--accent)', background: 'rgba(124, 92, 255, 0.08)' }}>
              <div style={{ fontWeight: 700, marginBottom: 8 }}>
                Confirm Slot #{confirmSlot.slot} — Default: {fmtMoney(confirmSlot.amount)}
              </div>
              <div className="form-grid" style={{ marginBottom: 10 }}>
                {ch.mode !== 'fixed' && (
                  <div className="field">
                    <label>Custom Amount (₹, optional)</label>
                    <input type="number" min="1" value={customSlotAmt} onChange={(e) => setCustomSlotAmt(e.target.value)} placeholder={String(confirmSlot.amount)} />
                  </div>
                )}
                <div className="field">
                  <label>Link to Goal (optional)</label>
                  <select value={goalId} onChange={(e) => setGoalId(e.target.value)}>
                    <option value="">None</option>
                    {goals.map((g) => (
                      <option key={g.id} value={g.id}>{g.name}</option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label>Deduct from Account &amp; Log in Cashflow (optional)</label>
                  <select value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                    <option value="">None (Self-reported only)</option>
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>{a.name} ({fmtMoney(a.balance)})</option>
                    ))}
                  </select>
                </div>
              </div>
              <div style={{ display: 'flex', gap: 10 }}>
                <button className="btn btn-primary btn-sm" onClick={confirmSlotSave} disabled={busy}>
                  <CheckCircle2 size={14} /> Confirm Saved
                </button>
                <button className="btn btn-secondary btn-sm" onClick={() => setConfirmSlot(null)}>Cancel</button>
              </div>
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(74px, 1fr))', gap: 6, maxHeight: 420, overflowY: 'auto' }}>
            {Array.from({ length: totalSlots }, (_, i) => i + 1).map((slot) => {
              const done = ch.completed_slots.includes(slot);
              const missed = ch.missed_slots.includes(slot);
              const amt = slotAmount(slot);
              return (
                <button
                  key={slot}
                  type="button"
                  disabled={done || ch.status === 'paused'}
                  onClick={() => setConfirmSlot({ slot, amount: amt })}
                  style={{
                    padding: '8px 4px',
                    borderRadius: 8,
                    cursor: done ? 'default' : 'pointer',
                    background: done ? 'rgba(16, 217, 155, 0.2)' : missed ? 'rgba(251, 191, 36, 0.14)' : 'var(--bg)',
                    border: `1px solid ${done ? '#10D99B' : missed ? '#FBBF24' : 'var(--border)'}`,
                    color: done ? '#10D99B' : missed ? '#FBBF24' : 'var(--text)',
                    fontSize: '0.74rem',
                    fontWeight: 600,
                  }}
                >
                  <div>#{slot}</div>
                  <div>₹{amt}</div>
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

function FinancialHabitsSection({ habits, onRefresh }: { habits: FinancialHabit[]; onRefresh: () => Promise<void> }) {
  const [title, setTitle] = useState('');
  const [freq, setFreq] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  const todayStr = new Date().toISOString().slice(0, 10);

  async function addHabit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    await api.createHabit({ title: title.trim(), frequency: freq });
    setTitle('');
    await onRefresh();
  }

  return (
    <div className="card">
      <h3 style={{ marginBottom: 6, fontSize: '1.1rem' }}>Financial Habit Tracker</h3>
      <p className="page-subtitle" style={{ marginBottom: 14 }}>
        Build consistent daily, weekly &amp; monthly money habits. Skip or pause anytime without losing your progress.
      </p>

      <form onSubmit={addHabit} style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 16 }}>
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="New custom habit (e.g. Pack lunch for office)"
          style={{ flex: 1, minWidth: 220, background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 8, padding: '8px 12px' }}
        />
        <select value={freq} onChange={(e) => setFreq(e.target.value as 'daily' | 'weekly' | 'monthly')} style={{ background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 8, padding: '8px 10px' }}>
          <option value="daily">Daily</option>
          <option value="weekly">Weekly</option>
          <option value="monthly">Monthly</option>
        </select>
        <button className="btn btn-primary btn-sm">
          <Plus size={14} /> Add Habit
        </button>
      </form>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {habits.map((h) => {
          const doneToday = h.completed_dates.includes(todayStr);
          const skippedToday = h.skipped_dates.includes(todayStr);
          return (
            <div key={h.id} className="card" style={{ padding: 14 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
                <div>
                  <strong>{h.title}</strong>{' '}
                  <span className="badge badge-neutral">{h.frequency}</span>{' '}
                  {h.status === 'paused' && <span className="badge badge-expense">Paused</span>}
                  <div className="page-subtitle" style={{ fontSize: '0.78rem', marginTop: 4 }}>
                    Streak: <strong>{h.current_streak}d</strong> · Best: <strong>{h.longest_streak}d</strong> · This month: <strong>{h.monthly_completion_percent}%</strong>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                  <button
                    className={`btn btn-sm ${doneToday ? 'btn-primary' : 'btn-secondary'}`}
                    disabled={h.status === 'paused'}
                    onClick={async () => {
                      await api.logHabit(h.id, { log_date: todayStr, status: 'completed' });
                      await onRefresh();
                    }}
                  >
                    {doneToday ? 'Done Today ✓' : 'Mark Done'}
                  </button>
                  <button
                    className="btn btn-secondary btn-sm"
                    disabled={h.status === 'paused'}
                    onClick={async () => {
                      await api.logHabit(h.id, { log_date: todayStr, status: 'skipped' });
                      await onRefresh();
                    }}
                  >
                    {skippedToday ? 'Skipped' : 'Skip'}
                  </button>
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={async () => {
                      await api.updateHabit(h.id, { status: h.status === 'paused' ? 'active' : 'paused' });
                      await onRefresh();
                    }}
                  >
                    {h.status === 'paused' ? 'Resume' : 'Pause'}
                  </button>
                  {!h.is_default && (
                    <button
                      className="btn btn-danger"
                      onClick={async () => {
                        await api.deleteHabit(h.id);
                        await onRefresh();
                      }}
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function SavingsGoalsSection({
  goals,
  records,
  onGoalsChanged,
}: {
  goals: SavingsGoal[];
  records: SavingsRecord[];
  onGoalsChanged: () => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [target, setTarget] = useState('');
  const [targetDate, setTargetDate] = useState('');

  async function addGoal(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !(Number(target) > 0)) return;
    await api.createGoal({
      name: name.trim(),
      target_amount: Number(target),
      target_date: targetDate ? `${targetDate}T00:00:00Z` : null,
    });
    setName('');
    setTarget('');
    setTargetDate('');
    await onGoalsChanged();
  }

  return (
    <div className="card">
      <h3 style={{ marginBottom: 10, fontSize: '1.1rem' }}>Savings Goals</h3>
      <form onSubmit={addGoal} style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 16 }}>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Goal Name (e.g. Emergency Fund, Laptop)"
          style={{ flex: 1, minWidth: 180, background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 8, padding: '8px 12px' }}
        />
        <input
          type="number"
          min="1"
          value={target}
          onChange={(e) => setTarget(e.target.value)}
          placeholder="Target ₹"
          style={{ width: 130, background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 8, padding: '8px 12px' }}
        />
        <input
          type="date"
          value={targetDate}
          onChange={(e) => setTargetDate(e.target.value)}
          style={{ background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 8, padding: '8px 12px' }}
        />
        <button className="btn btn-primary btn-sm">
          <Plus size={14} /> Add Goal
        </button>
      </form>

      <div className="grid-2" style={{ marginBottom: 0 }}>
        {goals.map((g) => {
          const tgt = Number(g.target_amount);
          const cur = Number(g.current_amount);
          const pct = tgt > 0 ? Math.min(100, Math.round((cur / tgt) * 100)) : 0;
          const goalRecs = records.filter((r) => r.goal_id === g.id);
          return (
            <div key={g.id} className="card" style={{ padding: 14 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong>{g.name}</strong>
                <button
                  className="btn btn-danger"
                  onClick={async () => {
                    await api.deleteGoal(g.id);
                    await onGoalsChanged();
                  }}
                >
                  <Trash2 size={14} />
                </button>
              </div>
              <div className="page-subtitle" style={{ marginTop: 6 }}>
                Saved: <strong className="text-income">{fmtMoney(cur)}</strong> / {fmtMoney(tgt)} ({pct}%) · Remaining:{' '}
                <strong>{fmtMoney(Math.max(0, tgt - cur))}</strong>
              </div>
              {g.target_date && (
                <div className="page-subtitle" style={{ fontSize: '0.75rem' }}>
                  Target Date: {new Date(g.target_date).toLocaleDateString()} · {goalRecs.length} linked record(s)
                </div>
              )}
              <div className="progress-track">
                <div className="progress-fill" style={{ width: `${pct}%`, background: 'var(--income)' }} />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

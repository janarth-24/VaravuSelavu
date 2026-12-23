import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { StatusBar } from 'expo-status-bar';
import * as FileSystem from 'expo-file-system';
import * as Notifications from 'expo-notifications';
import * as Sharing from 'expo-sharing';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { api, CloudSyncConfig, fmtMoney, restoreSession } from './src/api';
import type {
  Account,
  AccountType,
  AssetType,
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
} from './src/types';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

type Tab = 'dashboard' | 'transactions' | 'investments' | 'accounts';

const ASSET_TYPES: AssetType[] = ['stock', 'mutual_fund', 'etf', 'crypto', 'fd', 'gold', 'real_estate', 'other'];

export default function App() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [restoring, setRestoring] = useState(true);
  const [tab, setTab] = useState<Tab>('dashboard');
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [dashboard, setDashboard] = useState<DashboardSummary | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [investments, setInvestments] = useState<Investment[]>([]);
  const [budgets, setBudgets] = useState<Budget[]>([]);
  const [goals, setGoals] = useState<SavingsGoal[]>([]);

  const [txFilter, setTxFilter] = useState<'all' | TxType>('all');
  const [period, setPeriod] = useState<Period>('month');
  const [txSearch, setTxSearch] = useState('');
  const [txStartDate, setTxStartDate] = useState('');
  const [txEndDate, setTxEndDate] = useState('');
  const [dailyAlertOn, setDailyAlertOn] = useState(true);
  const [showTxModal, setShowTxModal] = useState(false);
  const [showInvModal, setShowInvModal] = useState(false);
  const [showAccModal, setShowAccModal] = useState(false);
  const [editAccTarget, setEditAccTarget] = useState<Account | null>(null);
  const [showBudgetModal, setShowBudgetModal] = useState(false);
  const [showGoalModal, setShowGoalModal] = useState(false);
  const [goalContribTarget, setGoalContribTarget] = useState<SavingsGoal | null>(null);
  const [tradeTarget, setTradeTarget] = useState<Investment | null>(null);
  const [returnsTarget, setReturnsTarget] = useState<Investment | null>(null);
  const [cloudCfg, setCloudCfg] = useState<CloudSyncConfig | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [showCloudModal, setShowCloudModal] = useState(false);

  const now = new Date();
  const month = now.getMonth() + 1;
  const year = now.getFullYear();

  const loadAll = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError(null);
    try {
      const [dash, accs, cats, txs, invs, bdgs, gls] = await Promise.all([
        api.getDashboard(period),
        api.listAccounts(),
        api.listCategories(),
        api.listTransactions({
          period,
          search: txSearch || undefined,
          start_date: txStartDate || undefined,
          end_date: txEndDate || undefined,
        }),
        api.listInvestments(),
        api.listBudgets(month, year),
        api.listGoals(),
      ]);
      setDashboard(dash);
      setAccounts(accs);
      setCategories(cats);
      setTransactions(txs);
      setInvestments(invs);
      setBudgets(bdgs);
      setGoals(gls);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Unable to load offline data');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [user, period, txSearch, txStartDate, txEndDate, month, year]);

  useEffect(() => {
    restoreSession().then((savedUser) => {
      if (savedUser) {
        setUser(savedUser);
      }
      setRestoring(false);
    });
    api.getCloudSyncStatus().then(setCloudCfg);
  }, []);

  useEffect(() => {
    if (!user) return;
    loadAll();
    (async () => {
      try {
        const pref = await AsyncStorage.getItem('vs_daily_alert_v1');
        if (pref === '0') {
          setDailyAlertOn(false);
          return;
        }
        if (Platform.OS === 'android') {
          await Notifications.setNotificationChannelAsync('daily-reminders', {
            name: 'Daily Reminders',
            importance: Notifications.AndroidImportance.DEFAULT,
          });
        }
        const perm = await Notifications.getPermissionsAsync();
        const status = perm.status === 'granted' ? 'granted' : (await Notifications.requestPermissionsAsync()).status;
        if (status === 'granted') {
          const existing = await Notifications.getAllScheduledNotificationsAsync();
          if (existing.length === 0) {
            await Notifications.scheduleNotificationAsync({
              content: {
                title: 'VaravuSelavu — Daily Reminder',
                body: "Don't forget to log today's income, expenses, and transfers!",
              },
              trigger: {
                type: Notifications.SchedulableTriggerInputTypes.DAILY,
                hour: 21,
                minute: 0,
              },
            });
          }
          await AsyncStorage.setItem('vs_daily_alert_v1', '1');
          setDailyAlertOn(true);
        } else {
          setDailyAlertOn(false);
        }
      } catch {
        // ignore notification setup error
      }
    })();
  }, [user, loadAll]);

  if (restoring) {
    return (
      <SafeAreaProvider>
        <SafeAreaView style={[styles.container, styles.center]}>
          <StatusBar style="light" />
          <ActivityIndicator size="large" color="#6366f1" />
        </SafeAreaView>
      </SafeAreaProvider>
    );
  }

  if (!user) {
    return (
      <SafeAreaProvider>
        <SafeAreaView style={styles.container}>
          <StatusBar style="light" />
          <MobileAuthScreen onAuthenticated={(u) => setUser(u)} />
        </SafeAreaView>
      </SafeAreaProvider>
    );
  }

  const onRefresh = () => {
    setRefreshing(true);
    loadAll();
  };

  const filteredTxs = txFilter === 'all' ? transactions : transactions.filter((t) => t.type === txFilter);

  async function toggleDailyNotification() {
    if (dailyAlertOn) {
      await Notifications.cancelAllScheduledNotificationsAsync();
      await AsyncStorage.setItem('vs_daily_alert_v1', '0');
      setDailyAlertOn(false);
      Alert.alert('Daily Alert Off', 'Daily transaction reminders have been turned off.');
      return;
    }
    const { status } = await Notifications.requestPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert('Permission Needed', 'Please allow notifications in your phone settings.');
      return;
    }
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('daily-reminders', {
        name: 'Daily Reminders',
        importance: Notifications.AndroidImportance.DEFAULT,
      });
    }
    await Notifications.cancelAllScheduledNotificationsAsync();
    await Notifications.scheduleNotificationAsync({
      content: {
        title: 'VaravuSelavu — Daily Reminder',
        body: "Don't forget to log today's income, expenses, and transfers!",
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DAILY,
        hour: 21,
        minute: 0,
      },
    });
    await AsyncStorage.setItem('vs_daily_alert_v1', '1');
    setDailyAlertOn(true);
    Alert.alert('Daily Alert Enabled', 'You will receive a daily reminder at 9:00 PM.');
  }

  async function exportCsvFile(filename: string, headers: string[], rows: (string | number)[][]) {
    const esc = (v: string | number) => {
      const s = String(v ?? '');
      return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const csv = [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\r\n');
    const path = `${FileSystem.documentDirectory}${filename}`;
    await FileSystem.writeAsStringAsync(path, csv, { encoding: FileSystem.EncodingType.UTF8 });
    if (await Sharing.isAvailableAsync()) {
      await Sharing.shareAsync(path, { mimeType: 'text/csv', dialogTitle: `Export ${filename}` });
    } else {
      Alert.alert('Saved', `CSV saved to ${path}`);
    }
  }

  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
        <StatusBar style="light" />

        <View style={styles.header}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Image
              source={require('./assets/icon.png')}
              style={{ width: 38, height: 38, borderRadius: 10 }}
            />
            <View>
              <Text style={styles.headerTitle}>VaravuSelavu</Text>
              <Text style={styles.headerSub}>வரவு செலவு · Hi, {user.full_name || user.email}</Text>
            </View>
          </View>
          <Pressable style={styles.primaryBtn} onPress={() => setShowTxModal(true)}>
            <Text style={styles.primaryBtnText}>+ Add</Text>
          </Pressable>
        </View>

        {error && (
          <View style={styles.errorBanner}>
            <Text style={styles.errorText}>{error}</Text>
          </View>
        )}

        {loading && !dashboard ? (
          <View style={styles.center}>
            <ActivityIndicator size="large" color="#6366f1" />
          </View>
        ) : (
          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#6366f1" />}
          >
            {tab === 'dashboard' && dashboard && (
              <>
                <View style={styles.pillRow}>
                  {(['day', 'week', 'month', 'year'] as const).map((p) => (
                    <Pressable
                      key={p}
                      style={[styles.pill, period === p && styles.pillActive]}
                      onPress={() => setPeriod(p)}
                    >
                      <Text style={[styles.pillText, period === p && styles.pillTextActive]}>
                        {p.toUpperCase()}
                      </Text>
                    </Pressable>
                  ))}
                </View>

                <View style={styles.card}>
                  <Text style={styles.label}>Net Worth</Text>
                  <Text style={styles.bigValue}>{fmtMoney(dashboard.net_worth)}</Text>
                  <View style={styles.rowBetween}>
                    <Text style={styles.muted}>Cash: {fmtMoney(dashboard.total_cash_balance)}</Text>
                    <Text style={styles.muted}>Portfolio: {fmtMoney(dashboard.portfolio_value)}</Text>
                  </View>
                  <View style={[styles.rowBetween, { marginTop: 6 }]}>
                    <Text style={styles.muted}>Carry Fwd: {fmtMoney(dashboard.carry_forward_balance)}</Text>
                    <Text style={styles.muted}>Closing: {fmtMoney(dashboard.closing_balance)}</Text>
                  </View>
                </View>

                <View style={styles.twoCol}>
                  <View style={[styles.card, styles.halfCard]}>
                    <Text style={styles.label}>Income ({period})</Text>
                    <Text style={[styles.statVal, styles.incomeText]}>{fmtMoney(dashboard.monthly_income)}</Text>
                  </View>
                  <View style={[styles.card, styles.halfCard]}>
                    <Text style={styles.label}>Expense ({period})</Text>
                    <Text style={[styles.statVal, styles.expenseText]}>{fmtMoney(dashboard.monthly_expense)}</Text>
                  </View>
                </View>

                <View style={styles.card}>
                  <Text style={styles.label}>Investments P&amp;L</Text>
                  <Text
                    style={[
                      styles.statVal,
                      Number(dashboard.unrealized_pnl) >= 0 ? styles.incomeText : styles.expenseText,
                    ]}
                  >
                    {fmtMoney(dashboard.unrealized_pnl)} ({dashboard.pnl_percent >= 0 ? '+' : ''}
                    {dashboard.pnl_percent}%)
                  </Text>
                  <Text style={styles.muted}>Invested: {fmtMoney(dashboard.total_invested)}</Text>
                </View>

                <Text style={styles.sectionTitle}>Recent Transactions</Text>
                {dashboard.recent_transactions.length === 0 ? (
                  <View style={styles.card}>
                    <Text style={styles.muted}>No transactions yet. Tap + Add above.</Text>
                  </View>
                ) : (
                  dashboard.recent_transactions.map((tx) => <TxRow key={tx.id} tx={tx} />)
                )}
              </>
            )}

            {tab === 'transactions' && (
              <>
                <View style={styles.rowBetween}>
                  <Text style={styles.sectionTitle}>Transactions</Text>
                  <Pressable
                    style={styles.secondaryBtn}
                    onPress={() =>
                      exportCsvFile(
                        'money-tracker-transactions.csv',
                        ['Date', 'Type', 'Category', 'Account', 'To Account', 'Amount', 'Notes'],
                        filteredTxs.map((tx) => [
                          new Date(tx.tx_date).toISOString().slice(0, 10),
                          tx.type,
                          tx.category_name || '',
                          tx.payment_method_name || '',
                          tx.to_payment_method_name || '',
                          tx.amount,
                          tx.notes || '',
                        ])
                      )
                    }
                  >
                    <Text style={styles.secondaryBtnText}>Download CSV</Text>
                  </Pressable>
                </View>

                <View style={styles.pillRow}>
                  {(['all', 'income', 'expense', 'transfer'] as const).map((t) => (
                    <Pressable
                      key={t}
                      style={[styles.pill, txFilter === t && styles.pillActive]}
                      onPress={() => setTxFilter(t)}
                    >
                      <Text style={[styles.pillText, txFilter === t && styles.pillTextActive]}>
                        {t.toUpperCase()}
                      </Text>
                    </Pressable>
                  ))}
                </View>

                <TextInput
                  style={styles.input}
                  placeholder="Search notes or category..."
                  placeholderTextColor="#64748b"
                  value={txSearch}
                  onChangeText={setTxSearch}
                />
                <View style={styles.twoCol}>
                  <TextInput
                    style={[styles.input, { flex: 1 }]}
                    placeholder="From (YYYY-MM-DD)"
                    placeholderTextColor="#64748b"
                    value={txStartDate}
                    onChangeText={setTxStartDate}
                  />
                  <TextInput
                    style={[styles.input, { flex: 1 }]}
                    placeholder="To (YYYY-MM-DD)"
                    placeholderTextColor="#64748b"
                    value={txEndDate}
                    onChangeText={setTxEndDate}
                  />
                </View>

                {filteredTxs.length === 0 ? (
                  <View style={styles.card}>
                    <Text style={styles.muted}>No matching transactions.</Text>
                  </View>
                ) : (
                  filteredTxs.map((tx) => (
                    <TxRow
                      key={tx.id}
                      tx={tx}
                      onDelete={() =>
                        Alert.alert('Delete Transaction', 'Reverse and delete this transaction?', [
                          { text: 'Cancel', style: 'cancel' },
                          {
                            text: 'Delete',
                            style: 'destructive',
                            onPress: async () => {
                              await api.deleteTransaction(tx.id);
                              await loadAll();
                            },
                          },
                        ])
                      }
                    />
                  ))
                )}
              </>
            )}

            {tab === 'investments' && (
              <>
                <View style={styles.rowBetween}>
                  <Text style={styles.sectionTitle}>Holdings ({investments.length})</Text>
                  <View style={styles.actionRow}>
                    <Pressable
                      style={styles.secondaryBtn}
                      onPress={() =>
                        exportCsvFile(
                          'money-tracker-investments.csv',
                          ['Name', 'Symbol', 'Type', 'Qty', 'Avg Buy', 'Current Price', 'Value', 'P&L', 'Return %'],
                          investments.map((inv) => [
                            inv.name,
                            inv.symbol || '',
                            inv.asset_type,
                            inv.quantity,
                            inv.avg_buy_price,
                            inv.current_price,
                            inv.current_value,
                            inv.unrealized_pnl,
                            inv.pnl_percent,
                          ])
                        )
                      }
                    >
                      <Text style={styles.secondaryBtnText}>CSV</Text>
                    </Pressable>
                    <Pressable style={styles.primaryBtn} onPress={() => setShowInvModal(true)}>
                      <Text style={styles.primaryBtnText}>+ Add Asset</Text>
                    </Pressable>
                  </View>
                </View>

                {investments.length === 0 ? (
                  <View style={styles.card}>
                    <Text style={styles.muted}>No investments added yet.</Text>
                  </View>
                ) : (
                  investments.map((inv) => {
                    const pos = Number(inv.unrealized_pnl) >= 0;
                    return (
                      <View key={inv.id} style={styles.card}>
                        <View style={styles.rowBetween}>
                          <Text style={styles.cardTitle}>
                            {inv.name} {inv.symbol ? `(${inv.symbol})` : ''}
                          </Text>
                          <Text style={styles.badge}>{inv.asset_type.replace('_', ' ')}</Text>
                        </View>
                        <View style={[styles.rowBetween, { marginTop: 8 }]}>
                          <Text style={styles.muted}>Qty: {Number(inv.quantity)}</Text>
                          <Text style={styles.cardTitle}>{fmtMoney(inv.current_value)}</Text>
                        </View>
                        <View style={[styles.rowBetween, { marginTop: 4 }]}>
                          <Text style={styles.muted}>Avg: {fmtMoney(inv.avg_buy_price)}</Text>
                          <Text style={pos ? styles.incomeText : styles.expenseText}>
                            {fmtMoney(inv.unrealized_pnl)} ({inv.pnl_percent >= 0 ? '+' : ''}
                            {inv.pnl_percent}%)
                          </Text>
                        </View>
                        <View style={[styles.actionRow, { marginTop: 12 }]}>
                          <Pressable style={styles.secondaryBtn} onPress={() => setTradeTarget(inv)}>
                            <Text style={styles.secondaryBtnText}>Buy / Sell</Text>
                          </Pressable>
                          <Pressable style={styles.secondaryBtn} onPress={() => setReturnsTarget(inv)}>
                            <Text style={styles.secondaryBtnText}>Returns / Price</Text>
                          </Pressable>
                          <Pressable
                            style={styles.dangerBtn}
                            onPress={() =>
                              Alert.alert('Delete Asset', `Delete ${inv.name}?`, [
                                { text: 'Cancel', style: 'cancel' },
                                {
                                  text: 'Delete',
                                  style: 'destructive',
                                  onPress: async () => {
                                    await api.deleteInvestment(inv.id);
                                    await loadAll();
                                  },
                                },
                              ])
                            }
                          >
                            <Text style={styles.dangerBtnText}>Delete</Text>
                          </Pressable>
                        </View>
                      </View>
                    );
                  })
                )}
              </>
            )}

            {tab === 'accounts' && (
              <>
                <View style={styles.rowBetween}>
                  <Text style={styles.sectionTitle}>Accounts</Text>
                  <Pressable
                    style={styles.primaryBtn}
                    onPress={() => {
                      setEditAccTarget(null);
                      setShowAccModal(true);
                    }}
                  >
                    <Text style={styles.primaryBtnText}>+ Add Account</Text>
                  </Pressable>
                </View>

                {accounts.map((acc) => (
                  <View key={acc.id} style={styles.card}>
                    <View style={styles.rowBetween}>
                      <Text style={styles.cardTitle}>{acc.name}</Text>
                      <Text style={styles.badge}>{acc.type}</Text>
                    </View>
                    <Text style={[styles.statVal, { marginTop: 6 }]}>{fmtMoney(acc.balance)}</Text>
                    <View style={[styles.actionRow, { marginTop: 12 }]}>
                      <Pressable
                        style={styles.secondaryBtn}
                        onPress={() => {
                          setEditAccTarget(acc);
                          setShowAccModal(true);
                        }}
                      >
                        <Text style={styles.secondaryBtnText}>Edit</Text>
                      </Pressable>
                      <Pressable
                        style={styles.dangerBtn}
                        onPress={() =>
                          Alert.alert('Delete Account', `Delete "${acc.name}"?`, [
                            { text: 'Cancel', style: 'cancel' },
                            {
                              text: 'Delete',
                              style: 'destructive',
                              onPress: async () => {
                                await api.deleteAccount(acc.id);
                                await loadAll();
                              },
                            },
                          ])
                        }
                      >
                        <Text style={styles.dangerBtnText}>Delete</Text>
                      </Pressable>
                    </View>
                  </View>
                ))}

                <View style={[styles.rowBetween, { marginTop: 14 }]}>
                  <Text style={styles.sectionTitle}>Monthly Budgets ({month}/{year})</Text>
                  <Pressable style={styles.secondaryBtn} onPress={() => setShowBudgetModal(true)}>
                    <Text style={styles.secondaryBtnText}>+ Set Budget</Text>
                  </Pressable>
                </View>

                {budgets.length === 0 ? (
                  <View style={styles.card}>
                    <Text style={styles.muted}>No budgets set for this month. Tap + Set Budget.</Text>
                  </View>
                ) : (
                  budgets.map((b) => {
                    const limit = Number(b.limit_amount);
                    const spent = Number(b.spent_amount);
                    const pct = limit > 0 ? Math.min(Math.round((spent / limit) * 100), 100) : 0;
                    const over = spent > limit;
                    return (
                      <View key={b.id} style={styles.card}>
                        <View style={styles.rowBetween}>
                          <Text style={styles.cardTitle}>{b.category_name}</Text>
                          <Pressable
                            style={styles.dangerBtn}
                            onPress={() =>
                              Alert.alert('Delete Budget', `Remove budget for ${b.category_name}?`, [
                                { text: 'Cancel', style: 'cancel' },
                                {
                                  text: 'Delete',
                                  style: 'destructive',
                                  onPress: async () => {
                                    await api.deleteBudget(b.id);
                                    await loadAll();
                                  },
                                },
                              ])
                            }
                          >
                            <Text style={styles.dangerBtnText}>Delete</Text>
                          </Pressable>
                        </View>
                        <Text style={[styles.muted, { marginTop: 6, color: over ? '#f43f5e' : '#94a3b8' }]}>
                          {fmtMoney(spent)} spent of {fmtMoney(limit)} ({limit > 0 ? Math.round((spent / limit) * 100) : 0}%)
                        </Text>
                        <View style={styles.progressTrack}>
                          <View
                            style={[
                              styles.progressFill,
                              { width: `${pct}%`, backgroundColor: over ? '#f43f5e' : '#10b981' },
                            ]}
                          />
                        </View>
                      </View>
                    );
                  })
                )}

                <View style={[styles.rowBetween, { marginTop: 14 }]}>
                  <Text style={styles.sectionTitle}>Savings Goals</Text>
                  <Pressable style={styles.secondaryBtn} onPress={() => setShowGoalModal(true)}>
                    <Text style={styles.secondaryBtnText}>+ New Goal</Text>
                  </Pressable>
                </View>

                {goals.length === 0 ? (
                  <View style={styles.card}>
                    <Text style={styles.muted}>No savings goals yet. Tap + New Goal.</Text>
                  </View>
                ) : (
                  goals.map((g) => {
                    const target = Number(g.target_amount);
                    const saved = Number(g.current_amount);
                    const pct = target > 0 ? Math.min(Math.round((saved / target) * 100), 100) : 0;
                    return (
                      <View key={g.id} style={styles.card}>
                        <View style={styles.rowBetween}>
                          <Text style={styles.cardTitle}>{g.name}</Text>
                          <View style={styles.actionRow}>
                            <Pressable style={styles.secondaryBtn} onPress={() => setGoalContribTarget(g)}>
                              <Text style={styles.secondaryBtnText}>+ Save</Text>
                            </Pressable>
                            <Pressable
                              style={styles.dangerBtn}
                              onPress={async () => {
                                await api.deleteGoal(g.id);
                                await loadAll();
                              }}
                            >
                              <Text style={styles.dangerBtnText}>Delete</Text>
                            </Pressable>
                          </View>
                        </View>
                        <Text style={[styles.muted, { marginTop: 6, color: '#10b981' }]}>
                          {fmtMoney(saved)} saved of {fmtMoney(target)} ({pct}%)
                        </Text>
                        <View style={styles.progressTrack}>
                          <View style={[styles.progressFill, { width: `${pct}%`, backgroundColor: '#10b981' }]} />
                        </View>
                      </View>
                    );
                  })
                )}

                <View style={[styles.card, { marginTop: 14 }]}>
                  <Text style={styles.label}>Website Cloud Sync</Text>
                  <Text style={[styles.muted, { marginTop: 4 }]}>
                    {cloudCfg
                      ? `Linked: ${cloudCfg.email}${cloudCfg.lastSyncAt ? ` · Last synced ${new Date(cloudCfg.lastSyncAt).toLocaleString()}` : ''}`
                      : 'Offline only. Link your Website account to sync accounts, transactions, investments & goals.'}
                  </Text>
                  <View style={[styles.actionRow, { marginTop: 12 }]}>
                    {cloudCfg ? (
                      <>
                        <Pressable
                          style={styles.primaryBtn}
                          disabled={syncing}
                          onPress={async () => {
                            setSyncing(true);
                            try {
                              const res = await api.syncWithCloud();
                              const updated = await api.getCloudSyncStatus();
                              setCloudCfg(updated);
                              await loadAll();
                              Alert.alert(
                                'Sync Complete',
                                `Uploaded ${res.pushed} item(s) and downloaded ${res.pulled} item(s).`
                              );
                            } catch (e: unknown) {
                              const msg = e instanceof Error ? e.message : 'Sync failed';
                              Alert.alert('Sync Failed', msg);
                              const updated = await api.getCloudSyncStatus();
                              setCloudCfg(updated);
                            } finally {
                              setSyncing(false);
                            }
                          }}
                        >
                          <Text style={styles.primaryBtnText}>{syncing ? 'Syncing...' : 'Sync Now'}</Text>
                        </Pressable>
                        <Pressable
                          style={styles.secondaryBtn}
                          onPress={async () => {
                            await api.disconnectCloudSync();
                            setCloudCfg(null);
                          }}
                        >
                          <Text style={styles.secondaryBtnText}>Unlink</Text>
                        </Pressable>
                      </>
                    ) : (
                      <Pressable style={styles.primaryBtn} onPress={() => setShowCloudModal(true)}>
                        <Text style={styles.primaryBtnText}>Sync with Website</Text>
                      </Pressable>
                    )}
                  </View>
                </View>

                <View style={[styles.card, { marginTop: 14 }]}>
                  <Text style={styles.label}>{user.full_name || user.email}</Text>
                  <Text style={[styles.muted, { marginTop: 4 }]}>
                    Offline Profile · Always Signed In ({user.email})
                  </Text>
                  <View style={[styles.actionRow, { marginTop: 12 }]}>
                    <Pressable
                      style={dailyAlertOn ? styles.primaryBtn : styles.secondaryBtn}
                      onPress={toggleDailyNotification}
                    >
                      <Text style={dailyAlertOn ? styles.primaryBtnText : styles.secondaryBtnText}>
                        {dailyAlertOn ? 'Daily 9 PM Alert: ON' : 'Daily 9 PM Alert: OFF'}
                      </Text>
                    </Pressable>
                    <Pressable
                      style={styles.secondaryBtn}
                      onPress={() =>
                        Alert.alert('Switch Profile', 'Sign out to switch or create another local profile?', [
                          { text: 'Cancel', style: 'cancel' },
                          {
                            text: 'Sign Out',
                            style: 'destructive',
                            onPress: async () => {
                              await api.logout();
                              setUser(null);
                            },
                          },
                        ])
                      }
                    >
                      <Text style={styles.secondaryBtnText}>Switch / Sign Out</Text>
                    </Pressable>
                  </View>
                </View>
              </>
            )}
          </ScrollView>
        )}

        <View style={styles.tabBar}>
          {(
            [
              ['dashboard', 'Home'],
              ['transactions', 'Cashflow'],
              ['investments', 'Invest'],
              ['accounts', 'Accounts'],
            ] as const
          ).map(([key, label]) => (
            <Pressable
              key={key}
              style={[styles.tabItem, tab === key && styles.tabItemActive]}
              onPress={() => setTab(key)}
            >
              <Text style={[styles.tabText, tab === key && styles.tabTextActive]}>{label}</Text>
            </Pressable>
          ))}
        </View>

        <AddTransactionModal
          visible={showTxModal}
          accounts={accounts}
          categories={categories}
          onCategoryCreated={(cat) => setCategories((prev) => [...prev, cat])}
          onClose={() => setShowTxModal(false)}
          onSaved={async () => {
            setShowTxModal(false);
            await loadAll();
          }}
        />

        <AccountModal
          visible={showAccModal}
          account={editAccTarget}
          onClose={() => {
            setShowAccModal(false);
            setEditAccTarget(null);
          }}
          onSaved={async () => {
            setShowAccModal(false);
            setEditAccTarget(null);
            await loadAll();
          }}
        />

        <AddInvestmentModal
          visible={showInvModal}
          accounts={accounts}
          onClose={() => setShowInvModal(false)}
          onSaved={async () => {
            setShowInvModal(false);
            await loadAll();
          }}
        />

        <SetBudgetModal
          visible={showBudgetModal}
          categories={categories.filter((c) => c.type === 'expense')}
          month={month}
          year={year}
          onClose={() => setShowBudgetModal(false)}
          onSaved={async () => {
            setShowBudgetModal(false);
            await loadAll();
          }}
        />

        <NewGoalModal
          visible={showGoalModal}
          onClose={() => setShowGoalModal(false)}
          onSaved={async () => {
            setShowGoalModal(false);
            await loadAll();
          }}
        />

        {goalContribTarget && (
          <ContributeGoalModal
            goal={goalContribTarget}
            accounts={accounts}
            onClose={() => setGoalContribTarget(null)}
            onSaved={async () => {
              setGoalContribTarget(null);
              await loadAll();
            }}
          />
        )}

        {tradeTarget && (
          <TradeInvestmentModal
            investment={tradeTarget}
            accounts={accounts}
            onClose={() => setTradeTarget(null)}
            onSaved={async () => {
              setTradeTarget(null);
              await loadAll();
            }}
          />
        )}

        {returnsTarget && (
          <UpdateReturnsModal
            investment={returnsTarget}
            onClose={() => setReturnsTarget(null)}
            onSaved={async () => {
              setReturnsTarget(null);
              await loadAll();
            }}
          />
        )}

        {showCloudModal && (
          <CloudSyncModal
            defaultEmail={user.email}
            defaultName={user.full_name || ''}
            onClose={() => setShowCloudModal(false)}
            onSynced={async (res) => {
              setShowCloudModal(false);
              const updated = await api.getCloudSyncStatus();
              setCloudCfg(updated);
              await loadAll();
              Alert.alert(
                'Website Sync Complete',
                `Uploaded ${res.pushed} item(s) and downloaded ${res.pulled} item(s).`
              );
            }}
          />
        )}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

function CloudSyncModal({
  defaultEmail,
  defaultName,
  onClose,
  onSynced,
}: {
  defaultEmail: string;
  defaultName: string;
  onClose: () => void;
  onSynced: (res: { pushed: number; pulled: number; lastSyncAt: string }) => Promise<void>;
}) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState(defaultEmail);
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState(defaultName);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function submit() {
    if (!email.trim() || !password) {
      setErr('Please enter your Website email and password');
      return;
    }
    setErr(null);
    setBusy(true);
    try {
      const res = await api.connectCloudAndSync({
        email: email.trim(),
        password,
        fullName: fullName.trim() || undefined,
        mode,
      });
      await onSynced(res);
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Unable to sync with website');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal visible transparent animationType="slide" onRequestClose={() => {}}>
      <View style={styles.modalOverlay}>
        <View style={styles.modalBox}>
          <Text style={styles.sectionTitle}>Sync with Website</Text>
          <Text style={[styles.muted, { marginTop: 4, marginBottom: 12 }]}>
            Sign in (or create) your Website account once to sync all offline data with varavu-selavu-sigma.vercel.app.
          </Text>
          <View style={styles.pillRow}>
            <Pressable style={[styles.pill, mode === 'login' && styles.pillActive]} onPress={() => setMode('login')}>
              <Text style={[styles.pillText, mode === 'login' && styles.pillTextActive]}>SIGN IN</Text>
            </Pressable>
            <Pressable style={[styles.pill, mode === 'register' && styles.pillActive]} onPress={() => setMode('register')}>
              <Text style={[styles.pillText, mode === 'register' && styles.pillTextActive]}>CREATE ACCOUNT</Text>
            </Pressable>
          </View>
          {err && (
            <View style={[styles.errorBanner, { marginHorizontal: 0, marginBottom: 10 }]}>
              <Text style={styles.errorText}>{err}</Text>
            </View>
          )}
          {mode === 'register' && (
            <TextInput
              style={[styles.input, { marginBottom: 10 }]}
              placeholder="Full Name (optional)"
              placeholderTextColor="#64748b"
              value={fullName}
              onChangeText={setFullName}
            />
          )}
          <TextInput
            style={[styles.input, { marginBottom: 10 }]}
            placeholder="Website Login ID / Email"
            placeholderTextColor="#64748b"
            autoCapitalize="none"
            value={email}
            onChangeText={setEmail}
          />
          <TextInput
            style={[styles.input, { marginBottom: 14 }]}
            placeholder="Password"
            placeholderTextColor="#64748b"
            secureTextEntry
            value={password}
            onChangeText={setPassword}
          />
          <View style={styles.actionRow}>
            <Pressable style={styles.secondaryBtn} onPress={onClose} disabled={busy}>
              <Text style={styles.secondaryBtnText}>Cancel</Text>
            </Pressable>
            <Pressable style={styles.primaryBtn} onPress={submit} disabled={busy}>
              <Text style={styles.primaryBtnText}>{busy ? 'Syncing...' : 'Connect & Sync'}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

function MobileAuthScreen({ onAuthenticated }: { onAuthenticated: (user: AuthUser) => void }) {
  const [mode, setMode] = useState<'quick' | 'login' | 'register'>('quick');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    setErr(null);
    if (mode === 'quick') {
      if (!fullName.trim()) {
        setErr('Please enter your name');
        return;
      }
    } else if (!email.trim() || !password) {
      setErr('Please enter Login ID and password');
      return;
    }
    setBusy(true);
    try {
      const res =
        mode === 'quick'
          ? await api.quickSetup(fullName.trim(), email.trim() || undefined)
          : mode === 'login'
            ? await api.login({ email: email.trim(), password })
            : await api.register({ email: email.trim(), password, full_name: fullName.trim() || undefined });
      onAuthenticated(res.user);
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Authentication failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={{ flex: 1, justifyContent: 'center', padding: 20 }}>
      <View style={styles.card}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 14 }}>
          <Image
            source={require('./assets/icon.png')}
            style={{ width: 46, height: 46, borderRadius: 12 }}
          />
          <View style={{ flex: 1 }}>
            <Text style={styles.headerTitle}>VaravuSelavu</Text>
            <Text style={styles.headerSub}>
              {mode === 'quick' ? 'வரவு செலவு · One-Time Login' : 'வரவு செலவு · Local Profile'}
            </Text>
          </View>
        </View>

        {mode === 'quick' ? (
          <Text style={[styles.muted, { marginBottom: 14 }]}>
            Enter your name once to start. You will stay signed in offline on this phone.
          </Text>
        ) : (
          <View style={styles.pillRow}>
            <Pressable style={[styles.pill, mode === 'login' && styles.pillActive]} onPress={() => setMode('login')}>
              <Text style={[styles.pillText, mode === 'login' && styles.pillTextActive]}>SIGN IN</Text>
            </Pressable>
            <Pressable
              style={[styles.pill, mode === 'register' && styles.pillActive]}
              onPress={() => setMode('register')}
            >
              <Text style={[styles.pillText, mode === 'register' && styles.pillTextActive]}>CREATE ACCOUNT</Text>
            </Pressable>
          </View>
        )}

        {err && (
          <View style={[styles.errorBanner, { marginHorizontal: 0, marginBottom: 10 }]}>
            <Text style={styles.errorText}>{err}</Text>
          </View>
        )}

        {(mode === 'quick' || mode === 'register') && (
          <TextInput
            style={[styles.input, { marginBottom: 10 }]}
            placeholder={mode === 'quick' ? 'Your Name (e.g. Janarthanan)' : 'Full Name (optional)'}
            placeholderTextColor="#64748b"
            value={fullName}
            onChangeText={setFullName}
          />
        )}
        <TextInput
          style={[styles.input, { marginBottom: mode === 'quick' ? 16 : 10 }]}
          placeholder={mode === 'quick' ? 'Email / Phone (optional)' : 'Login ID / Email'}
          placeholderTextColor="#64748b"
          autoCapitalize="none"
          value={email}
          onChangeText={setEmail}
        />
        {mode !== 'quick' && (
          <TextInput
            style={[styles.input, { marginBottom: 16 }]}
            placeholder="Password"
            placeholderTextColor="#64748b"
            secureTextEntry
            value={password}
            onChangeText={setPassword}
          />
        )}
        <Pressable style={[styles.primaryBtn, { alignItems: 'center' }]} onPress={submit} disabled={busy}>
          <Text style={styles.primaryBtnText}>
            {busy ? 'Please wait...' : mode === 'quick' ? 'Continue (One-Time Setup)' : mode === 'login' ? 'Sign In' : 'Create Account'}
          </Text>
        </Pressable>

        <Pressable
          style={{ marginTop: 14, alignItems: 'center' }}
          onPress={() => {
            setErr(null);
            setMode(mode === 'quick' ? 'login' : 'quick');
          }}
        >
          <Text style={styles.muted}>
            {mode === 'quick' ? 'Have a password account? Sign In' : '← Back to One-Time Login'}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

function TxRow({ tx, onDelete }: { tx: Transaction; onDelete?: () => void }) {
  const colorStyle =
    tx.type === 'income' ? styles.incomeText : tx.type === 'expense' ? styles.expenseText : styles.transferText;
  const prefix = tx.type === 'income' ? '+' : tx.type === 'expense' ? '-' : '';
  return (
    <View style={styles.card}>
      <View style={styles.rowBetween}>
        <View style={{ flex: 1, marginRight: 8 }}>
          <Text style={styles.cardTitle}>
            {tx.type === 'transfer'
              ? `${tx.payment_method_name || '?'} → ${tx.to_payment_method_name || '?'}`
              : tx.category_name || 'Transaction'}
          </Text>
          <Text style={styles.muted}>
            {tx.payment_method_name || ''} · {new Date(tx.tx_date).toLocaleDateString()}
            {tx.notes ? ` · ${tx.notes}` : ''}
          </Text>
        </View>
        <View style={{ alignItems: 'flex-end', gap: 6 }}>
          <Text style={[styles.statVal, colorStyle]}>
            {prefix}
            {fmtMoney(tx.amount)}
          </Text>
          {onDelete && (
            <Pressable style={styles.dangerBtn} onPress={onDelete}>
              <Text style={styles.dangerBtnText}>Delete</Text>
            </Pressable>
          )}
        </View>
      </View>
    </View>
  );
}

function AddTransactionModal({
  visible,
  accounts,
  categories,
  onCategoryCreated,
  onClose,
  onSaved,
}: {
  visible: boolean;
  accounts: Account[];
  categories: Category[];
  onCategoryCreated: (cat: Category) => void;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [type, setType] = useState<TxType>('expense');
  const [amount, setAmount] = useState('');
  const [accountId, setAccountId] = useState('');
  const [toAccountId, setToAccountId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [notes, setNotes] = useState('');
  const [showNewCat, setShowNewCat] = useState(false);
  const [newCatName, setNewCatName] = useState('');

  useEffect(() => {
    if (accounts.length > 0 && !accountId) setAccountId(accounts[0].id);
    if (accounts.length > 1 && !toAccountId) setToAccountId(accounts[1].id);
  }, [accounts, accountId, toAccountId]);

  const matchingCats = categories.filter((c) => c.type === (type === 'income' ? 'income' : 'expense'));
  useEffect(() => {
    if (!matchingCats.some((c) => c.id === categoryId)) {
      setCategoryId(matchingCats[0]?.id || '');
    }
  }, [type, categories, categoryId]);

  async function addCategory() {
    if (!newCatName.trim() || type === 'transfer') return;
    const created = await api.createCategory({
      name: newCatName.trim(),
      type: type === 'income' ? 'income' : 'expense',
    });
    onCategoryCreated(created);
    setCategoryId(created.id);
    setNewCatName('');
    setShowNewCat(false);
  }

  async function save() {
    if (!amount || Number(amount) <= 0 || !accountId) return;
    await api.createTransaction({
      amount: Number(amount),
      type,
      category_id: type === 'transfer' ? null : categoryId || null,
      payment_method_id: accountId,
      to_payment_method_id: type === 'transfer' ? toAccountId : null,
      tx_date: new Date().toISOString(),
      notes: notes || undefined,
    });
    setAmount('');
    setNotes('');
    await onSaved();
  }

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.modalOverlay}>
        <View style={styles.modalBox}>
          <Text style={styles.sectionTitle}>New Transaction</Text>
          <View style={styles.pillRow}>
            {(['expense', 'income', 'transfer'] as const).map((t) => (
              <Pressable key={t} style={[styles.pill, type === t && styles.pillActive]} onPress={() => setType(t)}>
                <Text style={[styles.pillText, type === t && styles.pillTextActive]}>{t.toUpperCase()}</Text>
              </Pressable>
            ))}
          </View>
          <TextInput
            style={styles.input}
            placeholder="Amount (₹)"
            placeholderTextColor="#64748b"
            keyboardType="numeric"
            value={amount}
            onChangeText={setAmount}
          />
          <Text style={[styles.label, { marginTop: 12 }]}>
            {type === 'transfer' ? 'From Account' : 'Account'}
          </Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginVertical: 6 }}>
            {accounts.map((a) => (
              <Pressable
                key={a.id}
                style={[styles.pill, accountId === a.id && styles.pillActive, { marginRight: 6 }]}
                onPress={() => setAccountId(a.id)}
              >
                <Text style={[styles.pillText, accountId === a.id && styles.pillTextActive]}>{a.name}</Text>
              </Pressable>
            ))}
          </ScrollView>

          {type === 'transfer' ? (
            <>
              <Text style={styles.label}>To Account</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginVertical: 6 }}>
                {accounts.map((a) => (
                  <Pressable
                    key={a.id}
                    style={[styles.pill, toAccountId === a.id && styles.pillActive, { marginRight: 6 }]}
                    onPress={() => setToAccountId(a.id)}
                  >
                    <Text style={[styles.pillText, toAccountId === a.id && styles.pillTextActive]}>{a.name}</Text>
                  </Pressable>
                ))}
              </ScrollView>
            </>
          ) : (
            <>
              <View style={[styles.rowBetween, { marginTop: 6 }]}>
                <Text style={styles.label}>Category ({type})</Text>
                <Pressable onPress={() => setShowNewCat((v) => !v)}>
                  <Text style={{ color: '#818cf8', fontSize: 13, fontWeight: '700' }}>
                    {showNewCat ? 'Close' : '+ New Category'}
                  </Text>
                </Pressable>
              </View>
              {showNewCat && (
                <View style={[styles.twoCol, { marginTop: 6 }]}>
                  <TextInput
                    style={[styles.input, { flex: 1 }]}
                    placeholder={`New ${type} category`}
                    placeholderTextColor="#64748b"
                    value={newCatName}
                    onChangeText={setNewCatName}
                  />
                  <Pressable style={styles.primaryBtn} onPress={addCategory}>
                    <Text style={styles.primaryBtnText}>Add</Text>
                  </Pressable>
                </View>
              )}
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginVertical: 6 }}>
                {matchingCats.map((c) => (
                  <Pressable
                    key={c.id}
                    style={[styles.pill, categoryId === c.id && styles.pillActive, { marginRight: 6 }]}
                    onPress={() => setCategoryId(c.id)}
                  >
                    <Text style={[styles.pillText, categoryId === c.id && styles.pillTextActive]}>{c.name}</Text>
                  </Pressable>
                ))}
              </ScrollView>
            </>
          )}

          <TextInput
            style={[styles.input, { marginTop: 8 }]}
            placeholder="Notes (optional)"
            placeholderTextColor="#64748b"
            value={notes}
            onChangeText={setNotes}
          />
          <View style={[styles.rowBetween, { marginTop: 18 }]}>
            <Pressable style={styles.secondaryBtn} onPress={onClose}>
              <Text style={styles.secondaryBtnText}>Cancel</Text>
            </Pressable>
            <Pressable style={styles.primaryBtn} onPress={save}>
              <Text style={styles.primaryBtnText}>Save</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

function AccountModal({
  visible,
  account,
  onClose,
  onSaved,
}: {
  visible: boolean;
  account?: Account | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [type, setType] = useState<AccountType>('bank');
  const [balance, setBalance] = useState('0');

  useEffect(() => {
    if (account) {
      setName(account.name);
      setType(account.type);
      setBalance(String(account.balance));
    } else {
      setName('');
      setType('bank');
      setBalance('0');
    }
  }, [account, visible]);

  async function save() {
    if (!name.trim()) return;
    if (account) {
      await api.updateAccount(account.id, { name: name.trim(), type, balance: Number(balance || 0) });
    } else {
      await api.createAccount({ name: name.trim(), type, balance: Number(balance || 0) });
    }
    await onSaved();
  }

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.modalOverlay}>
        <View style={styles.modalBox}>
          <Text style={styles.sectionTitle}>{account ? 'Edit Account' : 'Add Account'}</Text>
          <TextInput
            style={styles.input}
            placeholder="Account Name"
            placeholderTextColor="#64748b"
            value={name}
            onChangeText={setName}
          />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginVertical: 10 }}>
            {(['bank', 'cash', 'upi', 'card', 'wallet'] as const).map((t) => (
              <Pressable
                key={t}
                style={[styles.pill, type === t && styles.pillActive, { marginRight: 6 }]}
                onPress={() => setType(t)}
              >
                <Text style={[styles.pillText, type === t && styles.pillTextActive]}>{t.toUpperCase()}</Text>
              </Pressable>
            ))}
          </ScrollView>
          <TextInput
            style={styles.input}
            placeholder={account ? 'Current Balance (₹)' : 'Opening Balance (₹)'}
            placeholderTextColor="#64748b"
            keyboardType="numeric"
            value={balance}
            onChangeText={setBalance}
          />
          <View style={[styles.rowBetween, { marginTop: 18 }]}>
            <Pressable style={styles.secondaryBtn} onPress={onClose}>
              <Text style={styles.secondaryBtnText}>Cancel</Text>
            </Pressable>
            <Pressable style={styles.primaryBtn} onPress={save}>
              <Text style={styles.primaryBtnText}>{account ? 'Save Changes' : 'Create'}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

function SetBudgetModal({
  visible,
  categories,
  month,
  year,
  onClose,
  onSaved,
}: {
  visible: boolean;
  categories: Category[];
  month: number;
  year: number;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [categoryId, setCategoryId] = useState('');
  const [limit, setLimit] = useState('');

  useEffect(() => {
    if (categories.length > 0 && !categoryId) setCategoryId(categories[0].id);
  }, [categories, categoryId]);

  async function save() {
    if (!categoryId || !limit || Number(limit) <= 0) return;
    await api.upsertBudget({ category_id: categoryId, limit_amount: Number(limit), month, year });
    setLimit('');
    await onSaved();
  }

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.modalOverlay}>
        <View style={styles.modalBox}>
          <Text style={styles.sectionTitle}>Set Monthly Budget ({month}/{year})</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginVertical: 10 }}>
            {categories.map((c) => (
              <Pressable
                key={c.id}
                style={[styles.pill, categoryId === c.id && styles.pillActive, { marginRight: 6 }]}
                onPress={() => setCategoryId(c.id)}
              >
                <Text style={[styles.pillText, categoryId === c.id && styles.pillTextActive]}>{c.name}</Text>
              </Pressable>
            ))}
          </ScrollView>
          <TextInput
            style={styles.input}
            placeholder="Monthly Limit (₹)"
            placeholderTextColor="#64748b"
            keyboardType="numeric"
            value={limit}
            onChangeText={setLimit}
          />
          <View style={[styles.rowBetween, { marginTop: 18 }]}>
            <Pressable style={styles.secondaryBtn} onPress={onClose}>
              <Text style={styles.secondaryBtnText}>Cancel</Text>
            </Pressable>
            <Pressable style={styles.primaryBtn} onPress={save}>
              <Text style={styles.primaryBtnText}>Save Budget</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

function AddInvestmentModal({
  visible,
  accounts,
  onClose,
  onSaved,
}: {
  visible: boolean;
  accounts: Account[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [symbol, setSymbol] = useState('');
  const [assetType, setAssetType] = useState<AssetType>('stock');
  const [quantity, setQuantity] = useState('1');
  const [price, setPrice] = useState('');
  const [returnsAmount, setReturnsAmount] = useState('');
  const [accountId, setAccountId] = useState<string | null>(null);

  async function save() {
    if (!name.trim() || !price) return;
    await api.createInvestment({
      name: name.trim(),
      symbol: symbol.trim() || undefined,
      asset_type: assetType,
      quantity: Number(quantity || 0),
      avg_buy_price: Number(price),
      returns_amount: returnsAmount !== '' ? Number(returnsAmount) : undefined,
      payment_method_id: accountId,
    });
    setName('');
    setSymbol('');
    setPrice('');
    setReturnsAmount('');
    await onSaved();
  }

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.modalOverlay}>
        <View style={styles.modalBox}>
          <Text style={styles.sectionTitle}>Add Investment</Text>
          <TextInput
            style={styles.input}
            placeholder="Asset Name (e.g. Nifty 50)"
            placeholderTextColor="#64748b"
            value={name}
            onChangeText={setName}
          />
          <TextInput
            style={[styles.input, { marginTop: 8 }]}
            placeholder="Symbol (optional)"
            placeholderTextColor="#64748b"
            value={symbol}
            onChangeText={setSymbol}
          />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginVertical: 10 }}>
            {ASSET_TYPES.map((t) => (
              <Pressable
                key={t}
                style={[styles.pill, assetType === t && styles.pillActive, { marginRight: 6 }]}
                onPress={() => setAssetType(t)}
              >
                <Text style={[styles.pillText, assetType === t && styles.pillTextActive]}>
                  {t.replace('_', ' ').toUpperCase()}
                </Text>
              </Pressable>
            ))}
          </ScrollView>
          <TextInput
            style={styles.input}
            placeholder="Quantity"
            placeholderTextColor="#64748b"
            keyboardType="numeric"
            value={quantity}
            onChangeText={setQuantity}
          />
          <TextInput
            style={[styles.input, { marginTop: 8 }]}
            placeholder="Buy Price per Unit (₹)"
            placeholderTextColor="#64748b"
            keyboardType="numeric"
            value={price}
            onChangeText={setPrice}
          />
          <TextInput
            style={[styles.input, { marginTop: 8 }]}
            placeholder="Returns Amount (optional, + or -)"
            placeholderTextColor="#64748b"
            keyboardType="numeric"
            value={returnsAmount}
            onChangeText={setReturnsAmount}
          />
          <Text style={[styles.label, { marginTop: 10 }]}>Debit Account (optional)</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginVertical: 6 }}>
            <Pressable
              style={[styles.pill, accountId === null && styles.pillActive, { marginRight: 6 }]}
              onPress={() => setAccountId(null)}
            >
              <Text style={[styles.pillText, accountId === null && styles.pillTextActive]}>NONE</Text>
            </Pressable>
            {accounts.map((a) => (
              <Pressable
                key={a.id}
                style={[styles.pill, accountId === a.id && styles.pillActive, { marginRight: 6 }]}
                onPress={() => setAccountId(a.id)}
              >
                <Text style={[styles.pillText, accountId === a.id && styles.pillTextActive]}>{a.name}</Text>
              </Pressable>
            ))}
          </ScrollView>
          <View style={[styles.rowBetween, { marginTop: 16 }]}>
            <Pressable style={styles.secondaryBtn} onPress={onClose}>
              <Text style={styles.secondaryBtnText}>Cancel</Text>
            </Pressable>
            <Pressable style={styles.primaryBtn} onPress={save}>
              <Text style={styles.primaryBtnText}>Save</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

function TradeInvestmentModal({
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
  const [amount, setAmount] = useState('');
  const [accountId, setAccountId] = useState<string | null>(accounts[0]?.id || null);

  async function save() {
    await api.recordInvestmentTx({
      investment_id: investment.id,
      payment_method_id: accountId,
      action,
      quantity: action === 'dividend' ? 0 : Number(quantity),
      price_per_unit: action === 'dividend' ? 0 : Number(price),
      total_amount: action === 'dividend' ? Number(amount) : undefined,
      tx_date: new Date().toISOString(),
    });
    await onSaved();
  }

  return (
    <Modal visible animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.modalOverlay}>
        <View style={styles.modalBox}>
          <Text style={styles.sectionTitle}>{investment.name}</Text>
          <View style={styles.pillRow}>
            {(['buy', 'sell', 'dividend'] as const).map((a) => (
              <Pressable key={a} style={[styles.pill, action === a && styles.pillActive]} onPress={() => setAction(a)}>
                <Text style={[styles.pillText, action === a && styles.pillTextActive]}>{a.toUpperCase()}</Text>
              </Pressable>
            ))}
          </View>
          {action === 'dividend' ? (
            <TextInput
              style={styles.input}
              placeholder="Dividend Amount (₹)"
              placeholderTextColor="#64748b"
              keyboardType="numeric"
              value={amount}
              onChangeText={setAmount}
            />
          ) : (
            <>
              <TextInput
                style={styles.input}
                placeholder="Quantity"
                placeholderTextColor="#64748b"
                keyboardType="numeric"
                value={quantity}
                onChangeText={setQuantity}
              />
              <TextInput
                style={[styles.input, { marginTop: 8 }]}
                placeholder="Price per Unit (₹)"
                placeholderTextColor="#64748b"
                keyboardType="numeric"
                value={price}
                onChangeText={setPrice}
              />
            </>
          )}
          <View style={[styles.rowBetween, { marginTop: 18 }]}>
            <Pressable style={styles.secondaryBtn} onPress={onClose}>
              <Text style={styles.secondaryBtnText}>Cancel</Text>
            </Pressable>
            <Pressable style={styles.primaryBtn} onPress={save}>
              <Text style={styles.primaryBtnText}>Confirm</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

function UpdateReturnsModal({
  investment,
  onClose,
  onSaved,
}: {
  investment: Investment;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [mode, setMode] = useState<'returns' | 'price'>('returns');
  const [returnsAmount, setReturnsAmount] = useState(String(investment.unrealized_pnl));
  const [price, setPrice] = useState(String(investment.current_price));

  async function save() {
    await api.updateInvestment(
      investment.id,
      mode === 'returns' ? { returns_amount: Number(returnsAmount || 0) } : { current_price: Number(price || 0) }
    );
    await onSaved();
  }

  return (
    <Modal visible animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.modalOverlay}>
        <View style={styles.modalBox}>
          <Text style={styles.sectionTitle}>Update Returns — {investment.name}</Text>
          <View style={styles.pillRow}>
            <Pressable style={[styles.pill, mode === 'returns' && styles.pillActive]} onPress={() => setMode('returns')}>
              <Text style={[styles.pillText, mode === 'returns' && styles.pillTextActive]}>RETURNS AMOUNT</Text>
            </Pressable>
            <Pressable style={[styles.pill, mode === 'price' && styles.pillActive]} onPress={() => setMode('price')}>
              <Text style={[styles.pillText, mode === 'price' && styles.pillTextActive]}>MARKET PRICE</Text>
            </Pressable>
          </View>
          <TextInput
            style={styles.input}
            placeholder={mode === 'returns' ? 'Returns Amount (+ or -)' : 'Current Market Price (₹)'}
            placeholderTextColor="#64748b"
            keyboardType="numeric"
            value={mode === 'returns' ? returnsAmount : price}
            onChangeText={mode === 'returns' ? setReturnsAmount : setPrice}
          />
          <View style={[styles.rowBetween, { marginTop: 18 }]}>
            <Pressable style={styles.secondaryBtn} onPress={onClose}>
              <Text style={styles.secondaryBtnText}>Cancel</Text>
            </Pressable>
            <Pressable style={styles.primaryBtn} onPress={save}>
              <Text style={styles.primaryBtnText}>Save</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

function NewGoalModal({
  visible,
  onClose,
  onSaved,
}: {
  visible: boolean;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [target, setTarget] = useState('');
  const [saved, setSaved] = useState('0');

  async function save() {
    if (!name.trim() || !target) return;
    await api.createGoal({ name: name.trim(), target_amount: Number(target), current_amount: Number(saved || 0) });
    setName('');
    setTarget('');
    setSaved('0');
    await onSaved();
  }

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.modalOverlay}>
        <View style={styles.modalBox}>
          <Text style={styles.sectionTitle}>New Savings Goal</Text>
          <TextInput
            style={styles.input}
            placeholder="Goal Name (Emergency Fund, Bike...)"
            placeholderTextColor="#64748b"
            value={name}
            onChangeText={setName}
          />
          <TextInput
            style={[styles.input, { marginTop: 8 }]}
            placeholder="Target Amount (₹)"
            placeholderTextColor="#64748b"
            keyboardType="numeric"
            value={target}
            onChangeText={setTarget}
          />
          <TextInput
            style={[styles.input, { marginTop: 8 }]}
            placeholder="Already Saved (₹)"
            placeholderTextColor="#64748b"
            keyboardType="numeric"
            value={saved}
            onChangeText={setSaved}
          />
          <View style={[styles.rowBetween, { marginTop: 18 }]}>
            <Pressable style={styles.secondaryBtn} onPress={onClose}>
              <Text style={styles.secondaryBtnText}>Cancel</Text>
            </Pressable>
            <Pressable style={styles.primaryBtn} onPress={save}>
              <Text style={styles.primaryBtnText}>Create Goal</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

function ContributeGoalModal({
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
  const [accountId, setAccountId] = useState<string | null>(accounts[0]?.id || null);

  async function save() {
    if (!amount || Number(amount) <= 0) return;
    await api.contributeGoal(goal.id, { amount: Number(amount), payment_method_id: accountId });
    await onSaved();
  }

  return (
    <Modal visible={true} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.modalOverlay}>
        <View style={styles.modalBox}>
          <Text style={styles.sectionTitle}>Add Savings — {goal.name}</Text>
          <TextInput
            style={styles.input}
            placeholder="Amount (₹)"
            placeholderTextColor="#64748b"
            keyboardType="numeric"
            value={amount}
            onChangeText={setAmount}
          />
          <Text style={[styles.label, { marginTop: 10 }]}>Debit Account (optional)</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginVertical: 6 }}>
            <Pressable
              style={[styles.pill, accountId === null && styles.pillActive, { marginRight: 6 }]}
              onPress={() => setAccountId(null)}
            >
              <Text style={[styles.pillText, accountId === null && styles.pillTextActive]}>TRACK ONLY</Text>
            </Pressable>
            {accounts.map((a) => (
              <Pressable
                key={a.id}
                style={[styles.pill, accountId === a.id && styles.pillActive, { marginRight: 6 }]}
                onPress={() => setAccountId(a.id)}
              >
                <Text style={[styles.pillText, accountId === a.id && styles.pillTextActive]}>{a.name}</Text>
              </Pressable>
            ))}
          </ScrollView>
          <View style={[styles.rowBetween, { marginTop: 18 }]}>
            <Pressable style={styles.secondaryBtn} onPress={onClose}>
              <Text style={styles.secondaryBtnText}>Cancel</Text>
            </Pressable>
            <Pressable style={styles.primaryBtn} onPress={save}>
              <Text style={styles.primaryBtnText}>Add Savings</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0b0f19' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#26314a',
    backgroundColor: '#131a2a',
  },
  headerTitle: { color: '#f1f5f9', fontSize: 21, fontWeight: '800' },
  headerSub: { color: '#94a3b8', fontSize: 13, marginTop: 2 },
  scroll: { flex: 1 },
  scrollContent: { padding: 16, gap: 14, paddingBottom: 28 },
  card: {
    backgroundColor: '#131a2a',
    borderWidth: 1,
    borderColor: '#26314a',
    borderRadius: 16,
    padding: 16,
  },
  twoCol: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  halfCard: { flex: 1 },
  actionRow: { flexDirection: 'row', gap: 10, flexWrap: 'wrap' },
  label: { color: '#94a3b8', fontSize: 13, fontWeight: '600' },
  bigValue: { color: '#f1f5f9', fontSize: 30, fontWeight: '800', marginVertical: 6 },
  statVal: { color: '#f1f5f9', fontSize: 18, fontWeight: '700', marginTop: 4 },
  cardTitle: { color: '#f1f5f9', fontSize: 16, fontWeight: '700' },
  muted: { color: '#94a3b8', fontSize: 13 },
  sectionTitle: { color: '#f1f5f9', fontSize: 18, fontWeight: '700', marginBottom: 6 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  incomeText: { color: '#10b981' },
  expenseText: { color: '#f43f5e' },
  transferText: { color: '#38bdf8' },
  badge: {
    color: '#a5b4fc',
    backgroundColor: '#1a2338',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'capitalize',
  },
  primaryBtn: { backgroundColor: '#6366f1', paddingHorizontal: 18, paddingVertical: 11, borderRadius: 12 },
  primaryBtnText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  secondaryBtn: {
    backgroundColor: '#1a2338',
    borderWidth: 1,
    borderColor: '#26314a',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
  },
  secondaryBtnText: { color: '#f1f5f9', fontWeight: '600', fontSize: 14 },
  dangerBtn: {
    backgroundColor: 'rgba(244, 63, 94, 0.16)',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
  },
  dangerBtnText: { color: '#fda4af', fontWeight: '700', fontSize: 14 },
  pillRow: { flexDirection: 'row', gap: 8, marginBottom: 10, flexWrap: 'wrap' },
  pill: { backgroundColor: '#1a2338', paddingHorizontal: 14, paddingVertical: 9, borderRadius: 999 },
  pillActive: { backgroundColor: '#6366f1' },
  pillText: { color: '#94a3b8', fontSize: 13, fontWeight: '700' },
  pillTextActive: { color: '#fff' },
  tabBar: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderTopColor: '#26314a',
    backgroundColor: '#131a2a',
    paddingVertical: 10,
    paddingHorizontal: 8,
    gap: 6,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    borderRadius: 12,
  },
  tabItemActive: { backgroundColor: 'rgba(99, 102, 241, 0.18)' },
  tabText: { color: '#94a3b8', fontSize: 15, fontWeight: '700' },
  tabTextActive: { color: '#a5b4fc', fontWeight: '800' },
  progressTrack: {
    width: '100%',
    height: 8,
    backgroundColor: '#0b0f19',
    borderRadius: 999,
    overflow: 'hidden',
    marginTop: 8,
  },
  progressFill: { height: '100%', borderRadius: 999 },
  errorBanner: { backgroundColor: 'rgba(244,63,94,0.18)', padding: 12, marginHorizontal: 16, marginTop: 10, borderRadius: 12 },
  errorText: { color: '#fda4af', fontSize: 13 },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.75)', justifyContent: 'center', padding: 18 },
  modalBox: { backgroundColor: '#131a2a', borderRadius: 18, padding: 20, borderWidth: 1, borderColor: '#26314a' },
  input: {
    backgroundColor: '#0b0f19',
    borderWidth: 1,
    borderColor: '#26314a',
    borderRadius: 12,
    padding: 12,
    fontSize: 15,
    color: '#f1f5f9',
  },
});

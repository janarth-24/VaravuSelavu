import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  BackHandler,
  Image,
  KeyboardAvoidingView,
  Linking,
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
import * as Print from 'expo-print';
import * as SecureStore from 'expo-secure-store';
import * as Sharing from 'expo-sharing';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { api, AutoIncomeRule, CloudSyncConfig, fmtMoney, restoreSession } from './src/api';
import { MobileSmartSavingsHub } from './src/SmartSavingsHub';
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

type Tab = 'dashboard' | 'transactions' | 'investments' | 'savings' | 'accounts';

const ASSET_TYPES: AssetType[] = ['stock', 'mutual_fund', 'sip', 'etf', 'crypto', 'fd', 'gold', 'real_estate', 'other'];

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
  const [bills, setBills] = useState<BillReminder[]>([]);
  const [lang, setLang] = useState<'en' | 'ta'>('en');
  const [appPin, setAppPin] = useState<string | null>(null);
  const [pinLocked, setPinLocked] = useState(false);
  const [showPinModal, setShowPinModal] = useState(false);
  const [showBillModal, setShowBillModal] = useState(false);
  const [showRestoreModal, setShowRestoreModal] = useState(false);
  const [dismissedSipPrompt, setDismissedSipPrompt] = useState(false);
  const [debts, setDebts] = useState<Debt[]>([]);
  const [hideBalances, setHideBalances] = useState(false);
  const [quickText, setQuickText] = useState('');
  const [quickBusy, setQuickBusy] = useState(false);
  const [showCalendarModal, setShowCalendarModal] = useState(false);
  const [showDebtModal, setShowDebtModal] = useState(false);
  const [settleDebtTarget, setSettleDebtTarget] = useState<Debt | null>(null);
  const [defaultInvType, setDefaultInvType] = useState<AssetType>('stock');
  const [autoIncomes, setAutoIncomes] = useState<AutoIncomeRule[]>([]);
  const [autoBillIds, setAutoBillIds] = useState<string[]>([]);
  const [autoSipIds, setAutoSipIds] = useState<string[]>([]);
  const [autoLogs, setAutoLogs] = useState<string[]>([]);
  const [showAutoIncomeModal, setShowAutoIncomeModal] = useState(false);
  const [showGuideModal, setShowGuideModal] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [defaultTxType, setDefaultTxType] = useState<TxType>('expense');
  const [txVisibleCount, setTxVisibleCount] = useState(50);

  function showToast(msg: string) {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 2600);
  }

  const [txFilter, setTxFilter] = useState<'all' | TxType>('all');
  const [txPeriod, setTxPeriod] = useState<'all' | Period>('all');
  const [period, setPeriod] = useState<Period>('month');
  const [showSettingsModal, setShowSettingsModal] = useState(false);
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
  const [emis, setEmis] = useState<EmiItem[]>([]);
  const [showEmiModal, setShowEmiModal] = useState(false);
  const [editTxTarget, setEditTxTarget] = useState<Transaction | null>(null);
  const syncingRef = useRef(false);
  const syncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const now = new Date();
  const month = now.getMonth() + 1;
  const year = now.getFullYear();

  const loadAll = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError(null);
    try {
      const [dash, accs, cats, txs, invs, bdgs, gls, bls, dbts, aIncs, aBills, aSips, emiList] = await Promise.all([
        api.getDashboard(period),
        api.listAccounts(),
        api.listCategories(),
        api.listTransactions({
          period: txPeriod === 'all' ? undefined : txPeriod,
          search: txSearch || undefined,
          start_date: txStartDate || undefined,
          end_date: txEndDate || undefined,
        }),
        api.listInvestments(),
        api.listBudgets(month, year),
        api.listGoals(),
        api.listBills(),
        api.listDebts(),
        api.listAutoIncomes(),
        api.getAutoBillIds(),
        api.getAutoSipIds(),
        api.listEmis(),
      ]);
      setDashboard(dash);
      setAccounts(accs);
      setCategories(cats);
      setTransactions(txs);
      setInvestments(invs);
      setBudgets(bdgs);
      setGoals(gls);
      setBills(bls);
      setDebts(dbts);
      setAutoIncomes(aIncs);
      setAutoBillIds(aBills);
      setAutoSipIds(aSips);
      setEmis(emiList);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Unable to load offline data');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [user, period, txPeriod, txSearch, txStartDate, txEndDate, month, year]);

  useEffect(() => {
    restoreSession().then((savedUser) => {
      if (savedUser) {
        setUser(savedUser);
      }
      setRestoring(false);
    });
    api.getCloudSyncStatus().then(setCloudCfg);
    AsyncStorage.getItem('vs_app_lang_v1').then((l) => {
      if (l === 'ta' || l === 'en') setLang(l);
    });
    (async () => {
      try {
        let p = await SecureStore.getItemAsync('vs_app_pin_v1');
        if (!p) {
          const legacy = await AsyncStorage.getItem('vs_app_pin_v1');
          if (legacy && legacy.length === 4) {
            await SecureStore.setItemAsync('vs_app_pin_v1', legacy);
            await AsyncStorage.removeItem('vs_app_pin_v1');
            p = legacy;
          }
        }
        if (p && p.length === 4) {
          setAppPin(p);
          setPinLocked(true);
        }
      } catch {
        // Ignore SecureStore read errors
      }
    })();
    AsyncStorage.getItem('vs_seen_guide_v1').then((seen) => {
      if (seen !== '1') setShowGuideModal(true);
    });
  }, []);

  useEffect(() => {
    if (!user) {
      setDashboard(null);
      setAccounts([]);
      setCategories([]);
      setTransactions([]);
      setInvestments([]);
      setBudgets([]);
      setGoals([]);
      setBills([]);
      setDebts([]);
      setEmis([]);
      setAutoIncomes([]);
      setAutoLogs([]);
      setCloudCfg(null);
      setTab('dashboard');
      setError(null);
      return;
    }
    (async () => {
      try {
        const logs = await api.runDailyAutomations();
        if (logs.length > 0) setAutoLogs(logs);
      } catch {
        // ignore automation error
      }
      await loadAll();
      if (cloudCfg) {
        api
          .syncWithCloud()
          .then(async () => {
            const updated = await api.getCloudSyncStatus();
            setCloudCfg(updated);
            await loadAll();
          })
          .catch(() => {});
      }
    })();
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

  // Simultaneous two-way cloud sync on foreground return + debounced auto-sync after local changes
  const runSilentSync = useCallback(async (reloadAfter = true) => {
    if (!user || !cloudCfg || syncingRef.current) return;
    syncingRef.current = true;
    try {
      await api.syncWithCloud();
      const updated = await api.getCloudSyncStatus();
      setCloudCfg(updated);
      if (reloadAfter) await loadAll();
    } catch {
      // Ignore offline/network errors during background sync
    } finally {
      syncingRef.current = false;
    }
  }, [user, cloudCfg, loadAll]);

  useEffect(() => {
    if (!user || !cloudCfg) return;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') runSilentSync(true);
    });
    return () => sub.remove();
  }, [user, cloudCfg, runSilentSync]);

  // Android gesture / hardware back button navigation across tabs and modals
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (showTxModal) { setShowTxModal(false); setEditTxTarget(null); return true; }
      if (showAccModal) { setShowAccModal(false); setEditAccTarget(null); return true; }
      if (showBudgetModal) { setShowBudgetModal(false); return true; }
      if (showGoalModal) { setShowGoalModal(false); return true; }
      if (goalContribTarget) { setGoalContribTarget(null); return true; }
      if (tradeTarget) { setTradeTarget(null); return true; }
      if (returnsTarget) { setReturnsTarget(null); return true; }
      if (showCloudModal) { setShowCloudModal(false); return true; }
      if (showPinModal) { setShowPinModal(false); return true; }
      if (showBillModal) { setShowBillModal(false); return true; }
      if (showEmiModal) { setShowEmiModal(false); return true; }
      if (showRestoreModal) { setShowRestoreModal(false); return true; }
      if (showCalendarModal) { setShowCalendarModal(false); return true; }
      if (showSettingsModal) { setShowSettingsModal(false); return true; }
      if (showGuideModal) { setShowGuideModal(false); return true; }
      if (tab !== 'dashboard') { setTab('dashboard'); return true; }
      return false;
    });
    return () => sub.remove();
  }, [
    tab, showTxModal, showAccModal, showBudgetModal, showGoalModal,
    goalContribTarget, tradeTarget, returnsTarget, showCloudModal,
    showPinModal, showBillModal, showEmiModal, showRestoreModal, showCalendarModal, showSettingsModal, showGuideModal,
  ]);

  useEffect(() => {
    if (!user || !cloudCfg || syncingRef.current) return;
    if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
    syncTimerRef.current = setTimeout(() => {
      runSilentSync(false);
    }, 2500);
    return () => {
      if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
    };
  }, [user, cloudCfg, transactions.length, accounts.length, investments.length, goals.length, bills.length, budgets.length, emis.length, runSilentSync]);

  // Schedule 9:00 AM reminders 1-day-before and on due-date for unpaid Bills & active EMIs
  useEffect(() => {
    if (!user || !dailyAlertOn) return;
    (async () => {
      try {
        const perm = await Notifications.getPermissionsAsync();
        if (perm.status !== 'granted') return;
        const nowMs = Date.now();
        const items: { key: string; title: string; dueStr: string; amount: string }[] = [];
        for (const b of bills) {
          if (b.is_paid_this_month) continue;
          const dueStr =
            b.next_due_date ||
            `${year}-${String(month).padStart(2, '0')}-${String(Math.min(b.due_day, 28)).padStart(2, '0')}`;
          items.push({ key: `bill-${b.id}`, title: b.title, dueStr, amount: b.amount });
        }
        for (const e of emis) {
          if (e.months_paid >= e.months_total) continue;
          items.push({ key: `emi-${e.id}`, title: `${e.loan_name} EMI`, dueStr: e.next_due_date, amount: e.monthly_amount });
        }
        const existing = await Notifications.getAllScheduledNotificationsAsync();
        const existingTags = new Set(existing.map((n) => String((n.content.data as Record<string, unknown> | undefined)?.vsTag || '')));
        for (const it of items) {
          for (const [daysBefore, label] of [
            [1, 'tomorrow'],
            [0, 'today'],
          ] as const) {
            const tag = `${it.key}-${it.dueStr}-${daysBefore}`;
            if (existingTags.has(tag)) continue;
            const fire = new Date(`${it.dueStr}T09:00:00`);
            fire.setDate(fire.getDate() - daysBefore);
            if (fire.getTime() > nowMs) {
              await Notifications.scheduleNotificationAsync({
                content: {
                  title: `VaravuSelavu Reminder (${label})`,
                  body: `${it.title}: ${fmtMoney(it.amount)} due ${label}.`,
                  data: { vsTag: tag },
                },
                trigger: {
                  type: Notifications.SchedulableTriggerInputTypes.DATE,
                  date: fire,
                },
              });
            }
          }
        }
      } catch {
        // Ignore notification scheduling errors
      }
    })();
  }, [user, dailyAlertOn, bills, emis, month, year]);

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

  if (appPin && pinLocked) {
    return (
      <SafeAreaProvider>
        <SafeAreaView style={styles.container}>
          <StatusBar style="light" />
          <PinLockScreen expectedPin={appPin} onUnlock={() => setPinLocked(false)} />
        </SafeAreaView>
      </SafeAreaProvider>
    );
  }

  const t = (en: string, ta: string) => (lang === 'ta' ? ta : en);

  async function toggleLanguage() {
    const next = lang === 'en' ? 'ta' : 'en';
    setLang(next);
    await AsyncStorage.setItem('vs_app_lang_v1', next);
  }

  async function exportOfflineBackup() {
    try {
      const json = await api.exportOfflineBackupJson();
      const filename = `VaravuSelavu-backup-${new Date().toISOString().slice(0, 10)}.json`;
      const path = `${FileSystem.documentDirectory}${filename}`;
      await FileSystem.writeAsStringAsync(path, json, { encoding: FileSystem.EncodingType.UTF8 });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(path, { mimeType: 'application/json', dialogTitle: 'Save VaravuSelavu Backup' });
      } else {
        Alert.alert('Backup Saved', `Saved to: ${path}`);
      }
    } catch (e: unknown) {
      Alert.alert('Backup Failed', e instanceof Error ? e.message : 'Unable to export backup');
    }
  }

  const onRefresh = async () => {
    setRefreshing(true);
    if (cloudCfg) {
      await runSilentSync(false);
    }
    await loadAll();
  };

  const filteredTxs = transactions.filter((t) => {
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
      <SafeAreaView style={styles.container} edges={['top', 'bottom', 'left', 'right']}>
        <StatusBar style="light" />

        <View style={styles.header}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1, minWidth: 0, marginRight: 8 }}>
            <Image
              source={require('./assets/icon.png')}
              style={{ width: 36, height: 36, borderRadius: 10 }}
            />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.headerTitle} numberOfLines={1}>VaravuSelavu</Text>
              <Text style={styles.headerSub} numberOfLines={1} ellipsizeMode="tail">
                வரவு செலவு · Hi, {user.full_name || user.email}
              </Text>
            </View>
          </View>
          <View style={styles.actionRow}>
            <Pressable
              style={[styles.secondaryBtn, { paddingHorizontal: 10, paddingVertical: 8 }]}
              onPress={() => setShowGuideModal(true)}
              accessibilityLabel="App Guide"
            >
              <Ionicons name="help-circle-outline" size={18} color="#CBD5E1" />
            </Pressable>
            <Pressable
              style={[styles.secondaryBtn, { paddingHorizontal: 10, paddingVertical: 8 }]}
              onPress={() => setHideBalances((v) => !v)}
              accessibilityLabel={hideBalances ? 'Show balances' : 'Hide balances'}
            >
              <Ionicons name={hideBalances ? 'eye-outline' : 'eye-off-outline'} size={18} color="#CBD5E1" />
            </Pressable>
            <Pressable
              style={[styles.secondaryBtn, { paddingHorizontal: 10, paddingVertical: 8 }]}
              onPress={() => setShowSettingsModal(true)}
              accessibilityLabel="Settings"
            >
              <Ionicons name="settings-outline" size={18} color="#CBD5E1" />
            </Pressable>
            <Pressable style={styles.primaryBtn} onPress={() => setShowTxModal(true)}>
              <Text style={styles.primaryBtnText}>+ Add</Text>
            </Pressable>
          </View>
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

                <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                  <Pressable
                    style={styles.secondaryBtn}
                    onPress={() => {
                      setDefaultTxType('expense');
                      setShowTxModal(true);
                    }}
                  >
                    <Text style={styles.secondaryBtnText}>+ Expense</Text>
                  </Pressable>
                  <Pressable
                    style={styles.secondaryBtn}
                    onPress={() => {
                      setDefaultTxType('income');
                      setShowTxModal(true);
                    }}
                  >
                    <Text style={styles.secondaryBtnText}>+ Income</Text>
                  </Pressable>
                  <Pressable
                    style={styles.secondaryBtn}
                    onPress={() => {
                      setDefaultTxType('transfer');
                      setShowTxModal(true);
                    }}
                  >
                    <Text style={styles.secondaryBtnText}>⇄ Transfer</Text>
                  </Pressable>
                  <Pressable style={styles.primaryBtn} onPress={() => setTab('savings')}>
                    <Text style={styles.primaryBtnText}>Savings Hub</Text>
                  </Pressable>
                </View>

                <View style={styles.card}>
                  <Text style={styles.label}>{t('Smart Quick Add', 'விரைவு பதிவு')}</Text>
                  <View style={[styles.actionRow, { marginTop: 8 }]}>
                    <TextInput
                      style={[styles.input, { flex: 1 }]}
                      placeholder='e.g. "Spent 250 food via UPI"'
                      placeholderTextColor="#64748b"
                      value={quickText}
                      onChangeText={setQuickText}
                    />
                    <Pressable
                      style={styles.primaryBtn}
                      disabled={quickBusy}
                      onPress={async () => {
                        if (!quickText.trim()) return;
                        setQuickBusy(true);
                        try {
                          const p = await api.parseTransactionText(quickText);
                          if (!p.amount || !(p.amount > 0) || !p.payment_method_id) {
                            Alert.alert('Try Again', 'Include an amount, e.g. "Tea 30 cash"');
                            return;
                          }
                          await api.createTransaction({
                            amount: p.amount,
                            type: p.type,
                            category_id: p.category_id,
                            payment_method_id: p.payment_method_id,
                            tx_date: new Date().toISOString(),
                            notes: p.notes,
                          });
                          setQuickText('');
                          await loadAll();
                          showToast(`Saved ${fmtMoney(p.amount)}`);
                        } finally {
                          setQuickBusy(false);
                        }
                      }}
                    >
                      <Text style={styles.primaryBtnText}>{quickBusy ? '...' : 'Add'}</Text>
                    </Pressable>
                  </View>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 8 }}>
                    <View style={{ flexDirection: 'row', gap: 6 }}>
                      {['Tea 30 cash', 'Petrol 200 upi', 'Groceries 500 upi'].map((preset) => (
                        <Pressable
                          key={preset}
                          style={styles.pill}
                          onPress={() => setQuickText(preset)}
                        >
                          <Text style={styles.pillText}>+ {preset}</Text>
                        </Pressable>
                      ))}
                    </View>
                  </ScrollView>
                </View>

                {autoLogs.length > 0 && (
                  <View style={[styles.card, { borderColor: '#00B894' }]}>
                    <Text style={{ color: '#00B894', fontWeight: '700', fontSize: 13 }}>
                      Auto-Logged Today: {autoLogs.join(' · ')}
                    </Text>
                  </View>
                )}

                {(accounts.some((a) => a.type !== 'card' && Number(a.balance) < 1000) ||
                  debts.some((d) => Number(d.remaining_amount) > 0 && d.due_date && (new Date(d.due_date).getTime() - Date.now()) / 86400000 <= 3) ||
                  investments.some((i) => i.asset_type === 'fd' && i.maturity_date && (new Date(i.maturity_date).getTime() - Date.now()) / 86400000 <= 3)) && (
                  <View style={[styles.card, { borderColor: '#FFB547' }]}>
                    <Text style={{ color: '#b45309', fontWeight: '700', fontSize: 13 }}>
                      Smart Alerts:{' '}
                      {[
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
                    </Text>
                  </View>
                )}

                {budgets.some((b) => Number(b.limit_amount) > 0 && Number(b.spent_amount) / Number(b.limit_amount) >= 0.8) && (
                  <View style={[styles.card, { borderColor: '#f43f5e' }]}>
                    <Text style={{ color: '#f43f5e', fontWeight: '700', fontSize: 13 }}>
                      Budget Alert:{' '}
                      {budgets
                        .filter((b) => Number(b.limit_amount) > 0 && Number(b.spent_amount) / Number(b.limit_amount) >= 0.8)
                        .map((b) => `${b.category_name} (${Math.round((Number(b.spent_amount) / Number(b.limit_amount)) * 100)}%)`)
                        .join(', ')}
                    </Text>
                  </View>
                )}

                <View style={[styles.card, { borderColor: 'rgba(124, 92, 255, 0.45)', backgroundColor: '#131C31' }]}>
                  <Text style={styles.label}>{t('Net Worth', 'மொத்த சொத்து')}</Text>
                  <Text style={styles.bigValue}>{hideBalances ? '₹••••••' : fmtMoney(dashboard.net_worth)}</Text>
                  <View style={styles.rowBetween}>
                    <Text style={styles.muted}>{t('Cash', 'ரொக்கம்')}: {hideBalances ? '••••' : fmtMoney(dashboard.total_cash_balance)}</Text>
                    <Text style={styles.muted}>{t('Portfolio', 'முதலீடு')}: {hideBalances ? '••••' : fmtMoney(dashboard.portfolio_value)}</Text>
                  </View>
                  <View style={[styles.rowBetween, { marginTop: 6 }]}>
                    <Text style={styles.muted}>{t('Carry Fwd', 'முன் இருப்பு')}: {hideBalances ? '••••' : fmtMoney(dashboard.carry_forward_balance)}</Text>
                    <Text style={styles.muted}>
                      Safe/day:{' '}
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
                    </Text>
                  </View>
                </View>

                <View style={styles.twoCol}>
                  <View style={[styles.card, styles.halfCard]}>
                    <Text style={styles.label}>{t('Income', 'வரவு')} ({period})</Text>
                    <Text style={[styles.statVal, styles.incomeText]}>{fmtMoney(dashboard.monthly_income)}</Text>
                  </View>
                  <View style={[styles.card, styles.halfCard]}>
                    <Text style={styles.label}>{t('Expense', 'செலவு')} ({period})</Text>
                    <Text style={[styles.statVal, styles.expenseText]}>{fmtMoney(dashboard.monthly_expense)}</Text>
                  </View>
                </View>

                {(() => {
                  const expMap: Record<string, number> = {};
                  let totalExp = 0;
                  for (const tx of transactions) {
                    if (tx.type !== 'expense') continue;
                    const amt = Number(tx.amount || 0);
                    const name = tx.category_name || 'Other Expense';
                    expMap[name] = (expMap[name] || 0) + amt;
                    totalExp += amt;
                  }
                  const topCats = Object.entries(expMap)
                    .sort((a, b) => b[1] - a[1])
                    .slice(0, 5);
                  if (topCats.length === 0) return null;
                  const barColors = ['#f43f5e', '#f59e0b', '#6366f1', '#10b981', '#06b6d4'];
                  return (
                    <View style={styles.card}>
                      <Text style={styles.sectionTitle}>{t('Top Spending Breakdown', 'முக்கிய செலவுகள்')}</Text>
                      {topCats.map(([name, amt], idx) => {
                        const pct = totalExp > 0 ? Math.round((amt / totalExp) * 100) : 0;
                        return (
                          <View key={name} style={{ marginTop: 10 }}>
                            <View style={styles.rowBetween}>
                              <Text style={styles.cardTitle}>{name}</Text>
                              <Text style={styles.muted}>
                                {fmtMoney(amt)} ({pct}%)
                              </Text>
                            </View>
                            <View style={styles.progressTrack}>
                              <View
                                style={[
                                  styles.progressFill,
                                  { width: `${pct}%`, backgroundColor: barColors[idx % barColors.length] },
                                ]}
                              />
                            </View>
                          </View>
                        );
                      })}
                    </View>
                  );
                })()}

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
                  dashboard.recent_transactions.map((tx) => (
                    <TxRow
                      key={tx.id}
                      tx={tx}
                      onEdit={() => {
                        setEditTxTarget(tx);
                        setShowTxModal(true);
                      }}
                      onDelete={() =>
                        Alert.alert('Delete Transaction', 'Reverse and delete this transaction?', [
                          { text: 'Cancel', style: 'cancel' },
                          {
                            text: 'Delete',
                            style: 'destructive',
                            onPress: async () => {
                              await api.deleteTransaction(tx.id);
                              await loadAll();
                              showToast('Transaction deleted');
                            },
                          },
                        ])
                      }
                    />
                  ))
                )}
              </>
            )}

            {tab === 'transactions' && (
              <>
                <View style={styles.rowBetween}>
                  <Text style={styles.sectionTitle}>Transactions</Text>
                  <View style={styles.actionRow}>
                    <Pressable style={styles.secondaryBtn} onPress={() => setShowCalendarModal(true)}>
                      <Text style={styles.secondaryBtnText}>Calendar</Text>
                    </Pressable>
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
                      <Text style={styles.secondaryBtnText}>CSV</Text>
                    </Pressable>
                    <Pressable
                      style={styles.secondaryBtn}
                      onPress={async () => {
                        try {
                          const rows = filteredTxs
                            .slice(0, 150)
                            .map(
                              (tx) =>
                                `<tr><td>${new Date(tx.tx_date).toISOString().slice(0, 10)}</td><td>${tx.type}</td><td>${tx.category_name || '—'}</td><td>${tx.notes || '—'}</td><td style="text-align:right">${tx.type === 'income' ? '+' : '-'}${fmtMoney(tx.amount)}</td></tr>`
                            )
                            .join('');
                          const html = `<html><body style="font-family:sans-serif;padding:24px;color:#111827"><h2>VaravuSelavu Financial Statement</h2><p>${user.full_name || user.email} · ${new Date().toLocaleDateString('en-IN')}</p>${dashboard ? `<p><b>Net Worth:</b> ${fmtMoney(dashboard.net_worth)} | <b>Income:</b> ${fmtMoney(dashboard.monthly_income)} | <b>Expenses:</b> ${fmtMoney(dashboard.monthly_expense)}</p>` : ''}<table style="width:100%;border-collapse:collapse;margin-top:12px"><thead><tr><th align="left">Date</th><th align="left">Type</th><th align="left">Category</th><th align="left">Notes</th><th align="right">Amount</th></tr></thead><tbody>${rows}</tbody></table></body></html>`;
                          const { uri } = await Print.printToFileAsync({ html });
                          await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: 'Save VaravuSelavu PDF' });
                        } catch (e: unknown) {
                          Alert.alert('PDF Export Error', e instanceof Error ? e.message : 'Unable to create PDF');
                        }
                      }}
                    >
                      <Text style={styles.secondaryBtnText}>PDF</Text>
                    </Pressable>
                  </View>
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

                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 6 }}>
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    {(['all', 'day', 'week', 'month', 'year'] as const).map((p) => (
                      <Pressable
                        key={p}
                        style={[styles.pill, txPeriod === p && styles.pillActive]}
                        onPress={() => setTxPeriod(p)}
                      >
                        <Text style={[styles.pillText, txPeriod === p && styles.pillTextActive]}>
                          {p === 'all' ? 'ALL TIME' : p.toUpperCase()}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                </ScrollView>

                <TextInput
                  style={styles.input}
                  placeholder="Search notes, category, account or amount..."
                  placeholderTextColor="#64748b"
                  value={txSearch}
                  onChangeText={setTxSearch}
                />
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginVertical: 4 }}>
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    <Pressable
                      style={styles.pill}
                      onPress={() => {
                        const today = new Date().toISOString().slice(0, 10);
                        setTxStartDate(today);
                        setTxEndDate(today);
                      }}
                    >
                      <Text style={styles.pillText}>Today</Text>
                    </Pressable>
                    <Pressable
                      style={styles.pill}
                      onPress={() => {
                        const end = new Date();
                        const start = new Date();
                        start.setDate(end.getDate() - 6);
                        setTxStartDate(start.toISOString().slice(0, 10));
                        setTxEndDate(end.toISOString().slice(0, 10));
                      }}
                    >
                      <Text style={styles.pillText}>Last 7 Days</Text>
                    </Pressable>
                    <Pressable
                      style={styles.pill}
                      onPress={() => {
                        const nowD = new Date();
                        const start = new Date(nowD.getFullYear(), nowD.getMonth(), 1);
                        setTxStartDate(start.toISOString().slice(0, 10));
                        setTxEndDate(nowD.toISOString().slice(0, 10));
                      }}
                    >
                      <Text style={styles.pillText}>This Month</Text>
                    </Pressable>
                    <Pressable
                      style={styles.pill}
                      onPress={() => {
                        setShowCalendarModal(true);
                      }}
                    >
                      <Text style={styles.pillText}>Pick on Calendar</Text>
                    </Pressable>
                    {(txSearch || txStartDate || txEndDate) && (
                      <Pressable
                        style={[styles.pill, { borderWidth: 1, borderColor: '#f43f5e' }]}
                        onPress={() => {
                          setTxSearch('');
                          setTxStartDate('');
                          setTxEndDate('');
                        }}
                      >
                        <Text style={[styles.pillText, { color: '#fda4af' }]}>Clear</Text>
                      </Pressable>
                    )}
                  </View>
                </ScrollView>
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
                  filteredTxs.slice(0, txVisibleCount).map((tx) => (
                    <TxRow
                      key={tx.id}
                      tx={tx}
                      onEdit={() => {
                        setEditTxTarget(tx);
                        setShowTxModal(true);
                      }}
                      onDelete={() =>
                        Alert.alert('Delete Transaction', 'Reverse and delete this transaction?', [
                          { text: 'Cancel', style: 'cancel' },
                          {
                            text: 'Delete',
                            style: 'destructive',
                            onPress: async () => {
                              await api.deleteTransaction(tx.id);
                              await loadAll();
                              showToast('Transaction deleted');
                            },
                          },
                        ])
                      }
                    />
                  ))
                )}
                {filteredTxs.length > txVisibleCount && (
                  <Pressable
                    style={[styles.secondaryBtn, { alignItems: 'center' }]}
                    onPress={() => setTxVisibleCount((c) => c + 50)}
                  >
                    <Text style={styles.secondaryBtnText}>
                      Load More ({filteredTxs.length - txVisibleCount} remaining)
                    </Text>
                  </Pressable>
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

                {investments.some((i) => i.asset_type === 'sip' && i.sip_day) && (
                  <View style={[styles.card, { borderColor: '#6366f1' }]}>
                    <Text style={{ color: '#818cf8', fontWeight: '700', fontSize: 13 }}>
                      Active Monthly SIPs:{' '}
                      {investments.filter((i) => i.asset_type === 'sip' && i.sip_day).length} SIP(s) ·{' '}
                      {fmtMoney(
                        investments
                          .filter((i) => i.asset_type === 'sip' && i.sip_day)
                          .reduce((s, i) => s + Number(i.sip_amount || i.avg_buy_price || 0), 0)
                      )}
                      /mo
                    </Text>
                  </View>
                )}

                {investments.length > 0 && (() => {
                  const totalVal = investments.reduce((s, i) => s + Number(i.current_value || 0), 0);
                  if (totalVal <= 0) return null;
                  const byType: Record<string, number> = {};
                  for (const i of investments) {
                    byType[i.asset_type] = (byType[i.asset_type] || 0) + Number(i.current_value || 0);
                  }
                  return (
                    <View style={styles.card}>
                      <Text style={styles.sectionTitle}>Portfolio Allocation</Text>
                      {Object.entries(byType).map(([type, val]) => {
                        const pct = Math.round((val / totalVal) * 100);
                        return (
                          <View key={type} style={{ marginTop: 8 }}>
                            <View style={styles.rowBetween}>
                              <Text style={styles.cardTitle}>{type.replace('_', ' ').toUpperCase()}</Text>
                              <Text style={styles.muted}>
                                {fmtMoney(val)} ({pct}%)
                              </Text>
                            </View>
                            <View style={styles.progressTrack}>
                              <View style={[styles.progressFill, { width: `${pct}%`, backgroundColor: '#6366f1' }]} />
                            </View>
                          </View>
                        );
                      })}
                    </View>
                  );
                })()}

                {investments.length === 0 ? (
                  <View style={styles.card}>
                    <Text style={[styles.muted, { marginBottom: 10 }]}>
                      No investments added yet. Quick-start below:
                    </Text>
                    <View style={[styles.actionRow, { flexWrap: 'wrap' }]}>
                      <Pressable
                        style={styles.primaryBtn}
                        onPress={() => {
                          setDefaultInvType('sip');
                          setShowInvModal(true);
                        }}
                      >
                        <Text style={styles.primaryBtnText}>+ Monthly SIP</Text>
                      </Pressable>
                      <Pressable
                        style={styles.secondaryBtn}
                        onPress={() => {
                          setDefaultInvType('fd');
                          setShowInvModal(true);
                        }}
                      >
                        <Text style={styles.secondaryBtnText}>+ Fixed Deposit</Text>
                      </Pressable>
                      <Pressable
                        style={styles.secondaryBtn}
                        onPress={() => {
                          setDefaultInvType('gold');
                          setShowInvModal(true);
                        }}
                      >
                        <Text style={styles.secondaryBtnText}>+ Gold / Stocks</Text>
                      </Pressable>
                    </View>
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
                        {inv.asset_type === 'sip' && inv.sip_day && (
                          <View style={[styles.rowBetween, { marginTop: 6, flexWrap: 'wrap', gap: 6 }]}>
                            <Text style={[styles.muted, { color: inv.is_sip_due ? '#FFB547' : '#64748B' }]}>
                              SIP Day {inv.sip_day} · {fmtMoney(inv.sip_amount || inv.avg_buy_price)}/mo
                            </Text>
                            <View style={styles.actionRow}>
                              <Pressable
                                style={autoSipIds.includes(inv.id) ? styles.primaryBtn : styles.secondaryBtn}
                                onPress={async () => {
                                  const next = await api.toggleAutoSip(inv.id);
                                  setAutoSipIds(next);
                                }}
                              >
                                <Text style={[autoSipIds.includes(inv.id) ? styles.primaryBtnText : styles.secondaryBtnText, { fontSize: 12 }]}>
                                  {autoSipIds.includes(inv.id) ? 'Auto-Pay: ON' : 'Auto-Pay: OFF'}
                                </Text>
                              </Pressable>
                              {inv.sip_last_paid_month === new Date().toISOString().slice(0, 7) ? (
                                <Text style={{ color: '#00B894', fontSize: 12, fontWeight: '600', alignSelf: 'center' }}>Paid</Text>
                              ) : (
                                <Pressable
                                  style={[styles.primaryBtn, { paddingVertical: 5, paddingHorizontal: 10 }]}
                                  onPress={async () => {
                                    await api.paySipInstallment(inv.id);
                                    await loadAll();
                                    Alert.alert('SIP Paid', `${inv.name} monthly SIP recorded.`);
                                  }}
                                >
                                  <Text style={[styles.primaryBtnText, { fontSize: 12 }]}>Pay SIP</Text>
                                </Pressable>
                              )}
                            </View>
                          </View>
                        )}
                        {inv.asset_type === 'fd' && (inv.interest_rate || inv.maturity_date) && (
                          <Text style={[styles.muted, { marginTop: 6 }]}>
                            {inv.interest_rate ? `${inv.interest_rate}% p.a.` : ''}
                            {inv.maturity_date
                              ? ` · Matures ${new Date(inv.maturity_date).toLocaleDateString()} (${Math.max(
                                  0,
                                  Math.ceil((new Date(inv.maturity_date).getTime() - Date.now()) / 86400000)
                                )}d)`
                              : ''}
                          </Text>
                        )}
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

                <View style={[styles.rowBetween, { marginTop: 14 }]}>
                  <Text style={styles.sectionTitle}>{t('Bills & EMIs', 'பில்கள் & EMI')}</Text>
                  <View style={styles.actionRow}>
                    <Pressable style={styles.secondaryBtn} onPress={() => setShowEmiModal(true)}>
                      <Text style={styles.secondaryBtnText}>{t('+ Add EMI', '+ EMI சேர்க்க')}</Text>
                    </Pressable>
                    <Pressable style={styles.secondaryBtn} onPress={() => setShowBillModal(true)}>
                      <Text style={styles.secondaryBtnText}>{t('+ Add Bill', '+ பில் சேர்க்க')}</Text>
                    </Pressable>
                  </View>
                </View>

                {emis.map((emi) => {
                  const left = Math.max(0, emi.months_total - emi.months_paid);
                  const pct = emi.months_total > 0 ? Math.min(100, Math.round((emi.months_paid / emi.months_total) * 100)) : 0;
                  return (
                    <View key={emi.id} style={styles.card}>
                      <View style={styles.rowBetween}>
                        <View style={{ flex: 1, marginRight: 8 }}>
                          <Text style={styles.cardTitle}>{emi.loan_name} (EMI)</Text>
                          <Text style={styles.muted}>
                            {emi.months_paid}/{emi.months_total} paid · {fmtMoney(left * Number(emi.monthly_amount))} left
                            {left > 0 ? ` · Next ${emi.next_due_date}` : ''}
                          </Text>
                        </View>
                        <Text style={[styles.statVal, { fontSize: 16 }]}>{fmtMoney(emi.monthly_amount)}</Text>
                      </View>
                      <View style={styles.progressTrack}>
                        <View style={[styles.progressFill, { width: `${pct}%`, backgroundColor: '#10D99B' }]} />
                      </View>
                      <View style={[styles.actionRow, { marginTop: 10 }]}>
                        {left > 0 ? (
                          <Pressable
                            style={styles.primaryBtn}
                            onPress={async () => {
                              await api.payEmi(emi.id, emi.payment_method_id || accounts[0]?.id || null);
                              await loadAll();
                              showToast(`Paid ${emi.loan_name} EMI`);
                            }}
                          >
                            <Text style={styles.primaryBtnText}>Pay This Month</Text>
                          </Pressable>
                        ) : (
                          <View style={[styles.secondaryBtn, { borderColor: '#10b981' }]}>
                            <Text style={[styles.secondaryBtnText, { color: '#10b981' }]}>Completed</Text>
                          </View>
                        )}
                        <Pressable
                          style={styles.dangerBtn}
                          onPress={async () => {
                            await api.deleteEmi(emi.id);
                            await loadAll();
                          }}
                        >
                          <Text style={styles.dangerBtnText}>Delete</Text>
                        </Pressable>
                      </View>
                    </View>
                  );
                })}

                {bills.length === 0 ? (
                  <View style={styles.card}>
                    <Text style={styles.muted}>
                      {t('No bill reminders yet (Rent, EB, Recharge, EMI).', 'பில் நினைவூட்டல்கள் இல்லை.')}
                    </Text>
                  </View>
                ) : (
                  bills.map((b) => (
                    <View key={b.id} style={styles.card}>
                      <View style={styles.rowBetween}>
                        <View style={{ flex: 1, marginRight: 8 }}>
                          <Text style={styles.cardTitle}>{b.title}</Text>
                          <Text style={styles.muted}>
                            {b.repeat_days
                              ? `Every ${b.repeat_days}d${b.next_due_date ? ` · Next due ${b.next_due_date}` : ''}`
                              : `Due Day ${b.due_day}`}{' '}
                            · {b.payment_method_name || 'No Account'}
                          </Text>
                        </View>
                        <Text style={[styles.statVal, { fontSize: 16 }]}>{fmtMoney(b.amount)}</Text>
                      </View>
                      <View style={[styles.actionRow, { marginTop: 10 }]}>
                        {b.is_paid_this_month ? (
                          <View style={[styles.secondaryBtn, { borderColor: '#10b981' }]}>
                            <Text style={[styles.secondaryBtnText, { color: '#10b981' }]}>Paid This Month</Text>
                          </View>
                        ) : (
                          <Pressable
                            style={styles.primaryBtn}
                            onPress={async () => {
                              await api.payBill(b.id);
                              await loadAll();
                              Alert.alert('Bill Paid', `${b.title} logged as expense.`);
                            }}
                          >
                            <Text style={styles.primaryBtnText}>{t('Pay Now', 'செலுத்து')}</Text>
                          </Pressable>
                        )}
                        <Pressable
                          style={autoBillIds.includes(b.id) ? styles.primaryBtn : styles.secondaryBtn}
                          onPress={async () => {
                            const next = await api.toggleAutoBill(b.id);
                            setAutoBillIds(next);
                          }}
                        >
                          <Text style={autoBillIds.includes(b.id) ? styles.primaryBtnText : styles.secondaryBtnText}>
                            {autoBillIds.includes(b.id) ? 'Auto-Pay: ON' : 'Auto-Pay: OFF'}
                          </Text>
                        </Pressable>
                        <Pressable
                          style={styles.dangerBtn}
                          onPress={async () => {
                            await api.deleteBill(b.id);
                            await loadAll();
                          }}
                        >
                          <Text style={styles.dangerBtnText}>Delete</Text>
                        </Pressable>
                      </View>
                    </View>
                  ))
                )}

                <View style={[styles.rowBetween, { marginTop: 14 }]}>
                  <Text style={styles.sectionTitle}>{t('Auto-Credit Salary / Income', 'தானியங்கி மாத வருமானம்')}</Text>
                  <Pressable style={styles.secondaryBtn} onPress={() => setShowAutoIncomeModal(true)}>
                    <Text style={styles.secondaryBtnText}>+ Add Auto Income</Text>
                  </Pressable>
                </View>

                {autoIncomes.length === 0 ? (
                  <View style={styles.card}>
                    <Text style={styles.muted}>No auto-credit salary/income rules yet.</Text>
                  </View>
                ) : (
                  autoIncomes.map((r) => (
                    <View key={r.id} style={styles.card}>
                      <View style={styles.rowBetween}>
                        <View style={{ flex: 1, marginRight: 8 }}>
                          <Text style={styles.cardTitle}>{r.title}</Text>
                          <Text style={styles.muted}>Credits on Day {r.day_of_month} every month</Text>
                        </View>
                        <Text style={[styles.statVal, styles.incomeText, { fontSize: 16 }]}>{fmtMoney(r.amount)}</Text>
                      </View>
                      <View style={[styles.actionRow, { marginTop: 10 }]}>
                        <Pressable
                          style={styles.dangerBtn}
                          onPress={async () => {
                            await api.deleteAutoIncome(r.id);
                            await loadAll();
                          }}
                        >
                          <Text style={styles.dangerBtnText}>Delete</Text>
                        </Pressable>
                      </View>
                    </View>
                  ))
                )}

                <View style={[styles.rowBetween, { marginTop: 14 }]}>
                  <Text style={styles.sectionTitle}>{t('Debts & Loans (Udhaar)', 'கடன் & வரவு')}</Text>
                  <Pressable style={styles.secondaryBtn} onPress={() => setShowDebtModal(true)}>
                    <Text style={styles.secondaryBtnText}>+ Add Debt</Text>
                  </Pressable>
                </View>

                {debts.length === 0 ? (
                  <View style={styles.card}>
                    <Text style={styles.muted}>No lent or borrowed records yet.</Text>
                  </View>
                ) : (
                  debts.map((d) => (
                    <View key={d.id} style={styles.card}>
                      <View style={styles.rowBetween}>
                        <View style={{ flex: 1, marginRight: 8 }}>
                          <Text style={styles.cardTitle}>{d.person_name}</Text>
                          <Text style={styles.muted}>
                            {d.direction === 'lent' ? 'Lent (To Receive)' : 'Borrowed (To Pay)'}
                            {d.due_date ? ` · Due ${new Date(d.due_date).toLocaleDateString()}` : ''}
                          </Text>
                        </View>
                        <Text style={[styles.statVal, { fontSize: 16 }]}>{fmtMoney(d.remaining_amount)}</Text>
                      </View>
                      <View style={[styles.actionRow, { marginTop: 10 }]}>
                        {Number(d.remaining_amount) > 0 && (
                          <Pressable style={styles.primaryBtn} onPress={() => setSettleDebtTarget(d)}>
                            <Text style={styles.primaryBtnText}>Settle</Text>
                          </Pressable>
                        )}
                        <Pressable
                          style={styles.dangerBtn}
                          onPress={async () => {
                            await api.deleteDebt(d.id);
                            await loadAll();
                          }}
                        >
                          <Text style={styles.dangerBtnText}>Delete</Text>
                        </Pressable>
                      </View>
                    </View>
                  ))
                )}

                <Pressable
                  style={[styles.card, { marginTop: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }]}
                  onPress={() => setShowSettingsModal(true)}
                >
                  <View style={{ flex: 1, marginRight: 10 }}>
                    <Text style={styles.cardTitle}>{t('App Settings, Cloud Sync & Backup', 'அமைப்புகள், ஒத்திசைவு & காப்பு')}</Text>
                    <Text style={styles.muted}>
                      {cloudCfg ? `Cloud Sync: ${cloudCfg.email}` : 'PIN Lock, Language, 9 PM Alerts, Backup & Account'}
                    </Text>
                  </View>
                  <Ionicons name="chevron-forward" size={20} color="#94A3B8" />
                </Pressable>
              </>
            )}

            {tab === 'savings' && (
              <MobileSmartSavingsHub goals={goals} hideBalances={hideBalances} onGoalsChanged={loadAll} />
            )}
          </ScrollView>
        )}

        <View style={styles.tabBar}>
          {(
            [
              ['dashboard', t('Home', 'முகப்பு'), 'home', 'home-outline'],
              ['transactions', t('Cashflow', 'வரவு செலவு'), 'swap-horizontal', 'swap-horizontal-outline'],
              ['investments', t('Invest', 'முதலீடு'), 'trending-up', 'trending-up-outline'],
              ['savings', t('Savings', 'சேமிப்பு'), 'sparkles', 'sparkles-outline'],
              ['accounts', t('Accounts', 'கணக்குகள்'), 'wallet', 'wallet-outline'],
            ] as const
          ).map(([key, label, activeIcon, inactiveIcon]) => {
            const active = tab === key;
            return (
              <Pressable
                key={key}
                style={[styles.tabItem, active && styles.tabItemActive]}
                onPress={() => setTab(key)}
              >
                <Ionicons
                  name={active ? activeIcon : inactiveIcon}
                  size={20}
                  color={active ? '#C4B5FD' : '#94A3B8'}
                  style={{ marginBottom: 3 }}
                />
                <Text
                  style={[styles.tabText, active && styles.tabTextActive]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.72}
                >
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <Modal visible={showSettingsModal} animationType="slide" transparent onRequestClose={() => setShowSettingsModal(false)}>
          <View style={styles.modalOverlay}>
            <View style={styles.modalBox}>
              <ScrollView showsVerticalScrollIndicator={false}>
                <View style={styles.rowBetween}>
                  <View style={{ flex: 1, marginRight: 8 }}>
                    <Text style={styles.sectionTitle}>{t('Settings & Account', 'அமைப்புகள் & கணக்கு')}</Text>
                    <Text style={styles.muted} numberOfLines={1}>{user.full_name || user.email} · {user.email}</Text>
                  </View>
                  <Pressable style={styles.secondaryBtn} onPress={() => setShowSettingsModal(false)}>
                    <Text style={styles.secondaryBtnText}>Close</Text>
                  </Pressable>
                </View>

                <View style={[styles.card, { marginTop: 12 }]}>
                  <Text style={styles.label}>{t('Online Cloud Sync', 'ஆன்லைன் ஒத்திசைவு')}</Text>
                  <Text style={[styles.muted, { marginTop: 4 }]}>
                    {cloudCfg
                      ? `Linked: ${cloudCfg.email}${cloudCfg.lastSyncAt ? ` · ${new Date(cloudCfg.lastSyncAt).toLocaleString()}` : ''}`
                      : 'Offline mode. Link your Website account for automatic two-way sync.'}
                  </Text>
                  <View style={[styles.actionRow, { marginTop: 10 }]}>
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
                              Alert.alert('Sync Complete', `Uploaded ${res.pushed} and downloaded ${res.pulled} item(s).`);
                            } catch (e: unknown) {
                              Alert.alert('Sync Failed', e instanceof Error ? e.message : 'Sync failed');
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
                      <Pressable
                        style={styles.primaryBtn}
                        onPress={() => {
                          setShowSettingsModal(false);
                          setShowCloudModal(true);
                        }}
                      >
                        <Text style={styles.primaryBtnText}>Sync with Website</Text>
                      </Pressable>
                    )}
                  </View>
                </View>

                <View style={[styles.card, { marginTop: 10 }]}>
                  <Text style={styles.label}>{t('Preferences & Security', 'விருப்பங்கள் & பாதுகாப்பு')}</Text>
                  <View style={[styles.actionRow, { marginTop: 10 }]}>
                    <Pressable style={dailyAlertOn ? styles.primaryBtn : styles.secondaryBtn} onPress={toggleDailyNotification}>
                      <Text style={dailyAlertOn ? styles.primaryBtnText : styles.secondaryBtnText}>
                        {dailyAlertOn ? '9 PM Alert: ON' : '9 PM Alert: OFF'}
                      </Text>
                    </Pressable>
                    <Pressable
                      style={appPin ? styles.primaryBtn : styles.secondaryBtn}
                      onPress={() => {
                        setShowSettingsModal(false);
                        setShowPinModal(true);
                      }}
                    >
                      <Text style={appPin ? styles.primaryBtnText : styles.secondaryBtnText}>
                        {appPin ? 'PIN Lock: ON' : 'Set PIN Lock'}
                      </Text>
                    </Pressable>
                    <Pressable style={styles.secondaryBtn} onPress={toggleLanguage}>
                      <Text style={styles.secondaryBtnText}>{lang === 'ta' ? 'தமிழ்' : 'English'}</Text>
                    </Pressable>
                  </View>
                </View>

                <View style={[styles.card, { marginTop: 10 }]}>
                  <Text style={styles.label}>{t('Backup & Restore (.json)', 'காப்பு & மீட்டெடுப்பு')}</Text>
                  <View style={[styles.actionRow, { marginTop: 10 }]}>
                    <Pressable style={styles.secondaryBtn} onPress={exportOfflineBackup}>
                      <Text style={styles.secondaryBtnText}>Export JSON</Text>
                    </Pressable>
                    <Pressable
                      style={styles.secondaryBtn}
                      onPress={() => {
                        setShowSettingsModal(false);
                        setShowRestoreModal(true);
                      }}
                    >
                      <Text style={styles.secondaryBtnText}>Restore JSON</Text>
                    </Pressable>
                  </View>
                </View>

                <View style={[styles.card, { marginTop: 10 }]}>
                  <Text style={styles.label}>Account &amp; Legal</Text>
                  <View style={[styles.actionRow, { marginTop: 10 }]}>
                    <Pressable
                      style={styles.secondaryBtn}
                      onPress={() =>
                        Linking.openURL('https://varavu-selavu-sigma.vercel.app/privacy').catch(() =>
                          Alert.alert('Privacy Policy', 'VaravuSelavu keeps offline data on your device and syncs over HTTPS.')
                        )
                      }
                    >
                      <Text style={styles.secondaryBtnText}>Privacy Policy</Text>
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
                              setShowSettingsModal(false);
                              await api.logout();
                              setUser(null);
                            },
                          },
                        ])
                      }
                    >
                      <Text style={styles.secondaryBtnText}>Sign Out</Text>
                    </Pressable>
                    <Pressable
                      style={styles.dangerBtn}
                      onPress={() =>
                        Alert.alert(
                          'Delete Account & Data',
                          'This permanently erases your local profile and synced cloud data. This cannot be undone.',
                          [
                            { text: 'Cancel', style: 'cancel' },
                            {
                              text: 'Delete Forever',
                              style: 'destructive',
                              onPress: async () => {
                                try {
                                  await api.deleteMyUserAccount();
                                  await SecureStore.deleteItemAsync('vs_app_pin_v1');
                                  setAppPin(null);
                                  setPinLocked(false);
                                  setShowSettingsModal(false);
                                  setUser(null);
                                  Alert.alert('Account Deleted', 'Your account and financial data have been removed.');
                                } catch (e: unknown) {
                                  Alert.alert('Error', e instanceof Error ? e.message : 'Failed to delete account');
                                }
                              },
                            },
                          ]
                        )
                      }
                    >
                      <Text style={styles.dangerBtnText}>Delete Account</Text>
                    </Pressable>
                  </View>
                </View>
              </ScrollView>
            </View>
          </View>
        </Modal>

        <AddTransactionModal
          visible={showTxModal}
          accounts={accounts}
          categories={categories}
          defaultType={defaultTxType}
          editTx={editTxTarget}
          onCategoryCreated={(cat) => setCategories((prev) => [...prev, cat])}
          onClose={() => {
            setShowTxModal(false);
            setEditTxTarget(null);
          }}
          onSaved={async () => {
            setShowTxModal(false);
            setEditTxTarget(null);
            await loadAll();
            showToast(editTxTarget ? 'Transaction updated' : 'Transaction saved');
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
          defaultType={defaultInvType}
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

        {showPinModal && (
          <SetPinModal
            hasPin={!!appPin}
            onClose={() => setShowPinModal(false)}
            onSaved={async (newPin) => {
              if (newPin) {
                await SecureStore.setItemAsync('vs_app_pin_v1', newPin);
                setAppPin(newPin);
                Alert.alert('App Lock Enabled', '4-digit PIN lock is now active (hardware-encrypted).');
              } else {
                await SecureStore.deleteItemAsync('vs_app_pin_v1');
                setAppPin(null);
                setPinLocked(false);
                Alert.alert('App Lock Removed', 'PIN lock has been turned off.');
              }
              setShowPinModal(false);
            }}
          />
        )}

        {showBillModal && (
          <AddBillModal
            accounts={accounts}
            categories={categories}
            onClose={() => setShowBillModal(false)}
            onSaved={async () => {
              setShowBillModal(false);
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
              showToast('EMI saved');
            }}
          />
        )}

        {showRestoreModal && (
          <RestoreBackupModal
            onClose={() => setShowRestoreModal(false)}
            onRestored={async (count) => {
              setShowRestoreModal(false);
              await loadAll();
              Alert.alert('Restore Complete', `Restored ${count} item(s) from backup.`);
            }}
          />
        )}

        {!dismissedSipPrompt && investments.some((i) => i.is_sip_due) && (
          <SipDueModal
            dueSips={investments.filter((i) => i.is_sip_due)}
            accounts={accounts}
            onPay={async (invId, accId) => {
              await api.paySipInstallment(invId, accId);
              await loadAll();
            }}
            onClose={() => setDismissedSipPrompt(true)}
          />
        )}

        {showCalendarModal && (
          <CalendarModal
            transactions={transactions}
            bills={bills}
            investments={investments}
            onSelectDate={(ymd) => {
              setTxStartDate(ymd);
              setTxEndDate(ymd);
              setShowCalendarModal(false);
              setTab('transactions');
            }}
            onClose={() => setShowCalendarModal(false)}
          />
        )}

        {showDebtModal && (
          <AddDebtModal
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

        {showAutoIncomeModal && (
          <AddAutoIncomeModal
            accounts={accounts}
            categories={categories.filter((c) => c.type === 'income')}
            onClose={() => setShowAutoIncomeModal(false)}
            onSaved={async () => {
              setShowAutoIncomeModal(false);
              await loadAll();
            }}
          />
        )}

        {showGuideModal && (
          <MobileGuideModal
            onClose={() => {
              AsyncStorage.setItem('vs_seen_guide_v1', '1');
              setShowGuideModal(false);
            }}
          />
        )}

        {toast && (
          <View
            style={{
              position: 'absolute',
              bottom: 84,
              alignSelf: 'center',
              backgroundColor: '#10D99B',
              paddingHorizontal: 18,
              paddingVertical: 10,
              borderRadius: 999,
            }}
          >
            <Text style={{ color: '#070B14', fontWeight: '800', fontSize: 13 }}>✓ {toast}</Text>
          </View>
        )}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

function PinLockScreen({ expectedPin, onUnlock }: { expectedPin: string; onUnlock: () => void }) {
  const [pin, setPin] = useState('');
  const [err, setErr] = useState<string | null>(null);

  function pressDigit(d: string) {
    if (pin.length >= 4) return;
    const next = pin + d;
    setPin(next);
    setErr(null);
    if (next.length === 4) {
      if (next === expectedPin) {
        onUnlock();
      } else {
        setErr('Incorrect PIN. Try again.');
        setPin('');
      }
    }
  }

  return (
    <View style={{ flex: 1, justifyContent: 'center', padding: 24 }}>
      <View style={[styles.card, { alignItems: 'center' }]}>
        <Image source={require('./assets/icon.png')} style={{ width: 52, height: 52, borderRadius: 14, marginBottom: 10 }} />
        <Text style={styles.headerTitle}>VaravuSelavu Locked</Text>
        <Text style={[styles.muted, { marginTop: 4, marginBottom: 16 }]}>Enter your 4-digit App PIN</Text>
        <View style={{ flexDirection: 'row', gap: 12, marginBottom: 14 }}>
          {[0, 1, 2, 3].map((i) => (
            <View
              key={i}
              style={{
                width: 16,
                height: 16,
                borderRadius: 8,
                backgroundColor: i < pin.length ? '#6366f1' : '#1e293b',
                borderWidth: 1,
                borderColor: '#475569',
              }}
            />
          ))}
        </View>
        {err && <Text style={{ color: '#f43f5e', marginBottom: 10, fontSize: 13 }}>{err}</Text>}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', width: 220, justifyContent: 'center', gap: 12 }}>
          {['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'].map((key, idx) =>
            key === '' ? (
              <View key={idx} style={{ width: 60, height: 52 }} />
            ) : (
              <Pressable
                key={key}
                style={[styles.secondaryBtn, { width: 60, height: 52, justifyContent: 'center', alignItems: 'center' }]}
                onPress={() => (key === '⌫' ? setPin((p) => p.slice(0, -1)) : pressDigit(key))}
              >
                <Text style={{ color: '#f8fafc', fontSize: 18, fontWeight: '700' }}>{key}</Text>
              </Pressable>
            )
          )}
        </View>
      </View>
    </View>
  );
}

function SetPinModal({
  hasPin,
  onClose,
  onSaved,
}: {
  hasPin: boolean;
  onClose: () => void;
  onSaved: (pin: string | null) => Promise<void>;
}) {
  const [pin, setPin] = useState('');
  const [err, setErr] = useState<string | null>(null);

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.modalOverlay}>
        <View style={styles.modalBox}>
          <Text style={styles.sectionTitle}>{hasPin ? 'Change or Remove PIN' : 'Set 4-Digit App PIN'}</Text>
          <Text style={[styles.muted, { marginTop: 4, marginBottom: 12 }]}>
            Lock VaravuSelavu with a 4-digit PIN every time you open the app.
          </Text>
          {err && <Text style={{ color: '#f43f5e', marginBottom: 8 }}>{err}</Text>}
          <TextInput
            style={[styles.input, { marginBottom: 14 }]}
            placeholder="Enter 4-digit PIN"
            placeholderTextColor="#64748b"
            keyboardType="number-pad"
            maxLength={4}
            secureTextEntry
            value={pin}
            onChangeText={setPin}
          />
          <View style={[styles.actionRow, { flexWrap: 'wrap' }]}>
            <Pressable style={styles.secondaryBtn} onPress={onClose}>
              <Text style={styles.secondaryBtnText}>Cancel</Text>
            </Pressable>
            {hasPin && (
              <Pressable style={styles.dangerBtn} onPress={() => onSaved(null)}>
                <Text style={styles.dangerBtnText}>Remove PIN</Text>
              </Pressable>
            )}
            <Pressable
              style={styles.primaryBtn}
              onPress={() => {
                if (!/^\d{4}$/.test(pin)) {
                  setErr('Please enter exactly 4 digits');
                  return;
                }
                onSaved(pin);
              }}
            >
              <Text style={styles.primaryBtnText}>Save PIN</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

function AddBillModal({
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
  const [title, setTitle] = useState('');
  const [amount, setAmount] = useState('');
  const [dueDay, setDueDay] = useState('5');
  const [repeatDays, setRepeatDays] = useState('');
  const [accId, setAccId] = useState(accounts[0]?.id || '');
  const [catId, setCatId] = useState(categories.find((c) => c.type === 'expense')?.id || '');
  const [busy, setBusy] = useState(false);

  async function save() {
    const amt = Number(amount);
    const day = Number(dueDay);
    const rep = repeatDays ? Number(repeatDays) : null;
    if (!title.trim() || !(amt > 0)) return;
    setBusy(true);
    try {
      await api.createBill({
        title: title.trim(),
        amount: amt,
        due_day: day || 1,
        repeat_days: rep && rep > 0 ? rep : null,
        payment_method_id: accId || null,
        category_id: catId || null,
      });
      await onSaved();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.modalOverlay}>
        <View style={styles.modalBox}>
          <Text style={styles.sectionTitle}>Add Bill / EMI Reminder</Text>
          <TextInput
            style={[styles.input, { marginTop: 12, marginBottom: 10 }]}
            placeholder="Title (e.g. Rent, EB Bill, Bike EMI)"
            placeholderTextColor="#64748b"
            value={title}
            onChangeText={setTitle}
          />
          <TextInput
            style={[styles.input, { marginBottom: 10 }]}
            placeholder="Amount (₹)"
            placeholderTextColor="#64748b"
            keyboardType="numeric"
            value={amount}
            onChangeText={setAmount}
          />
          <TextInput
            style={[styles.input, { marginBottom: 10 }]}
            placeholder="Due Day of Month (1 - 28)"
            placeholderTextColor="#64748B"
            keyboardType="number-pad"
            value={dueDay}
            onChangeText={setDueDay}
          />
          <Text style={[styles.muted, { marginBottom: 6 }]}>Repeat Cycle (for Recharge 84d / 93d):</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 8 }}>
            <View style={{ flexDirection: 'row', gap: 6 }}>
              {[
                { label: 'Monthly', val: '' },
                { label: '28 Days', val: '28' },
                { label: '84 Days', val: '84' },
                { label: '93 Days', val: '93' },
                { label: '365 Days', val: '365' },
              ].map((opt) => (
                <Pressable
                  key={opt.label}
                  style={[styles.pill, repeatDays === opt.val && styles.pillActive]}
                  onPress={() => setRepeatDays(opt.val)}
                >
                  <Text style={[styles.pillText, repeatDays === opt.val && styles.pillTextActive]}>{opt.label}</Text>
                </Pressable>
              ))}
            </View>
          </ScrollView>
          <TextInput
            style={[styles.input, { marginBottom: 10 }]}
            placeholder="Custom Repeat Days (optional, e.g. 93)"
            placeholderTextColor="#64748B"
            keyboardType="number-pad"
            value={repeatDays}
            onChangeText={setRepeatDays}
          />
          <Text style={[styles.muted, { marginBottom: 6 }]}>Pay From Account:</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 14 }}>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {accounts.map((a) => (
                <Pressable
                  key={a.id}
                  style={[styles.pill, accId === a.id && styles.pillActive]}
                  onPress={() => setAccId(a.id)}
                >
                  <Text style={[styles.pillText, accId === a.id && styles.pillTextActive]}>{a.name}</Text>
                </Pressable>
              ))}
            </View>
          </ScrollView>
          <View style={styles.actionRow}>
            <Pressable style={styles.secondaryBtn} onPress={onClose} disabled={busy}>
              <Text style={styles.secondaryBtnText}>Cancel</Text>
            </Pressable>
            <Pressable style={styles.primaryBtn} onPress={save} disabled={busy}>
              <Text style={styles.primaryBtnText}>{busy ? 'Saving...' : 'Save Bill'}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

function RestoreBackupModal({
  onClose,
  onRestored,
}: {
  onClose: () => void;
  onRestored: (count: number) => Promise<void>;
}) {
  const [jsonText, setJsonText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function restore() {
    if (!jsonText.trim()) {
      setErr('Please paste your VaravuSelavu backup JSON');
      return;
    }
    setErr(null);
    setBusy(true);
    try {
      const res = await api.importOfflineBackupJson(jsonText.trim());
      await onRestored(res.restored);
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Invalid backup JSON');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.modalOverlay}>
        <View style={styles.modalBox}>
          <Text style={styles.sectionTitle}>Restore Offline Backup</Text>
          <Text style={[styles.muted, { marginTop: 4, marginBottom: 10 }]}>
            Paste the contents of your VaravuSelavu-backup.json file below:
          </Text>
          {err && <Text style={{ color: '#f43f5e', marginBottom: 8 }}>{err}</Text>}
          <TextInput
            style={[styles.input, { height: 120, textAlignVertical: 'top', marginBottom: 14 }]}
            multiline
            placeholder='{"app":"VaravuSelavu", ...}'
            placeholderTextColor="#64748b"
            value={jsonText}
            onChangeText={setJsonText}
          />
          <View style={styles.actionRow}>
            <Pressable style={styles.secondaryBtn} onPress={onClose} disabled={busy}>
              <Text style={styles.secondaryBtnText}>Cancel</Text>
            </Pressable>
            <Pressable style={styles.primaryBtn} onPress={restore} disabled={busy}>
              <Text style={styles.primaryBtnText}>{busy ? 'Restoring...' : 'Restore Now'}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

function SipDueModal({
  dueSips,
  accounts,
  onPay,
  onClose,
}: {
  dueSips: Investment[];
  accounts: Account[];
  onPay: (invId: string, accId: string | null) => Promise<void>;
  onClose: () => void;
}) {
  const sip = dueSips[0];
  const [accId, setAccId] = useState<string | null>(sip.sip_account_id || accounts[0]?.id || null);
  const [busy, setBusy] = useState(false);

  return (
    <Modal visible transparent animationType="fade" onRequestClose={() => {}}>
      <View style={styles.modalOverlay}>
        <View style={styles.modalBox}>
          <Text style={[styles.sectionTitle, { color: '#f59e0b' }]}>SIP Installment Due</Text>
          <Text style={[styles.muted, { marginTop: 4 }]}>
            Your monthly SIP for <Text style={{ color: '#f8fafc', fontWeight: '700' }}>{sip.name}</Text> (Day{' '}
            {sip.sip_day}) is due.
          </Text>
          <Text style={[styles.bigValue, { fontSize: 24, marginVertical: 10 }]}>
            {fmtMoney(sip.sip_amount || sip.avg_buy_price)}
          </Text>
          <Text style={[styles.muted, { marginBottom: 6 }]}>Debit Account:</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 14 }}>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {accounts.map((a) => (
                <Pressable
                  key={a.id}
                  style={[styles.pill, accId === a.id && styles.pillActive]}
                  onPress={() => setAccId(a.id)}
                >
                  <Text style={[styles.pillText, accId === a.id && styles.pillTextActive]}>{a.name}</Text>
                </Pressable>
              ))}
            </View>
          </ScrollView>
          <View style={styles.actionRow}>
            <Pressable style={styles.secondaryBtn} onPress={onClose} disabled={busy}>
              <Text style={styles.secondaryBtnText}>Remind Later</Text>
            </Pressable>
            <Pressable
              style={styles.primaryBtn}
              disabled={busy}
              onPress={async () => {
                setBusy(true);
                try {
                  await onPay(sip.id, accId);
                  Alert.alert('SIP Paid', `${sip.name} installment recorded.`);
                } finally {
                  setBusy(false);
                }
              }}
            >
              <Text style={styles.primaryBtnText}>{busy ? 'Paying...' : 'Pay SIP Now'}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

function CalendarModal({
  transactions,
  bills,
  investments,
  onSelectDate,
  onClose,
}: {
  transactions: Transaction[];
  bills: BillReminder[];
  investments: Investment[];
  onSelectDate?: (ymd: string) => void;
  onClose: () => void;
}) {
  const now = new Date();
  const [selectedDay, setSelectedDay] = useState(now.getDate());
  const year = now.getFullYear();
  const month = now.getMonth();
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const dayTxs = (day: number) =>
    transactions.filter((t) => {
      const d = new Date(t.tx_date);
      return d.getFullYear() === year && d.getMonth() === month && d.getDate() === day;
    });

  const selectedList = dayTxs(selectedDay);

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.modalOverlay}>
        <View style={[styles.modalBox, { maxHeight: '85%' }]}>
          <View style={styles.rowBetween}>
            <Text style={styles.sectionTitle}>
              Calendar ({now.toLocaleString('en-IN', { month: 'short', year: 'numeric' })})
            </Text>
            <Pressable style={styles.secondaryBtn} onPress={onClose}>
              <Text style={styles.secondaryBtnText}>Close</Text>
            </Pressable>
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginVertical: 12 }}>
            {Array.from({ length: daysInMonth }, (_, i) => i + 1).map((day) => {
              const list = dayTxs(day);
              const hasDue =
                bills.some((b) => b.due_day === day && !b.is_paid_this_month) ||
                investments.some((inv) => inv.sip_day === day);
              return (
                <Pressable
                  key={day}
                  style={{
                    width: '12.5%',
                    paddingVertical: 6,
                    borderRadius: 8,
                    alignItems: 'center',
                    backgroundColor: selectedDay === day ? '#6366f1' : '#0f172a',
                    borderWidth: 1,
                    borderColor: list.length > 0 ? '#10b981' : hasDue ? '#f59e0b' : '#1e293b',
                  }}
                  onPress={() => setSelectedDay(day)}
                >
                  <Text style={{ color: '#f8fafc', fontSize: 12, fontWeight: '700' }}>{day}</Text>
                </Pressable>
              );
            })}
          </View>
          <Text style={[styles.label, { marginBottom: 6 }]}>
            Day {selectedDay} Transactions ({selectedList.length})
          </Text>
          <ScrollView style={{ maxHeight: 160 }}>
            {selectedList.length === 0 ? (
              <Text style={styles.muted}>No transactions on day {selectedDay}.</Text>
            ) : (
              selectedList.map((t) => (
                <View key={t.id} style={[styles.rowBetween, { paddingVertical: 6 }]}>
                  <Text style={styles.cardTitle}>{t.category_name || t.type}</Text>
                  <Text style={t.type === 'income' ? styles.incomeText : styles.expenseText}>
                    {t.type === 'income' ? '+' : '-'}
                    {fmtMoney(t.amount)}
                  </Text>
                </View>
              ))
            )}
          </ScrollView>
          {onSelectDate && (
            <Pressable
              style={[styles.primaryBtn, { alignItems: 'center', marginTop: 10 }]}
              onPress={() => {
                const ymd = `${year}-${String(month + 1).padStart(2, '0')}-${String(selectedDay).padStart(2, '0')}`;
                onSelectDate(ymd);
              }}
            >
              <Text style={styles.primaryBtnText}>Filter Cashflow to Day {selectedDay}</Text>
            </Pressable>
          )}
        </View>
      </View>
    </Modal>
  );
}

function AddDebtModal({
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
  const [accId, setAccId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save() {
    const amt = Number(amount);
    if (!personName.trim() || !(amt > 0)) return;
    setBusy(true);
    try {
      await api.createDebt({
        person_name: personName.trim(),
        direction,
        principal_amount: amt,
        due_date: dueDate ? `${dueDate}T00:00:00Z` : null,
        payment_method_id: accId,
      });
      await onSaved();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.modalOverlay}>
        <View style={styles.modalBox}>
          <Text style={styles.sectionTitle}>Add Debt / Loan (Udhaar)</Text>
          <View style={[styles.pillRow, { marginTop: 10 }]}>
            <Pressable style={[styles.pill, direction === 'lent' && styles.pillActive]} onPress={() => setDirection('lent')}>
              <Text style={[styles.pillText, direction === 'lent' && styles.pillTextActive]}>LENT (GIVE)</Text>
            </Pressable>
            <Pressable
              style={[styles.pill, direction === 'borrowed' && styles.pillActive]}
              onPress={() => setDirection('borrowed')}
            >
              <Text style={[styles.pillText, direction === 'borrowed' && styles.pillTextActive]}>BORROWED (TAKE)</Text>
            </Pressable>
          </View>
          <TextInput
            style={[styles.input, { marginBottom: 10 }]}
            placeholder="Person / Lender Name"
            placeholderTextColor="#64748b"
            value={personName}
            onChangeText={setPersonName}
          />
          <TextInput
            style={[styles.input, { marginBottom: 10 }]}
            placeholder="Amount (₹)"
            placeholderTextColor="#64748b"
            keyboardType="numeric"
            value={amount}
            onChangeText={setAmount}
          />
          <TextInput
            style={[styles.input, { marginBottom: 10 }]}
            placeholder="Due Date (YYYY-MM-DD, optional)"
            placeholderTextColor="#64748b"
            value={dueDate}
            onChangeText={setDueDate}
          />
          <Text style={[styles.muted, { marginBottom: 6 }]}>Account (optional):</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 14 }}>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Pressable style={[styles.pill, accId === null && styles.pillActive]} onPress={() => setAccId(null)}>
                <Text style={[styles.pillText, accId === null && styles.pillTextActive]}>NONE</Text>
              </Pressable>
              {accounts.map((a) => (
                <Pressable key={a.id} style={[styles.pill, accId === a.id && styles.pillActive]} onPress={() => setAccId(a.id)}>
                  <Text style={[styles.pillText, accId === a.id && styles.pillTextActive]}>{a.name}</Text>
                </Pressable>
              ))}
            </View>
          </ScrollView>
          <View style={styles.actionRow}>
            <Pressable style={styles.secondaryBtn} onPress={onClose} disabled={busy}>
              <Text style={styles.secondaryBtnText}>Cancel</Text>
            </Pressable>
            <Pressable style={styles.primaryBtn} onPress={save} disabled={busy}>
              <Text style={styles.primaryBtnText}>{busy ? 'Saving...' : 'Save Debt'}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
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
  const [accId, setAccId] = useState<string | null>(accounts[0]?.id || null);
  const [busy, setBusy] = useState(false);

  async function save() {
    const amt = Number(amount);
    if (!(amt > 0)) return;
    setBusy(true);
    try {
      await api.settleDebt(debt.id, { amount: amt, payment_method_id: accId });
      await onSaved();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.modalOverlay}>
        <View style={styles.modalBox}>
          <Text style={styles.sectionTitle}>Settle: {debt.person_name}</Text>
          <TextInput
            style={[styles.input, { marginTop: 12, marginBottom: 10 }]}
            placeholder="Amount to Settle (₹)"
            placeholderTextColor="#64748b"
            keyboardType="numeric"
            value={amount}
            onChangeText={setAmount}
          />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 14 }}>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {accounts.map((a) => (
                <Pressable key={a.id} style={[styles.pill, accId === a.id && styles.pillActive]} onPress={() => setAccId(a.id)}>
                  <Text style={[styles.pillText, accId === a.id && styles.pillTextActive]}>{a.name}</Text>
                </Pressable>
              ))}
            </View>
          </ScrollView>
          <View style={styles.actionRow}>
            <Pressable style={styles.secondaryBtn} onPress={onClose} disabled={busy}>
              <Text style={styles.secondaryBtnText}>Cancel</Text>
            </Pressable>
            <Pressable style={styles.primaryBtn} onPress={save} disabled={busy}>
              <Text style={styles.primaryBtnText}>{busy ? 'Saving...' : 'Confirm'}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

function AddAutoIncomeModal({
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
  const [title, setTitle] = useState('Monthly Salary');
  const [amount, setAmount] = useState('');
  const [day, setDay] = useState('1');
  const [accId, setAccId] = useState(accounts[0]?.id || '');
  const [catId, setCatId] = useState(categories[0]?.id || '');
  const [busy, setBusy] = useState(false);

  async function save() {
    const amt = Number(amount);
    if (!title.trim() || !(amt > 0) || !accId) return;
    setBusy(true);
    try {
      await api.createAutoIncome({
        title: title.trim(),
        amount: amt,
        day_of_month: Number(day || 1),
        payment_method_id: accId,
        category_id: catId || null,
      });
      await onSaved();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.modalOverlay}>
        <View style={styles.modalBox}>
          <Text style={styles.sectionTitle}>Auto-Credit Monthly Income</Text>
          <TextInput
            style={[styles.input, { marginTop: 12, marginBottom: 10 }]}
            placeholder="Title (e.g. Monthly Salary)"
            placeholderTextColor="#64748B"
            value={title}
            onChangeText={setTitle}
          />
          <TextInput
            style={[styles.input, { marginBottom: 10 }]}
            placeholder="Amount (₹)"
            placeholderTextColor="#64748B"
            keyboardType="numeric"
            value={amount}
            onChangeText={setAmount}
          />
          <TextInput
            style={[styles.input, { marginBottom: 10 }]}
            placeholder="Payday of Month (1 - 28)"
            placeholderTextColor="#64748B"
            keyboardType="number-pad"
            value={day}
            onChangeText={setDay}
          />
          <Text style={[styles.muted, { marginBottom: 6 }]}>Credit To Account:</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 14 }}>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {accounts.map((a) => (
                <Pressable
                  key={a.id}
                  style={[styles.pill, accId === a.id && styles.pillActive]}
                  onPress={() => setAccId(a.id)}
                >
                  <Text style={[styles.pillText, accId === a.id && styles.pillTextActive]}>{a.name}</Text>
                </Pressable>
              ))}
            </View>
          </ScrollView>
          <View style={styles.actionRow}>
            <Pressable style={styles.secondaryBtn} onPress={onClose} disabled={busy}>
              <Text style={styles.secondaryBtnText}>Cancel</Text>
            </Pressable>
            <Pressable style={styles.primaryBtn} onPress={save} disabled={busy}>
              <Text style={styles.primaryBtnText}>{busy ? 'Saving...' : 'Save Rule'}</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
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
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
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

function TxRow({ tx, onEdit, onDelete }: { tx: Transaction; onEdit?: () => void; onDelete?: () => void }) {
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
          {(onEdit || onDelete) && (
            <View style={{ flexDirection: 'row', gap: 6 }}>
              {onEdit && (
                <Pressable style={styles.secondaryBtn} onPress={onEdit}>
                  <Text style={styles.secondaryBtnText}>Edit</Text>
                </Pressable>
              )}
              {onDelete && (
                <Pressable style={styles.dangerBtn} onPress={onDelete}>
                  <Text style={styles.dangerBtnText}>Delete</Text>
                </Pressable>
              )}
            </View>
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
  defaultType = 'expense',
  editTx = null,
  onCategoryCreated,
  onClose,
  onSaved,
}: {
  visible: boolean;
  accounts: Account[];
  categories: Category[];
  defaultType?: TxType;
  editTx?: Transaction | null;
  onCategoryCreated: (cat: Category) => void;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [type, setType] = useState<TxType>(defaultType);
  const [amount, setAmount] = useState('');
  const [accountId, setAccountId] = useState('');
  const [toAccountId, setToAccountId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [notes, setNotes] = useState('');
  const [showNewCat, setShowNewCat] = useState(false);
  const [newCatName, setNewCatName] = useState('');

  useEffect(() => {
    if (editTx) {
      setType(editTx.type);
      setAmount(String(editTx.amount));
      setAccountId(editTx.payment_method_id || accounts[0]?.id || '');
      setToAccountId(editTx.to_payment_method_id || accounts[1]?.id || '');
      setCategoryId(editTx.category_id || '');
      setNotes(editTx.notes || '');
    } else {
      setType(defaultType);
      setAmount('');
      setNotes('');
    }
  }, [editTx, defaultType, visible, accounts]);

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

  const [saving, setSaving] = useState(false);

  async function save() {
    const amtNum = Number(amount);
    if (!amount || !Number.isFinite(amtNum) || amtNum <= 0) {
      Alert.alert('Invalid Amount', 'Please enter a valid amount greater than 0.');
      return;
    }
    const chosenAcc = accountId || accounts[0]?.id || '';
    if (!chosenAcc) {
      Alert.alert('No Account', 'Please create an account first in the Accounts tab.');
      return;
    }
    if (type === 'transfer' && (!toAccountId || toAccountId === chosenAcc)) {
      Alert.alert('Invalid Transfer', 'Please choose a different destination account.');
      return;
    }
    setSaving(true);
    try {
      if (editTx) {
        await api.updateTransaction(editTx.id, {
          amount: amtNum,
          type,
          category_id: type === 'transfer' ? null : categoryId || null,
          payment_method_id: chosenAcc,
          to_payment_method_id: type === 'transfer' ? toAccountId : null,
          notes: notes || undefined,
        });
      } else {
        await api.createTransaction({
          amount: amtNum,
          type,
          category_id: type === 'transfer' ? null : categoryId || null,
          payment_method_id: chosenAcc,
          to_payment_method_id: type === 'transfer' ? toAccountId : null,
          tx_date: new Date().toISOString(),
          notes: notes || undefined,
        });
      }
      setAmount('');
      setNotes('');
      await onSaved();
    } catch (e: unknown) {
      Alert.alert('Save Failed', e instanceof Error ? e.message : 'Unable to save transaction');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.modalOverlay}>
        <View style={styles.modalBox}>
          <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <Text style={styles.sectionTitle}>{editTx ? 'Edit Transaction' : 'New Transaction'}</Text>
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
            <Pressable style={styles.secondaryBtn} onPress={onClose} disabled={saving}>
              <Text style={styles.secondaryBtnText}>Cancel</Text>
            </Pressable>
            <Pressable style={styles.primaryBtn} onPress={save} disabled={saving}>
              <Text style={styles.primaryBtnText}>{saving ? 'Saving...' : 'Save'}</Text>
            </Pressable>
          </View>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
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
  const [creditLimit, setCreditLimit] = useState('');
  const [dueDay, setDueDay] = useState('');

  useEffect(() => {
    if (account) {
      setName(account.name);
      setType(account.type);
      setBalance(String(account.balance));
      setCreditLimit(account.credit_limit ? String(account.credit_limit) : '');
      setDueDay(account.due_day ? String(account.due_day) : '');
    } else {
      setName('');
      setType('bank');
      setBalance('0');
      setCreditLimit('');
      setDueDay('');
    }
  }, [account, visible]);

  async function save() {
    if (!name.trim()) return;
    const cardFields =
      type === 'card'
        ? { credit_limit: creditLimit ? Number(creditLimit) : null, due_day: dueDay ? Number(dueDay) : null }
        : {};
    if (account) {
      await api.updateAccount(account.id, { name: name.trim(), type, balance: Number(balance || 0), ...cardFields });
    } else {
      await api.createAccount({ name: name.trim(), type, balance: Number(balance || 0), ...cardFields });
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
          {type === 'card' && (
            <>
              <TextInput
                style={[styles.input, { marginTop: 8 }]}
                placeholder="Credit Limit ₹ (optional)"
                placeholderTextColor="#64748b"
                keyboardType="numeric"
                value={creditLimit}
                onChangeText={setCreditLimit}
              />
              <TextInput
                style={[styles.input, { marginTop: 8 }]}
                placeholder="Card Due Day (1 - 31, optional)"
                placeholderTextColor="#64748b"
                keyboardType="number-pad"
                value={dueDay}
                onChangeText={setDueDay}
              />
            </>
          )}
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
  defaultType = 'stock',
  onClose,
  onSaved,
}: {
  visible: boolean;
  accounts: Account[];
  defaultType?: AssetType;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [symbol, setSymbol] = useState('');
  const [assetType, setAssetType] = useState<AssetType>(defaultType);
  const [quantity, setQuantity] = useState('1');
  const [price, setPrice] = useState('');
  const [returnsAmount, setReturnsAmount] = useState('');
  const [accountId, setAccountId] = useState<string | null>(null);
  const [sipDay, setSipDay] = useState('5');
  const [sipAmount, setSipAmount] = useState('');
  const [interestRate, setInterestRate] = useState('');
  const [maturityDate, setMaturityDate] = useState('');

  useEffect(() => {
    setAssetType(defaultType);
  }, [defaultType, visible]);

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
      ...(assetType === 'sip'
        ? {
            sip_day: Number(sipDay || 5),
            sip_amount: sipAmount ? Number(sipAmount) : undefined,
          }
        : {}),
      ...(assetType === 'fd'
        ? {
            interest_rate: interestRate ? Number(interestRate) : null,
            maturity_date: maturityDate ? `${maturityDate}T00:00:00Z` : null,
          }
        : {}),
    });
    setName('');
    setSymbol('');
    setPrice('');
    setReturnsAmount('');
    setSipDay('5');
    setSipAmount('');
    setInterestRate('');
    setMaturityDate('');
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
          {assetType === 'sip' && (
            <>
              <TextInput
                style={[styles.input, { marginTop: 8 }]}
                placeholder="Monthly SIP Date (1 - 28, e.g. 5)"
                placeholderTextColor="#64748b"
                keyboardType="number-pad"
                value={sipDay}
                onChangeText={setSipDay}
              />
              <TextInput
                style={[styles.input, { marginTop: 8 }]}
                placeholder="Monthly SIP Amount ₹ (optional)"
                placeholderTextColor="#64748b"
                keyboardType="numeric"
                value={sipAmount}
                onChangeText={setSipAmount}
              />
            </>
          )}
          {assetType === 'fd' && (
            <>
              <TextInput
                style={[styles.input, { marginTop: 8 }]}
                placeholder="Interest Rate % p.a. (e.g. 7.25)"
                placeholderTextColor="#64748b"
                keyboardType="numeric"
                value={interestRate}
                onChangeText={setInterestRate}
              />
              <TextInput
                style={[styles.input, { marginTop: 8 }]}
                placeholder="Maturity Date (YYYY-MM-DD, optional)"
                placeholderTextColor="#64748b"
                value={maturityDate}
                onChangeText={setMaturityDate}
              />
            </>
          )}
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

function MobileGuideModal({ onClose }: { onClose: () => void }) {
  const guide = [
    ['Home & Carry-Forward', 'View Net Worth, Safe-to-Spend Today, Top Spending Breakdown, and Day/Week/Month/Year carry-forward balances.'],
    ['Smart Quick Add', 'Type naturally like "Spent 250 food via UPI" or tap a preset chip. Learns your category choices automatically.'],
    ['Cashflow & Calendar', 'Search/filter transactions, view the monthly Financial Calendar, or export CSV.'],
    ['Investments & SIPs', 'Track Stocks, Mutual Funds, Monthly SIPs (with due popup & Auto-Pay), FDs (rate & maturity countdown), and Gold.'],
    ['Smart Savings Hub', 'Digital Box, 365-Day (₹66,795), 100-Box (₹1,01,000), 100-Day Mini Challenge & Habits. Kept separate from bank balances.'],
    ['Accounts, Debts & Bills', 'Manage Bank/UPI/Credit Cards, Udhaar (Lent/Borrowed), 93-day Recharge Reminders, Auto-Salary & Cloud Sync.'],
  ];
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.modalOverlay}>
        <View style={[styles.modalBox, { maxHeight: '85%' }]}>
          <View style={[styles.rowBetween, { marginBottom: 10 }]}>
            <Text style={styles.sectionTitle}>How VaravuSelavu Works</Text>
            <Pressable style={styles.secondaryBtn} onPress={onClose}>
              <Text style={styles.secondaryBtnText}>Close</Text>
            </Pressable>
          </View>
          <ScrollView>
            <View style={{ gap: 10 }}>
              {guide.map(([title, desc]) => (
                <View key={title} style={styles.card}>
                  <Text style={[styles.cardTitle, { color: '#C4B5FD', marginBottom: 4 }]}>{title}</Text>
                  <Text style={styles.muted}>{desc}</Text>
                </View>
              ))}
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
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
  const [accId, setAccId] = useState(accounts[0]?.id || '');

  return (
    <Modal visible animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.modalOverlay}>
        <View style={styles.modalBox}>
          <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <View style={styles.rowBetween}>
            <Text style={styles.sectionTitle}>Add Loan EMI</Text>
            <Pressable style={styles.secondaryBtn} onPress={onClose}>
              <Text style={styles.secondaryBtnText}>Close</Text>
            </Pressable>
          </View>
          <View style={{ gap: 10, marginTop: 10 }}>
            <TextInput
              style={styles.input}
              placeholder="Loan name (e.g. Bike EMI)"
              placeholderTextColor="#64748b"
              value={loanName}
              onChangeText={setLoanName}
            />
            <TextInput
              style={styles.input}
              placeholder="Monthly EMI amount (₹)"
              placeholderTextColor="#64748b"
              keyboardType="numeric"
              value={monthlyAmount}
              onChangeText={setMonthlyAmount}
            />
            <View style={styles.twoCol}>
              <TextInput
                style={[styles.input, { flex: 1 }]}
                placeholder="Total months"
                placeholderTextColor="#64748b"
                keyboardType="numeric"
                value={monthsTotal}
                onChangeText={setMonthsTotal}
              />
              <TextInput
                style={[styles.input, { flex: 1 }]}
                placeholder="Months paid"
                placeholderTextColor="#64748b"
                keyboardType="numeric"
                value={monthsPaid}
                onChangeText={setMonthsPaid}
              />
            </View>
            <TextInput
              style={styles.input}
              placeholder="Next due date (YYYY-MM-DD)"
              placeholderTextColor="#64748b"
              value={nextDueDate}
              onChangeText={setNextDueDate}
            />
            {accounts.length > 0 && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  {accounts.map((a) => (
                    <Pressable
                      key={a.id}
                      style={[styles.pill, accId === a.id && styles.pillActive]}
                      onPress={() => setAccId(a.id)}
                    >
                      <Text style={[styles.pillText, accId === a.id && styles.pillTextActive]}>{a.name}</Text>
                    </Pressable>
                  ))}
                </View>
              </ScrollView>
            )}
            <Pressable
              style={[styles.primaryBtn, { alignItems: 'center', marginTop: 6 }]}
              onPress={async () => {
                const amt = Number(monthlyAmount);
                const tot = Number(monthsTotal);
                const paid = Number(monthsPaid) || 0;
                if (!loanName.trim() || !(amt > 0) || !(tot >= 1)) {
                  Alert.alert('Invalid EMI', 'Enter a loan name, EMI amount, and total months.');
                  return;
                }
                await api.createEmi({
                  loan_name: loanName.trim(),
                  monthly_amount: amt,
                  months_total: tot,
                  months_paid: paid,
                  next_due_date: nextDueDate,
                  payment_method_id: accId || null,
                });
                await onSaved();
              }}
            >
              <Text style={styles.primaryBtnText}>Save EMI</Text>
            </Pressable>
          </View>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#070B14' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(148, 163, 184, 0.16)',
    backgroundColor: '#0F172A',
  },
  headerTitle: { color: '#F8FAFC', fontSize: 20, fontWeight: '800' },
  headerSub: { color: '#94A3B8', fontSize: 12, marginTop: 2 },
  scroll: { flex: 1 },
  scrollContent: { padding: 14, gap: 12, paddingBottom: 24 },
  card: {
    backgroundColor: '#0F172A',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.16)',
    borderRadius: 16,
    padding: 14,
  },
  twoCol: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  halfCard: { flex: 1 },
  actionRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  label: { color: '#94A3B8', fontSize: 12, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5 },
  bigValue: { color: '#F8FAFC', fontSize: 30, fontWeight: '800', marginVertical: 6 },
  statVal: { color: '#F8FAFC', fontSize: 18, fontWeight: '700', marginTop: 4 },
  cardTitle: { color: '#F8FAFC', fontSize: 16, fontWeight: '700' },
  muted: { color: '#94A3B8', fontSize: 13 },
  sectionTitle: { color: '#F8FAFC', fontSize: 18, fontWeight: '800', marginBottom: 6 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  incomeText: { color: '#10D99B' },
  expenseText: { color: '#FF5C7A' },
  transferText: { color: '#38BDF8' },
  badge: {
    color: '#DDD6FE',
    backgroundColor: '#1E293B',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'capitalize',
  },
  primaryBtn: { backgroundColor: '#7C5CFF', paddingHorizontal: 16, paddingVertical: 10, borderRadius: 12 },
  primaryBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 14 },
  secondaryBtn: {
    backgroundColor: '#1E293B',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.2)',
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 11,
  },
  secondaryBtnText: { color: '#F8FAFC', fontWeight: '600', fontSize: 13 },
  dangerBtn: {
    backgroundColor: 'rgba(255, 92, 122, 0.16)',
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 11,
  },
  dangerBtnText: { color: '#FDA4AF', fontWeight: '700', fontSize: 13 },
  pillRow: { flexDirection: 'row', gap: 8, marginBottom: 10, flexWrap: 'wrap' },
  pill: { backgroundColor: '#1E293B', paddingHorizontal: 14, paddingVertical: 9, borderRadius: 999 },
  pillActive: { backgroundColor: '#7C5CFF' },
  pillText: { color: '#94A3B8', fontSize: 13, fontWeight: '700' },
  pillTextActive: { color: '#FFFFFF' },
  tabBar: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderTopColor: 'rgba(148, 163, 184, 0.16)',
    backgroundColor: '#0F172A',
    paddingVertical: 6,
    paddingHorizontal: 6,
    gap: 4,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 7,
    borderRadius: 12,
  },
  tabItemActive: { backgroundColor: 'rgba(124, 92, 255, 0.22)' },
  tabText: { color: '#94A3B8', fontSize: 11, fontWeight: '600' },
  tabTextActive: { color: '#DDD6FE', fontWeight: '800' },
  progressTrack: {
    width: '100%',
    height: 8,
    backgroundColor: '#070B14',
    borderRadius: 999,
    overflow: 'hidden',
    marginTop: 8,
  },
  progressFill: { height: '100%', borderRadius: 999 },
  errorBanner: { backgroundColor: 'rgba(255, 92, 122, 0.18)', padding: 12, marginHorizontal: 16, marginTop: 10, borderRadius: 12 },
  errorText: { color: '#FDA4AF', fontSize: 13 },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(2, 6, 23, 0.8)', justifyContent: 'center', padding: 18 },
  modalBox: { backgroundColor: '#0F172A', borderRadius: 20, padding: 20, maxHeight: '88%', borderWidth: 1, borderColor: 'rgba(148, 163, 184, 0.24)' },
  input: {
    backgroundColor: '#070B14',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.2)',
    borderRadius: 12,
    padding: 12,
    fontSize: 15,
    color: '#F8FAFC',
  },
});

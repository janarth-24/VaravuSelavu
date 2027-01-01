import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { api, fmtMoney } from './api';
import type { Account, ChallengeMode, FinancialHabit, Period, SavingsChallenge, SavingsGoal, SmartSavingsSummary } from './types';

type HubPage = 'overview' | 'digital_box' | '365_day' | '100_box' | '100_day' | 'habits' | 'history';

export function MobileSmartSavingsHub({
  goals,
  hideBalances,
  onGoalsChanged,
}: {
  goals: SavingsGoal[];
  hideBalances: boolean;
  onGoalsChanged: () => Promise<void>;
}) {
  const [sub, setSub] = useState<HubPage>('overview');
  const [period, setPeriod] = useState<Period>('month');
  const [summary, setSummary] = useState<SmartSavingsSummary | null>(null);
  const [challenges, setChallenges] = useState<SavingsChallenge[]>([]);
  const [habits, setHabits] = useState<FinancialHabit[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [deductAccId, setDeductAccId] = useState<string>('');
  const [pendingBoxAmt, setPendingBoxAmt] = useState<number | null>(null);
  const [habitTitle, setHabitTitle] = useState('');
  const [customAmt, setCustomAmt] = useState('');
  const [selectedSlot, setSelectedSlot] = useState<number | null>(null);

  const mask = (v: string | number) => (hideBalances ? '₹••••••' : fmtMoney(v));

  const loadHub = useCallback(async () => {
    const [sum, chs, hbs, accs] = await Promise.all([
      api.getSavingsSummary(period),
      api.listSavingsChallenges(),
      api.listHabits(),
      api.listAccounts(),
    ]);
    setSummary(sum);
    setChallenges(chs);
    setHabits(hbs);
    setAccounts(accs);
  }, [period]);

  useEffect(() => {
    loadHub();
  }, [loadHub]);

  const box = challenges.find((c) => c.challenge_type === 'digital_box') || null;
  const activeChallenge =
    sub === '365_day' || sub === '100_box' || sub === '100_day'
      ? challenges.find((c) => c.challenge_type === sub) || null
      : null;

  const todayStr = new Date().toISOString().slice(0, 10);

  return (
    <View style={{ gap: 12 }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <View style={{ flexDirection: 'row', gap: 6 }}>
          {(
            [
              ['overview', 'Overview'],
              ['digital_box', 'Digital Box'],
              ['365_day', '365-Day'],
              ['100_box', '100-Box'],
              ['100_day', '100-Day'],
              ['habits', 'Habits'],
              ['history', 'History'],
            ] as const
          ).map(([k, label]) => (
            <Pressable key={k} style={[s.pill, sub === k && s.pillActive]} onPress={() => setSub(k)}>
              <Text style={[s.pillText, sub === k && s.pillTextActive]}>{label}</Text>
            </Pressable>
          ))}
        </View>
      </ScrollView>

      <View style={[s.card, { borderColor: '#10D99B' }]}>
        <Text style={s.muted}>
          Savings records are self-reported and kept separate from your actual bank/cash balances.
        </Text>
      </View>

      {sub === 'overview' && summary && (
        <>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            {(['day', 'week', 'month', 'year'] as const).map((p) => (
              <Pressable key={p} style={[s.pill, period === p && s.pillActive]} onPress={() => setPeriod(p)}>
                <Text style={[s.pillText, period === p && s.pillTextActive]}>{p.toUpperCase()}</Text>
              </Pressable>
            ))}
          </View>
          <View style={s.card}>
            <Text style={s.label}>Total Confirmed Saved</Text>
            <Text style={[s.bigVal, { color: '#10D99B' }]}>{mask(summary.total_saved)}</Text>
            <Text style={s.muted}>
              This {period}: {mask(summary.period_saved)} · Streak: {summary.current_streak}d · Habits: {summary.habit_completion_percent}%
            </Text>
            <Text style={[s.muted, { marginTop: 4 }]}>
              Active: {summary.active_challenges} · Completed: {summary.completed_challenges} · Remaining: {mask(summary.remaining_target)}
            </Text>
          </View>

          <View style={s.card}>
            <Text style={s.title}>Budget-Aware Suggestion</Text>
            <Text style={[s.muted, { marginTop: 4 }]}>
              Daily: {mask(summary.recommendation.suggested_daily)} · Weekly: {mask(summary.recommendation.suggested_weekly)} · Monthly: {mask(summary.recommendation.suggested_monthly)}
            </Text>
            <Text style={[s.muted, { fontSize: 11, marginTop: 4 }]}>{summary.recommendation.disclaimer}</Text>
          </View>
        </>
      )}

      {sub === 'digital_box' && (
        <View style={s.card}>
          <Text style={s.title}>Digital Savings Box</Text>
          {!box ? (
            <Pressable
              style={[s.primaryBtn, { marginTop: 10, alignSelf: 'flex-start' }]}
              onPress={async () => {
                await api.createSavingsChallenge({
                  challenge_type: 'digital_box',
                  title: 'Digital Savings Box',
                  mode: 'flexible',
                  min_amount: 10,
                  max_amount: 500,
                  target_amount: 5000,
                  total_slots: 30,
                });
                await loadHub();
              }}
            >
              <Text style={s.primaryBtnText}>+ Start Digital Box (₹5,000)</Text>
            </Pressable>
          ) : (
            <>
              <Text style={[s.muted, { marginTop: 6 }]}>
                Saved: {mask(box.saved_amount)} / {mask(box.target_amount)} ({box.progress_percent}%)
              </Text>
              <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginTop: 10 }}>
                <Pressable
                  style={s.primaryBtn}
                  onPress={() => setPendingBoxAmt(Math.floor(Math.random() * 491) + 10)}
                >
                  <Text style={s.primaryBtnText}>Pick Random (₹10–₹500)</Text>
                </Pressable>
                {[10, 20, 50, 100, 200, 500].map((amt) => (
                  <Pressable key={amt} style={s.secondaryBtn} onPress={() => setPendingBoxAmt(amt)}>
                    <Text style={s.secondaryBtnText}>₹{amt}</Text>
                  </Pressable>
                ))}
              </View>
              {pendingBoxAmt !== null && (
                <View style={[s.card, { marginTop: 12, borderColor: '#7C5CFF' }]}>
                  <Text style={s.title}>Selected: {fmtMoney(pendingBoxAmt)}</Text>
                  <Text style={[s.muted, { marginTop: 6, marginBottom: 4 }]}>Deduct from Account (Log in Cashflow):</Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                    <View style={{ flexDirection: 'row', gap: 6 }}>
                      <Pressable style={[s.pill, deductAccId === '' && s.pillActive]} onPress={() => setDeductAccId('')}>
                        <Text style={[s.pillText, deductAccId === '' && s.pillTextActive]}>None</Text>
                      </Pressable>
                      {accounts.map((a) => (
                        <Pressable key={a.id} style={[s.pill, deductAccId === a.id && s.pillActive]} onPress={() => setDeductAccId(a.id)}>
                          <Text style={[s.pillText, deductAccId === a.id && s.pillTextActive]}>{a.name}</Text>
                        </Pressable>
                      ))}
                    </View>
                  </ScrollView>
                  <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
                    <Pressable
                      style={s.primaryBtn}
                      onPress={async () => {
                        const slot = (box.completed_slots.length ? Math.max(...box.completed_slots) : 0) + 1;
                        await api.confirmSavingsSlot(box.id, {
                          slot_index: slot,
                          amount: pendingBoxAmt,
                          goal_id: goals[0]?.id || null,
                          payment_method_id: deductAccId || null,
                        });
                        setPendingBoxAmt(null);
                        await loadHub();
                        await onGoalsChanged();
                      }}
                    >
                      <Text style={s.primaryBtnText}>Confirm Saved</Text>
                    </Pressable>
                    <Pressable style={s.secondaryBtn} onPress={() => setPendingBoxAmt(null)}>
                      <Text style={s.secondaryBtnText}>Cancel</Text>
                    </Pressable>
                  </View>
                </View>
              )}
            </>
          )}
        </View>
      )}

      {(sub === '365_day' || sub === '100_box' || sub === '100_day') && (
        <View style={s.card}>
          <Text style={s.title}>
            {sub === '365_day'
              ? '365-Day Challenge (₹66,795)'
              : sub === '100_box'
              ? '100-Box Challenge (₹1,01,000)'
              : '100-Day Mini Challenge'}
          </Text>
          {!activeChallenge ? (
            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
              {(['fixed', 'flexible'] as ChallengeMode[]).map((m) => (
                <Pressable
                  key={m}
                  style={s.primaryBtn}
                  onPress={async () => {
                    await api.createSavingsChallenge({
                      challenge_type: sub,
                      title: sub === '365_day' ? '365-Day Challenge' : sub === '100_box' ? '100-Box Challenge' : '100-Day Challenge',
                      mode: m,
                      step_amount: 20,
                      daily_amount: 50,
                      total_slots: sub === '365_day' ? 365 : 100,
                    });
                    await loadHub();
                  }}
                >
                  <Text style={s.primaryBtnText}>Start ({m})</Text>
                </Pressable>
              ))}
            </View>
          ) : (
            <>
              <Text style={[s.muted, { marginTop: 6 }]}>
                Saved: {mask(activeChallenge.saved_amount)} / {mask(activeChallenge.target_amount)} ({activeChallenge.progress_percent}%) ·{' '}
                {activeChallenge.status.toUpperCase()}
              </Text>
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
                <Pressable
                  style={s.secondaryBtn}
                  onPress={async () => {
                    await api.updateSavingsChallenge(activeChallenge.id, {
                      status: activeChallenge.status === 'paused' ? 'active' : 'paused',
                    });
                    await loadHub();
                  }}
                >
                  <Text style={s.secondaryBtnText}>{activeChallenge.status === 'paused' ? 'Resume' : 'Pause'}</Text>
                </Pressable>
              </View>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 12 }}>
                {Array.from(
                  { length: Math.min(40, Number(activeChallenge.config?.total_slots || 100)) },
                  (_, i) => i + 1
                ).map((slot) => {
                  const done = activeChallenge.completed_slots.includes(slot);
                  const amt = sub === '100_box' ? slot * Number(activeChallenge.config?.step_amount || 20) : sub === '365_day' ? slot : Number(activeChallenge.config?.daily_amount || 50);
                  return (
                    <Pressable
                      key={slot}
                      disabled={done || activeChallenge.status === 'paused'}
                      onPress={() => {
                        setSelectedSlot(slot);
                        setCustomAmt(String(amt));
                      }}
                      style={[
                        s.slotBox,
                        done && { borderColor: '#10D99B', backgroundColor: 'rgba(16, 217, 155, 0.2)' },
                      ]}
                    >
                      <Text style={{ color: done ? '#10D99B' : '#F8FAFC', fontSize: 11, fontWeight: '700' }}>
                        #{slot} ₹{amt}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              {selectedSlot !== null && (
                <View style={[s.card, { marginTop: 12, borderColor: '#7C5CFF' }]}>
                  <Text style={s.title}>Confirm Slot #{selectedSlot}</Text>
                  <TextInput
                    style={[s.input, { marginTop: 8 }]}
                    keyboardType="numeric"
                    value={customAmt}
                    onChangeText={setCustomAmt}
                  />
                  <Text style={[s.muted, { marginTop: 8, marginBottom: 4 }]}>Deduct from Account (Log in Cashflow):</Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                    <View style={{ flexDirection: 'row', gap: 6 }}>
                      <Pressable style={[s.pill, deductAccId === '' && s.pillActive]} onPress={() => setDeductAccId('')}>
                        <Text style={[s.pillText, deductAccId === '' && s.pillTextActive]}>None</Text>
                      </Pressable>
                      {accounts.map((a) => (
                        <Pressable key={a.id} style={[s.pill, deductAccId === a.id && s.pillActive]} onPress={() => setDeductAccId(a.id)}>
                          <Text style={[s.pillText, deductAccId === a.id && s.pillTextActive]}>{a.name}</Text>
                        </Pressable>
                      ))}
                    </View>
                  </ScrollView>
                  <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
                    <Pressable
                      style={s.primaryBtn}
                      onPress={async () => {
                        try {
                          await api.confirmSavingsSlot(activeChallenge.id, {
                            slot_index: selectedSlot,
                            amount: Number(customAmt || 0),
                            payment_method_id: deductAccId || null,
                          });
                          setSelectedSlot(null);
                          await loadHub();
                          await onGoalsChanged();
                        } catch (e: unknown) {
                          Alert.alert('Error', e instanceof Error ? e.message : 'Failed');
                        }
                      }}
                    >
                      <Text style={s.primaryBtnText}>Confirm Saved</Text>
                    </Pressable>
                    <Pressable style={s.secondaryBtn} onPress={() => setSelectedSlot(null)}>
                      <Text style={s.secondaryBtnText}>Cancel</Text>
                    </Pressable>
                  </View>
                </View>
              )}
            </>
          )}
        </View>
      )}

      {sub === 'habits' && (
        <View style={{ gap: 10 }}>
          <View style={s.card}>
            <Text style={s.title}>Add Custom Financial Habit</Text>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
              <TextInput
                style={[s.input, { flex: 1 }]}
                placeholder="e.g. No impulse buying"
                placeholderTextColor="#64748B"
                value={habitTitle}
                onChangeText={setHabitTitle}
              />
              <Pressable
                style={s.primaryBtn}
                onPress={async () => {
                  if (!habitTitle.trim()) return;
                  await api.createHabit({ title: habitTitle.trim(), frequency: 'daily' });
                  setHabitTitle('');
                  await loadHub();
                }}
              >
                <Text style={s.primaryBtnText}>Add</Text>
              </Pressable>
            </View>
          </View>
          {habits.map((h) => {
            const done = h.completed_dates.includes(todayStr);
            return (
              <View key={h.id} style={s.card}>
                <Text style={s.title}>{h.title}</Text>
                <Text style={s.muted}>
                  {h.frequency.toUpperCase()} · Streak: {h.current_streak}d · Month: {h.monthly_completion_percent}%
                </Text>
                <View style={{ flexDirection: 'row', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
                  <Pressable
                    style={done ? s.primaryBtn : s.secondaryBtn}
                    onPress={async () => {
                      await api.logHabit(h.id, { log_date: todayStr, status: 'completed' });
                      await loadHub();
                    }}
                  >
                    <Text style={done ? s.primaryBtnText : s.secondaryBtnText}>{done ? 'Done ✓' : 'Mark Done'}</Text>
                  </Pressable>
                  <Pressable
                    style={s.secondaryBtn}
                    onPress={async () => {
                      await api.logHabit(h.id, { log_date: todayStr, status: 'skipped' });
                      await loadHub();
                    }}
                  >
                    <Text style={s.secondaryBtnText}>Skip</Text>
                  </Pressable>
                  <Pressable
                    style={s.secondaryBtn}
                    onPress={async () => {
                      await api.updateHabit(h.id, { status: h.status === 'paused' ? 'active' : 'paused' });
                      await loadHub();
                    }}
                  >
                    <Text style={s.secondaryBtnText}>{h.status === 'paused' ? 'Resume' : 'Pause'}</Text>
                  </Pressable>
                </View>
              </View>
            );
          })}
        </View>
      )}

      {sub === 'history' && summary && (
        <View style={s.card}>
          <Text style={s.title}>Confirmed Savings History ({summary.recent_records.length})</Text>
          {summary.recent_records.length === 0 ? (
            <Text style={[s.muted, { marginTop: 6 }]}>No savings records yet.</Text>
          ) : (
            summary.recent_records.map((r) => (
              <View key={r.id} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: '#293548' }}>
                <Text style={{ color: '#F8FAFC' }}>
                  {r.challenge_title || 'Savings'} {r.slot_index ? `#${r.slot_index}` : ''}
                </Text>
                <Text style={{ color: '#10D99B', fontWeight: '700' }}>+{mask(r.amount)}</Text>
              </View>
            ))
          )}
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: '#111827', borderWidth: 1, borderColor: '#293548', borderRadius: 16, padding: 14 },
  title: { color: '#F8FAFC', fontSize: 16, fontWeight: '700' },
  label: { color: '#94A3B8', fontSize: 13, fontWeight: '600' },
  bigVal: { color: '#F8FAFC', fontSize: 28, fontWeight: '800', marginVertical: 4 },
  muted: { color: '#94A3B8', fontSize: 13 },
  pill: { backgroundColor: '#1E293B', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999 },
  pillActive: { backgroundColor: '#7C5CFF' },
  pillText: { color: '#94A3B8', fontSize: 12, fontWeight: '700' },
  pillTextActive: { color: '#FFFFFF' },
  primaryBtn: { backgroundColor: '#7C5CFF', paddingHorizontal: 14, paddingVertical: 9, borderRadius: 10 },
  primaryBtnText: { color: '#FFFFFF', fontWeight: '700', fontSize: 13 },
  secondaryBtn: { backgroundColor: '#1E293B', borderWidth: 1, borderColor: '#293548', paddingHorizontal: 12, paddingVertical: 9, borderRadius: 10 },
  secondaryBtnText: { color: '#F8FAFC', fontWeight: '600', fontSize: 13 },
  slotBox: { flexBasis: '22%', flexGrow: 1, paddingVertical: 8, borderRadius: 8, alignItems: 'center', backgroundColor: '#090D16', borderWidth: 1, borderColor: '#293548' },
  input: { backgroundColor: '#090D16', borderWidth: 1, borderColor: '#293548', borderRadius: 10, padding: 10, color: '#F8FAFC', fontSize: 14 },
});

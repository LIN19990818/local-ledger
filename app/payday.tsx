import React, { useMemo, useRef, useState } from 'react';
import { Keyboard, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { format } from 'date-fns';
import { Button, Card, Input } from '../src/components/ui';
import { ConfirmService, ToastService } from '../src/services/feedback';
import { useAppStore } from '../src/store';
import { spacing, typography, useTheme } from '../src/theme';
import { formatCurrency } from '../src/utils/helpers';
import { nextPayday, parseDailyAmount, paydayForecast, type PaydayPlan } from '../src/utils/paydayForecast';
import { useLedgerDay } from '../src/utils/useLedgerDay';

export default function PaydayScreen() {
  const router = useRouter();
  const { c } = useTheme();
  const { settings, account, transactions, updateSettings } = useAppStore();
  const saved = settings?.paydayPlan;
  const [dayText, setDayText] = useState(saved ? String(saved.day) : '');
  const [dailyText, setDailyText] = useState(saved ? String(saved.dailyCents / 100) : '');
  const [special, setSpecial] = useState<Record<string, string>>(() =>
    Object.fromEntries(Object.entries(saved?.overrides ?? {}).map(([date, cents]) => [date, String(cents / 100)])));
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const saving = useRef(false);
  const today = useLedgerDay();
  const todayKey = format(today, 'yyyy-MM-dd');
  const day = Number(dayText.trim());
  const dailyCents = parseDailyAmount(dailyText);
  const validDay = /^\d{1,2}$/.test(dayText.trim()) && day >= 1 && day <= 31;
  const { plan, invalidOverride } = useMemo(() => {
    const overrides: Record<string, number> = {};
    let invalidOverride = '';
    const end = validDay ? format(nextPayday(day, new Date(today)), 'yyyy-MM-dd') : '';
    for (const [key, input] of Object.entries(special)) {
      if (key < todayKey || key >= end || !input.trim()) continue;
      const cents = parseDailyAmount(input);
      if (cents === null) invalidOverride = key;
      else overrides[key] = cents;
    }
    return { plan: validDay && dailyCents !== null ? { day, dailyCents, overrides } : null, invalidOverride };
  }, [special, today, todayKey, validDay, day, dailyCents]);
  const forecast = useMemo(() => plan ? paydayForecast(plan, account?.balance ?? 0, transactions, new Date(today)) : null,
    [plan, account?.balance, transactions, today]);

  async function persist(value: PaydayPlan | null) {
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    try {
      if (!await updateSettings({ paydayPlan: value })) throw new Error();
      Keyboard.dismiss();
      ToastService.show(value ? '工资日预测已保存' : '工资日预测已关闭', 'success');
      if (value) router.replace('/');
      else router.back();
    } catch {
      setError('设置未能保存，请重试');
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  function save() {
    if (!validDay) return setError('发薪日请输入 1 至 31 的整数');
    if (!plan) return setError('每天预计支出请输入非负金额，最多两位小数');
    if (invalidOverride) return setError(`${invalidOverride} 的金额有误，请调整或清空`);
    void persist(plan);
  }

  const body = [typography.body, { color: c.textSecondary }];
  return <SafeAreaView style={[styles.screen, { backgroundColor: c.bg }]}>
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Button title="返回" variant="ghost" icon="chevron-back" style={{ alignSelf: 'flex-start' }} onPress={() => router.back()} />
      <Text accessibilityRole="header" style={[typography.pageTitle, { color: c.text }]}>工资日预测</Text>
      <Card style={styles.card}>
        <Input label="每月发薪日" accessibilityLabel="每月发薪日" placeholder="1 至 31" keyboardType="number-pad"
          value={dayText} onChangeText={text => { setDayText(text); setError(''); }} maxLength={2} />
        <Input label="每天预计支出（元）" accessibilityLabel="每天预计支出" placeholder="例如 60.00" keyboardType="decimal-pad"
          value={dailyText} onChangeText={text => { setDailyText(text); setError(''); }} />
        <Text style={body}>从今天算到发薪前一天。遇到当月没有的发薪日期，按月末计算。</Text>
      </Card>
      {forecast && <Card style={styles.card}>
        <Text style={[typography.sectionTitle, { color: c.text }]}>
          {forecast.days.length ? `${format(forecast.payday, 'M月d日')} 发薪 · 还有 ${forecast.days.length} 天` : '今天是发薪日'}
        </Text>
        <Text style={body}>预计还要花</Text>
        <Text style={[styles.amount, { color: c.text }]}>{invalidOverride ? '—' : formatCurrency(forecast.remaining / 100)}</Text>
        {!invalidOverride && <Text style={{ color: forecast.projectedBalance < 0 ? c.danger : c.textSecondary }}>
          当前余额 {formatCurrency(account?.balance ?? 0)} · {forecast.projectedBalance < 0 ? '预计缺口' : '预计余款'} {formatCurrency(Math.abs(forecast.projectedBalance) / 100)}
        </Text>}
        <Text style={body}>{forecast.days.length
          ? `今天已记支出 ${formatCurrency(forecast.spentToday / 100)}，只计今天计划中尚未花的部分。预测不计未来工资。`
          : '本期预测已到期，明天起自动估算下一次发薪前的支出。'}</Text>
      </Card>}
      {forecast && forecast.days.length > 0 && <Card style={styles.card}>
        <Button title={expanded ? '收起每日明细' : '查看明细 · 调整某天支出'} variant="secondary"
          accessibilityState={{ expanded }} onPress={() => setExpanded(v => !v)} />
        {expanded && <>
          <Text style={body}>填入当天预计总额，留空沿用默认金额。单日设置只对该日期有效。</Text>
          {forecast.days.map(({ key, date }) => <View key={key} style={styles.row}>
            <Text style={[body, styles.date]}>{key === todayKey ? '今天' : format(date, 'M月d日')}</Text>
            <Input containerStyle={{ flex: 1 }} accessibilityLabel={`${key}预计支出`} keyboardType="decimal-pad"
              value={special[key] ?? ''} placeholder={dailyText} onChangeText={text => {
                setSpecial(prev => ({ ...prev, [key]: text })); setError('');
              }} />
            <Text style={body}>元</Text>
          </View>)}
        </>}
      </Card>}
      {error ? <Text accessibilityRole="alert" style={{ color: c.danger }}>{error}</Text> : null}
      <Button title={busy ? '正在保存…' : '保存预测'} disabled={busy} onPress={save} />
      {saved && <Button title="关闭预测" variant="ghost" disabled={busy} onPress={async () => {
        if (await ConfirmService.confirm({ title: '关闭工资日预测？', message: '将清除发薪日和预计金额设置。', confirmText: '关闭预测' })) await persist(null);
      }} />}
    </ScrollView>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  content: { width: '100%', maxWidth: 600, alignSelf: 'center', padding: spacing.md, paddingBottom: spacing.xl, gap: spacing.md },
  card: { gap: spacing.sm },
  amount: { fontSize: 32, fontWeight: '700', fontVariant: ['tabular-nums'] },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  date: { minWidth: 70 },
});


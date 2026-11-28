import { useCallback, useEffect, useRef, useState } from 'react';
import { Stack } from 'expo-router';
import {
  View,
  Text,
  Pressable,
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Platform,
  StatusBar as NativeStatusBar,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useAppStore } from '../src/store';
import { initDatabase } from '../src/database/init';
import { ThemeProvider, useTheme, typography, radius, spacing } from '../src/theme';
import { SmartCategoryService } from '../src/services/SmartCategoryService';
import { NotificationService } from '../src/services/NotificationService';
import { BackupService } from '../src/services/BackupService';
import { FeedbackHost } from '../src/services/feedback';
import { ErrorBoundary } from '../src/components/ErrorBoundary';
import { logger } from '../src/utils/logger';
import { PhoneSyncService } from '../src/services/sync/service';
import {
  StartupPresentation,
  runStartupSequence,
  StartupIssue,
} from '../src/utils/startupPresentation';

function ThemedStatusBar() {
  const { c, isDark } = useTheme();
  // Expo 55 intentionally omits backgroundColor. Older Android still has an
  // opaque status-bar view, so color it explicitly; edge-to-edge uses the root canvas.
  const legacyAndroid = Platform.OS === 'android' && Number(Platform.Version) < 35;
  return <NativeStatusBar barStyle={isDark ? 'light-content' : 'dark-content'}
    {...(legacyAndroid ? { backgroundColor: c.bg } : {})} />;
}

// Web screens transitions can leave pushed screens unresponsive to pointer events.
if (Platform.OS === 'web') {
  const { enableScreens } = require('react-native-screens');
  enableScreens(false);
}

function RootNavigator() {
  const { c } = useTheme();
  const { isInitialized, isLoading, initialize } = useAppStore();
  const presentation = useRef(new StartupPresentation());
  const [startup, setStartup] = useState(() => presentation.current.snapshot(Date.now()));
  const [detailsOpen, setDetailsOpen] = useState(false);
  const starting = useRef(false);
  const mounted = useRef(true);
  const refresh = useCallback(() => {
    if (mounted.current) setStartup(presentation.current.snapshot(Date.now()));
  }, []);
  const reportIssue = useCallback(
    (issue: StartupIssue) => {
      logger.warn(`启动任务失败: ${issue.stage}`, issue.message);
      presentation.current.addIssue(issue.stage, issue.message);
      refresh();
    },
    [refresh]
  );

  const init = useCallback(async (optionalOnly = false) => {
    if (starting.current) return;
    starting.current = true;
    if (optionalOnly) presentation.current.clearIssues();
    else presentation.current.begin(Date.now());
    setDetailsOpen(false);
    refresh();
    const delayedMessage = setTimeout(refresh, 600);
    try {
      await runStartupSequence(
        [
          { label: '准备日志', critical: false, run: () => logger.initialize() },
          { label: '打开并升级本机数据库', critical: true, run: () => initDatabase() },
          { label: '读取本机账本', critical: true, run: () => initialize() },
          { label: '启动电脑同步', critical: false, run: () => PhoneSyncService.start() },
          { label: '准备智能分类', critical: false, run: () => SmartCategoryService.initialize() },
          {
            label: '检查自动备份',
            critical: false,
            run: async () => {
              void BackupService.shouldAutoBackup()
                .then(async (should) => {
                  if (should) {
                    const result = await BackupService.autoBackup();
                    logger.info('冷启动自动备份:', result.message);
                    if (!result.success)
                      reportIssue({ stage: '自动备份', message: result.message });
                  }
                })
                .catch((error) =>
                  reportIssue({
                    stage: '自动备份',
                    message: error instanceof Error ? error.message : String(error),
                  })
                );
            },
          },
          {
            label: '检查事件通知',
            critical: false,
            run: async () => {
              void NotificationService.checkAndNotify().catch((error) =>
                reportIssue({
                  stage: '事件通知',
                  message: error instanceof Error ? error.message : String(error),
                })
              );
            },
          },
        ],
        {
          optionalOnly,
          isActive: () => mounted.current,
          onReady: () => {
            presentation.current.complete();
            clearTimeout(delayedMessage);
            refresh();
          },
          onIssue: reportIssue,
          onTiming: (timing) =>
            logger.info(`启动阶段: ${timing.stage}`, {
              durationMs: timing.durationMs,
              ok: timing.ok,
            }),
        }
      );
      logger.info('Application initialized successfully');
    } catch (error) {
      logger.error('Failed to initialize application', error as Error);
      const stage = error instanceof Error && 'stage' in error ? String(error.stage) : '打开账本';
      presentation.current.fail(stage, error);
      refresh();
    } finally {
      clearTimeout(delayedMessage);
      starting.current = false;
    }
  }, [initialize, refresh, reportIssue]);

  useEffect(() => {
    mounted.current = true;
    void init();
    return () => {
      mounted.current = false;
      PhoneSyncService.stop();
    };
  }, [init]);

  const detailText = startup.error
    ? `${startup.error.stage}\n${startup.error.message}`
    : startup.issues.map((issue) => `${issue.stage}\n${issue.message}`).join('\n\n');
  const detailControl = (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ expanded: detailsOpen }}
      onPress={() => setDetailsOpen((value) => !value)}
      style={styles.detailButton}
    >
      <Text style={[typography.buttonSecondary, { color: c.primary }]}>
        {detailsOpen ? '收起错误详情' : '查看错误详情'}
      </Text>
    </Pressable>
  );

  if (startup.status === 'error') {
    return (
      <SafeAreaView style={[styles.full, { backgroundColor: c.bg }]}>
        <ThemedStatusBar />
        <ScrollView contentContainerStyle={styles.failureContent}>
          <Ionicons name="book-outline" size={40} color={c.textSecondary} />
          <Text
            accessibilityRole="header"
            style={[typography.pageTitle, { color: c.text, marginTop: spacing.lg }]}
          >
            账本暂时未能打开
          </Text>
          <Text style={[typography.body, styles.failureCopy, { color: c.textSecondary }]}>
            请重试。应用数据会保留；如果仍无法打开，可展开错误详情并联系开发者。
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => void init()}
            style={[styles.retryButton, { backgroundColor: c.primary }]}
          >
            <Text style={[typography.button, { color: c.onPrimary }]}>重试</Text>
          </Pressable>
          {detailControl}
          {detailsOpen ? (
            <Text
              selectable
              style={[
                typography.body,
                styles.errorDetails,
                { color: c.textSecondary, backgroundColor: c.surface },
              ]}
            >
              {detailText}
            </Text>
          ) : null}
        </ScrollView>
      </SafeAreaView>
    );
  }

  if (startup.status === 'loading' || isLoading || !isInitialized) {
    return (
      <View style={[styles.loadingContainer, { backgroundColor: c.bg }]}>
        <ThemedStatusBar />
        <View style={[styles.brandMark, { backgroundColor: c.card, borderColor: c.border }]}>
          <Ionicons name="wallet-outline" size={34} color={c.primary} />
        </View>
        <Text style={[typography.pageTitle, { color: c.text, marginTop: spacing.md }]}>
          小林记账
        </Text>
        {startup.showPreparing ? (
          <View style={styles.preparing} accessibilityLiveRegion="polite">
            <ActivityIndicator size="small" color={c.primary} />
            <Text style={[typography.caption, { color: c.textSecondary }]}>正在准备账本</Text>
          </View>
        ) : null}
      </View>
    );
  }

  return (
    <ErrorBoundary>
      <ThemedStatusBar />
      <View style={[styles.full, { backgroundColor: c.bg }]}>
        {startup.issues.length ? (
          <SafeAreaView edges={['top']} style={{ backgroundColor: c.card }}>
            <View
              style={[styles.issueNotice, { borderBottomColor: c.border }]}
              accessibilityLiveRegion="polite"
            >
              <Text style={[typography.caption, { color: c.warning }]}>
                部分启动任务未完成，账本仍可使用
              </Text>
              <View style={styles.issueActions}>
                {detailControl}
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void init(true)}
                  style={styles.detailButton}
                >
                  <Text style={[typography.buttonSecondary, { color: c.primary }]}>重试</Text>
                </Pressable>
              </View>
              {detailsOpen ? (
                <Text selectable style={[typography.caption, { color: c.textSecondary }]}>
                  {detailText}
                </Text>
              ) : null}
            </View>
          </SafeAreaView>
        ) : null}
        <Stack
          screenOptions={{
            headerShown: false,
            ...(Platform.OS === 'android' && Number(Platform.Version) < 35
              ? { navigationBarColor: c.bg }
              : {}),
            ...(Platform.OS === 'web' ? { animation: 'none' as const, freezeOnBlur: false } : {}),
          }}
        >
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="category/manage" />
          <Stack.Screen name="event/[id]" />
          <Stack.Screen name="event/manage" />
          <Stack.Screen name="error-log" />
          <Stack.Screen name="sync" />
          <Stack.Screen name="backup" />
          <Stack.Screen name="payday" />
        </Stack>
      </View>
      <FeedbackHost />
    </ErrorBoundary>
  );
}

export default function RootLayout() {
  return (
    <ThemeProvider>
      <RootNavigator />
    </ThemeProvider>
  );
}

const styles = StyleSheet.create({
  full: { flex: 1 },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.lg,
  },
  brandMark: {
    width: 76,
    height: 76,
    borderRadius: radius.lg,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  preparing: { flexDirection: 'row', gap: spacing.sm, alignItems: 'center', marginTop: spacing.lg },
  failureContent: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.lg,
  },
  failureCopy: { maxWidth: 420, textAlign: 'center', marginVertical: spacing.md },
  retryButton: {
    minHeight: 44,
    minWidth: 120,
    paddingHorizontal: spacing.lg,
    paddingVertical: 12,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailButton: {
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  errorDetails: { width: '100%', maxWidth: 540, padding: spacing.md, borderRadius: radius.md },
  issueNotice: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderBottomWidth: 1 },
  issueActions: { flexDirection: 'row', flexWrap: 'wrap' },
});

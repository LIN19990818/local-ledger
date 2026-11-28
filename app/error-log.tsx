import React, { useState, useEffect } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, FlatList } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  spacing,
  radius as borderRadius,
  fontSize,
  fontWeight,
  useTheme,
  Palette,
} from '../src/theme';
import { logger } from '../src/utils/logger';

interface ErrorLog {
  timestamp: number;
  message: string;
  stack?: string;
  component?: string;
}

const ERROR_LOG_KEY = 'ledger_error_logs';

export default function ErrorLogScreen() {
  const router = useRouter();
  const { c } = useTheme();
  const styles = createStyles(c);
  const [errorLogs, setErrorLogs] = useState<ErrorLog[]>([]);

  useEffect(() => {
    loadErrorLogs();
  }, []);

  const loadErrorLogs = async () => {
    try {
      const logs = await AsyncStorage.getItem(ERROR_LOG_KEY);
      if (logs) {
        setErrorLogs(JSON.parse(logs));
      }
    } catch (error) {
      logger.error('Failed to load error logs:', error as Error);
    }
  };

  const clearLogs = async () => {
    try {
      await AsyncStorage.removeItem(ERROR_LOG_KEY);
      setErrorLogs([]);
    } catch (error) {
      logger.error('Failed to clear error logs:', error as Error);
    }
  };

  const formatTime = (timestamp: number) => {
    const date = new Date(timestamp);
    return date.toLocaleString('zh-CN', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  };

  const renderErrorItem = ({ item }: { item: ErrorLog }) => (
    <View style={styles.errorItem}>
      <View style={styles.errorHeader}>
        <Ionicons name="alert-circle" size={20} color={c.danger} />
        <Text style={styles.errorTime}>{formatTime(item.timestamp)}</Text>
      </View>
      <Text style={styles.errorMessage}>{item.message}</Text>
      {item.component && <Text style={styles.errorComponent}>组件: {item.component}</Text>}
      {item.stack && (
        <ScrollView horizontal style={styles.errorStackContainer}>
          <Text style={styles.errorStack}>{item.stack}</Text>
        </ScrollView>
      )}
    </View>
  );

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color={c.text} />
        </TouchableOpacity>
        <Text style={styles.title}>错误日志</Text>
        {errorLogs.length > 0 && (
          <TouchableOpacity onPress={clearLogs} style={styles.clearButton}>
            <Ionicons name="trash" size={20} color={c.danger} />
          </TouchableOpacity>
        )}
      </View>

      {errorLogs.length === 0 ? (
        <View style={styles.emptyContainer}>
          <Ionicons name="checkmark-circle" size={64} color={c.income} />
          <Text style={styles.emptyText}>暂无错误记录</Text>
          <Text style={styles.emptyHint}>应用运行正常</Text>
        </View>
      ) : (
        <FlatList
          data={errorLogs}
          keyExtractor={(item, index) => `${item.timestamp}_${index}`}
          renderItem={renderErrorItem}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
        />
      )}
    </SafeAreaView>
  );
}

const createStyles = (c: Palette) =>
  StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: c.bg,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.md,
      backgroundColor: c.card,
      borderBottomWidth: 1,
      borderBottomColor: c.surface,
    },
    backButton: {
      minWidth: 44,
      minHeight: 44,
      alignItems: 'center',
      justifyContent: 'center',
      marginRight: spacing.md,
    },
    title: {
      flex: 1,
      fontSize: fontSize.xl,
      fontWeight: fontWeight.semibold,
      color: c.text,
    },
    clearButton: {
      minWidth: 44,
      minHeight: 44,
      alignItems: 'center',
      justifyContent: 'center',
      padding: spacing.sm,
    },
    emptyContainer: {
      flex: 1,
      justifyContent: 'center',
      alignItems: 'center',
      paddingHorizontal: spacing.xl,
    },
    emptyText: {
      fontSize: fontSize.xl,
      fontWeight: fontWeight.medium,
      color: c.text,
      marginTop: spacing.lg,
    },
    emptyHint: {
      fontSize: fontSize.md,
      color: c.textSecondary,
      marginTop: spacing.sm,
    },
    listContent: {
      padding: spacing.md,
    },
    errorItem: {
      backgroundColor: c.card,
      borderRadius: borderRadius.lg,
      padding: spacing.md,
      marginBottom: spacing.md,
    },
    errorHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      marginBottom: spacing.sm,
    },
    errorTime: {
      fontSize: fontSize.sm,
      color: c.textSecondary,
      marginLeft: spacing.sm,
    },
    errorMessage: {
      fontSize: fontSize.md,
      color: c.text,
      fontWeight: fontWeight.medium,
      marginBottom: spacing.sm,
    },
    errorComponent: {
      fontSize: fontSize.sm,
      color: c.primary,
      marginBottom: spacing.sm,
    },
    errorStackContainer: {
      backgroundColor: c.surface,
      borderRadius: borderRadius.md,
      padding: spacing.sm,
      maxHeight: 150,
    },
    errorStack: {
      fontSize: fontSize.xs,
      color: c.textSecondary,
      fontFamily: 'monospace',
    },
  });

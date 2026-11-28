import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, Alert, Text, View, StyleSheet, Animated, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme, spacing, radius, fontSize, fontWeight } from '../theme';
import { logger } from '../utils/logger';

export type ToastType = 'info' | 'success' | 'error';

export interface ConfirmOptions {
  title: string;
  message?: string;
  confirmText?: string;
  cancelText?: string;
  destructive?: boolean;
}

type ConfirmFn = (options: ConfirmOptions) => Promise<boolean>;
type ToastFn = (message: string, type?: ToastType) => void;

let confirmImpl: ConfirmFn | null = null;
let toastImpl: ToastFn | null = null;

// 业务层统一入口：不感知平台。原生用系统 Alert；Web 用内置对话框。
export const ConfirmService: { confirm: ConfirmFn } = {
  confirm: options => {
    if (confirmImpl) return confirmImpl(options);
    logger.warn('ConfirmService 未挂载 Host，回退为 window.confirm');
    return Promise.resolve(typeof window !== 'undefined' ? window.confirm(options.message ? `${options.title}\n\n${options.message}` : options.title) : false);
  },
};

export const ToastService: { show: ToastFn } = {
  show: (message, type = 'info') => {
    if (toastImpl) return toastImpl(message, type);
    if (Platform.OS === 'android') {
      const { ToastAndroid } = require('react-native');
      ToastAndroid.show(message, ToastAndroid.SHORT);
    }
    logger.info(`[toast:${type}] ${message}`);
  },
};

interface ConfirmState extends ConfirmOptions {
  resolve: (v: boolean) => void;
}

export function FeedbackHost() {
  const { c } = useTheme();
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const [toast, setToast] = useState<{ id: number; message: string; type: ToastType } | null>(null);
  const toastAnim = useRef(new Animated.Value(0));
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    confirmImpl = (options: ConfirmOptions) =>
      new Promise<boolean>(resolve => {
        setConfirmState({ ...options, resolve });
      });
    toastImpl = (message: string, type: ToastType = 'info') => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
      setToast({ id: Date.now(), message, type });
      Animated.timing(toastAnim.current, { toValue: 1, duration: 180, useNativeDriver: true }).start();
      toastTimer.current = setTimeout(() => {
        Animated.timing(toastAnim.current, { toValue: 0, duration: 220, useNativeDriver: true }).start(() =>
          setToast(null)
        );
      }, 2400);
    };
    return () => {
      confirmImpl = null;
      toastImpl = null;
      if (toastTimer.current) clearTimeout(toastTimer.current);
    };
  }, []);

  const settle = useCallback((v: boolean) => {
    confirmState?.resolve(v);
    setConfirmState(null);
  }, [confirmState]);

  const toastIcon = toast?.type === 'success' ? 'checkmark-circle' : toast?.type === 'error' ? 'alert-circle' : 'information-circle';
  const toastColor = toast?.type === 'success' ? c.income : toast?.type === 'error' ? c.danger : c.text;

  return (
    <>
      {confirmState && (
        <View style={[styles.overlay, { backgroundColor: c.overlay }]}>
          <View style={[styles.dialog, { backgroundColor: c.card }]}>
            <Text style={[styles.dialogTitle, { color: c.text }]}>{confirmState.title}</Text>
            {confirmState.message ? (
              <Text style={[styles.dialogMessage, { color: c.textSecondary }]}>{confirmState.message}</Text>
            ) : null}
            <View style={styles.dialogButtons}>
              <TouchableOpacity
                style={[styles.dialogBtn, { backgroundColor: c.surface }]}
                onPress={() => settle(false)}
              >
                <Text style={[styles.dialogBtnText, { color: c.text }]}>{confirmState.cancelText ?? '取消'}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.dialogBtn, { backgroundColor: confirmState.destructive ? c.danger : c.primary }]}
                onPress={() => settle(true)}
              >
                <Text style={[styles.dialogBtnText, { color: confirmState.destructive ? '#FFFFFF' : c.onPrimary }]}>
                  {confirmState.confirmText ?? '确定'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      )}

      {toast && (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.toast,
            {
              backgroundColor: c.card,
              opacity: toastAnim.current,
              transform: [{ translateY: toastAnim.current.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }],
            },
          ]}
        >
          <Ionicons name={toastIcon as any} size={18} color={toastColor} />
          <Text style={[styles.toastText, { color: c.text }]}>{toast.message}</Text>
        </Animated.View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 1000,
    padding: spacing.lg,
  },
  dialog: {
    width: '100%',
    maxWidth: 340,
    borderRadius: radius.xl,
    padding: spacing.lg,
  },
  dialogTitle: {
    fontSize: fontSize.lg,
    fontWeight: fontWeight.semibold,
    textAlign: 'center',
  },
  dialogMessage: {
    fontSize: fontSize.md,
    lineHeight: 22,
    textAlign: 'center',
    marginTop: spacing.sm,
  },
  dialogButtons: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.lg,
  },
  dialogBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: radius.md,
    alignItems: 'center',
  },
  dialogBtnText: {
    fontSize: fontSize.md,
    fontWeight: fontWeight.medium,
  },
  toast: {
    position: 'absolute',
    bottom: 96,
    left: spacing.lg,
    right: spacing.lg,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: 12,
    paddingHorizontal: spacing.md,
    borderRadius: radius.lg,
    ...({
      shadowColor: '#0F172A',
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.18,
      shadowRadius: 12,
      elevation: 6,
    } as any),
    zIndex: 1001,
  },
  toastText: {
    flex: 1,
    fontSize: fontSize.md,
    fontWeight: fontWeight.medium,
  },
});

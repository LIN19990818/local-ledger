import React from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useTheme } from '../../src/theme';
import { EventDetailView } from '../../src/components/EventDetailView';

// 事件详情路由页：Android 及 Web 深链入口。
// 内容复用 EventDetailView（Web 端 Tab 内覆盖层同样使用该组件）。
// SafeAreaView 顶部避让状态栏/前置摄像头挖孔。
export default function EventDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { c } = useTheme();

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.bg }} edges={['top']}>
      <EventDetailView id={id} onBack={() => router.back()} />
    </SafeAreaView>
  );
}

import { Platform } from 'react-native';
import { TrackedEvent } from '../types';
import { EventRepository, EventLogRepository } from '../database/repository';
import { logger } from '../utils/logger';

// 动态导入 expo-notifications，未安装时优雅降级
let Notifications: any = null;
try {
  Notifications = require('expo-notifications');
} catch {
  logger.warn('NotificationService', 'expo-notifications 未安装，推送功能降级为仅日志');
}

const NOTIFICATION_CHANNEL_ID = 'event-reminders';

class NotificationServiceClass {
  private isAvailable(): boolean {
    return Notifications !== null && Platform.OS !== 'web';
  }

  async requestPermissions(): Promise<boolean> {
    if (!this.isAvailable()) return false;

    try {
      const { status: existingStatus } = await Notifications.getPermissionsAsync();
      let finalStatus = existingStatus;

      if (existingStatus !== 'granted') {
        const { status } = await Notifications.requestPermissionsAsync();
        finalStatus = status;
      }

      if (finalStatus === 'granted' && Platform.OS === 'android') {
        await Notifications.setNotificationChannelAsync(NOTIFICATION_CHANNEL_ID, {
          name: '事件提醒',
          importance: Notifications.AndroidImportance.HIGH,
          vibrationPattern: [0, 250, 250, 250],
          lightColor: '#FF231F7C'
        });
      }

      return finalStatus === 'granted';
    } catch (error) {
      logger.error('NotificationService: 请求权限失败', error as Error);
      return false;
    }
  }

  async scheduleEventReminder(event: TrackedEvent): Promise<void> {
    if (!this.isAvailable() || !event.notifyEnabled || !event.suggestedIntervalDays) return;

    await this.cancelEventReminder(event.id);

    const lastLog = await EventLogRepository.getLastLog(event.id);
    const baseTime = lastLog ? lastLog.occurredAt : Date.now();
    const triggerTime = baseTime + event.suggestedIntervalDays * 86400000;

    // 已过期的立即触发（1秒后）
    const trigger = triggerTime <= Date.now() ? 1 : triggerTime - Date.now();

    try {
      await Notifications.scheduleNotificationAsync({
        content: {
          title: `${event.icon} ${event.name} 提醒`,
          body: `距离上次已 ${event.suggestedIntervalDays} 天，该做啦！`,
          data: { eventId: event.id, eventName: event.name }
        },
        trigger: Platform.OS === 'android' ? { seconds: Math.floor(trigger / 1000) } : trigger
      });
      logger.info('NotificationService', `已调度提醒: ${event.name}`);
    } catch (error) {
      logger.error('NotificationService: 调度提醒失败', error as Error);
    }
  }

  async cancelEventReminder(eventId: string): Promise<void> {
    if (!this.isAvailable()) return;

    try {
      const scheduled = await Notifications.getAllScheduledNotificationsAsync();
      for (const n of scheduled) {
        if (n.content?.data?.eventId === eventId) {
          await Notifications.cancelScheduledNotificationAsync(n.identifier);
        }
      }
    } catch (error) {
      logger.error('NotificationService: 取消提醒失败', error as Error);
    }
  }

  async checkAndNotify(): Promise<void> {
    if (!this.isAvailable()) return;

    try {
      const events = await EventRepository.getAll();
      const overdueEvents: TrackedEvent[] = [];

      for (const event of events) {
        if (!event.notifyEnabled || !event.suggestedIntervalDays) continue;

        const daysSince = await EventLogRepository.getDaysSinceLast(event.id);
        if (daysSince !== null && daysSince >= event.suggestedIntervalDays) {
          overdueEvents.push(event);
        }
      }

      if (overdueEvents.length > 0) {
        await Notifications.scheduleNotificationAsync({
          content: {
            title: '⏰ 事件提醒',
            body: `${overdueEvents.length} 个事件需要关注：${overdueEvents.map(e => e.name).join('、')}`,
            data: { type: 'event_overview' }
          },
          trigger: 1
        });
        logger.info('NotificationService', `检查完成，${overdueEvents.length} 个超期事件`);
      }
    } catch (error) {
      logger.error('NotificationService: 启动检查失败', error as Error);
    }
  }

  async rescheduleAll(): Promise<void> {
    if (!this.isAvailable()) return;

    try {
      await Notifications.cancelAllScheduledNotificationsAsync();
      const events = await EventRepository.getAll();
      for (const event of events) {
        await this.scheduleEventReminder(event);
      }
      logger.info('NotificationService', '重新调度所有提醒完成');
    } catch (error) {
      logger.error('NotificationService: 重新调度失败', error as Error);
    }
  }
}

export const NotificationService = new NotificationServiceClass();

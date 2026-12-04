/**
 * Purpose: Schedule and manage smart daily nudge notifications
 * 
 * Inputs:
 *   - None (uses settings from store)
 * 
 * Outputs:
 *   - Returns (Promise<void>): Completes when nudge is scheduled
 * 
 * Side effects:
 *   - Schedules daily notification at configured time
 *   - Generates dynamic nudge messages
 */

import notifee, { TimestampTrigger, TriggerType, RepeatFrequency } from '@notifee/react-native';
import { useSettingsStore } from '../../store/settingsStore';
import { CHANNEL_IDS, checkNotificationPermission } from './notificationService';
import { formatCurrency } from '../../utils/currencyFormatter';
import { AccountRepository } from '../../database/repositories/AccountRepository';
import { SubscriptionRepository } from '../../database/repositories/SubscriptionRepository';
import { RecurringExpenseRepository } from '../../database/repositories/RecurringExpenseRepository';
import { getNextPayDate, advanceOneMonth } from '../backgroundTasks/autoSalaryTask';
import { SafeToSpendService } from '../safeToSpendService';

// ============================================
// Nudge Messages Pool
// ============================================

const NUDGE_MESSAGES = [
  "Don't forget to track your spending today! 💰",
  'Time to check your expenses and stay on budget 📊',
  'Quick reminder: Log any transactions you made today 📝',
  'Keep your wallet organized - add transactions now 🎯',
  'Stay on top of your finances! Review your spending 💪',
  'A few minutes today keeps the money worries away 🌟',
  "Your future self will thank you for tracking expenses now 🚀",
  'Financial discipline starts with daily tracking 💡',
  'Take control of your money - log your expenses ✨',
  "Consistency is key! Don't skip today's update 🔑",
];

// ============================================
// Get Random Nudge Message
// ============================================

function getRandomNudgeMessage(): string {
  const randomIndex = Math.floor(Math.random() * NUDGE_MESSAGES.length);
  return NUDGE_MESSAGES[randomIndex];
}

// ============================================
// Schedule Daily Nudge
// ============================================

export async function scheduleDailyNudge(): Promise<void> {
  try {
    const hasPermission = await checkNotificationPermission();
    if (!hasPermission) {
      console.log('[ScheduleNudges] No notification permission');
      return;
    }

    const settingsStore = useSettingsStore.getState();
    const { notificationSettings } = settingsStore;

    // Check if nudges are enabled
    if (!notificationSettings.dailyNudgeEnabled) {
      console.log('[ScheduleNudges] Nudges are disabled');
      await cancelDailyNudge();
      return;
    }

    // Parse nudge time (format: "HH:MM") with fallback to 20:00
    const [rawH, rawM] = (notificationSettings.nudgeTime || '20:00').split(':').map(Number);
    const hours = Number.isFinite(rawH) && rawH >= 0 && rawH <= 23 ? rawH : 20;
    const minutes = Number.isFinite(rawM) && rawM >= 0 && rawM <= 59 ? rawM : 0;

    // Create trigger for daily notification
    const now = new Date();
    const triggerDate = new Date();
    triggerDate.setHours(hours, minutes, 0, 0);

    // If time has passed today, schedule for tomorrow
    if (triggerDate <= now) {
      triggerDate.setDate(triggerDate.getDate() + 1);
    }

    const trigger: TimestampTrigger = {
      type: TriggerType.TIMESTAMP,
      timestamp: triggerDate.getTime(),
      repeatFrequency: RepeatFrequency.DAILY,
      alarmManager: {
        allowWhileIdle: true,
      },
    };

    // Schedule notification with random message
    await notifee.createTriggerNotification(
      {
        id: 'daily-nudge',
        title: '💡 Daily Reminder',
        body: getRandomNudgeMessage(),
        android: {
          channelId: CHANNEL_IDS.REMINDERS,
          pressAction: {
            id: 'default',
          },
        },
        ios: {
          sound: 'default',
        },
      },
      trigger
    );

    console.log(
      `[ScheduleNudges] Daily nudge scheduled for ${notificationSettings.nudgeTime}`
    );
  } catch (error) {
    console.error('[ScheduleNudges] Failed to schedule daily nudge:', error);
  }
}

// ============================================
// Cancel Daily Nudge
// ============================================

/**
 * Purpose: Cancel the scheduled daily nudge notification
 * 
 * Inputs: None
 * 
 * Outputs:
 *   - Returns (Promise<void>): Completes when nudge is cancelled
 * 
 * Side effects:
 *   - Removes daily nudge notification trigger
 */
export async function cancelDailyNudge(): Promise<void> {
  try {
    await notifee.cancelNotification('daily-nudge');
    console.log('[ScheduleNudges] Daily nudge cancelled');
  } catch (error) {
    console.error('[ScheduleNudges] Failed to cancel daily nudge:', error);
  }
}

// ============================================
// Reschedule Daily Nudge
// ============================================

/**
 * Purpose: Update the scheduled nudge with new time or message
 * 
 * Inputs: None
 * 
 * Outputs:
 *   - Returns (Promise<void>): Completes when nudge is rescheduled
 * 
 * Side effects:
 *   - Cancels existing nudge and creates new one
 */
export async function rescheduleDailyNudge(): Promise<void> {
  await cancelDailyNudge();
  await scheduleDailyNudge();
  console.log('[ScheduleNudges] Daily nudge rescheduled');
}

// ============================================
// Schedule Periodic Nudges (every 4 hours)
// ============================================

const PERIODIC_NUDGE_IDS = [
  'periodic-nudge-0',
  'periodic-nudge-4',
  'periodic-nudge-8',
  'periodic-nudge-12',
  'periodic-nudge-16',
  'periodic-nudge-20',
];

const PERIODIC_NUDGE_HOURS = [0, 4, 8, 12, 16, 20];

export async function schedulePeriodicNudges(): Promise<void> {
  try {
    const hasPermission = await checkNotificationPermission();
    if (!hasPermission) return;

    const settingsStore = useSettingsStore.getState();
    if (!settingsStore.notificationSettings.periodicNudgesEnabled) {
      await cancelPeriodicNudges();
      return;
    }

    const now = new Date();

    for (let i = 0; i < PERIODIC_NUDGE_HOURS.length; i++) {
      const hour = PERIODIC_NUDGE_HOURS[i];
      const triggerDate = new Date();
      triggerDate.setHours(hour, 0, 0, 0);

      if (triggerDate <= now) {
        triggerDate.setDate(triggerDate.getDate() + 1);
      }

      const trigger: TimestampTrigger = {
        type: TriggerType.TIMESTAMP,
        timestamp: triggerDate.getTime(),
        repeatFrequency: RepeatFrequency.DAILY,
        alarmManager: {
          allowWhileIdle: true,
        },
      };

      await notifee.createTriggerNotification(
        {
          id: PERIODIC_NUDGE_IDS[i],
          title: '💡 Finance Reminder',
          body: getRandomNudgeMessage(),
          android: {
            channelId: CHANNEL_IDS.REMINDERS,
            pressAction: { id: 'default' },
          },
          ios: { sound: 'default' },
        },
        trigger
      );
    }

    console.log('[ScheduleNudges] Periodic nudges scheduled every 4 hours');
  } catch (error) {
    console.error('[ScheduleNudges] Failed to schedule periodic nudges:', error);
  }
}

export async function cancelPeriodicNudges(): Promise<void> {
  try {
    for (const id of PERIODIC_NUDGE_IDS) {
      await notifee.cancelNotification(id);
    }
    console.log('[ScheduleNudges] Periodic nudges cancelled');
  } catch (error) {
    console.error('[ScheduleNudges] Failed to cancel periodic nudges:', error);
  }
}

// ============================================
// Schedule Subscription Reminder
// ============================================

/**
 * Purpose: Schedule reminder for upcoming subscription charge
 * 
 * Inputs:
 *   - subscriptionId (string): ID of subscription
 *   - name (string): Subscription name
 *   - amount (number): Amount to be charged
 *   - daysUntil (number): Days until charge (1-3)
 * 
 * Outputs:
 *   - Returns (Promise<void>): Completes when reminder is scheduled
 * 
 * Side effects:
 *   - Creates notification trigger for future date
 */
export async function scheduleSubscriptionReminder(
  subscriptionId: string,
  name: string,
  amount: number,
  daysUntil: number,
  currency: string = 'USD',
): Promise<void> {
  try {
    const hasPermission = await checkNotificationPermission();
    if (!hasPermission) return;

    const settingsStore = useSettingsStore.getState();
    const { notificationSettings } = settingsStore;

    if (!notificationSettings.subscriptionRemindersEnabled) {
      console.log('[ScheduleNudges] Subscription reminders disabled');
      return;
    }

    // Calculate trigger time and clamp past timestamps to 60 seconds in the future
    const triggerDate = new Date();
    triggerDate.setDate(triggerDate.getDate() + daysUntil);
    triggerDate.setHours(9, 0, 0, 0);
    const triggerTimestamp = Math.max(triggerDate.getTime(), Date.now() + 60_000);

    const trigger: TimestampTrigger = {
      type: TriggerType.TIMESTAMP,
      timestamp: triggerTimestamp,
      alarmManager: {
        allowWhileIdle: true,
      },
    };

    const dayText = daysUntil <= 0 ? 'today' : daysUntil === 1 ? 'tomorrow' : `in ${daysUntil} days`;
    const formattedAmount = formatCurrency(amount, currency);

    await notifee.createTriggerNotification(
      {
        id: `subscription-reminder-${subscriptionId}`,
        title: '📅 Upcoming Subscription',
        body: `${name} (${formattedAmount}) will be charged ${dayText}`,
        android: {
          channelId: CHANNEL_IDS.REMINDERS,
          color: '#118AB2',
          pressAction: {
            id: 'default',
          },
        },
        ios: {
          sound: 'default',
        },
      },
      trigger
    );

    console.log(
      `[ScheduleNudges] Subscription reminder scheduled for ${name} - ${daysUntil} days`
    );
  } catch (error) {
    console.error('[ScheduleNudges] Failed to schedule subscription reminder:', error);
  }
}

// ============================================
// Schedule Recurring Expense Reminder
// ============================================

export async function scheduleRecurringReminder(
  recurringId: string,
  name: string,
  amount: number,
  daysUntil: number,
  currency: string = 'USD',
): Promise<void> {
  try {
    const hasPermission = await checkNotificationPermission();
    if (!hasPermission) return;

    const settingsStore = useSettingsStore.getState();
    const { notificationSettings } = settingsStore;

    if (!notificationSettings.recurringRemindersEnabled) {
      console.log('[ScheduleNudges] Recurring reminders disabled');
      return;
    }

    // Calculate trigger time and clamp past timestamps to 60 seconds in the future
    const triggerDate = new Date();
    triggerDate.setDate(triggerDate.getDate() + daysUntil);
    triggerDate.setHours(9, 0, 0, 0);
    const triggerTimestamp = Math.max(triggerDate.getTime(), Date.now() + 60_000);

    const trigger: TimestampTrigger = {
      type: TriggerType.TIMESTAMP,
      timestamp: triggerTimestamp,
      alarmManager: {
        allowWhileIdle: true,
      },
    };

    const dayText = daysUntil <= 0 ? 'today' : daysUntil === 1 ? 'tomorrow' : `in ${daysUntil} days`;
    const formattedAmount = formatCurrency(amount, currency);

    await notifee.createTriggerNotification(
      {
        id: `recurring-reminder-${recurringId}`,
        title: '⏰ Upcoming Recurring Expense',
        body: `${name} (${formattedAmount}) will be charged ${dayText}`,
        android: {
          channelId: CHANNEL_IDS.REMINDERS,
          color: '#FF8B94',
          pressAction: {
            id: 'default',
          },
        },
        ios: {
          sound: 'default',
        },
      },
      trigger
    );

    console.log(
      `[ScheduleNudges] Recurring reminder scheduled for ${name} - ${daysUntil} days`
    );
  } catch (error) {
    console.error('[ScheduleNudges] Failed to schedule recurring reminder:', error);
  }
}

// ============================================
// Salary Day Reminder
// ============================================

export async function scheduleSalaryReminder(): Promise<void> {
  try {
    const hasPermission = await checkNotificationPermission();
    if (!hasPermission) return;

    const settingsStore = useSettingsStore.getState();
    const { notificationSettings, salarySettings } = settingsStore;

    if (!notificationSettings.salaryReminderEnabled || !salarySettings.isEnabled) {
      await cancelSalaryReminder();
      return;
    }

    const payDay = salarySettings.payDay ?? 1;
    const payTime = salarySettings.payTime || '09:00';
    const nextPayday = salarySettings.nextProcessing || Date.now();
    const triggerDate = new Date(nextPayday);

    // If this payday's arrival time passed, aim at the following month.
    if (triggerDate.getTime() <= Date.now()) {
      const upcoming = getNextPayDate(new Date(), payDay, payTime);
      let guard = 0;
      while (upcoming.getTime() <= Date.now() && guard < 24) {
        const advanced = advanceOneMonth(upcoming, payDay, payTime);
        upcoming.setTime(advanced.getTime());
        guard += 1;
      }
      triggerDate.setTime(upcoming.getTime());
    }

    const trigger: TimestampTrigger = {
      type: TriggerType.TIMESTAMP,
      timestamp: triggerDate.getTime(),
      alarmManager: {
        allowWhileIdle: true,
      },
    };

    await notifee.createTriggerNotification(
      {
        id: 'salary-day-reminder',
        title: '💰 Salary Day',
        body: `Payday is here! Your ${salarySettings.amount.toFixed(3)} salary lands today.`,
        android: {
          channelId: CHANNEL_IDS.REMINDERS,
          color: '#06D6A0',
          pressAction: { id: 'default' },
        },
        ios: { sound: 'default' },
      },
      trigger
    );

    console.log('[ScheduleNudges] Salary day reminder scheduled');
  } catch (error) {
    console.error('[ScheduleNudges] Failed to schedule salary reminder:', error);
  }
}

export async function cancelSalaryReminder(): Promise<void> {
  try {
    await notifee.cancelNotification('salary-day-reminder');
    console.log('[ScheduleNudges] Salary day reminder cancelled');
  } catch (error) {
    console.error('[ScheduleNudges] Failed to cancel salary reminder:', error);
  }
}

// ============================================
// Due-Date Reminders (subscriptions + recurring)
// ============================================

export async function scheduleDueReminders(accountId: string): Promise<void> {
  try {
    const hasPermission = await checkNotificationPermission();
    if (!hasPermission) return;

    const { notificationSettings } = useSettingsStore.getState();
    const now = Date.now();
    const msPerDay = 24 * 60 * 60 * 1000;
    const account = await new AccountRepository().findById(accountId);
    const currency = account?.currency || 'USD';

    if (notificationSettings.subscriptionRemindersEnabled) {
      const subs = await new SubscriptionRepository().findActiveByAccount(accountId);
      const daysBefore = Math.max(0, notificationSettings.subscriptionDaysBefore);
      for (const sub of subs) {
        if ((sub.startDate && sub.startDate > now) || (sub.endDate && sub.endDate < now)) {
          if (typeof notifee.cancelNotification === 'function') {
            await notifee.cancelNotification(`subscription-reminder-${sub.id}`);
          }
          continue;
        }
        const daysUntil = Math.max(0, Math.ceil((sub.nextProcessing - now) / msPerDay));
        if (daysUntil <= daysBefore) {
          await scheduleSubscriptionReminder(sub.id, sub.name, sub.amount, daysUntil, currency);
        }
      }
    }

    if (notificationSettings.recurringRemindersEnabled) {
      const expenses = await new RecurringExpenseRepository().findActiveByAccount(accountId);
      const daysBefore = Math.max(0, notificationSettings.recurringDaysBefore);
      for (const expense of expenses) {
        if ((expense.startDate && expense.startDate > now) || (expense.endDate && expense.endDate < now)) {
          if (typeof notifee.cancelNotification === 'function') {
            await notifee.cancelNotification(`recurring-reminder-${expense.id}`);
          }
          continue;
        }
        const daysUntil = Math.max(0, Math.ceil((expense.nextOccurrence - now) / msPerDay));
        if (daysUntil <= daysBefore) {
          await scheduleRecurringReminder(expense.id, expense.name, expense.amount, daysUntil, currency);
        }
      }
    }
  } catch (error) {
    console.error('[ScheduleNudges] Failed to schedule due reminders:', error);
  }
}

export async function cancelDueReminders(
  accountId: string,
  kind: 'subscription' | 'recurring' | 'all' = 'all',
): Promise<void> {
  try {
    if (kind === 'subscription' || kind === 'all') {
      const subs = await new SubscriptionRepository().findActiveByAccount(accountId);
      for (const sub of subs) {
        await notifee.cancelNotification(`subscription-reminder-${sub.id}`);
      }
    }
    if (kind === 'recurring' || kind === 'all') {
      const expenses = await new RecurringExpenseRepository().findActiveByAccount(accountId);
      for (const expense of expenses) {
        await notifee.cancelNotification(`recurring-reminder-${expense.id}`);
      }
    }
    console.log('[ScheduleNudges] Due reminders cancelled:', kind);
  } catch (error) {
    console.error('[ScheduleNudges] Failed to cancel due reminders:', error);
  }
}

const pacingAlertThrottle = new Map<string, number>();

export async function scheduleBudgetPacingAlerts(
  accountId: string,
  userId: string,
  now: number = Date.now(),
): Promise<number> {
  try {
    const hasPermission = await checkNotificationPermission();
    if (!hasPermission) return 0;

    const safeToSpendService = new SafeToSpendService();
    const [statuses, account] = await Promise.all([
      safeToSpendService.getBudgetPacingStatuses(accountId, userId, new Date(now)),
      new AccountRepository().findById(accountId),
    ]);

    const currency = account?.currency || 'USD';
    const monthKey = new Date(now).toISOString().slice(0, 7);
    let sentCount = 0;

    for (const status of statuses) {
      const isOverBudget = status.spentPct >= 100;
      if (!isOverBudget && !status.isBurningFast) continue;

      const severity = isOverBudget ? 'over_budget' : 'burning_fast';
      const throttleKey = `${accountId}:${status.categoryId}:${monthKey}:${severity}`;
      if (pacingAlertThrottle.has(throttleKey)) continue;

      const title = isOverBudget
        ? `Over Budget: ${status.categoryName}`
        : `Budget Pacing Alert: ${status.categoryName}`;
      const body = isOverBudget
        ? `Spent ${formatCurrency(status.spent, currency)} of ${formatCurrency(status.limit, currency)} (${Math.round(status.spentPct)}%).`
        : `You have spent ${Math.round(status.spentPct)}% of your ${status.categoryName} budget (${formatCurrency(status.spent, currency)} / ${formatCurrency(status.limit, currency)}) ${Math.round(status.monthElapsedPct)}% into the month.`;

      await notifee.displayNotification({
        id: `budget-pacing-${status.categoryId}-${monthKey}`,
        title,
        body,
        android: {
          channelId: CHANNEL_IDS.ALERTS,
        },
        data: {
          type: 'budget_pacing',
          categoryId: status.categoryId,
        },
      });

      pacingAlertThrottle.set(throttleKey, now);
      sentCount += 1;
    }

    return sentCount;
  } catch (error) {
    console.error('[ScheduleNudges] Failed to schedule budget pacing alerts:', error);
    return 0;
  }
}

export function resetBudgetPacingThrottleForTests(): void {
  pacingAlertThrottle.clear();
}


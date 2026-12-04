// JavaScript bridge for Widget Update native module
import { NativeModules, Platform } from 'react-native';
import { mmkvStorage } from '../store/middleware/mmkvStorage';
import { SafeToSpendService } from '../services/safeToSpendService';
import { SubscriptionRepository } from '../database/repositories/SubscriptionRepository';
import { RecurringExpenseRepository } from '../database/repositories/RecurringExpenseRepository';

export const WIDGET_SNAPSHOT_KEY = 'zerowallet_widget_snapshot';

export interface WidgetSnapshot {
  totalBalance: number;
  safeToSpend: number;
  dailyAllowance: number;
  currency: string;
  upcomingCount: number;
  updatedAt: number;
}

interface WidgetUpdateModule {
  updateWidgets: () => void;
  updateSnapshot?: (payloadJson: string) => void;
}

const { WidgetUpdate } = NativeModules as { WidgetUpdate?: WidgetUpdateModule };

export function updateWidgets(): void {
  if (Platform.OS !== 'android') {
    return;
  }

  if (!WidgetUpdate) {
    console.warn('[WidgetUpdate] Native module not available');
    return;
  }

  try {
    WidgetUpdate.updateWidgets();
  } catch (error) {
    console.error('[WidgetUpdate] Failed to update widgets:', error);
  }
}

export async function buildWidgetSnapshot(
  accountId: string,
  userId: string,
  now: Date = new Date(),
): Promise<WidgetSnapshot> {
  const [safeToSpend, subs, recurrings] = await Promise.all([
    new SafeToSpendService().getSafeToSpend(accountId, userId, now),
    new SubscriptionRepository().findActiveByAccount(accountId),
    new RecurringExpenseRepository().findActiveByAccount(accountId),
  ]);

  const weekEnd = now.getTime() + 7 * 24 * 60 * 60 * 1000;
  const upcomingSubs = subs.filter(
    (s) => s.nextProcessing >= now.getTime() && s.nextProcessing <= weekEnd
  ).length;
  const upcomingRecs = recurrings.filter(
    (r) => r.nextOccurrence >= now.getTime() && r.nextOccurrence <= weekEnd
  ).length;

  return {
    totalBalance: safeToSpend.liquidBalance,
    safeToSpend: safeToSpend.safeToSpendTotal,
    dailyAllowance: safeToSpend.dailyAllowance,
    currency: safeToSpend.currency,
    upcomingCount: upcomingSubs + upcomingRecs,
    updatedAt: now.getTime(),
  };
}

export async function syncWidgetSnapshot(
  accountId: string,
  userId: string,
  now: Date = new Date(),
): Promise<WidgetSnapshot> {
  const snapshot = await buildWidgetSnapshot(accountId, userId, now);
  const serialized = JSON.stringify(snapshot);
  mmkvStorage?.setItem(WIDGET_SNAPSHOT_KEY, serialized as never);

  if (WidgetUpdate?.updateSnapshot) {
    try {
      WidgetUpdate.updateSnapshot(serialized);
    } catch (error) {
      console.warn('[WidgetUpdate] updateSnapshot failed:', error);
    }
  }
  updateWidgets();
  return snapshot;
}

export function getCachedWidgetSnapshot(): WidgetSnapshot | null {
  try {
    const raw = mmkvStorage?.getItem(WIDGET_SNAPSHOT_KEY) as unknown;
    if (!raw) return null;
    if (typeof raw === 'string') {
      return JSON.parse(raw) as WidgetSnapshot;
    }
    return raw as WidgetSnapshot;
  } catch {
    return null;
  }
}

export default {
  updateWidgets,
  buildWidgetSnapshot,
  syncWidgetSnapshot,
  getCachedWidgetSnapshot,
};

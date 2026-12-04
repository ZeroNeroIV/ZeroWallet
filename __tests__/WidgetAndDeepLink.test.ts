import '../src/database';
import {
  buildWidgetSnapshot,
  syncWidgetSnapshot,
  getCachedWidgetSnapshot,
} from '../src/modules/WidgetUpdate';
import { parseDeepLink, handleDeepLinkUrl } from '../src/services/deepLinkService';
import { SafeToSpendService } from '../src/services/safeToSpendService';
import { SubscriptionRepository } from '../src/database/repositories/SubscriptionRepository';
import { RecurringExpenseRepository } from '../src/database/repositories/RecurringExpenseRepository';

import { mmkvStorage } from '../src/store/middleware/mmkvStorage';

describe('Phase 6: Widget Payload Bridge & Deep-Link Routing', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
  });

  it('builds and persists cross-platform widget snapshot to MMKV', async () => {
    const store = new Map<string, string>();
    const storageObj = mmkvStorage as unknown as {
      setItem: (k: string, v: string) => void;
      getItem: (k: string) => string | null;
    };
    jest.spyOn(storageObj, 'setItem').mockImplementation((k: string, v: string) => {
      store.set(k, v);
    });
    jest.spyOn(storageObj, 'getItem').mockImplementation((k: string) => store.get(k) ?? null);

    const now = new Date('2026-05-10T12:00:00.000Z');
    const day = 24 * 60 * 60 * 1000;

    jest.spyOn(SafeToSpendService.prototype, 'getSafeToSpend').mockResolvedValue({
      liquidBalance: 2400,
      upcomingBillsTotal: 400,
      safeToSpendTotal: 2000,
      dailyAllowance: 100,
      daysUntilPayday: 20,
      currency: 'USD',
    });
    jest.spyOn(SubscriptionRepository.prototype, 'findActiveByAccount').mockResolvedValue([
      {
        id: 'sub-1',
        accountId: 'acc-1',
        name: 'Netflix',
        amount: 15,
        billingDay: 12,
        categoryId: 'cat-1',
        vaultType: 'main',
        isActive: true,
        lastProcessed: null,
        nextProcessing: now.getTime() + 2 * day,
        createdAt: 0,
        updatedAt: 0,
      },
    ]);
    jest.spyOn(RecurringExpenseRepository.prototype, 'findActiveByAccount').mockResolvedValue([
      {
        id: 'rec-1',
        accountId: 'acc-1',
        name: 'Rent',
        amount: 1000,
        frequency: 'monthly',
        dayOfMonth: 15,
        categoryId: 'cat-2',
        isActive: true,
        lastProcessed: null,
        nextOccurrence: now.getTime() + 5 * day,
        createdAt: 0,
        updatedAt: 0,
      } as never,
    ]);

    const snapshot = await buildWidgetSnapshot('acc-1', 'user-1', now);
    expect(snapshot.totalBalance).toBe(2400);
    expect(snapshot.safeToSpend).toBe(2000);
    expect(snapshot.dailyAllowance).toBe(100);
    expect(snapshot.upcomingCount).toBe(2);
    expect(snapshot.currency).toBe('USD');

    await syncWidgetSnapshot('acc-1', 'user-1', now);
    const cached = getCachedWidgetSnapshot();
    expect(cached).toEqual(snapshot);
  });

  it('parses zerowallet:// deep links and routes to target screens', () => {
    expect(
      parseDeepLink('zerowallet://add-transaction?type=expense&amount=14.5&description=Lunch+Cafe')
    ).toEqual({
      screen: 'AddTransaction',
      params: {
        initialType: 'expense',
        initialAmount: 14.5,
        initialDescription: 'Lunch Cafe',
      },
    });

    expect(parseDeepLink('zerowallet://reports')).toEqual({ screen: 'FinancialReport' });
    expect(parseDeepLink('zerowallet://csv-import')).toEqual({ screen: 'CsvImport' });
    expect(parseDeepLink('https://example.com/ignored')).toBeNull();

    const navigateMock = jest.fn();
    expect(handleDeepLinkUrl('zerowallet://transfer', navigateMock)).toBe(true);
    expect(navigateMock).toHaveBeenCalledWith('Transfer', undefined);
    expect(handleDeepLinkUrl('zerowallet://unknown-route', navigateMock)).toBe(false);
  });
});

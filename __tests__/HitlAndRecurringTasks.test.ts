import notifee from '@notifee/react-native';
import { calculateNextBillingDate } from '../src/services/backgroundTasks/subscriptionTask';
import { calculateNextOccurrence } from '../src/services/backgroundTasks/recurringExpenseTask';
import { acceptHitlItem, cancelHitlItem, delayHitlItem } from '../src/services/hitl/hitlService';
import { scheduleSubscriptionReminder } from '../src/services/notifications/scheduleNudges';
import { TransactionRepository } from '../src/database/repositories/TransactionRepository';
import { SubscriptionRepository } from '../src/database/repositories/SubscriptionRepository';
import { RecurringExpenseRepository } from '../src/database/repositories/RecurringExpenseRepository';
import { useAccountStore } from '../src/store/accountStore';
import { useSettingsStore } from '../src/store/settingsStore';
import { useHitlStore } from '../src/store/hitlStore';
import * as notificationService from '../src/services/notifications/notificationService';

describe('HITL, Recurring Tasks & Nudges', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    useHitlStore.setState({ pendingItems: [], isOpen: false });
  });

  test('calculateNextBillingDate and calculateNextOccurrence clamp month/year-end overflow without skipping months', () => {
    // Jan 31 -> Feb 28 (non-leap year 2025)
    const jan31 = new Date(2025, 0, 31, 12, 0, 0);
    const nextBilling = new Date(calculateNextBillingDate(31, jan31));
    expect(nextBilling.getFullYear()).toBe(2025);
    expect(nextBilling.getMonth()).toBe(1);
    expect(nextBilling.getDate()).toBe(28);

    // Jan 31 -> Feb 29 (leap year 2024)
    const jan31Leap = new Date(2024, 0, 31, 12, 0, 0);
    const nextMonthly = new Date(calculateNextOccurrence('monthly', 1, jan31Leap));
    expect(nextMonthly.getFullYear()).toBe(2024);
    expect(nextMonthly.getMonth()).toBe(1);
    expect(nextMonthly.getDate()).toBe(29);

    // Feb 29, 2024 + 1 year -> Feb 28, 2025
    const feb29 = new Date(2024, 1, 29, 12, 0, 0);
    const nextYearly = new Date(calculateNextOccurrence('yearly', 1, feb29));
    expect(nextYearly.getFullYear()).toBe(2025);
    expect(nextYearly.getMonth()).toBe(1);
    expect(nextYearly.getDate()).toBe(28);
  });

  test('acceptHitlItem does not double-adjust accountStore balance and deactivates past endDate', async () => {
    const updateBalanceSpy = jest.fn();
    useAccountStore.setState({
      balances: {
        'acc-1': {
          accountId: 'acc-1',
          mainBalance: 1000,
          savingsBalance: 0,
          heldBalance: 0,
          totalBalance: 1000,
          updatedAt: 1,
        },
      },
      updateBalance: updateBalanceSpy,
    } as any);

    const createTxSpy = jest
      .spyOn(TransactionRepository.prototype, 'create')
      .mockResolvedValue({ id: 'tx-1' } as any);
    const subUpdateSpy = jest
      .spyOn(SubscriptionRepository.prototype, 'update')
      .mockResolvedValue(undefined);

    const dueDate = new Date(2025, 2, 15, 12, 0, 0).getTime();
    const endDate = new Date(2025, 2, 20, 12, 0, 0).getTime();
    const item: any = {
      id: 'sub-item-1',
      type: 'subscription',
      entityId: 'sub-1',
      name: 'Cloud Storage',
      amount: 15,
      currency: 'USD',
      vaultType: 'custom-wallet-uuid',
      accountId: 'acc-1',
      categoryId: 'cat-1',
      dueDate,
      dateDescription: 'March 2025',
      frequencyDescription: 'Monthly',
      originalItem: {
        billingDay: 15,
        endDate,
      },
    };
    useHitlStore.setState({ pendingItems: [item], isOpen: true });

    await acceptHitlItem(item);

    expect(createTxSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        walletId: 'custom-wallet-uuid',
        vaultType: 'main',
        isRecurring: true,
        subscriptionId: 'sub-1',
      })
    );
    expect(updateBalanceSpy).not.toHaveBeenCalled();
    expect(subUpdateSpy).toHaveBeenCalledWith(
      'sub-1',
      expect.objectContaining({
        isActive: false,
      })
    );
  });

  test('cancelHitlItem deactivates past endDate and delayHitlItem validates positive values', async () => {
    const recUpdateSpy = jest
      .spyOn(RecurringExpenseRepository.prototype, 'update')
      .mockResolvedValue(undefined);

    const dueDate = new Date(2025, 4, 10, 12, 0, 0).getTime();
    const item: any = {
      id: 'rec-item-1',
      type: 'recurring_expense',
      entityId: 'rec-1',
      name: 'Gym',
      amount: 40,
      currency: 'USD',
      vaultType: 'main',
      accountId: 'acc-1',
      categoryId: 'cat-1',
      dueDate,
      dateDescription: 'May 10, 2025',
      frequencyDescription: 'MONTHLY',
      originalItem: {
        frequency: 'monthly',
        interval: 1,
        endDate: dueDate,
      },
    };
    useHitlStore.setState({ pendingItems: [item], isOpen: true });

    await cancelHitlItem(item);
    expect(recUpdateSpy).toHaveBeenCalledWith(
      'rec-1',
      expect.objectContaining({
        isActive: false,
      })
    );

    await expect(delayHitlItem(item, 0, 'days')).rejects.toThrow(
      'Delay duration must be greater than zero'
    );
    await expect(delayHitlItem(item, -2, 'days')).rejects.toThrow(
      'Delay duration must be greater than zero'
    );
  });

  test('scheduleSubscriptionReminder clamps past trigger timestamps into the future and formats currency', async () => {
    jest.spyOn(notificationService, 'checkNotificationPermission').mockResolvedValue(true);
    useSettingsStore.setState((state) => ({
      notificationSettings: {
        ...state.notificationSettings,
        subscriptionRemindersEnabled: true,
      },
    }));

    const triggerSpy = jest
      .spyOn(notifee, 'createTriggerNotification')
      .mockResolvedValue('notif-id');

    const before = Date.now();
    await scheduleSubscriptionReminder('sub-1', 'Music', 12.5, -1, 'EUR');

    expect(triggerSpy).toHaveBeenCalledTimes(1);
    const [notificationArg, triggerArg] = triggerSpy.mock.calls[0] as [any, any];
    expect(triggerArg.timestamp).toBeGreaterThanOrEqual(before + 59_000);
    expect(notificationArg.body).toContain('EUR 12.500');
  });
});

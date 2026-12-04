import '../src/database';
import notifee from '@notifee/react-native';
import {
  ACTION_MARK_PAID,
  ACTION_SNOOZE_1D,
  displayActionableBillReminder,
  handleNotificationActionEvent,
} from '../src/services/notifications/notificationService';
import {
  generateFinancialReport,
  formatReportAsMarkdown,
  formatReportAsHtml,
} from '../src/services/reportService';
import { TransactionRepository } from '../src/database/repositories/TransactionRepository';
import { SubscriptionRepository } from '../src/database/repositories/SubscriptionRepository';
import { CategoryRepository } from '../src/database/repositories/CategoryRepository';
import { AccountRepository } from '../src/database/repositories/AccountRepository';

jest.mock('@notifee/react-native', () => ({
  __esModule: true,
  default: {
    displayNotification: jest.fn(async () => 'notif-1'),
    createTriggerNotification: jest.fn(async () => 'trigger-1'),
    getNotificationSettings: jest.fn(async () => ({ authorizationStatus: 1 })),
  },
  AuthorizationStatus: { AUTHORIZED: 1, PROVISIONAL: 2 },
  AndroidImportance: { HIGH: 4, DEFAULT: 3 },
}));

describe('Phase 5: Notifee Quick-Pay/Snooze Actions & Financial Reports', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.restoreAllMocks();
  });

  it('displays actionable bill reminder and handles mark_paid + snooze_1d actions', async () => {
    await displayActionableBillReminder({
      id: 'bill-1',
      title: 'Netflix Due',
      body: 'Netflix ($15.99) is due today',
      itemType: 'subscription',
      entityId: 'sub-1',
      accountId: 'acc-1',
      amount: 15.99,
      currency: 'USD',
    });

    expect(notifee.displayNotification).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'bill-1',
        android: expect.objectContaining({
          actions: expect.arrayContaining([
            expect.objectContaining({ title: 'Mark Paid' }),
            expect.objectContaining({ title: 'Snooze 1d' }),
          ]),
        }),
      })
    );

    const snoozeResult = await handleNotificationActionEvent(ACTION_SNOOZE_1D, {
      entityId: 'sub-1',
      title: 'Netflix Due',
      body: 'Netflix ($15.99) is due today',
    });
    expect(snoozeResult).toBe('snoozed');
    expect(notifee.createTriggerNotification).toHaveBeenCalledTimes(1);

    jest.spyOn(SubscriptionRepository.prototype, 'findById').mockResolvedValue({
      id: 'sub-1',
      accountId: 'acc-1',
      name: 'Netflix',
      amount: 15.99,
      billingDay: 10,
      categoryId: 'cat-ent',
      vaultType: 'main',
      isActive: true,
      lastProcessed: null,
      nextProcessing: Date.UTC(2026, 4, 10),
      createdAt: 0,
      updatedAt: 0,
    });
    const txSpy = jest
      .spyOn(TransactionRepository.prototype, 'create')
      .mockResolvedValue({} as never);
    const subUpdateSpy = jest
      .spyOn(SubscriptionRepository.prototype, 'update')
      .mockResolvedValue(undefined as never);

    const paidResult = await handleNotificationActionEvent(ACTION_MARK_PAID, {
      itemType: 'subscription',
      entityId: 'sub-1',
      accountId: 'acc-1',
    });
    expect(paidResult).toBe('paid');
    expect(txSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        accountId: 'acc-1',
        amount: 15.99,
        subscriptionId: 'sub-1',
      })
    );
    expect(subUpdateSpy).toHaveBeenCalledTimes(1);
  });

  it('aggregates financial report KPIs and formats HTML and Markdown exports', async () => {
    jest.spyOn(AccountRepository.prototype, 'findById').mockResolvedValue({
      id: 'acc-1',
      userId: 'user-1',
      name: 'Main',
      currency: 'USD',
      icon: 'wallet',
      color: '#4ECDC4',
      isDefault: true,
      createdAt: 0,
      updatedAt: 0,
    });
    jest.spyOn(CategoryRepository.prototype, 'findByUser').mockResolvedValue([
      {
        id: 'cat-food',
        userId: 'user-1',
        name: 'Food',
        type: 'expense',
        icon: 'food',
        color: '#ff0000',
        isDefault: true,
        createdAt: 0,
      },
    ]);
    jest.spyOn(TransactionRepository.prototype, 'findByAccount').mockResolvedValue([
      {
        id: 'tx-in',
        accountId: 'acc-1',
        walletId: 'main',
        type: 'income',
        amount: 3000,
        categoryId: 'cat-sal',
        description: 'Salary',
        date: Date.UTC(2026, 4, 5),
        isRecurring: true,
        vaultType: 'main',
        currency: 'USD',
        createdAt: 0,
        updatedAt: 0,
      },
      {
        id: 'tx-out',
        accountId: 'acc-1',
        walletId: 'main',
        type: 'expense',
        amount: 600,
        categoryId: 'cat-food',
        description: 'Groceries',
        date: Date.UTC(2026, 4, 10),
        isRecurring: false,
        vaultType: 'main',
        currency: 'USD',
        createdAt: 0,
        updatedAt: 0,
      },
    ]);

    const report = await generateFinancialReport(
      'acc-1',
      'user-1',
      new Date('2026-05-01T00:00:00.000Z'),
      new Date('2026-05-31T23:59:59.000Z'),
      'May 2026 Report'
    );

    expect(report.totalIncome).toBe(3000);
    expect(report.totalExpense).toBe(600);
    expect(report.netSavings).toBe(2400);
    expect(report.savingsRatePct).toBe(80);
    expect(report.topCategories[0].categoryName).toBe('Food');

    const md = formatReportAsMarkdown(report);
    const html = formatReportAsHtml(report);
    expect(md).toContain('# May 2026 Report');
    expect(md).toContain('| Food | 600.00 USD | 100% |');
    expect(html).toContain('<!DOCTYPE html>');
    expect(html).toContain('2400.00 USD');
  });
});

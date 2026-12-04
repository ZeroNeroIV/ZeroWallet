import * as dbModule from '../src/database';
import notifee from '@notifee/react-native';
import { SafeToSpendService } from '../src/services/safeToSpendService';
import { PaydayAllocationRepository } from '../src/database/repositories/PaydayAllocationRepository';
import { AnalyticsService } from '../src/services/analyticsService';
import { WalletRepository } from '../src/database/repositories/WalletRepository';
import { BudgetRepository } from '../src/database/repositories/BudgetRepository';
import { AccountRepository } from '../src/database/repositories/AccountRepository';
import { GoalRepository } from '../src/database/repositories/GoalRepository';
import { DebtRepository } from '../src/database/repositories/DebtRepository';
import { TransactionRepository } from '../src/database/repositories/TransactionRepository';
import { CalendarService } from '../src/services/calendar/calendarService';
import { acceptHitlItem } from '../src/services/hitl/hitlService';
import {
  scheduleBudgetPacingAlerts,
  resetBudgetPacingThrottleForTests,
} from '../src/services/notifications/scheduleNudges';
import { useSettingsStore } from '../src/store/settingsStore';
import { useAuthStore } from '../src/store/authStore';
import * as walletTransferService from '../src/services/walletTransferService';
import { GoalsDebtsService } from '../src/services/goalsDebtsService';

jest.mock('@notifee/react-native', () => ({
  __esModule: true,
  default: {
    displayNotification: jest.fn(async () => 'notif-1'),
    cancelNotification: jest.fn(async () => undefined),
    getNotificationSettings: jest.fn(async () => ({ authorizationStatus: 1 })),
  },
  AuthorizationStatus: { AUTHORIZED: 1, PROVISIONAL: 2 },
  AndroidImportance: { HIGH: 4, DEFAULT: 3 },
  TriggerType: { TIMESTAMP: 0 },
  RepeatFrequency: { DAILY: 0 },
}));

describe('Phase 2: Safe-to-Spend, Budget Pacing, Payday Allocations & Net Worth', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    resetBudgetPacingThrottleForTests();
  });

  it('computes safe-to-spend and daily allowance until next payday', async () => {
    const now = new Date('2026-05-10T10:00:00.000Z');
    const nextPay = new Date('2026-05-20T09:00:00.000Z').getTime();

    useSettingsStore.setState({
      salarySettings: {
        ...useSettingsStore.getState().salarySettings,
        isEnabled: true,
        payDay: 20,
        payTime: '09:00',
        nextProcessing: nextPay,
      },
    });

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
    jest.spyOn(WalletRepository.prototype, 'getDerivedBalances').mockResolvedValue({
      main: 1200,
      savings: 300,
      held: 0,
    });
    jest.spyOn(CalendarService.prototype, 'getMonthData').mockResolvedValue({
      gridDays: [
        {
          date: new Date('2026-05-15T00:00:00.000Z'),
          isCurrentMonth: true,
          isToday: false,
          totalIncome: 0,
          totalExpense: 0,
          totalUpcomingBills: 200,
          totalUpcomingSubs: 100,
        } as never,
        {
          date: new Date('2026-05-25T00:00:00.000Z'),
          isCurrentMonth: true,
          isToday: false,
          totalIncome: 0,
          totalExpense: 0,
          totalUpcomingBills: 500,
          totalUpcomingSubs: 0,
        } as never,
      ],
    } as never);

    const summary = await new SafeToSpendService().getSafeToSpend('acc-1', 'user-1', now);
    expect(summary.liquidBalance).toBe(1500);
    expect(summary.upcomingBillsTotal).toBe(300);
    expect(summary.safeToSpendTotal).toBe(1200);
    expect(summary.daysUntilPayday).toBe(10);
    expect(summary.dailyAllowance).toBe(120);
    expect(summary.currency).toBe('USD');
  });

  it('detects fast-burning budgets and throttles pacing alerts per category/month', async () => {
    const now = new Date('2026-05-06T12:00:00.000Z'); // ~19.4% through 31-day month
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
    jest.spyOn(BudgetRepository.prototype, 'getBudgetStatuses').mockResolvedValue([
      {
        budget: {
          id: 'b-1',
          accountId: 'acc-1',
          categoryId: 'cat-food',
          amount: 500,
          period: 'monthly',
          createdAt: 0,
          updatedAt: 0,
        } as never,
        category: {
          id: 'cat-food',
          userId: 'user-1',
          name: 'Food',
          type: 'expense',
          icon: 'utensils',
          color: '#ff0000',
          isDefault: true,
          createdAt: 0,
        },
        spent: 350, // 70% spent vs ~19.4% elapsed -> burnRatio ~3.61
        remaining: 150,
        percentage: 70,
      } as never,
    ]);

    const statuses = await new SafeToSpendService().getBudgetPacingStatuses('acc-1', 'user-1', now);
    expect(statuses).toHaveLength(1);
    expect(statuses[0].isBurningFast).toBe(true);
    expect(statuses[0].burnRatio).toBeGreaterThan(1.15);

    const firstSent = await scheduleBudgetPacingAlerts('acc-1', 'user-1', now.getTime());
    const secondSent = await scheduleBudgetPacingAlerts('acc-1', 'user-1', now.getTime());
    expect(firstSent).toBe(1);
    expect(secondSent).toBe(0);
    expect(notifee.displayNotification).toHaveBeenCalledTimes(1);
  });

  it('validates payday allocations and executes wallet + goal splits on salary acceptance', async () => {
    const repo = new PaydayAllocationRepository();
    await expect(
      repo.create({
        accountId: 'acc-1',
        targetType: 'wallet',
        targetId: 'savings',
        mode: 'percentage',
        value: 120,
        isActive: true,
      })
    ).rejects.toThrow('Percentage allocation cannot exceed 100%');

    useAuthStore.setState({
      currentUser: { id: 'user-1', name: 'Test', email: 'test@example.com', createdAt: 0 } as never,
    });

    jest.spyOn(TransactionRepository.prototype, 'create').mockResolvedValue({
      id: 'tx-salary',
      accountId: 'acc-1',
      walletId: 'main',
      type: 'income',
      amount: 2000,
      categoryId: 'cat-salary',
      description: 'Monthly Salary',
      date: Date.now(),
      isRecurring: true,
      vaultType: 'main',
      currency: 'USD',
      createdAt: 0,
      updatedAt: 0,
    });

    jest.spyOn(PaydayAllocationRepository.prototype, 'findActiveByAccount').mockResolvedValue([
      {
        id: 'pa-1',
        accountId: 'acc-1',
        targetType: 'wallet',
        targetId: 'savings',
        mode: 'percentage',
        value: 20,
        isActive: true,
        createdAt: 0,
      },
      {
        id: 'pa-2',
        accountId: 'acc-1',
        targetType: 'goal',
        targetId: 'goal-1',
        mode: 'fixed',
        value: 300,
        isActive: true,
        createdAt: 1,
      },
    ]);

    const transferSpy = jest
      .spyOn(walletTransferService, 'transferBetweenWallets')
      .mockResolvedValue(undefined);
    const goalSpy = jest
      .spyOn(GoalsDebtsService.prototype, 'allocateFundsToGoal')
      .mockResolvedValue({ goal: {} as never, isReached: false });

    await acceptHitlItem({
      id: 'hitl-sal-1',
      type: 'salary',
      entityId: 'salary',
      accountId: 'acc-1',
      name: 'Monthly Salary',
      amount: 2000,
      currency: 'USD',
      dueDate: Date.UTC(2026, 4, 1),
      dateDescription: 'May 1, 2026',
      vaultType: 'main',
      originalItem: null,
    });

    expect(transferSpy).toHaveBeenCalledWith(
      'acc-1',
      'user-1',
      'main',
      'savings',
      400,
      'Payday Allocation: savings',
      'USD',
      true,
    );
    expect(goalSpy).toHaveBeenCalledWith({
      goalId: 'goal-1',
      accountId: 'acc-1',
      walletId: 'main',
      amount: 300,
      userId: 'user-1',
    });
  });

  it('computes net worth series and records snapshots', async () => {
    jest.spyOn(WalletRepository.prototype, 'getDerivedBalances').mockResolvedValue({
      main: 1000,
      savings: 2000,
      held: 0,
    });
    jest.spyOn(GoalRepository.prototype, 'findByAccount').mockResolvedValue([
      {
        id: 'g-1',
        accountId: 'acc-1',
        name: 'Emergency',
        targetAmount: 1000,
        currentAmount: 500,
        fundingSource: 'main',
        icon: 'shield',
        color: '#00ff00',
        isCompleted: false,
        completedAt: null,
        createdAt: 0,
        updatedAt: 0,
      },
    ]);
    jest.spyOn(DebtRepository.prototype, 'getDebtStats').mockResolvedValue({
      totalBorrowed: 400,
      totalLent: 200,
      totalLentPaid: 0,
      totalBorrowedPaid: 0,
      overdueCount: 0,
      pendingBorrowedCount: 1,
      pendingLentCount: 1,
    });
    jest.spyOn(TransactionRepository.prototype, 'findByAccount').mockResolvedValue([]);
    const sqlSpy = jest.spyOn(dbModule, 'executeSql').mockResolvedValue([]);

    const analytics = new AnalyticsService();
    const series = await analytics.getNetWorthSeries('acc-1', 3);
    expect(series).toHaveLength(3);
    expect(series[2].assetsTotal).toBe(3700);
    expect(series[2].debtsOwed).toBe(400);
    expect(series[2].debtsLent).toBe(200);
    expect(series[2].netWorth).toBe(3300);

    const snapshot = await analytics.recordNetWorthSnapshot('acc-1', 1700000000000);
    expect(snapshot.netWorth).toBe(3300);
    expect(sqlSpy).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO net_worth_snapshots'),
      expect.arrayContaining(['acc-1', 1700000000000, 3700, 400, 3300])
    );
  });
});

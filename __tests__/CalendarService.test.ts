import { CalendarService } from '../src/services/calendar/calendarService';
import * as walletTransferService from '../src/services/walletTransferService';

describe('CalendarService', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('getMonthData excludes recurring income from totalUpcomingBills', async () => {
    const service = new CalendarService();
    const futureYear = new Date().getFullYear() + 1;
    const targetMonth = new Date(futureYear, 4, 15, 12, 0, 0); // May next year
    const futurePayday = new Date(futureYear, 4, 25, 12, 0, 0).getTime();
    const futureBill = new Date(futureYear, 4, 26, 12, 0, 0).getTime();

    jest.spyOn((service as any).txRepo, 'findByDateRange').mockResolvedValue([]);
    jest.spyOn((service as any).catRepo, 'findByUser').mockResolvedValue([]);
    jest.spyOn((service as any).walletRepo, 'findByAccount').mockResolvedValue([]);
    jest.spyOn((service as any).accRepo, 'findById').mockResolvedValue({
      id: 'acc-1',
      userId: 'u-1',
      currency: 'USD',
    });
    jest.spyOn((service as any).subRepo, 'findByAccount').mockResolvedValue([]);
    jest.spyOn((service as any).recExpenseRepo, 'findByAccount').mockResolvedValue([]);
    jest.spyOn((service as any).recurringRepo, 'findByAccount').mockResolvedValue([
      {
        id: 'rec-income',
        accountId: 'acc-1',
        name: 'Paycheck',
        type: 'income',
        amount: 3000,
        categoryId: 'cat-salary',
        walletId: 'main',
        frequencyUnit: 'month',
        frequencyInterval: 1,
        startDate: new Date(futureYear, 0, 25, 12, 0, 0).getTime(),
        endDate: null,
        nextRunDate: futurePayday,
        lastRunDate: null,
        billingDay: 25,
        autoDeduct: false,
        isSubscription: false,
        isActive: true,
        isPaused: false,
        createdAt: 1,
        updatedAt: 1,
      },
      {
        id: 'rec-bill',
        accountId: 'acc-1',
        name: 'Internet',
        type: 'expense',
        amount: 80,
        categoryId: 'cat-bills',
        walletId: 'main',
        frequencyUnit: 'month',
        frequencyInterval: 1,
        startDate: new Date(futureYear, 0, 26, 12, 0, 0).getTime(),
        endDate: null,
        nextRunDate: futureBill,
        lastRunDate: null,
        billingDay: 26,
        autoDeduct: false,
        isSubscription: false,
        isActive: true,
        isPaused: false,
        createdAt: 1,
        updatedAt: 1,
      },
    ]);

    const monthData = await service.getMonthData('acc-1', 'u-1', targetMonth);
    const paydayKey = `${futureYear}-05-25`;
    expect(monthData.daysMap[paydayKey].totalUpcomingBills).toBe(0);
    expect(monthData.totalUpcomingCommitments).toBe(80);
  });

  test('payRecurringItem resolves fallback categoryId, advances legacy subscription schedule, and deactivates past endDate', async () => {
    const service = new CalendarService();
    const createTxSpy = jest.spyOn((service as any).txRepo, 'create').mockResolvedValue({ id: 'tx-1' });
    const ensureCatSpy = jest
      .spyOn((service as any).catRepo, 'ensureTransferCategory')
      .mockResolvedValue({ id: 'cat-fallback' });
    jest.spyOn((service as any).accRepo, 'findById').mockResolvedValue({
      id: 'acc-1',
      userId: 'u-1',
      currency: 'USD',
    });
    const subUpdateSpy = jest.spyOn((service as any).subRepo, 'update').mockResolvedValue(undefined);
    jest.spyOn(walletTransferService, 'syncBalancesFromDatabase').mockResolvedValue(undefined);

    const occDate = new Date(2025, 4, 15, 12, 0, 0).getTime();
    const endDate = new Date(2025, 4, 20, 12, 0, 0).getTime();

    await service.payRecurringItem(
      'acc-1',
      {
        id: 'legacy-sub-sub-1-2025-05-15',
        type: 'subscription',
        title: 'Streaming',
        amount: 14.99,
        date: occDate,
        dateKey: '2025-05-15',
        walletId: 'custom-wallet-id',
        isSubscription: true,
        isUpcoming: true,
        isPaid: false,
        legacySubscription: {
          id: 'sub-1',
          accountId: 'acc-1',
          name: 'Streaming',
          amount: 14.99,
          categoryId: '',
          billingDay: 15,
          vaultType: 'custom-wallet-id' as any,
          endDate,
          isActive: true,
          nextProcessing: occDate,
          lastProcessed: null,
          createdAt: 1,
          updatedAt: 1,
        },
      },
      'USD'
    );

    expect(ensureCatSpy).toHaveBeenCalledWith('u-1', 'expense');
    expect(createTxSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        categoryId: 'cat-fallback',
        walletId: 'custom-wallet-id',
        vaultType: 'main',
        subscriptionId: 'sub-1',
        isRecurring: true,
      })
    );
    expect(subUpdateSpy).toHaveBeenCalledWith(
      'sub-1',
      expect.objectContaining({
        nextProcessing: expect.any(Number),
        isActive: false,
      })
    );
  });
});

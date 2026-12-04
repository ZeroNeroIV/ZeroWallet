import * as dbModule from '../src/database';
import { GoalRepository } from '../src/database/repositories/GoalRepository';
import { DebtRepository } from '../src/database/repositories/DebtRepository';
import { GoalsDebtsService } from '../src/services/goalsDebtsService';

describe('Goals & Debts Repositories and Service', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('GoalRepository.update recomputes isCompleted and completedAt when amounts or targets change', async () => {
    const repo = new GoalRepository();
    const baseGoal = {
      id: 'goal-1',
      account_id: 'acc-1',
      name: 'Emergency Fund',
      target_amount: 1000,
      current_amount: 400,
      funding_source: 'main',
      icon: '🎯',
      color: '#10B981',
      is_completed: 0,
      completed_at: null as number | null,
      created_at: 1000,
      updated_at: 1000,
    };

    const executedUpdates: Array<{ sql: string; params: any[] }> = [];
    jest.spyOn(dbModule, 'executeSql').mockImplementation(async (sql: string, params: any[] = []) => {
      if (sql.includes('SELECT * FROM goals WHERE id = ?')) {
        return [{ ...baseGoal }] as any;
      }
      if (sql.startsWith('UPDATE goals')) {
        executedUpdates.push({ sql, params });
        return [] as any;
      }
      return [] as any;
    });

    await repo.update('goal-1', { currentAmount: 1000 });
    expect(executedUpdates[0].sql).toContain('is_completed = ?');
    expect(executedUpdates[0].sql).toContain('completed_at = ?');
    expect(executedUpdates[0].params).toContain(1);

    baseGoal.is_completed = 1;
    baseGoal.completed_at = 2000;
    baseGoal.current_amount = 1000;
    await repo.update('goal-1', { targetAmount: 1500 });
    expect(executedUpdates[1].sql).toContain('is_completed = ?');
    expect(executedUpdates[1].params).toContain(0);
    expect(executedUpdates[1].params).toContain(null);
  });

  test('DebtRepository.update and recordPayment validate amounts and recompute status', async () => {
    const repo = new DebtRepository();
    const debtRow = {
      id: 'debt-1',
      account_id: 'acc-1',
      type: 'borrowed',
      person_name: 'Alice',
      amount: 200,
      amount_paid: 50,
      due_date: 5000,
      status: 'partial',
      description: 'Lunch split',
      category_id: null,
      created_at: 1000,
      updated_at: 1000,
    };

    const queries: Array<{ sql: string; params: any[] }> = [];
    jest.spyOn(dbModule, 'executeSql').mockImplementation(async (sql: string, params: any[] = []) => {
      queries.push({ sql, params });
      if (sql.includes('SELECT * FROM debts WHERE id = ?')) {
        return [{ ...debtRow }] as any;
      }
      return [] as any;
    });

    await expect(repo.recordPayment('debt-1', 0)).rejects.toThrow('Payment amount must be greater than zero');
    await expect(repo.recordPayment('debt-1', -25)).rejects.toThrow('Payment amount must be greater than zero');

    await repo.recordPayment('debt-1', 150);
    const paymentUpdate = queries.find((q) => q.sql.includes('UPDATE debts SET amount_paid = ?'));
    expect(paymentUpdate?.params[0]).toBe(200);
    expect(paymentUpdate?.params[1]).toBe('paid');

    queries.length = 0;
    await repo.update('debt-1', { amount: 300 });
    const statusUpdate = queries.find((q) => q.sql.startsWith('UPDATE debts SET'));
    expect(statusUpdate?.sql).toContain('status = ?');
    expect(statusUpdate?.params).toContain('partial');
  });

  test('GoalsDebtsService.getGoalsData isolates targetless savings from targeted remaining/percentage', async () => {
    const service = new GoalsDebtsService();

    jest.spyOn(dbModule, 'executeSql').mockImplementation(async (sql: string) => {
      if (sql.includes('FROM goals')) {
        return [
          {
            id: 'g-targeted',
            account_id: 'acc-1',
            name: 'Laptop',
            target_amount: 1000,
            current_amount: 250,
            funding_source: 'main',
            icon: '💻',
            color: '#3B82F6',
            is_completed: 0,
            completed_at: null,
            created_at: 1000,
            updated_at: 1000,
          },
          {
            id: 'g-open',
            account_id: 'acc-1',
            name: 'Rainy Day',
            target_amount: null,
            current_amount: 5000,
            funding_source: 'savings',
            icon: '🛡️',
            color: '#10B981',
            is_completed: 0,
            completed_at: null,
            created_at: 1000,
            updated_at: 1000,
          },
        ] as any;
      }
      if (sql.includes('FROM accounts')) {
        return [{ id: 'acc-1', currency: 'EUR' }] as any;
      }
      return [] as any;
    });

    const result = await service.getGoalsData('acc-1');
    expect(result.summary.totalSaved).toBe(5250);
    expect(result.summary.totalTarget).toBe(1000);
    expect(result.summary.totalRemaining).toBe(750);
    expect(result.summary.overallPercentage).toBe(25);
    expect(result.summary.currency).toBe('EUR');
  });

  test('allocateFundsToGoal and recordDebtPayment log ledger tx first and normalize custom walletId to main vaultType', async () => {
    const service = new GoalsDebtsService();
    const callOrder: string[] = [];
    const createdTxs: any[] = [];

    jest.spyOn((service as any).goalRepo, 'findById').mockResolvedValue({
      id: 'goal-1',
      accountId: 'acc-1',
      name: 'Vacation',
      targetAmount: 500,
      currentAmount: 100,
      fundingSource: 'main',
      icon: '✈️',
      color: '#3B82F6',
      isCompleted: false,
      completedAt: null,
      createdAt: 1000,
      updatedAt: 1000,
    });
    jest.spyOn((service as any).debtRepo, 'findById').mockResolvedValue({
      id: 'debt-1',
      accountId: 'acc-1',
      type: 'borrowed',
      personName: 'Bob',
      amount: 400,
      amountPaid: 100,
      dueDate: 9000,
      status: 'partial',
      description: '',
      createdAt: 1000,
      updatedAt: 1000,
    });
    jest.spyOn((service as any).accountRepo, 'findById').mockResolvedValue({
      id: 'acc-1',
      currency: 'USD',
    } as any);
    jest.spyOn((service as any).categoryRepo, 'ensureTransferCategory').mockResolvedValue({
      id: 'cat-transfer',
    } as any);
    jest.spyOn((service as any).txRepo, 'create').mockImplementation(async (tx: any) => {
      callOrder.push('tx');
      createdTxs.push(tx);
      return tx;
    });
    jest.spyOn((service as any).goalRepo, 'updateProgress').mockImplementation(async () => {
      callOrder.push('goalProgress');
    });
    jest.spyOn((service as any).debtRepo, 'recordPayment').mockImplementation(async () => {
      callOrder.push('debtPayment');
    });

    await service.allocateFundsToGoal({
      goalId: 'goal-1',
      accountId: 'acc-1',
      walletId: 'wallet-custom-uuid',
      amount: 50,
      userId: 'u-1',
    });

    expect(callOrder).toEqual(['tx', 'goalProgress']);
    expect(createdTxs[0].walletId).toBe('wallet-custom-uuid');
    expect(createdTxs[0].vaultType).toBe('main');

    callOrder.length = 0;
    await service.recordDebtPayment({
      debtId: 'debt-1',
      accountId: 'acc-1',
      walletId: 'savings',
      amount: 75,
      userId: 'u-1',
    });

    expect(callOrder).toEqual(['tx', 'debtPayment']);
    expect(createdTxs[1].walletId).toBe('savings');
    expect(createdTxs[1].vaultType).toBe('savings');

    // If tx creation fails, progress must NOT be mutated
    jest.spyOn((service as any).txRepo, 'create').mockRejectedValueOnce(new Error('DB write error'));
    const progressSpy = jest.spyOn((service as any).goalRepo, 'updateProgress');
    progressSpy.mockClear();
    await expect(
      service.allocateFundsToGoal({
        goalId: 'goal-1',
        accountId: 'acc-1',
        walletId: 'main',
        amount: 20,
        userId: 'u-1',
      })
    ).rejects.toThrow('DB write error');
    expect(progressSpy).not.toHaveBeenCalled();
  });
});

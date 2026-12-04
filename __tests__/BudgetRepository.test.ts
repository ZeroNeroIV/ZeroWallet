import * as dbModule from '../src/database';
import { BudgetRepository } from '../src/database/repositories/BudgetRepository';
import { CategoryRepository } from '../src/database/repositories/CategoryRepository';

jest.mock('../src/database/repositories/CategoryRepository', () => {
  const actual = jest.requireActual('../src/database/repositories/CategoryRepository');
  return {
    ...actual,
    CategoryRepository: jest.fn().mockImplementation(() => ({
      findAll: jest.fn().mockResolvedValue([
        { id: 'cat-dining', name: 'Food & Dining', type: 'expense', color: '#FF6B6B', icon: 'food' },
        { id: 'cat-transport', name: 'Transportation', type: 'expense', color: '#4ECDC4', icon: 'car' },
      ]),
    })),
  };
});

describe('BudgetRepository & Category Budgets Engine', () => {
  let inMemoryBudgets: Array<any> = [];
  let inMemoryTransactions: Array<any> = [];

  beforeEach(() => {
    inMemoryBudgets = [];
    inMemoryTransactions = [];

    jest.spyOn(dbModule, 'executeSql').mockImplementation(async (sql: string, params: any[] = []) => {
      // Budgets queries
      if (sql.includes('SELECT * FROM budgets WHERE id = ?')) {
        const [id] = params;
        return inMemoryBudgets.filter((b) => b.id === id) as any;
      }
      if (sql.includes('SELECT * FROM budgets WHERE account_id = ? AND category_id = ?')) {
        const [accId, catId] = params;
        return inMemoryBudgets.filter((b) => b.account_id === accId && b.category_id === catId) as any;
      }
      if (sql.includes('SELECT * FROM budgets WHERE account_id = ?')) {
        const [accId] = params;
        return inMemoryBudgets.filter((b) => b.account_id === accId) as any;
      }
      if (sql.includes('INSERT') && sql.includes('budgets')) {
        const [id, account_id, category_id, amount, period, rollover, created_at, updated_at] = params;
        inMemoryBudgets.push({ id, account_id, category_id, amount, period, rollover, created_at, updated_at });
        return [] as any;
      }
      if (sql.includes('DELETE FROM budgets WHERE id = ?')) {
        const [id] = params;
        inMemoryBudgets = inMemoryBudgets.filter((b) => b.id !== id);
        return [] as any;
      }

      // Spending query
      if (sql.includes('COALESCE(SUM(COALESCE(t.converted_amount, t.amount)), 0)') && sql.includes('transactions')) {
        const [accId, catId, start, end] = params;
        const matching = inMemoryTransactions.filter(
          (t) =>
            t.account_id === accId &&
            t.category_id === catId &&
            t.type === 'expense' &&
            !t.destination_wallet_id &&
            t.date >= start &&
            t.date <= end
        );
        const total = matching.reduce((sum, t) => sum + (t.converted_amount ?? t.amount), 0);
        return [{ total }] as any;
      }

      return [] as any;
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('creates and retrieves a category budget', async () => {
    const repo = new BudgetRepository();
    const created = await repo.create({
      accountId: 'acc-1',
      categoryId: 'cat-dining',
      amount: 200,
      period: 'monthly',
      rollover: false,
    });

    expect(created.id).toBeDefined();
    expect(created.amount).toBe(200);

    const found = await repo.findByCategory('acc-1', 'cat-dining');
    expect(found).not.toBeNull();
    expect(found?.amount).toBe(200);
  });

  test('computes status correctly for normal, warning, and exceeded spending', async () => {
    const repo = new BudgetRepository();
    const now = Date.now();

    inMemoryBudgets = [
      {
        id: 'b-1',
        account_id: 'acc-1',
        category_id: 'cat-dining',
        amount: 100,
        period: 'monthly',
        rollover: 0,
        created_at: now,
        updated_at: now,
      },
      {
        id: 'b-2',
        account_id: 'acc-1',
        category_id: 'cat-transport',
        amount: 50,
        period: 'monthly',
        rollover: 0,
        created_at: now,
        updated_at: now,
      },
    ];

    // cat-dining has spent 85 out of 100 (85% -> warning threshold)
    // cat-transport has spent 60 out of 50 (120% -> exceeded threshold)
    inMemoryTransactions = [
      { account_id: 'acc-1', category_id: 'cat-dining', type: 'expense', amount: 85, date: now },
      { account_id: 'acc-1', category_id: 'cat-transport', type: 'expense', amount: 60, date: now },
    ];

    const statuses = await repo.getBudgetStatuses('acc-1', now);

    expect(statuses).toHaveLength(2);

    const transportStatus = statuses.find((s) => s.budget.categoryId === 'cat-transport');
    expect(transportStatus?.isExceeded).toBe(true);
    expect(transportStatus?.percentage).toBe(120);

    const diningStatus = statuses.find((s) => s.budget.categoryId === 'cat-dining');
    expect(diningStatus?.isWarning).toBe(true);
    expect(diningStatus?.isExceeded).toBe(false);
    expect(diningStatus?.remaining).toBe(15);
  });

  test('rollover carries unspent balance from previous month while preserving baseAmount', async () => {
    const repo = new BudgetRepository();
    const now = Date.now();
    const date = new Date(now);
    const prevMonthDate = new Date(date.getFullYear(), date.getMonth() - 1, 15).getTime();

    inMemoryBudgets = [
      {
        id: 'b-rollover',
        account_id: 'acc-1',
        category_id: 'cat-dining',
        amount: 100,
        period: 'monthly',
        rollover: 1, // Rollover enabled
        created_at: now,
        updated_at: now,
      },
    ];

    // Previous month: spent only 60 out of 100 -> 40 unspent rolls over
    // Current month: spent 20
    inMemoryTransactions = [
      { account_id: 'acc-1', category_id: 'cat-dining', type: 'expense', amount: 60, date: prevMonthDate },
      { account_id: 'acc-1', category_id: 'cat-dining', type: 'expense', amount: 20, date: now },
    ];

    const statuses = await repo.getBudgetStatuses('acc-1', now);
    expect(statuses).toHaveLength(1);

    const status = statuses[0];
    // Effective budget should be 100 (base) + 40 (rollover) = 140
    expect(status.budget.amount).toBe(140);
    // Base amount preserved so edits do not bake rollover
    expect(status.baseAmount).toBe(100);
    // Remaining should be 140 - 20 = 120
    expect(status.remaining).toBe(120);
  });

  test('getCategorySpending uses converted_amount and excludes transfer legs', async () => {
    const repo = new BudgetRepository();
    const now = Date.now();

    inMemoryTransactions = [
      { account_id: 'acc-1', category_id: 'cat-dining', type: 'expense', amount: 100, converted_amount: 141, date: now },
      { account_id: 'acc-1', category_id: 'cat-dining', type: 'expense', amount: 500, destination_wallet_id: 'savings', date: now },
    ];

    const spent = await repo.getCategorySpending('acc-1', 'cat-dining', now - 1000, now + 1000);
    expect(spent).toBe(141);
  });

  test('CategoryRepository.delete reassigns FKs to fallback Other category and deletes inside a transaction', async () => {
    const RealCategoryRepo = (jest.requireActual('../src/database/repositories/CategoryRepository') as {
      CategoryRepository: typeof CategoryRepository;
    }).CategoryRepository;

    const txQueries: Array<{ sql: string; params: any[] }> = [];
    jest.spyOn(dbModule, 'withTransaction').mockImplementation(async (cb: any) => {
      return cb({
        executeSql: async (sql: string, params: any[] = []) => {
          txQueries.push({ sql, params });
          return [];
        },
      });
    });

    jest.spyOn(dbModule, 'executeSql').mockImplementation(async (sql: string, params: any[] = []) => {
      if (sql.includes('FROM categories') && sql.includes('WHERE id = ?')) {
        return [
          {
            id: params[0],
            user_id: 'u-1',
            name: 'Coffee',
            type: 'expense',
            icon: 'coffee',
            color: '#FF0000',
            is_default: 0,
            created_at: 1000,
          },
        ] as any;
      }
      if (sql.includes('name = ? AND id != ?')) {
        return [
          {
            id: 'cat-other',
            user_id: 'u-1',
            name: 'Other',
            type: 'expense',
            icon: 'dots-horizontal',
            color: '#CCCCCC',
            is_default: 1,
            created_at: 1000,
          },
        ] as any;
      }
      return [] as any;
    });

    const catRepo = new RealCategoryRepo();
    await catRepo.delete('cat-custom');

    expect(txQueries).toContainEqual({
      sql: 'UPDATE transactions SET category_id = ? WHERE category_id = ?',
      params: ['cat-other', 'cat-custom'],
    });
    expect(txQueries).toContainEqual({
      sql: 'UPDATE subscriptions SET category_id = ? WHERE category_id = ?',
      params: ['cat-other', 'cat-custom'],
    });
    expect(txQueries).toContainEqual({
      sql: 'UPDATE recurring_expenses SET category_id = ? WHERE category_id = ?',
      params: ['cat-other', 'cat-custom'],
    });
    expect(txQueries).toContainEqual({
      sql: 'UPDATE debts SET category_id = NULL WHERE category_id = ?',
      params: ['cat-custom'],
    });
    expect(txQueries).toContainEqual({
      sql: 'DELETE FROM budgets WHERE category_id = ?',
      params: ['cat-custom'],
    });
    expect(txQueries).toContainEqual({
      sql: 'DELETE FROM categories WHERE id = ?',
      params: ['cat-custom'],
    });
  });
});

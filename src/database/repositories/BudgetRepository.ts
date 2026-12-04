// Budget Repository — extends BaseRepository
import { BaseRepository } from '../BaseRepository';
import type { Budget, BudgetInput, BudgetStatus, Category } from '../../types/models';
import type { FieldMapping } from '../types';
import { executeSql } from '../index';
import { CategoryRepository } from './CategoryRepository';
import { useAccountStore } from '../../store/accountStore';

const FIELD_MAPPINGS: FieldMapping[] = [
  { field: 'accountId', column: 'account_id' },
  { field: 'categoryId', column: 'category_id' },
  { field: 'amount', column: 'amount' },
  { field: 'period', column: 'period' },
  { field: 'rollover', column: 'rollover' },
];

export class BudgetRepository extends BaseRepository<Budget, BudgetInput> {
  protected tableName = 'budgets';
  protected fieldMappings = FIELD_MAPPINGS;

  protected mapRow(row: Record<string, unknown>): Budget {
    return {
      id: row.id as string,
      accountId: (row.account_id ?? row.accountId) as string,
      categoryId: (row.category_id ?? row.categoryId) as string,
      amount: Number(row.amount) || 0,
      period: (row.period as Budget['period']) || 'monthly',
      rollover: (row.rollover as number) === 1 || row.rollover === true,
      createdAt: Number(row.created_at ?? row.createdAt) || Date.now(),
      updatedAt: Number(row.updated_at ?? row.updatedAt) || Date.now(),
    };
  }

  override async create(data: BudgetInput): Promise<Budget> {
    const created = await super.create(data);
    useAccountStore.getState().bumpDataRevision();
    return created;
  }

  override async update(id: string, updates: Partial<Budget>): Promise<void> {
    await super.update(id, updates);
    useAccountStore.getState().bumpDataRevision();
  }

  override async delete(id: string): Promise<void> {
    await super.delete(id);
    useAccountStore.getState().bumpDataRevision();
  }

  async findByAccount(accountId: string): Promise<Budget[]> {
    return this.rawQuery(
      'SELECT * FROM budgets WHERE account_id = ? ORDER BY created_at DESC',
      [accountId]
    );
  }

  async findByCategory(accountId: string, categoryId: string): Promise<Budget | null> {
    const rows = await this.rawQuery(
      'SELECT * FROM budgets WHERE account_id = ? AND category_id = ? LIMIT 1',
      [accountId, categoryId]
    );
    return rows[0] || null;
  }

  async upsertBudget(
    accountId: string,
    categoryId: string,
    amount: number,
    rollover: boolean = false,
    period: Budget['period'] = 'monthly'
  ): Promise<Budget> {
    const existing = await this.findByCategory(accountId, categoryId);
    if (existing) {
      await this.update(existing.id, {
        amount,
        rollover,
        period,
      });
      const updated = await this.findById(existing.id);
      return updated!;
    }
    return this.create({
      accountId,
      categoryId,
      amount,
      rollover,
      period,
    });
  }

  async deleteByCategory(accountId: string, categoryId: string): Promise<void> {
    await executeSql(
      'DELETE FROM budgets WHERE account_id = ? AND category_id = ?',
      [accountId, categoryId]
    );
    useAccountStore.getState().bumpDataRevision();
  }

  async getCategorySpending(
    accountId: string,
    categoryId: string,
    startDate: number,
    endDate: number
  ): Promise<number> {
    const rows = await executeSql<{ total: number }>(
      `SELECT
        (
          SELECT COALESCE(SUM(COALESCE(t.converted_amount, t.amount)), 0)
          FROM transactions t
          WHERE t.account_id = ?
            AND t.category_id = ?
            AND t.type = 'expense'
            AND (t.destination_wallet_id IS NULL OR t.destination_wallet_id = '')
            AND t.date >= ?
            AND t.date <= ?
            AND NOT EXISTS (
              SELECT 1 FROM transaction_splits ts WHERE ts.transaction_id = t.id
            )
        ) + (
          SELECT COALESCE(SUM(ts.amount), 0)
          FROM transaction_splits ts
          INNER JOIN transactions t ON t.id = ts.transaction_id
          WHERE t.account_id = ?
            AND ts.category_id = ?
            AND t.type = 'expense'
            AND (t.destination_wallet_id IS NULL OR t.destination_wallet_id = '')
            AND t.date >= ?
            AND t.date <= ?
        ) as total`,
      [accountId, categoryId, startDate, endDate, accountId, categoryId, startDate, endDate]
    );
    return rows[0]?.total ?? 0;
  }

  /**
   * Returns current budget statuses for an account for the given month/year.
   */
  async getBudgetStatuses(
    accountId: string,
    timestamp: number = Date.now(),
    userId?: string
  ): Promise<BudgetStatus[]> {
    const budgets = await this.findByAccount(accountId);
    if (budgets.length === 0) return [];

    const date = new Date(timestamp);
    const startOfMonth = new Date(date.getFullYear(), date.getMonth(), 1, 0, 0, 0, 0).getTime();
    const endOfMonth = new Date(date.getFullYear(), date.getMonth() + 1, 0, 23, 59, 59, 999).getTime();

    const categoryRepo = new CategoryRepository();
    const categories =
      userId && typeof categoryRepo.findByUser === 'function'
        ? await categoryRepo.findByUser(userId)
        : await categoryRepo.findAll();
    const categoryMap = new Map<string, Category>(categories.map((c) => [c.id, c]));

    const statuses: BudgetStatus[] = [];

    for (const budget of budgets) {
      let effectiveBudget = budget.amount;

      // Handle rollover from previous month if enabled
      if (budget.rollover) {
        const prevMonthStart = new Date(date.getFullYear(), date.getMonth() - 1, 1, 0, 0, 0, 0).getTime();
        const prevMonthEnd = new Date(date.getFullYear(), date.getMonth(), 0, 23, 59, 59, 999).getTime();
        const prevSpent = await this.getCategorySpending(
          accountId,
          budget.categoryId,
          prevMonthStart,
          prevMonthEnd
        );
        const prevRollover = budget.amount - prevSpent;
        // If unspent, increase current effective budget
        if (prevRollover > 0) {
          effectiveBudget += prevRollover;
        }
      }

      const spent = await this.getCategorySpending(
        accountId,
        budget.categoryId,
        startOfMonth,
        endOfMonth
      );

      const remaining = Math.max(0, effectiveBudget - spent);
      const percentage = effectiveBudget > 0 ? (spent / effectiveBudget) * 100 : 0;

      statuses.push({
        budget: {
          ...budget,
          amount: effectiveBudget,
        },
        baseAmount: budget.amount,
        category: categoryMap.get(budget.categoryId),
        spent,
        remaining,
        percentage,
        isWarning: percentage >= 80 && percentage < 100,
        isExceeded: percentage >= 100,
      });
    }

    // Sort by percentage descending so highest risk budgets appear first
    return statuses.sort((a, b) => b.percentage - a.percentage);
  }
}

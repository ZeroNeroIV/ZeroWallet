// Recurring Expense Repository — extends BaseRepository
import { addDays, addWeeks, addMonths, addYears, startOfDay } from 'date-fns';
import { executeSql } from '../index';
import { BaseRepository } from '../BaseRepository';
import type { RecurringExpense, RecurringExpenseInput, RecurringFrequency } from '../../types/models';
import type { FieldMapping } from '../types';

const FIELD_MAPPINGS: FieldMapping[] = [
  { field: 'accountId', column: 'account_id' },
  { field: 'name', column: 'name' },
  { field: 'amount', column: 'amount' },
  { field: 'categoryId', column: 'category_id' },
  { field: 'frequency', column: 'frequency' },
  { field: 'interval', column: 'interval' },
  { field: 'nextOccurrence', column: 'next_occurrence' },
  { field: 'vaultType', column: 'vault_type' },
  { field: 'startDate', column: 'start_date' },
  { field: 'endDate', column: 'end_date' },
  { field: 'isActive', column: 'is_active' },
  { field: 'autoDeduct', column: 'auto_deduct' },
  { field: 'lastProcessed', column: 'last_processed' },
];

const toBool = (val: unknown): boolean =>
  val === 1 || val === true || val === '1' || val === 'true';

const mapFrequencyToUnit = (freq: RecurringFrequency): 'day' | 'week' | 'month' | 'year' => {
  switch (freq) {
    case 'daily':
      return 'day';
    case 'weekly':
      return 'week';
    case 'yearly':
      return 'year';
    case 'monthly':
    default:
      return 'month';
  }
};

export class RecurringExpenseRepository extends BaseRepository<RecurringExpense, RecurringExpenseInput> {
  protected tableName = 'recurring_expenses';
  protected fieldMappings = FIELD_MAPPINGS;

  protected mapRow(row: Record<string, unknown>): RecurringExpense {
    return {
      id: row.id as string,
      accountId: row.account_id as string,
      name: row.name as string,
      amount: row.amount as number,
      categoryId: row.category_id as string,
      frequency: row.frequency as RecurringFrequency,
      interval: row.interval as number,
      nextOccurrence: row.next_occurrence as number,
      vaultType: row.vault_type as RecurringExpense['vaultType'],
      startDate: row.start_date != null ? Number(row.start_date) : null,
      endDate: row.end_date != null ? Number(row.end_date) : null,
      isActive: toBool(row.is_active),
      autoDeduct: toBool(row.auto_deduct),
      lastProcessed: row.last_processed as number | null,
      createdAt: row.created_at as number,
      updatedAt: row.updated_at as number,
    };
  }

  resolveNextOccurrence(
    frequency: RecurringFrequency,
    interval: number,
    startDate?: number | null,
    now?: number
  ): number {
    const safeInterval = Math.max(1, interval || 1);
    const todayStart = startOfDay(new Date(now ?? Date.now())).getTime();

    const stepFrom = (base: Date, steps: number): number => {
      let nextDate: Date;
      switch (frequency) {
        case 'daily':
          nextDate = addDays(base, steps * safeInterval);
          break;
        case 'weekly':
          nextDate = addWeeks(base, steps * safeInterval);
          break;
        case 'monthly':
          nextDate = addMonths(base, steps * safeInterval);
          break;
        case 'yearly':
          nextDate = addYears(base, steps * safeInterval);
          break;
      }
      return startOfDay(nextDate).getTime();
    };

    if (startDate == null) {
      return stepFrom(new Date(todayStart), 1);
    }

    const anchorDate = startOfDay(new Date(startDate));
    const anchor = anchorDate.getTime();
    if (anchor >= todayStart) {
      return anchor;
    }

    let step = 0;
    let candidate = anchor;
    while (candidate < todayStart && step < 50000) {
      step += 1;
      candidate = stepFrom(anchorDate, step);
    }
    return candidate;
  }

  override async update(id: string, updates: Partial<RecurringExpense>): Promise<void> {
    const finalUpdates: Partial<RecurringExpense> = { ...updates };

    if (
      finalUpdates.nextOccurrence === undefined &&
      (finalUpdates.startDate !== undefined ||
        finalUpdates.frequency !== undefined ||
        finalUpdates.interval !== undefined)
    ) {
      const existing = await this.findById(id);
      if (existing) {
        const startDateChanged =
          finalUpdates.startDate !== undefined && finalUpdates.startDate !== existing.startDate;
        const freqChanged =
          finalUpdates.frequency !== undefined && finalUpdates.frequency !== existing.frequency;
        const intervalChanged =
          finalUpdates.interval !== undefined && finalUpdates.interval !== existing.interval;

        if (startDateChanged || freqChanged || intervalChanged) {
          finalUpdates.nextOccurrence = this.resolveNextOccurrence(
            finalUpdates.frequency ?? existing.frequency,
            finalUpdates.interval ?? existing.interval,
            finalUpdates.startDate !== undefined ? finalUpdates.startDate : existing.startDate
          );
        }
      }
    }

    await super.update(id, finalUpdates);

    try {
      const clauses: string[] = [];
      const params: unknown[] = [];

      if (finalUpdates.name !== undefined) {
        clauses.push('name = ?');
        params.push(finalUpdates.name);
      }
      if (finalUpdates.amount !== undefined) {
        clauses.push('amount = ?');
        params.push(finalUpdates.amount);
      }
      if (finalUpdates.vaultType !== undefined) {
        clauses.push('wallet_id = ?');
        params.push(finalUpdates.vaultType);
      }
      if (finalUpdates.frequency !== undefined) {
        clauses.push('frequency_unit = ?');
        params.push(mapFrequencyToUnit(finalUpdates.frequency));
      }
      if (finalUpdates.interval !== undefined) {
        clauses.push('frequency_interval = ?');
        params.push(finalUpdates.interval);
      }
      if (finalUpdates.startDate !== undefined) {
        clauses.push('start_date = ?');
        params.push(finalUpdates.startDate);
      }
      if (finalUpdates.endDate !== undefined) {
        clauses.push('end_date = ?');
        params.push(finalUpdates.endDate);
      }
      if (finalUpdates.nextOccurrence !== undefined) {
        clauses.push('next_run_date = ?');
        params.push(finalUpdates.nextOccurrence);
      }
      if (finalUpdates.lastProcessed !== undefined) {
        clauses.push('last_run_date = ?');
        params.push(finalUpdates.lastProcessed);
      }
      if (finalUpdates.isActive !== undefined) {
        clauses.push('is_active = ?');
        params.push(finalUpdates.isActive ? 1 : 0);
      }
      if (finalUpdates.autoDeduct !== undefined) {
        clauses.push('auto_deduct = ?');
        params.push(finalUpdates.autoDeduct ? 1 : 0);
      }
      if (finalUpdates.categoryId !== undefined) {
        clauses.push('category_id = ?');
        params.push(finalUpdates.categoryId || null);
      }

      if (clauses.length > 0) {
        clauses.push('updated_at = ?');
        params.push(Date.now(), id);
        await executeSql(
          `UPDATE recurring_transactions SET ${clauses.join(', ')} WHERE id = ?`,
          params
        );
      }
    } catch {
      // Unified table row may not exist; non-fatal
    }
  }

  override async delete(id: string): Promise<void> {
    await super.delete(id);

    try {
      await executeSql('DELETE FROM recurring_transactions WHERE id = ?', [id]);
    } catch {
      // Non-fatal if unified table absent or row not present
    }
  }

  async findActiveByAccount(accountId: string): Promise<RecurringExpense[]> {
    return this.rawQuery(
      'SELECT * FROM recurring_expenses WHERE account_id = ? AND is_active = 1 ORDER BY name ASC',
      [accountId],
    );
  }

  async findDue(): Promise<RecurringExpense[]> {
    const now = Date.now();
    return this.rawQuery(
      'SELECT * FROM recurring_expenses WHERE is_active = 1 AND (start_date IS NULL OR start_date <= ?) AND (end_date IS NULL OR end_date >= ?) AND next_occurrence <= ?',
      [now, now, now],
    );
  }

  async findOverdue(): Promise<RecurringExpense[]> {
    const now = Date.now();
    return this.rawQuery(
      'SELECT * FROM recurring_expenses WHERE is_active = 1 AND (start_date IS NULL OR start_date <= ?) AND (end_date IS NULL OR end_date >= ?) AND next_occurrence < ? ORDER BY next_occurrence ASC',
      [now, now, now],
    );
  }

  async markAsProcessed(id: string): Promise<void> {
    const expense = await this.findById(id);
    if (!expense) throw new Error('Recurring expense not found');
    const now = Date.now();
    const nextOccurrence = this.calculateNextOccurrence(
      expense.nextOccurrence,
      expense.frequency,
      expense.interval,
    );
    await this.update(id, {
      lastProcessed: now,
      nextOccurrence,
    });
  }

  calculateNextOccurrence(
    currentOccurrence: number,
    frequency: RecurringFrequency,
    interval: number,
  ): number {
    const safeInterval = Math.max(1, interval || 1);
    const date = new Date(currentOccurrence);
    switch (frequency) {
      case 'daily':   return addDays(date, safeInterval).getTime();
      case 'weekly':  return addWeeks(date, safeInterval).getTime();
      case 'monthly': return addMonths(date, safeInterval).getTime();
      case 'yearly':  return addYears(date, safeInterval).getTime();
    }
  }

  async findByAccount(accountId: string): Promise<RecurringExpense[]> {
    return this.rawQuery(
      'SELECT * FROM recurring_expenses WHERE account_id = ? ORDER BY is_active DESC, name ASC',
      [accountId],
    );
  }
}

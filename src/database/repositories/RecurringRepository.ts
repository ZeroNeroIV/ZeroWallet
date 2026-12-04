// Unified Recurring Repository — Subscriptions & Recurring Expenses
import { executeSql } from '../index';
import { BaseRepository } from '../BaseRepository';
import type { RecurringTransaction } from '../../types/models';
import type { FieldMapping } from '../types';
import { addDays, addWeeks, addMonths, addYears, setDate, getDaysInMonth, startOfDay } from 'date-fns';
import type { FrequencyUnit } from '../../types/models';

const FIELD_MAPPINGS: FieldMapping[] = [
  { field: 'walletId', column: 'wallet_id' },
  { field: 'destinationWalletId', column: 'destination_wallet_id' },
  { field: 'name', column: 'name' },
  { field: 'type', column: 'type' },
  { field: 'amount', column: 'amount' },
  { field: 'categoryId', column: 'category_id' },
  { field: 'frequencyUnit', column: 'frequency_unit' },
  { field: 'frequencyInterval', column: 'frequency_interval' },
  { field: 'billingDay', column: 'billing_day' },
  { field: 'startDate', column: 'start_date' },
  { field: 'endDate', column: 'end_date' },
  { field: 'nextRunDate', column: 'next_run_date' },
  { field: 'lastRunDate', column: 'last_run_date' },
  { field: 'autoDeduct', column: 'auto_deduct' },
  { field: 'reminderDaysBefore', column: 'reminder_days_before' },
  { field: 'isSubscription', column: 'is_subscription' },
  { field: 'isActive', column: 'is_active' },
];

const toBool = (val: unknown): boolean =>
  val === 1 || val === true || val === '1' || val === 'true';

const mapUnitToLegacyFrequency = (unit: FrequencyUnit): 'daily' | 'weekly' | 'monthly' | 'yearly' => {
  switch (unit) {
    case 'day':
      return 'daily';
    case 'week':
      return 'weekly';
    case 'year':
      return 'yearly';
    case 'month':
    default:
      return 'monthly';
  }
};

export class RecurringRepository extends BaseRepository<RecurringTransaction> {
  protected tableName = 'recurring_transactions';
  protected fieldMappings = FIELD_MAPPINGS;

  protected mapRow(row: Record<string, unknown>): RecurringTransaction {
    return {
      id: row.id as string,
      walletId: row.wallet_id as string,
      destinationWalletId: (row.destination_wallet_id as string) || null,
      name: row.name as string,
      type: (row.type as 'expense' | 'income' | 'transfer') || 'expense',
      amount: Number(row.amount) || 0,
      categoryId: (row.category_id as string) || null,
      frequencyUnit: (row.frequency_unit as 'day' | 'week' | 'month' | 'year') || 'month',
      frequencyInterval: Number(row.frequency_interval) || 1,
      billingDay: row.billing_day != null ? Number(row.billing_day) : null,
      startDate: row.start_date != null ? Number(row.start_date) : null,
      endDate: row.end_date != null ? Number(row.end_date) : null,
      nextRunDate: Number(row.next_run_date) || Date.now(),
      lastRunDate: row.last_run_date != null ? Number(row.last_run_date) : null,
      autoDeduct: toBool(row.auto_deduct),
      reminderDaysBefore:
        row.reminder_days_before != null && Number.isFinite(Number(row.reminder_days_before))
          ? Number(row.reminder_days_before)
          : 1,
      isSubscription: toBool(row.is_subscription),
      isActive: toBool(row.is_active),
      createdAt: Number(row.created_at) || Date.now(),
      updatedAt: Number(row.updated_at) || Date.now(),
    };
  }

  override async update(id: string, updates: Partial<RecurringTransaction>): Promise<void> {
    await super.update(id, updates);

    const now = Date.now();

    // Best-effort sync to legacy subscriptions table if a matching row exists
    try {
      const subClauses: string[] = [];
      const subParams: unknown[] = [];

      if (updates.name !== undefined) {
        subClauses.push('name = ?');
        subParams.push(updates.name);
      }
      if (updates.amount !== undefined) {
        subClauses.push('amount = ?');
        subParams.push(updates.amount);
      }
      if (updates.walletId !== undefined) {
        subClauses.push('vault_type = ?');
        subParams.push(updates.walletId);
      }
      if (updates.billingDay != null && updates.billingDay >= 1 && updates.billingDay <= 31) {
        subClauses.push('billing_day = ?');
        subParams.push(updates.billingDay);
      }
      if (updates.startDate !== undefined) {
        subClauses.push('start_date = ?');
        subParams.push(updates.startDate);
      }
      if (updates.endDate !== undefined) {
        subClauses.push('end_date = ?');
        subParams.push(updates.endDate);
      }
      if (updates.nextRunDate !== undefined) {
        subClauses.push('next_processing = ?');
        subParams.push(updates.nextRunDate);
      }
      if (updates.lastRunDate !== undefined) {
        subClauses.push('last_processed = ?');
        subParams.push(updates.lastRunDate);
      }
      if (updates.isActive !== undefined) {
        subClauses.push('is_active = ?');
        subParams.push(updates.isActive ? 1 : 0);
      }
      if (typeof updates.categoryId === 'string' && updates.categoryId.trim().length > 0) {
        subClauses.push('category_id = ?');
        subParams.push(updates.categoryId);
      }

      if (subClauses.length > 0) {
        subClauses.push('updated_at = ?');
        subParams.push(now, id);
        await executeSql(
          `UPDATE subscriptions SET ${subClauses.join(', ')} WHERE id = ?`,
          subParams
        );
      }
    } catch {
      // Legacy row may not exist or schema may differ; non-fatal
    }

    // Best-effort sync to legacy recurring_expenses table if a matching row exists
    try {
      const recClauses: string[] = [];
      const recParams: unknown[] = [];

      if (updates.name !== undefined) {
        recClauses.push('name = ?');
        recParams.push(updates.name);
      }
      if (updates.amount !== undefined) {
        recClauses.push('amount = ?');
        recParams.push(updates.amount);
      }
      if (updates.walletId !== undefined) {
        recClauses.push('vault_type = ?');
        recParams.push(updates.walletId);
      }
      if (updates.frequencyUnit !== undefined) {
        recClauses.push('frequency = ?');
        recParams.push(mapUnitToLegacyFrequency(updates.frequencyUnit));
      }
      if (updates.frequencyInterval !== undefined) {
        recClauses.push('interval = ?');
        recParams.push(updates.frequencyInterval);
      }
      if (updates.startDate !== undefined) {
        recClauses.push('start_date = ?');
        recParams.push(updates.startDate);
      }
      if (updates.endDate !== undefined) {
        recClauses.push('end_date = ?');
        recParams.push(updates.endDate);
      }
      if (updates.nextRunDate !== undefined) {
        recClauses.push('next_occurrence = ?');
        recParams.push(updates.nextRunDate);
      }
      if (updates.lastRunDate !== undefined) {
        recClauses.push('last_processed = ?');
        recParams.push(updates.lastRunDate);
      }
      if (updates.isActive !== undefined) {
        recClauses.push('is_active = ?');
        recParams.push(updates.isActive ? 1 : 0);
      }
      if (updates.autoDeduct !== undefined) {
        recClauses.push('auto_deduct = ?');
        recParams.push(updates.autoDeduct ? 1 : 0);
      }
      if (typeof updates.categoryId === 'string' && updates.categoryId.trim().length > 0) {
        recClauses.push('category_id = ?');
        recParams.push(updates.categoryId);
      }

      if (recClauses.length > 0) {
        recClauses.push('updated_at = ?');
        recParams.push(now, id);
        await executeSql(
          `UPDATE recurring_expenses SET ${recClauses.join(', ')} WHERE id = ?`,
          recParams
        );
      }
    } catch {
      // Legacy row may not exist; non-fatal
    }
  }

  override async delete(id: string): Promise<void> {
    await super.delete(id);

    try {
      await executeSql('DELETE FROM subscriptions WHERE id = ?', [id]);
    } catch {
      // Non-fatal if legacy table missing or row absent
    }

    try {
      await executeSql('DELETE FROM recurring_expenses WHERE id = ?', [id]);
    } catch {
      // Non-fatal if legacy table missing or row absent
    }
  }

  async findAllActive(): Promise<RecurringTransaction[]> {
    const now = Date.now();
    return this.rawQuery(
      'SELECT * FROM recurring_transactions WHERE is_active = 1 AND (end_date IS NULL OR end_date >= ?) ORDER BY next_run_date ASC',
      [now]
    );
  }

  async findByAccount(accountId: string): Promise<RecurringTransaction[]> {
    return this.rawQuery(
      `SELECT r.* FROM recurring_transactions r
       JOIN wallets w ON w.id = r.wallet_id
       WHERE w.account_id = ?
       ORDER BY r.next_run_date ASC`,
      [accountId]
    );
  }

  async findByWallet(walletId: string): Promise<RecurringTransaction[]> {
    return this.rawQuery(
      'SELECT * FROM recurring_transactions WHERE wallet_id = ? ORDER BY next_run_date ASC',
      [walletId]
    );
  }

  async findUpcoming(limit: number = 3): Promise<RecurringTransaction[]> {
    const now = Date.now();
    return this.rawQuery(
      'SELECT * FROM recurring_transactions WHERE is_active = 1 AND (start_date IS NULL OR start_date <= ?) AND (end_date IS NULL OR end_date >= ?) ORDER BY next_run_date ASC LIMIT ?',
      [now, now, limit]
    );
  }

  /**
   * Purpose: Mathematically normalizes any arbitrary cadence (days, weeks, months, years)
   * into a standardized monthly equivalent amount for burn rate calculations.
   */
  getMonthlyEquivalent(item: RecurringTransaction): number {
    const interval = Math.max(1, item.frequencyInterval || 1);
    switch (item.frequencyUnit) {
      case 'day':
        return (item.amount * 30.4375) / interval;
      case 'week':
        return (item.amount * 52) / (12 * interval);
      case 'month':
        return item.amount / interval;
      case 'year':
        return item.amount / (12 * interval);
      default:
        return item.amount;
    }
  }

  /**
   * Calculates the next occurrence date given a current anchor date and cadence parameters
   */
  calculateNextRunDate(
    currentRunDate: number,
    unit: 'day' | 'week' | 'month' | 'year',
    interval: number = 1,
    billingDay?: number | null
  ): number {
    const safeInterval = Math.max(1, interval || 1);
    const fromDate = new Date(currentRunDate);
    let nextDate: Date;

    switch (unit) {
      case 'day':
        nextDate = addDays(fromDate, safeInterval);
        break;
      case 'week':
        nextDate = addWeeks(fromDate, safeInterval);
        break;
      case 'month':
        nextDate = addMonths(fromDate, safeInterval);
        if (billingDay && billingDay >= 1 && billingDay <= 31) {
          const clampedDay = Math.min(billingDay, getDaysInMonth(nextDate));
          nextDate = setDate(nextDate, clampedDay);
        }
        break;
      case 'year':
        nextDate = addYears(fromDate, safeInterval);
        break;
      default:
        nextDate = addMonths(fromDate, 1);
    }

    return nextDate.getTime();
  }

  /**
   * Resolves the first/next run date from an optional startDate without skipping future start dates,
   * and fast-forwards past start dates up to today.
   */
  resolveNextRunDate(params: {
    startDate?: number | null;
    frequencyUnit: FrequencyUnit;
    frequencyInterval: number;
    billingDay?: number | null;
    now?: number;
  }): number {
    const interval = Math.max(1, params.frequencyInterval || 1);
    const todayStart = startOfDay(new Date(params.now ?? Date.now())).getTime();

    if (params.startDate == null) {
      return startOfDay(
        new Date(
          this.calculateNextRunDate(
            todayStart,
            params.frequencyUnit,
            interval,
            params.billingDay
          )
        )
      ).getTime();
    }

    const anchorDate = startOfDay(new Date(params.startDate));
    const anchor = anchorDate.getTime();
    if (anchor >= todayStart) {
      return anchor;
    }

    let step = 0;
    let candidate = anchor;
    while (candidate < todayStart && step < 50000) {
      step += 1;
      let nextDate: Date;
      switch (params.frequencyUnit) {
        case 'day':
          nextDate = addDays(anchorDate, step * interval);
          break;
        case 'week':
          nextDate = addWeeks(anchorDate, step * interval);
          break;
        case 'month':
          nextDate = addMonths(anchorDate, step * interval);
          if (params.billingDay && params.billingDay >= 1 && params.billingDay <= 31) {
            nextDate = setDate(nextDate, Math.min(params.billingDay, getDaysInMonth(nextDate)));
          }
          break;
        case 'year':
          nextDate = addYears(anchorDate, step * interval);
          break;
        default:
          nextDate = addMonths(anchorDate, step);
      }
      candidate = startOfDay(nextDate).getTime();
    }

    return candidate;
  }
}

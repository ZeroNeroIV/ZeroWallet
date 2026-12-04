// Subscription Repository — extends BaseRepository
import { startOfDay } from 'date-fns';
import { executeSql } from '../index';
import { BaseRepository } from '../BaseRepository';
import type { Subscription, SubscriptionInput } from '../../types/models';
import type { FieldMapping } from '../types';

const FIELD_MAPPINGS: FieldMapping[] = [
  { field: 'accountId', column: 'account_id' },
  { field: 'name', column: 'name' },
  { field: 'amount', column: 'amount' },
  { field: 'categoryId', column: 'category_id' },
  { field: 'billingDay', column: 'billing_day' },
  { field: 'isActive', column: 'is_active' },
  { field: 'vaultType', column: 'vault_type' },
  { field: 'startDate', column: 'start_date' },
  { field: 'endDate', column: 'end_date' },
  { field: 'lastProcessed', column: 'last_processed' },
  { field: 'nextProcessing', column: 'next_processing' },
];

const toBool = (val: unknown): boolean =>
  val === 1 || val === true || val === '1' || val === 'true';

export class SubscriptionRepository extends BaseRepository<Subscription, SubscriptionInput> {
  protected tableName = 'subscriptions';
  protected fieldMappings = FIELD_MAPPINGS;

  protected mapRow(row: Record<string, unknown>): Subscription {
    return {
      id: row.id as string,
      accountId: row.account_id as string,
      name: row.name as string,
      amount: row.amount as number,
      categoryId: row.category_id as string,
      billingDay: row.billing_day as number,
      isActive: toBool(row.is_active),
      vaultType: row.vault_type as Subscription['vaultType'],
      startDate: row.start_date != null ? Number(row.start_date) : null,
      endDate: row.end_date != null ? Number(row.end_date) : null,
      lastProcessed: row.last_processed as number | null,
      nextProcessing: row.next_processing as number,
      createdAt: row.created_at as number,
      updatedAt: row.updated_at as number,
    };
  }

  calculateNextProcessing(
    billingDay: number,
    from: Date | number = new Date(),
    inclusive: boolean = false
  ): number {
    const safeBillingDay = Math.min(31, Math.max(1, billingDay));
    const fromDate = typeof from === 'number' ? new Date(from) : from;
    const currentDay = fromDate.getDate();
    let targetMonth = fromDate.getMonth();
    let targetYear = fromDate.getFullYear();

    const daysInCurrentMonth = new Date(targetYear, targetMonth + 1, 0).getDate();
    const effectiveCurrentDay = Math.min(safeBillingDay, daysInCurrentMonth);

    if (inclusive ? currentDay > effectiveCurrentDay : currentDay >= effectiveCurrentDay) {
      targetMonth += 1;
      if (targetMonth > 11) { targetMonth = 0; targetYear += 1; }
    }

    const daysInMonth = new Date(targetYear, targetMonth + 1, 0).getDate();
    const effectiveDay = Math.min(safeBillingDay, daysInMonth);
    return new Date(targetYear, targetMonth, effectiveDay, 0, 0, 0, 0).getTime();
  }

  async create(data: SubscriptionInput): Promise<Subscription> {
    const todayStart = startOfDay(new Date()).getTime();
    const isStartInFutureOrToday = Boolean(data.startDate && data.startDate >= todayStart);
    const fromDate = isStartInFutureOrToday ? new Date(data.startDate!) : new Date();
    const nextProcessing = this.calculateNextProcessing(
      data.billingDay,
      fromDate,
      isStartInFutureOrToday
    );
    const id = await this.insert(data as unknown as Record<string, unknown>, {
      next_processing: nextProcessing,
      last_processed: null,
    });
    return (await this.findById(id)) as Subscription;
  }

  override async update(id: string, updates: Partial<Subscription>): Promise<void> {
    const finalUpdates: Partial<Subscription> = { ...updates };

    if (
      finalUpdates.nextProcessing === undefined &&
      (finalUpdates.billingDay !== undefined || finalUpdates.startDate !== undefined)
    ) {
      const existing = await this.findById(id);
      if (existing) {
        const billingDayChanged =
          finalUpdates.billingDay !== undefined &&
          finalUpdates.billingDay !== existing.billingDay;
        const startDateChanged =
          finalUpdates.startDate !== undefined &&
          finalUpdates.startDate !== existing.startDate;

        if (billingDayChanged || startDateChanged) {
          const effectiveBillingDay = finalUpdates.billingDay ?? existing.billingDay;
          const effectiveStartDate =
            finalUpdates.startDate !== undefined ? finalUpdates.startDate : existing.startDate;
          const todayStart = startOfDay(new Date()).getTime();
          const isStartInFutureOrToday = Boolean(
            effectiveStartDate && effectiveStartDate >= todayStart
          );
          const fromDate = isStartInFutureOrToday ? new Date(effectiveStartDate!) : new Date();
          finalUpdates.nextProcessing = this.calculateNextProcessing(
            effectiveBillingDay,
            fromDate,
            isStartInFutureOrToday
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
      if (finalUpdates.billingDay !== undefined) {
        clauses.push('billing_day = ?');
        params.push(finalUpdates.billingDay);
      }
      if (finalUpdates.startDate !== undefined) {
        clauses.push('start_date = ?');
        params.push(finalUpdates.startDate);
      }
      if (finalUpdates.endDate !== undefined) {
        clauses.push('end_date = ?');
        params.push(finalUpdates.endDate);
      }
      if (finalUpdates.nextProcessing !== undefined) {
        clauses.push('next_run_date = ?');
        params.push(finalUpdates.nextProcessing);
      }
      if (finalUpdates.lastProcessed !== undefined) {
        clauses.push('last_run_date = ?');
        params.push(finalUpdates.lastProcessed);
      }
      if (finalUpdates.isActive !== undefined) {
        clauses.push('is_active = ?');
        params.push(finalUpdates.isActive ? 1 : 0);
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

  async findActiveByAccount(accountId: string): Promise<Subscription[]> {
    return this.rawQuery(
      'SELECT * FROM subscriptions WHERE account_id = ? AND is_active = 1 ORDER BY name ASC',
      [accountId],
    );
  }

  async findDueSubscriptions(): Promise<Subscription[]> {
    const now = Date.now();
    return this.rawQuery(
      'SELECT * FROM subscriptions WHERE is_active = 1 AND (start_date IS NULL OR start_date <= ?) AND (end_date IS NULL OR end_date >= ?) AND next_processing <= ?',
      [now, now, now],
    );
  }

  async markAsProcessed(id: string): Promise<void> {
    const sub = await this.findById(id);
    if (!sub) throw new Error('Subscription not found');
    const now = Date.now();
    await this.update(id, {
      lastProcessed: now,
      nextProcessing: this.calculateNextProcessing(sub.billingDay),
    });
  }

  async findDue(): Promise<Subscription[]> {
    const now = Date.now();
    return this.rawQuery(
      'SELECT * FROM subscriptions WHERE is_active = 1 AND (start_date IS NULL OR start_date <= ?) AND (end_date IS NULL OR end_date >= ?) AND next_processing <= ? ORDER BY name ASC',
      [now, now, now],
    );
  }

  async findOverdue(): Promise<Subscription[]> {
    const now = Date.now();
    return this.rawQuery(
      'SELECT * FROM subscriptions WHERE is_active = 1 AND (start_date IS NULL OR start_date <= ?) AND (end_date IS NULL OR end_date >= ?) AND next_processing < ? ORDER BY next_processing ASC',
      [now, now, now],
    );
  }

  async findByAccount(accountId: string): Promise<Subscription[]> {
    return this.rawQuery(
      'SELECT * FROM subscriptions WHERE account_id = ? ORDER BY is_active DESC, name ASC',
      [accountId],
    );
  }
}

import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import { SubscriptionRepository } from '../src/database/repositories/SubscriptionRepository';
import { RecurringExpenseRepository } from '../src/database/repositories/RecurringExpenseRepository';
import { RecurringRepository } from '../src/database/repositories/RecurringRepository';
import { ValidationService } from '../src/services/ai/validationService';
import { CalendarService } from '../src/services/calendar/calendarService';
import { migration_v14 } from '../src/database/migrations';
import { RecurringFormModal } from '../src/components/recurring/RecurringFormModal';
import * as dbModule from '../src/database';
import type { RecurringTransaction } from '../src/types/models';

jest.mock('react-native-vector-icons/MaterialCommunityIcons', () => {
  const ReactLib = require('react');
  return (props: any) => ReactLib.createElement('MaterialCommunityIcons', props);
});

jest.mock('@react-native-community/datetimepicker', () => {
  const ReactLib = require('react');
  return (props: any) => ReactLib.createElement('DateTimePicker', props);
});

jest.mock('../src/hooks/useThemeColors', () => ({
  useThemeColors: () => ({
    surface: '#FFFFFF',
    background: '#F5F5F5',
    cardBorder: '#E5E5E5',
    hairline: '#E5E5E5',
    text: '#111111',
    textMuted: '#666666',
    error: '#FF3B30',
    warning: '#F59E0B',
  }),
}));

jest.mock('../src/database/repositories/CategoryRepository', () => ({
  CategoryRepository: jest.fn().mockImplementation(() => ({
    findById: jest.fn().mockResolvedValue({ id: 'cat-1', name: 'General', type: 'expense' }),
    findByUser: jest.fn().mockResolvedValue([
      { id: 'cat-1', name: 'General', type: 'expense' },
      { id: 'cat-2', name: 'Subscriptions', type: 'expense' },
    ]),
  })),
}));

jest.mock('../src/database/repositories/WalletRepository', () => ({
  WalletRepository: jest.fn().mockImplementation(() => ({
    findAllByAccount: jest.fn().mockResolvedValue([
      { id: 'main', name: 'Main', type: 'cash' },
    ]),
    findByAccount: jest.fn().mockResolvedValue([
      { id: 'main', name: 'Main', icon: 'wallet-outline', color: '#111', isDefault: true },
    ]),
  })),
}));

describe('Recurring & Subscription Start/End Dates', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('SubscriptionRepository', () => {
    let repo: SubscriptionRepository;

    beforeEach(() => {
      repo = new SubscriptionRepository();
    });

    it('calculateNextProcessing with future startDate uses startDate as base', () => {
      // Future start date: 2026-11-15
      const futureStart = new Date(2026, 10, 15, 12, 0, 0).getTime();
      const nextDate = repo.calculateNextProcessing(20, futureStart);
      const next = new Date(nextDate);

      expect(next.getDate()).toBe(20);
      expect(next.getMonth()).toBe(10); // Nov 20 >= Nov 15
      expect(next.getFullYear()).toBe(2026);
    });

    it('calculateNextProcessing when billing day in start month has already passed', () => {
      // Future start date: 2026-11-25, billing day is 10
      const futureStart = new Date(2026, 10, 25, 12, 0, 0).getTime();
      const nextDate = repo.calculateNextProcessing(10, futureStart);
      const next = new Date(nextDate);

      expect(next.getDate()).toBe(10);
      expect(next.getMonth()).toBe(11); // Rolled over to December 10
      expect(next.getFullYear()).toBe(2026);
    });

    it('maps start_date and end_date correctly from database row', () => {
      const row = {
        id: 'sub-1',
        account_id: 'acc-1',
        name: 'Netflix',
        amount: 15.99,
        category_id: 'cat-1',
        billing_day: 15,
        vault_type: 'main',
        is_active: 1,
        created_at: 1000,
        updated_at: 1000,
        next_processing: 2000,
        last_processed: null,
        start_date: 1500,
        end_date: 5000,
      };

      const mapped = (repo as any).mapRow(row);
      expect(mapped.startDate).toBe(1500);
      expect(mapped.endDate).toBe(5000);
      expect(mapped.isActive).toBe(true);
    });

    it('handles null start_date and end_date in mapRow', () => {
      const row = {
        id: 'sub-2',
        account_id: 'acc-1',
        name: 'Spotify',
        amount: 9.99,
        category_id: 'cat-1',
        billing_day: 1,
        vault_type: 'main',
        is_active: 1,
        created_at: 1000,
        updated_at: 1000,
        next_processing: 2000,
        last_processed: null,
        start_date: null,
        end_date: null,
      };

      const mapped = (repo as any).mapRow(row);
      expect(mapped.startDate).toBeNull();
      expect(mapped.endDate).toBeNull();
    });

    it('findDueSubscriptions queries with start_date and end_date filters', async () => {
      let capturedSql = '';
      let capturedParams: any[] = [];

      jest.spyOn(dbModule, 'executeSql').mockImplementation(async (sql: string, params: any[] = []) => {
        capturedSql = sql;
        capturedParams = params;
        return [];
      });

      await repo.findDueSubscriptions();

      expect(capturedSql).toContain('(start_date IS NULL OR start_date <= ?)');
      expect(capturedSql).toContain('(end_date IS NULL OR end_date >= ?)');
      expect(capturedParams.length).toBe(3);
      expect(typeof capturedParams[0]).toBe('number');
    });
  });

  describe('RecurringExpenseRepository', () => {
    let repo: RecurringExpenseRepository;

    beforeEach(() => {
      repo = new RecurringExpenseRepository();
    });

    it('maps start_date and end_date correctly', () => {
      const row = {
        id: 'rec-1',
        account_id: 'acc-1',
        name: 'Gym',
        amount: 50,
        category_id: 'cat-1',
        frequency: 'monthly',
        interval: 1,
        next_occurrence: 2000,
        vault_type: 'main',
        auto_deduct: 1,
        is_active: 1,
        created_at: 1000,
        updated_at: 1000,
        start_date: 1200,
        end_date: 8000,
      };

      const mapped = (repo as any).mapRow(row);
      expect(mapped.startDate).toBe(1200);
      expect(mapped.endDate).toBe(8000);
    });

    it('findDue queries with start_date and end_date filters', async () => {
      let capturedSql = '';
      let capturedParams: any[] = [];

      jest.spyOn(dbModule, 'executeSql').mockImplementation(async (sql: string, params: any[] = []) => {
        capturedSql = sql;
        capturedParams = params;
        return [];
      });

      await repo.findDue();

      expect(capturedSql).toContain('(start_date IS NULL OR start_date <= ?)');
      expect(capturedSql).toContain('(end_date IS NULL OR end_date >= ?)');
      expect(capturedParams.length).toBe(3);
      expect(typeof capturedParams[0]).toBe('number');
    });
  });

  describe('RecurringRepository (Unified)', () => {
    let repo: RecurringRepository;

    beforeEach(() => {
      repo = new RecurringRepository();
    });

    it('maps start_date and end_date correctly', () => {
      const row = {
        id: 'uni-1',
        account_id: 'acc-1',
        name: 'Cloud Storage',
        amount: 2.99,
        category_id: 'cat-1',
        category_name: 'Tech',
        frequency: 'monthly',
        interval: 1,
        type: 'subscription',
        vault_type: 'main',
        next_occurrence: 2000,
        start_date: 1000,
        end_date: 5000,
        is_active: 1,
        created_at: 1000,
        updated_at: 1000,
      };

      const mapped = (repo as any).mapRow(row);
      expect(mapped.startDate).toBe(1000);
      expect(mapped.endDate).toBe(5000);
    });

    it('findAllActive applies end_date filter', async () => {
      let capturedSql = '';
      jest.spyOn(dbModule, 'executeSql').mockImplementation(async (sql: string) => {
        capturedSql = sql;
        return [];
      });

      await repo.findAllActive();

      expect(capturedSql).toContain('(end_date IS NULL OR end_date >= ?)');
    });

    it('findUpcoming applies start_date and end_date filters', async () => {
      let capturedSql = '';
      let capturedParams: any[] = [];
      jest.spyOn(dbModule, 'executeSql').mockImplementation(async (sql: string, params: any[] = []) => {
        capturedSql = sql;
        capturedParams = params;
        return [];
      });

      await repo.findUpcoming(5);

      expect(capturedSql).toContain('(start_date IS NULL OR start_date <= ?)');
      expect(capturedSql).toContain('(end_date IS NULL OR end_date >= ?)');
      expect(capturedParams[2]).toBe(5);
    });
  });

  describe('ValidationService for AI Tools', () => {
    let service: ValidationService;

    beforeEach(() => {
      service = new ValidationService('acc-1', 'user-1');
    });

    it('validates subscription with valid optional start and end dates', async () => {
      const input = {
        name: 'Gym',
        amount: 30,
        categoryName: 'General',
        billingDay: 1,
        startDate: '2026-01-01',
        endDate: '2026-12-31',
      };

      const result = await service.validateSubscriptionInput(input);
      expect(result.startDate).not.toBeNull();
      expect(result.endDate).not.toBeNull();
      expect(result.endDate!).toBeGreaterThan(result.startDate!);
    });

    it('throws error when subscription endDate is earlier than startDate', async () => {
      const input = {
        name: 'Gym',
        amount: 30,
        categoryName: 'General',
        billingDay: 1,
        startDate: '2026-12-31',
        endDate: '2026-01-01',
      };

      await expect(service.validateSubscriptionInput(input)).rejects.toThrow(
        /End date cannot be earlier than start date/
      );
    });

    it('validates recurring expense without startDate (startDate is optional)', async () => {
      const input = {
        name: 'Weekly Coffee',
        amount: 15,
        categoryName: 'General',
        frequency: 'weekly' as const,
        interval: 1,
      };

      const result = await service.validateRecurringExpenseInput(input);
      expect(result.startDate).toBeNull();
      expect(result.endDate).toBeNull();
      expect(result.nextOccurrence).toBeGreaterThan(0);
    });

    it('validates recurring expense with optional start and end dates', async () => {
      const input = {
        name: 'Car Loan',
        amount: 250,
        categoryName: 'General',
        frequency: 'monthly' as const,
        interval: 1,
        startDate: '2026-03-01',
        endDate: '2028-03-01',
      };

      const result = await service.validateRecurringExpenseInput(input);
      expect(result.startDate).not.toBeNull();
      expect(result.endDate).not.toBeNull();
      expect(result.endDate!).toBeGreaterThan(result.startDate!);
    });

    it('throws error when recurring expense endDate is earlier than startDate', async () => {
      const input = {
        name: 'Car Loan',
        amount: 250,
        categoryName: 'General',
        frequency: 'monthly' as const,
        interval: 1,
        startDate: '2026-05-01',
        endDate: '2026-04-01',
      };

      await expect(service.validateRecurringExpenseInput(input)).rejects.toThrow(
        /End date cannot be earlier than start date/
      );
    });
  });

  describe('DataMutationService', () => {
    let mutationService: any;

    beforeEach(() => {
      const { DataMutationService } = require('../src/services/ai/dataMutationService');
      mutationService = new DataMutationService('acc-1', 'user-1');
    });

    it('creates pending action for createSubscription with startDate and endDate', async () => {
      const action = await mutationService.createSubscriptionAction({
        name: 'Disney+',
        amount: 12.99,
        categoryName: 'General',
        billingDay: 15,
        startDate: '2026-02-01',
        endDate: '2026-12-01',
      });

      expect(action.status).toBe('pending');
      expect(action.resolvedData.startDate).not.toBeNull();
      expect(action.resolvedData.endDate).not.toBeNull();
      expect(action.resolvedData.endDate).toBeGreaterThan(action.resolvedData.startDate);
    });

    it('creates pending action for updateSubscription with start and end dates', async () => {
      jest.spyOn(mutationService.validator, 'validateEntityExists').mockResolvedValue(true);

      const action = await mutationService.updateSubscriptionAction({
        subscriptionId: 'sub-1',
        startDate: '2026-03-01',
        endDate: '2026-09-01',
      });

      expect(action.status).toBe('pending');
      expect(action.resolvedData.startDate).not.toBeNull();
      expect(action.resolvedData.endDate).not.toBeNull();
    });

    it('creates pending action for createRecurringExpense with optional start and end dates', async () => {
      const action = await mutationService.createRecurringExpenseAction({
        name: 'Office Rent',
        amount: 1500,
        categoryName: 'General',
        frequency: 'monthly',
        interval: 1,
        startDate: '2026-01-01',
        endDate: '2026-12-31',
      });

      expect(action.status).toBe('pending');
      expect(action.resolvedData.startDate).not.toBeNull();
      expect(action.resolvedData.endDate).not.toBeNull();
    });

    it('creates pending action for updateRecurringExpense with start and end dates', async () => {
      jest.spyOn(mutationService.validator, 'validateEntityExists').mockResolvedValue(true);

      const action = await mutationService.updateRecurringExpenseAction({
        recurringExpenseId: 'rec-1',
        startDate: '2026-02-01',
        endDate: '2027-02-01',
      });

      expect(action.status).toBe('pending');
      expect(action.resolvedData.startDate).not.toBeNull();
      expect(action.resolvedData.endDate).not.toBeNull();
    });
  });

  describe('BaseRepository boolean & null normalization', () => {
    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('normalizes JS booleans to 1/0 on create and update while preserving null', async () => {
      const repo = new RecurringRepository();
      const capturedCalls: Array<{ sql: string; params: any[] }> = [];

      jest.spyOn(dbModule, 'executeSql').mockImplementation(async (sql: string, params: any[] = []) => {
        capturedCalls.push({ sql, params });
        if (sql.includes('SELECT * FROM recurring_transactions WHERE id = ?')) {
          return [{
            id: 'test-uuid-1234',
            wallet_id: 'main',
            name: 'Gym',
            type: 'expense',
            amount: 30,
            category_id: 'cat-1',
            frequency_unit: 'month',
            frequency_interval: 1,
            billing_day: 10,
            start_date: null,
            end_date: null,
            next_run_date: 5000,
            last_run_date: null,
            auto_deduct: 0,
            reminder_days_before: 1,
            is_subscription: 1,
            is_active: 1,
            created_at: 1000,
            updated_at: 1000,
          }];
        }
        return [];
      });

      await repo.create({
        walletId: 'main',
        name: 'Gym',
        type: 'expense',
        amount: 30,
        categoryId: 'cat-1',
        frequencyUnit: 'month',
        frequencyInterval: 1,
        billingDay: 10,
        startDate: null,
        endDate: null,
        nextRunDate: 5000,
        autoDeduct: false,
        reminderDaysBefore: 1,
        isSubscription: true,
        isActive: true,
      });

      const insertCall = capturedCalls.find((c) => c.sql.includes('INSERT INTO recurring_transactions'));
      expect(insertCall).toBeDefined();
      expect(insertCall!.params).not.toContain(true);
      expect(insertCall!.params).not.toContain(false);
      expect(insertCall!.params).toContain(0);
      expect(insertCall!.params).toContain(1);
      expect(insertCall!.params).toContain(null);

      capturedCalls.length = 0;
      await repo.update('rec-1', {
        isActive: false,
        autoDeduct: true,
        startDate: null,
        endDate: null,
      });

      const updateCall = capturedCalls.find((c) => c.sql.startsWith('UPDATE recurring_transactions SET'));
      expect(updateCall).toBeDefined();
      expect(updateCall!.sql).toContain('is_active = ?');
      expect(updateCall!.sql).toContain('auto_deduct = ?');
      expect(updateCall!.sql).toContain('start_date = ?');
      expect(updateCall!.sql).toContain('end_date = ?');
      expect(updateCall!.params).not.toContain(true);
      expect(updateCall!.params).not.toContain(false);
      expect(updateCall!.params.slice(0, 4)).toEqual([null, null, 1, 0]);
    });
  });

  describe('RecurringRepository schedule resolution, update, and delete', () => {
    let repo: RecurringRepository;

    beforeEach(() => {
      repo = new RecurringRepository();
    });

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('resolveNextRunDate keeps future startDate on its day without skipping', () => {
      const now = new Date(2026, 11, 3, 15, 0, 0).getTime(); // Dec 3, 2026
      const futureStart = new Date(2026, 11, 20, 22, 30, 0).getTime(); // Dec 20, 2026
      const resolved = repo.resolveNextRunDate({
        startDate: futureStart,
        frequencyUnit: 'month',
        frequencyInterval: 1,
        billingDay: 20,
        now,
      });
      const d = new Date(resolved);
      expect(d.getFullYear()).toBe(2026);
      expect(d.getMonth()).toBe(11);
      expect(d.getDate()).toBe(20);
    });

    it('resolveNextRunDate fast-forwards past startDate to on or after today', () => {
      const now = new Date(2026, 11, 3, 10, 0, 0).getTime(); // Dec 3, 2026
      const pastStart = new Date(2026, 9, 15, 10, 0, 0).getTime(); // Oct 15, 2026
      const resolved = repo.resolveNextRunDate({
        startDate: pastStart,
        frequencyUnit: 'month',
        frequencyInterval: 1,
        billingDay: 15,
        now,
      });
      const d = new Date(resolved);
      expect(d.getFullYear()).toBe(2026);
      expect(d.getMonth()).toBe(11);
      expect(d.getDate()).toBe(15);
    });

    it('resolveNextRunDate handles startDate: null (Immediate) from today', () => {
      const now = new Date(2026, 11, 3, 18, 0, 0).getTime(); // Dec 3, 2026
      const resolved = repo.resolveNextRunDate({
        startDate: null,
        frequencyUnit: 'month',
        frequencyInterval: 1,
        billingDay: 3,
        now,
      });
      const d = new Date(resolved);
      expect(d.getFullYear()).toBe(2027);
      expect(d.getMonth()).toBe(0); // Jan 3, 2027
      expect(d.getDate()).toBe(3);
    });

    it('calculateNextRunDate clamps billingDay 31 in February without overflowing into March', () => {
      const jan31 = new Date(2026, 0, 31, 0, 0, 0).getTime();
      const nextNonLeap = new Date(repo.calculateNextRunDate(jan31, 'month', 1, 31));
      expect(nextNonLeap.getFullYear()).toBe(2026);
      expect(nextNonLeap.getMonth()).toBe(1); // Feb
      expect(nextNonLeap.getDate()).toBe(28);

      const jan31Leap = new Date(2024, 0, 31, 0, 0, 0).getTime();
      const nextLeap = new Date(repo.calculateNextRunDate(jan31Leap, 'month', 1, 31));
      expect(nextLeap.getFullYear()).toBe(2024);
      expect(nextLeap.getMonth()).toBe(1); // Feb
      expect(nextLeap.getDate()).toBe(29);
    });

    it('update syncs cleared startDate, updated nextRunDate, paused isActive, and legacy tables; delete cleans legacy tables', async () => {
      const calls: Array<{ sql: string; params: any[] }> = [];
      jest.spyOn(dbModule, 'executeSql').mockImplementation(async (sql: string, params: any[] = []) => {
        calls.push({ sql, params });
        return [];
      });

      const nextRun = new Date(2027, 0, 3).getTime();
      await repo.update('item-1', {
        startDate: null,
        endDate: null,
        billingDay: 3,
        nextRunDate: nextRun,
        isActive: false,
      });

      expect(calls.some((c) => c.sql.startsWith('UPDATE recurring_transactions SET'))).toBe(true);
      const subSync = calls.find((c) => c.sql.startsWith('UPDATE subscriptions SET'));
      expect(subSync).toBeDefined();
      expect(subSync!.sql).toContain('start_date = ?');
      expect(subSync!.sql).toContain('next_processing = ?');
      expect(subSync!.sql).toContain('is_active = ?');
      expect(subSync!.params).toContain(nextRun);
      expect(subSync!.params).toContain(0);

      const recSync = calls.find((c) => c.sql.startsWith('UPDATE recurring_expenses SET'));
      expect(recSync).toBeDefined();
      expect(recSync!.sql).toContain('start_date = ?');
      expect(recSync!.sql).toContain('next_occurrence = ?');
      expect(recSync!.sql).toContain('is_active = ?');

      calls.length = 0;
      await repo.delete('item-1');
      expect(calls.some((c) => c.sql.includes('DELETE FROM recurring_transactions'))).toBe(true);
      expect(calls.some((c) => c.sql === 'DELETE FROM subscriptions WHERE id = ?')).toBe(true);
      expect(calls.some((c) => c.sql === 'DELETE FROM recurring_expenses WHERE id = ?')).toBe(true);
    });
  });

  describe('SubscriptionRepository and RecurringExpenseRepository update & delete', () => {
    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('SubscriptionRepository.update recalculates nextProcessing when startDate or billingDay changes and syncs recurring_transactions', async () => {
      const repo = new SubscriptionRepository();
      const calls: Array<{ sql: string; params: any[] }> = [];
      const oldNext = new Date(2026, 11, 5).getTime();
      const newStart = new Date(2027, 2, 20).getTime(); // March 20, 2027

      jest.spyOn(dbModule, 'executeSql').mockImplementation(async (sql: string, params: any[] = []) => {
        calls.push({ sql, params });
        if (sql.includes('SELECT * FROM subscriptions WHERE id = ?')) {
          return [{
            id: 'sub-edit-1',
            account_id: 'acc-1',
            name: 'Netflix',
            amount: 15,
            category_id: 'cat-1',
            billing_day: 5,
            is_active: 1,
            vault_type: 'main',
            start_date: new Date(2026, 11, 1).getTime(),
            end_date: null,
            last_processed: null,
            next_processing: oldNext,
            created_at: 1000,
            updated_at: 1000,
          }];
        }
        return [];
      });

      await repo.update('sub-edit-1', {
        billingDay: 20,
        startDate: newStart,
      });

      const subUpdate = calls.find((c) => c.sql.startsWith('UPDATE subscriptions SET'));
      expect(subUpdate).toBeDefined();
      expect(subUpdate!.sql).toContain('next_processing = ?');
      const expectedNext = new Date(2027, 2, 20, 0, 0, 0, 0).getTime();
      expect(subUpdate!.params).toContain(expectedNext);

      const unifiedSync = calls.find((c) => c.sql.startsWith('UPDATE recurring_transactions SET'));
      expect(unifiedSync).toBeDefined();
      expect(unifiedSync!.params).toContain(expectedNext);

      calls.length = 0;
      await repo.delete('sub-edit-1');
      expect(calls.some((c) => c.sql === 'DELETE FROM recurring_transactions WHERE id = ?')).toBe(true);
    });

    it('RecurringExpenseRepository.update recalculates nextOccurrence when startDate or frequency changes and syncs recurring_transactions', async () => {
      const repo = new RecurringExpenseRepository();
      const calls: Array<{ sql: string; params: any[] }> = [];
      const futureStart = new Date(2027, 4, 10, 14, 0, 0).getTime(); // May 10, 2027

      jest.spyOn(dbModule, 'executeSql').mockImplementation(async (sql: string, params: any[] = []) => {
        calls.push({ sql, params });
        if (sql.includes('SELECT * FROM recurring_expenses WHERE id = ?')) {
          return [{
            id: 'rec-edit-1',
            account_id: 'acc-1',
            name: 'Rent',
            amount: 1200,
            category_id: 'cat-1',
            frequency: 'monthly',
            interval: 1,
            next_occurrence: new Date(2026, 11, 1).getTime(),
            vault_type: 'main',
            start_date: new Date(2026, 11, 1).getTime(),
            end_date: null,
            is_active: 1,
            auto_deduct: 1,
            last_processed: null,
            created_at: 1000,
            updated_at: 1000,
          }];
        }
        return [];
      });

      await repo.update('rec-edit-1', {
        startDate: futureStart,
        frequency: 'weekly',
        interval: 2,
      });

      const recUpdate = calls.find((c) => c.sql.startsWith('UPDATE recurring_expenses SET'));
      expect(recUpdate).toBeDefined();
      expect(recUpdate!.sql).toContain('next_occurrence = ?');
      const expectedNext = new Date(2027, 4, 10, 0, 0, 0, 0).getTime();
      expect(recUpdate!.params).toContain(expectedNext);

      const unifiedSync = calls.find((c) => c.sql.startsWith('UPDATE recurring_transactions SET'));
      expect(unifiedSync).toBeDefined();
      expect(unifiedSync!.params).toContain(expectedNext);

      calls.length = 0;
      await repo.delete('rec-edit-1');
      expect(calls.some((c) => c.sql === 'DELETE FROM recurring_transactions WHERE id = ?')).toBe(true);
    });
  });

  describe('CalendarService recurring & subscription projections', () => {
    afterEach(() => {
      jest.restoreAllMocks();
    });

    const mockCalendarDb = (opts: {
      recurring?: any[];
      subs?: any[];
      recExpenses?: any[];
    }) => {
      jest.spyOn(dbModule, 'executeSql').mockImplementation(async (sql: string) => {
        if (sql.includes('FROM transactions')) return [];
        if (sql.includes('FROM accounts')) {
          return [{
            id: 'acc-1',
            user_id: 'user-1',
            name: 'Main',
            currency: 'USD',
            icon: 'wallet',
            color: '#000',
            is_default: 1,
            created_at: 1000,
            updated_at: 1000,
          }];
        }
        if (sql.includes('FROM recurring_transactions')) return opts.recurring ?? [];
        if (sql.includes('FROM subscriptions')) return opts.subs ?? [];
        if (sql.includes('FROM recurring_expenses')) return opts.recExpenses ?? [];
        return [];
      });
    };

    it('projects unified item with startDate: null from nextRunDate (not epoch 1970) and honors edited dates', async () => {
      const jan2027 = new Date(2027, 0, 15);
      const dec2026 = new Date(2026, 11, 15);

      mockCalendarDb({
        recurring: [
          {
            id: 'u-1',
            wallet_id: 'main',
            name: 'Cloud Hosting',
            type: 'expense',
            amount: 20,
            category_id: 'cat-1',
            frequency_unit: 'month',
            frequency_interval: 1,
            billing_day: 12,
            start_date: null,
            end_date: null,
            next_run_date: new Date(2027, 0, 12, 0, 0, 0).getTime(),
            last_run_date: null,
            auto_deduct: 1,
            reminder_days_before: 1,
            is_subscription: 1,
            is_active: 1,
            created_at: new Date(2026, 11, 3).getTime(),
            updated_at: new Date(2026, 11, 3).getTime(),
          },
        ],
      });

      const service = new CalendarService();
      const decData = await service.getMonthData('acc-1', 'user-1', dec2026);
      expect(decData.daysMap['2026-12-12']?.subscriptions.length ?? 0).toBe(0);

      const janData = await service.getMonthData('acc-1', 'user-1', jan2027);
      expect(janData.daysMap['2027-01-12'].subscriptions).toHaveLength(1);
      expect(janData.daysMap['2027-01-12'].subscriptions[0].title).toBe('Cloud Hosting');
    });

    it('normalizes late-night startDate and midnight endDate boundaries on the occurrence day', async () => {
      const lateNightStart = new Date(2026, 11, 15, 23, 50, 0).getTime();
      const midnightEnd = new Date(2026, 11, 15, 0, 0, 0).getTime();

      mockCalendarDb({
        recurring: [
          {
            id: 'u-boundary',
            wallet_id: 'main',
            name: 'One-Month Pass',
            type: 'expense',
            amount: 45,
            category_id: 'cat-1',
            frequency_unit: 'month',
            frequency_interval: 1,
            billing_day: 15,
            start_date: lateNightStart,
            end_date: midnightEnd,
            next_run_date: lateNightStart,
            last_run_date: null,
            auto_deduct: 1,
            reminder_days_before: 1,
            is_subscription: 0,
            is_active: 1,
            created_at: 1000,
            updated_at: 1000,
          },
        ],
      });

      const service = new CalendarService();
      const decData = await service.getMonthData('acc-1', 'user-1', new Date(2026, 11, 1));
      expect(decData.daysMap['2026-12-15'].recurringItems).toHaveLength(1);
      expect(decData.daysMap['2026-12-15'].recurringItems[0].title).toBe('One-Month Pass');
    });

    it('prevents paused unified item from falling through to legacy subscription or recurring expense', async () => {
      mockCalendarDb({
        recurring: [
          {
            id: 'shared-1',
            wallet_id: 'main',
            name: 'Spotify',
            type: 'expense',
            amount: 10,
            category_id: 'cat-1',
            frequency_unit: 'month',
            frequency_interval: 1,
            billing_day: 10,
            start_date: new Date(2026, 11, 1).getTime(),
            end_date: null,
            next_run_date: new Date(2026, 11, 10).getTime(),
            last_run_date: null,
            auto_deduct: 1,
            reminder_days_before: 1,
            is_subscription: 1,
            is_active: 0, // paused
            created_at: 1000,
            updated_at: 1000,
          },
        ],
        subs: [
          {
            id: 'shared-1',
            account_id: 'acc-1',
            name: 'Spotify',
            amount: 10,
            category_id: 'cat-1',
            billing_day: 10,
            is_active: 1, // stale active flag in legacy row
            vault_type: 'main',
            start_date: null,
            end_date: null,
            last_processed: null,
            next_processing: new Date(2026, 11, 10).getTime(),
            created_at: 1000,
            updated_at: 1000,
          },
        ],
      });

      const service = new CalendarService();
      const decData = await service.getMonthData('acc-1', 'user-1', new Date(2026, 11, 1));
      expect(decData.daysMap['2026-12-10'].subscriptions).toHaveLength(0);
    });

    it('enforces startDate and endDate on legacy subscriptions and legacy recurring expenses', async () => {
      mockCalendarDb({
        recurring: [],
        subs: [
          {
            id: 'leg-sub-1',
            account_id: 'acc-1',
            name: 'Future Sub',
            amount: 12,
            category_id: 'cat-1',
            billing_day: 10,
            is_active: 1,
            vault_type: 'main',
            start_date: new Date(2027, 0, 1).getTime(),
            end_date: new Date(2027, 1, 28).getTime(),
            last_processed: null,
            next_processing: new Date(2027, 0, 10).getTime(),
            created_at: 1000,
            updated_at: 1000,
          },
        ],
        recExpenses: [
          {
            id: 'leg-rec-1',
            account_id: 'acc-1',
            name: 'Short Bill',
            amount: 80,
            category_id: 'cat-1',
            frequency: 'monthly',
            interval: 1,
            next_occurrence: new Date(2026, 11, 18).getTime(),
            vault_type: 'main',
            start_date: new Date(2026, 11, 18).getTime(),
            end_date: new Date(2026, 11, 31).getTime(),
            is_active: 1,
            auto_deduct: 1,
            last_processed: null,
            created_at: 1000,
            updated_at: 1000,
          },
        ],
      });

      const service = new CalendarService();
      const decData = await service.getMonthData('acc-1', 'user-1', new Date(2026, 11, 1));
      expect(decData.daysMap['2026-12-10'].subscriptions).toHaveLength(0); // before startDate
      expect(decData.daysMap['2026-12-18'].recurringItems).toHaveLength(1);

      const janData = await service.getMonthData('acc-1', 'user-1', new Date(2027, 0, 1));
      expect(janData.daysMap['2027-01-10'].subscriptions).toHaveLength(1);
      expect(janData.daysMap['2027-01-18'].recurringItems).toHaveLength(0); // past endDate
    });
  });

  describe('migration_v14', () => {
    it('rebuilds recurring_transactions when start_date has NOT NULL constraint', async () => {
      const executedSql: string[] = [];
      let rebuilt = false;

      const mockDb: any = {
        executeSql: jest.fn(async (sql: string) => {
          executedSql.push(sql);
          if (sql.includes("name='recurring_transactions_backup'")) {
            return [{ rows: { length: 0, item: () => ({}) } }];
          }
          if (sql.includes("name='recurring_transactions'")) {
            const ddl = rebuilt
              ? 'CREATE TABLE recurring_transactions (id TEXT PRIMARY KEY, start_date INTEGER)'
              : 'CREATE TABLE recurring_transactions (id TEXT PRIMARY KEY, start_date INTEGER NOT NULL)';
            return [{ rows: { length: 1, item: () => ({ sql: ddl }) } }];
          }
          if (sql.includes('ALTER TABLE recurring_transactions_new RENAME TO recurring_transactions')) {
            rebuilt = true;
          }
          return [{ rows: { length: 0, item: () => ({}) } }];
        }),
      };

      await migration_v14(mockDb);

      expect(executedSql.some((s) => s.includes('CREATE TABLE recurring_transactions_new'))).toBe(true);
      expect(executedSql.some((s) => s.includes('INSERT INTO recurring_transactions_new'))).toBe(true);
      expect(executedSql.some((s) => s.includes('ALTER TABLE recurring_transactions_new RENAME TO recurring_transactions'))).toBe(true);
      expect(executedSql.some((s) => s.includes('DROP TABLE recurring_transactions_backup'))).toBe(true);
    });

    it('skips table rebuild when start_date is already nullable', async () => {
      const executedSql: string[] = [];
      const mockDb: any = {
        executeSql: jest.fn(async (sql: string) => {
          executedSql.push(sql);
          if (sql.includes("name='recurring_transactions_backup'")) {
            return [{ rows: { length: 0, item: () => ({}) } }];
          }
          if (sql.includes("name='recurring_transactions'")) {
            return [{ rows: { length: 1, item: () => ({ sql: 'CREATE TABLE recurring_transactions (id TEXT PRIMARY KEY, start_date INTEGER)' }) } }];
          }
          return [{ rows: { length: 0, item: () => ({}) } }];
        }),
      };

      await migration_v14(mockDb);

      expect(executedSql.some((s) => s.includes('CREATE TABLE recurring_transactions_new'))).toBe(false);
    });
  });

  describe('RecurringFormModal edit, date clearing, pause, and delete actions', () => {
    const baseItem: RecurringTransaction = {
      id: 'rec-modal-1',
      walletId: 'main',
      name: 'Netflix',
      type: 'expense',
      amount: 15.99,
      categoryId: 'cat-1',
      frequencyUnit: 'month',
      frequencyInterval: 1,
      billingDay: 10,
      startDate: new Date(2026, 10, 10, 12, 0, 0).getTime(),
      endDate: new Date(2027, 10, 10, 12, 0, 0).getTime(),
      nextRunDate: new Date(2026, 11, 10, 0, 0, 0).getTime(),
      lastRunDate: null,
      autoDeduct: true,
      reminderDaysBefore: 1,
      isSubscription: true,
      isActive: true,
      createdAt: 1000,
      updatedAt: 1000,
    };

    const wallets = [
      { id: 'main', accountId: 'acc-1', name: 'Main', icon: 'wallet', color: '#111', isDefault: true, createdAt: 1000, updatedAt: 1000 },
    ];
    const categories = [
      { id: 'cat-1', userId: 'user-1', name: 'General', type: 'expense' as const, icon: 'tag', color: '#111', isDefault: true, createdAt: 1000 },
    ];

    const findPressableByLabel = (
      root: ReactTestRenderer.ReactTestInstance,
      label: string
    ) =>
      root.findAll(
        (node) =>
          node.props?.accessibilityLabel === label &&
          typeof node.props?.onPress === 'function'
      );

    it('clears startDate & endDate to null, toggles pause, updates billingDay on date edit, and calls onDelete', async () => {
      const onSave = jest.fn().mockResolvedValue(undefined);
      const onClose = jest.fn();
      const onDelete = jest.fn();

      let renderer!: ReactTestRenderer.ReactTestRenderer;
      await ReactTestRenderer.act(async () => {
        renderer = ReactTestRenderer.create(
          React.createElement(RecurringFormModal, {
            visible: true,
            item: baseItem,
            wallets,
            categories,
            currency: 'USD',
            onClose,
            onSave,
            onDelete,
          })
        );
      });

      // 1. Clear start date & end date, toggle pause, then save
      const clearStartBtn = findPressableByLabel(renderer.root, 'Clear start date')[0];
      const clearEndBtn = findPressableByLabel(renderer.root, 'Clear end date')[0];
      const pauseToggle = findPressableByLabel(renderer.root, 'Pause commitment')[0];

      await ReactTestRenderer.act(async () => {
        clearStartBtn.props.onPress();
        clearEndBtn.props.onPress();
        pauseToggle.props.onPress();
      });

      const saveBtn = findPressableByLabel(renderer.root, 'Save commitment')[0];
      await ReactTestRenderer.act(async () => {
        saveBtn.props.onPress();
      });

      expect(onSave).toHaveBeenCalledTimes(1);
      const firstSaveArg = onSave.mock.calls[0][0];
      expect(firstSaveArg.startDate).toBeNull();
      expect(firstSaveArg.endDate).toBeNull();
      expect(firstSaveArg.isActive).toBe(false);
      expect(firstSaveArg.billingDay).toBe(10);

      // 2. Re-open with baseItem and change startDate via DateTimePicker -> updates billingDay
      onSave.mockClear();
      await ReactTestRenderer.act(async () => {
        renderer.update(
          React.createElement(RecurringFormModal, {
            visible: false,
            item: baseItem,
            wallets,
            categories,
            currency: 'USD',
            onClose,
            onSave,
            onDelete,
          })
        );
      });
      await ReactTestRenderer.act(async () => {
        renderer.update(
          React.createElement(RecurringFormModal, {
            visible: true,
            item: baseItem,
            wallets,
            categories,
            currency: 'USD',
            onClose,
            onSave,
            onDelete,
          })
        );
      });

      const selectStartBtn = findPressableByLabel(renderer.root, 'Select start date')[0];
      await ReactTestRenderer.act(async () => {
        selectStartBtn.props.onPress();
      });

      const newStartDate = new Date(2027, 2, 22, 16, 45, 0); // March 22, 2027
      const picker = renderer.root.findByType('DateTimePicker' as any);
      await ReactTestRenderer.act(async () => {
        picker.props.onChange({ type: 'set' }, newStartDate);
      });

      const confirmBtns = findPressableByLabel(renderer.root, 'Confirm date');
      if (confirmBtns.length > 0) {
        await ReactTestRenderer.act(async () => {
          confirmBtns[0].props.onPress();
        });
      }

      const saveBtn2 = findPressableByLabel(renderer.root, 'Save commitment')[0];
      await ReactTestRenderer.act(async () => {
        saveBtn2.props.onPress();
      });

      expect(onSave).toHaveBeenCalledTimes(1);
      const secondSaveArg = onSave.mock.calls[0][0];
      expect(secondSaveArg.billingDay).toBe(22);
      expect(secondSaveArg.startDate).toBe(new Date(2027, 2, 22, 0, 0, 0, 0).getTime());

      // 3. Press Delete commitment button
      const deleteBtn = findPressableByLabel(renderer.root, 'Delete commitment')[0];
      await ReactTestRenderer.act(async () => {
        deleteBtn.props.onPress();
      });
      expect(onDelete).toHaveBeenCalledWith(baseItem);
    });

    it('creates commitment with null startDate and endDate when no dates are chosen', async () => {
      const onSave = jest.fn().mockResolvedValue(undefined);
      const onClose = jest.fn();

      let renderer!: ReactTestRenderer.ReactTestRenderer;
      await ReactTestRenderer.act(async () => {
        renderer = ReactTestRenderer.create(
          React.createElement(RecurringFormModal, {
            visible: true,
            item: null,
            wallets,
            categories,
            currency: 'USD',
            onClose,
            onSave,
          })
        );
      });

      const nameInput = renderer.root.findByProps({ placeholder: 'e.g. Netflix, Rent, Gym, AWS' });
      const amountInput = renderer.root.findByProps({ placeholder: '0.00' });

      await ReactTestRenderer.act(async () => {
        nameInput.props.onChangeText('Gym');
        amountInput.props.onChangeText('45');
      });

      const saveBtn = findPressableByLabel(renderer.root, 'Save commitment')[0];
      await ReactTestRenderer.act(async () => {
        saveBtn.props.onPress();
      });

      expect(onSave).toHaveBeenCalledTimes(1);
      const saved = onSave.mock.calls[0][0];
      expect(saved.name).toBe('Gym');
      expect(saved.amount).toBe(45);
      expect(saved.startDate).toBeNull();
      expect(saved.endDate).toBeNull();
    });
  });

  describe('Month-end clamping & non-schedule edit preservation', () => {
    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('SubscriptionRepository.calculateNextProcessing advances billingDay 31 on Apr 30 to May 31', () => {
      const repo = new SubscriptionRepository();
      const apr30 = new Date(2026, 3, 30, 10, 0, 0);
      const next = new Date(repo.calculateNextProcessing(31, apr30, false));
      expect(next.getFullYear()).toBe(2026);
      expect(next.getMonth()).toBe(4); // May
      expect(next.getDate()).toBe(31);
    });

    it('RecurringExpenseRepository.calculateNextOccurrence advances Jan 31 monthly to Feb 28 instead of Mar 3', () => {
      const repo = new RecurringExpenseRepository();
      const jan31 = new Date(2026, 0, 31, 0, 0, 0).getTime();
      const next = new Date(repo.calculateNextOccurrence(jan31, 'monthly', 1));
      expect(next.getFullYear()).toBe(2026);
      expect(next.getMonth()).toBe(1); // Feb
      expect(next.getDate()).toBe(28);
    });

    it('editing only name or amount preserves existing due date in SubscriptionRepository and RecurringExpenseRepository', async () => {
      const subRepo = new SubscriptionRepository();
      const recRepo = new RecurringExpenseRepository();
      const calls: Array<{ sql: string; params: any[] }> = [];
      const existingNext = new Date(2026, 11, 20, 0, 0, 0).getTime();
      const existingStart = new Date(2026, 10, 1, 0, 0, 0).getTime();

      jest.spyOn(dbModule, 'executeSql').mockImplementation(async (sql: string, params: any[] = []) => {
        calls.push({ sql, params });
        if (sql.includes('SELECT * FROM subscriptions WHERE id = ?')) {
          return [{
            id: 'sub-keep',
            account_id: 'acc-1',
            name: 'Netflix',
            amount: 15,
            category_id: 'cat-1',
            billing_day: 20,
            is_active: 1,
            vault_type: 'main',
            start_date: existingStart,
            end_date: null,
            last_processed: null,
            next_processing: existingNext,
            created_at: 1000,
            updated_at: 1000,
          }];
        }
        if (sql.includes('SELECT * FROM recurring_expenses WHERE id = ?')) {
          return [{
            id: 'rec-keep',
            account_id: 'acc-1',
            name: 'Rent',
            amount: 1000,
            category_id: 'cat-1',
            frequency: 'monthly',
            interval: 1,
            next_occurrence: existingNext,
            vault_type: 'main',
            start_date: existingStart,
            end_date: null,
            is_active: 1,
            auto_deduct: 1,
            last_processed: null,
            created_at: 1000,
            updated_at: 1000,
          }];
        }
        return [];
      });

      await subRepo.update('sub-keep', {
        name: 'Netflix 4K',
        amount: 22,
        billingDay: 20,
        startDate: existingStart,
      });

      const subUpdate = calls.find((c) => c.sql.startsWith('UPDATE subscriptions SET'));
      expect(subUpdate).toBeDefined();
      expect(subUpdate!.sql).not.toContain('next_processing = ?');

      calls.length = 0;
      await recRepo.update('rec-keep', {
        name: 'Apartment Rent',
        amount: 1200,
        frequency: 'monthly',
        interval: 1,
        startDate: existingStart,
      });

      const recUpdate = calls.find((c) => c.sql.startsWith('UPDATE recurring_expenses SET'));
      expect(recUpdate).toBeDefined();
      expect(recUpdate!.sql).not.toContain('next_occurrence = ?');
    });
  });
});




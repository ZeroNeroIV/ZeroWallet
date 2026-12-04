// Calendar Service — Multi-Horizon Occurrence Projector & Monthly Activity Aggregator
import {
  startOfMonth,
  endOfMonth,
  startOfDay,
  endOfDay,
  isToday,
  addDays,
  addWeeks,
  addMonths,
  subMonths,
  format,
  getDaysInMonth,
  getDay,
  differenceInCalendarDays,
} from 'date-fns';
import { TransactionRepository } from '../../database/repositories/TransactionRepository';
import { CategoryRepository } from '../../database/repositories/CategoryRepository';
import { WalletRepository } from '../../database/repositories/WalletRepository';
import { AccountRepository } from '../../database/repositories/AccountRepository';
import { RecurringRepository } from '../../database/repositories/RecurringRepository';
import { SubscriptionRepository } from '../../database/repositories/SubscriptionRepository';
import { RecurringExpenseRepository } from '../../database/repositories/RecurringExpenseRepository';
import { syncBalancesFromDatabase } from '../walletTransferService';
import { calculateNextBillingDate } from '../backgroundTasks/subscriptionTask';
import { calculateNextOccurrence } from '../backgroundTasks/recurringExpenseTask';
import type {
  Transaction,
  RecurringTransaction,
  Subscription,
  RecurringExpense,
  Category,
  VaultType,
} from '../../types/models';

function resolveVaultType(walletId?: string): VaultType {
  if (walletId === 'main' || walletId === 'savings' || walletId === 'held') {
    return walletId;
  }
  return 'main';
}

export type CalendarItemType = 'transaction' | 'recurring' | 'subscription';

export interface CalendarItem {
  id: string;
  type: CalendarItemType;
  title: string;
  amount: number;
  date: number; // Unix timestamp in ms
  dateKey: string; // 'yyyy-MM-dd'
  category?: Category;
  walletName?: string;
  walletId?: string;

  // Transactions
  transactionType?: 'income' | 'expense' | 'transfer';
  isRecurringTx?: boolean;
  timeFormatted?: string;

  // Recurring & Subscriptions
  isSubscription?: boolean;
  isUpcoming?: boolean; // Due today or in the future and not yet marked paid
  isPaid?: boolean; // Paid or recorded
  frequencyLabel?: string; // 'MONTHLY', 'WEEKLY', etc.
  cadenceDescription?: string;
  daysUntil?: number; // 0 = today, >0 = future, <0 = past
  autoDeduct?: boolean;

  // Underlying model references
  transaction?: Transaction;
  recurring?: RecurringTransaction;
  legacySubscription?: Subscription;
  legacyRecurringExpense?: RecurringExpense;
}

export interface DayCalendarData {
  date: Date;
  dateKey: string; // 'yyyy-MM-dd'
  dayNumber: number;
  isCurrentMonth: boolean;
  isToday: boolean;

  // Aggregated items
  items: CalendarItem[];
  transactions: CalendarItem[];
  recurringItems: CalendarItem[];
  subscriptions: CalendarItem[];

  // Daily financial aggregates
  totalIncome: number;
  totalExpense: number;
  totalUpcomingBills: number;
  totalUpcomingSubs: number;
  netCashFlow: number; // totalIncome - totalExpense

  // Badges / Flags for calendar grid rendering
  hasIncome: boolean;
  hasExpense: boolean;
  hasRecurring: boolean;
  hasSubscription: boolean;
  hasUpcoming: boolean;
  hasPastDue: boolean;
}

export interface MonthCalendarData {
  year: number;
  month: number; // 0-indexed (0 = Jan, 11 = Dec)
  monthDate: Date;
  monthTitle: string; // 'OCTOBER 2026'
  currency: string;

  // Month-level totals
  totalIncome: number;
  totalExpense: number;
  totalUpcomingCommitments: number; // Remaining upcoming recurring bills + subscriptions
  projectedNet: number; // totalIncome - (totalExpense + totalUpcomingCommitments)

  // Calendar grid days (including padding days from prev and next month)
  gridDays: DayCalendarData[];

  // Fast lookup by 'yyyy-MM-dd'
  daysMap: Record<string, DayCalendarData>;
}

export class CalendarService {
  private txRepo: TransactionRepository;
  private catRepo: CategoryRepository;
  private walletRepo: WalletRepository;
  private accRepo: AccountRepository;
  private recurringRepo: RecurringRepository;
  private subRepo: SubscriptionRepository;
  private recExpenseRepo: RecurringExpenseRepository;

  constructor() {
    this.txRepo = new TransactionRepository();
    this.catRepo = new CategoryRepository();
    this.walletRepo = new WalletRepository();
    this.accRepo = new AccountRepository();
    this.recurringRepo = new RecurringRepository();
    this.subRepo = new SubscriptionRepository();
    this.recExpenseRepo = new RecurringExpenseRepository();
  }

  /**
   * Fetch all calendar data (transactions, recurring expenses, subscriptions) for a given month
   */
  async getMonthData(
    accountId: string,
    userId: string,
    targetDate: Date
  ): Promise<MonthCalendarData> {
    const monthStart = startOfMonth(targetDate);
    const monthEnd = endOfMonth(targetDate);
    const monthStartMs = monthStart.getTime();
    const monthEndMs = monthEnd.getTime();

    // 1. Parallel fetch of all relational repositories
    const [txs, cats, wallets, acc, recurringList, legacySubs, legacyRecs] =
      await Promise.all([
        this.txRepo.findByDateRange(accountId, monthStartMs, monthEndMs),
        this.catRepo.findByUser(userId),
        this.walletRepo.findByAccount(accountId),
        this.accRepo.findById(accountId),
        this.recurringRepo.findByAccount(accountId),
        this.subRepo.findByAccount(accountId).catch(() => []),
        this.recExpenseRepo.findByAccount(accountId).catch(() => []),
      ]);

    const currency = acc?.currency || 'USD';

    // 2. Maps for quick lookups
    const catMap = new Map<string, Category>();
    cats.forEach((c) => catMap.set(c.id, c));

    const walletMap = new Map<string, string>();
    wallets.forEach((w) => walletMap.set(w.id, w.name));

    // Map of dateKey -> CalendarItem[]
    const itemsByDate: Record<string, CalendarItem[]> = {};

    const addItemToDate = (dateKey: string, item: CalendarItem) => {
      if (!itemsByDate[dateKey]) {
        itemsByDate[dateKey] = [];
      }
      itemsByDate[dateKey].push(item);
    };

    // 3. Process logged transactions
    for (const tx of txs) {
      const txDate = new Date(tx.date);
      const dateKey = format(txDate, 'yyyy-MM-dd');
      const baseAmount = tx.convertedAmount ?? tx.amount;
      const isTransfer = tx.type === 'transfer' || !!tx.destinationWalletId;

      const item: CalendarItem = {
        id: tx.id,
        type: 'transaction',
        title: tx.description || (tx.type === 'income' ? 'Income' : isTransfer ? 'Transfer' : 'Expense'),
        amount: baseAmount,
        date: tx.date,
        dateKey,
        category: tx.categoryId ? catMap.get(tx.categoryId) : undefined,
        walletName: walletMap.get(tx.walletId || '') || tx.vaultType || '',
        walletId: tx.walletId,
        transactionType: isTransfer ? 'transfer' : tx.type,
        isRecurringTx: tx.isRecurring,
        timeFormatted: format(txDate, 'HH:mm'),
        transaction: tx,
      };

      addItemToDate(dateKey, item);
    }

    const todayStartMs = startOfDay(new Date()).getTime();
    const todayEndMs = endOfDay(new Date()).getTime();

    // Set of IDs and titles already handled to prevent duplication (including paused items)
    const handledIds = new Set<string>();
    const handledTitles = new Set<string>();

    // 4. Project occurrences of Unified Recurring Transactions (both subscriptions & recurring bills)
    for (const rec of recurringList) {
      handledIds.add(rec.id);
      handledTitles.add(rec.name.toLowerCase().trim());
      if (!rec.isActive) continue;

      const occurrences = this.calculateOccurrencesInMonth(rec, monthStart, monthEnd);

      for (const occDate of occurrences) {
        const occMs = occDate.getTime();
        const dateKey = format(occDate, 'yyyy-MM-dd');

        // Check if past, today, or upcoming
        const isPast = occMs < todayStartMs;
        const isDueToday = occMs >= todayStartMs && occMs <= todayEndMs;
        const isUpcoming = occMs > todayEndMs || isDueToday;

        // Check if there is an actual transaction logged for this recurring item on or around this date
        const matchingTx = txs.find((t) => {
          const tDateKey = format(new Date(t.date), 'yyyy-MM-dd');
          if (tDateKey !== dateKey) return false;
          if (t.recurringExpenseId === rec.id || t.subscriptionId === rec.id) return true;
          if (t.isRecurring && t.description?.toLowerCase().includes(rec.name.toLowerCase())) return true;
          return false;
        });

        const isPaid =
          !!matchingTx ||
          (rec.lastRunDate ? Math.abs(rec.lastRunDate - occMs) < 86400000 : false) ||
          (!!rec.lastRunDate && rec.nextRunDate > occMs + 86400000);

        const daysUntil = isDueToday
          ? 0
          : isPast
          ? -differenceInCalendarDays(new Date(), occDate)
          : differenceInCalendarDays(occDate, new Date());

        const isSub = rec.isSubscription;

        const item: CalendarItem = {
          id: `${rec.id}-${dateKey}`,
          type: isSub ? 'subscription' : 'recurring',
          title: rec.name,
          amount: rec.amount,
          date: occMs,
          dateKey,
          category: rec.categoryId ? catMap.get(rec.categoryId) : undefined,
          walletName: walletMap.get(rec.walletId) || rec.walletId,
          walletId: rec.walletId,
          isSubscription: isSub,
          isUpcoming: !isPaid && (isUpcoming || isDueToday),
          isPaid,
          frequencyLabel: rec.frequencyUnit.toUpperCase(),
          cadenceDescription: this.formatCadence(rec.frequencyUnit, rec.frequencyInterval),
          daysUntil,
          autoDeduct: rec.autoDeduct,
          recurring: rec,
        };

        addItemToDate(dateKey, item);
      }
    }

    // 5. Process Legacy Subscriptions (if any not already in handledIds/handledTitles)
    for (const sub of legacySubs) {
      if (handledIds.has(sub.id) || handledTitles.has(sub.name.toLowerCase().trim())) continue;
      handledIds.add(sub.id);
      handledTitles.add(sub.name.toLowerCase().trim());
      if (!sub.isActive) continue;

      const daysInTargetMonth = getDaysInMonth(monthStart);
      const effectiveDay = Math.min(sub.billingDay, daysInTargetMonth);
      const occDate = new Date(monthStart.getFullYear(), monthStart.getMonth(), effectiveDay, 12, 0, 0);
      const occMs = occDate.getTime();
      const subStartBound = sub.startDate != null ? startOfDay(new Date(sub.startDate)).getTime() : null;
      const subEndBound = sub.endDate != null ? endOfDay(new Date(sub.endDate)).getTime() : null;
      if (subStartBound !== null && occMs < subStartBound) continue;
      if (subEndBound !== null && occMs > subEndBound) continue;

      const dateKey = format(occDate, 'yyyy-MM-dd');

      const isPast = occMs < todayStartMs;
      const isDueToday = occMs >= todayStartMs && occMs <= todayEndMs;
      const isUpcoming = occMs > todayEndMs || isDueToday;

      const matchingSubTx = txs.find((t) => {
        const tDateKey = format(new Date(t.date), 'yyyy-MM-dd');
        if (tDateKey !== dateKey) return false;
        if (t.subscriptionId === sub.id) return true;
        if (t.isRecurring && t.description?.toLowerCase().includes(sub.name.toLowerCase())) return true;
        return false;
      });
      const isPaid =
        !!matchingSubTx ||
        (sub.lastProcessed ? Math.abs(sub.lastProcessed - occMs) < 86400000 : false) ||
        (!!sub.lastProcessed && sub.nextProcessing > occMs + 86400000);
      const daysUntil = isDueToday
        ? 0
        : isPast
        ? -differenceInCalendarDays(new Date(), occDate)
        : differenceInCalendarDays(occDate, new Date());

      const item: CalendarItem = {
        id: `legacy-sub-${sub.id}-${dateKey}`,
        type: 'subscription',
        title: sub.name,
        amount: sub.amount,
        date: occMs,
        dateKey,
        category: sub.categoryId ? catMap.get(sub.categoryId) : undefined,
        walletName: walletMap.get(sub.vaultType) || sub.vaultType,
        walletId: sub.vaultType,
        isSubscription: true,
        isUpcoming: !isPaid && (isUpcoming || isDueToday),
        isPaid,
        frequencyLabel: 'MONTHLY',
        cadenceDescription: `Every month on day ${sub.billingDay}`,
        daysUntil,
        legacySubscription: sub,
      };

      addItemToDate(dateKey, item);
    }

    // 6. Process Legacy Recurring Expenses (if any not already handled)
    for (const rec of legacyRecs) {
      if (handledIds.has(rec.id) || handledTitles.has(rec.name.toLowerCase().trim())) continue;
      handledIds.add(rec.id);
      handledTitles.add(rec.name.toLowerCase().trim());
      if (!rec.isActive) continue;

      const occurrences = this.calculateLegacyRecOccurrencesInMonth(rec, monthStart, monthEnd);

      for (const occDate of occurrences) {
        const occMs = occDate.getTime();
        const dateKey = format(occDate, 'yyyy-MM-dd');

        const isPast = occMs < todayStartMs;
        const isDueToday = occMs >= todayStartMs && occMs <= todayEndMs;
        const isUpcoming = occMs > todayEndMs || isDueToday;

        const matchingRecTx = txs.find((t) => {
          const tDateKey = format(new Date(t.date), 'yyyy-MM-dd');
          if (tDateKey !== dateKey) return false;
          if (t.recurringExpenseId === rec.id) return true;
          if (t.isRecurring && t.description?.toLowerCase().includes(rec.name.toLowerCase())) return true;
          return false;
        });
        const isPaid =
          !!matchingRecTx ||
          (rec.lastProcessed ? Math.abs(rec.lastProcessed - occMs) < 86400000 : false) ||
          (!!rec.lastProcessed && rec.nextOccurrence > occMs + 86400000);
        const daysUntil = isDueToday
          ? 0
          : isPast
          ? -differenceInCalendarDays(new Date(), occDate)
          : differenceInCalendarDays(occDate, new Date());

        const item: CalendarItem = {
          id: `legacy-rec-${rec.id}-${dateKey}`,
          type: 'recurring',
          title: rec.name,
          amount: rec.amount,
          date: occMs,
          dateKey,
          category: rec.categoryId ? catMap.get(rec.categoryId) : undefined,
          walletName: walletMap.get(rec.vaultType) || rec.vaultType,
          walletId: rec.vaultType,
          isSubscription: false,
          isUpcoming: !isPaid && (isUpcoming || isDueToday),
          isPaid,
          frequencyLabel: rec.frequency.toUpperCase(),
          cadenceDescription: `Every ${rec.interval > 1 ? `${rec.interval} ` : ''}${rec.frequency}`,
          daysUntil,
          autoDeduct: rec.autoDeduct,
          legacyRecurringExpense: rec,
        };

        addItemToDate(dateKey, item);
      }
    }

    // 7. Build Grid Days (Calendar Grid Structure)
    const daysInMonthCount = getDaysInMonth(targetDate);
    const firstDayWeekday = getDay(monthStart); // 0 = Sunday, 1 = Monday, ... 6 = Saturday

    const gridDays: DayCalendarData[] = [];
    const daysMap: Record<string, DayCalendarData> = {};

    // 7a. Leading days from previous month
    const prevMonth = subMonths(targetDate, 1);
    const prevMonthDays = getDaysInMonth(prevMonth);
    for (let i = firstDayWeekday - 1; i >= 0; i--) {
      const dayNum = prevMonthDays - i;
      const d = new Date(prevMonth.getFullYear(), prevMonth.getMonth(), dayNum, 12, 0, 0);
      const dKey = format(d, 'yyyy-MM-dd');
      const dayData = this.buildDayCalendarData(d, dKey, dayNum, false, itemsByDate[dKey] || []);
      gridDays.push(dayData);
      daysMap[dKey] = dayData;
    }

    // 7b. Current month days
    for (let dayNum = 1; dayNum <= daysInMonthCount; dayNum++) {
      const d = new Date(targetDate.getFullYear(), targetDate.getMonth(), dayNum, 12, 0, 0);
      const dKey = format(d, 'yyyy-MM-dd');
      const dayData = this.buildDayCalendarData(d, dKey, dayNum, true, itemsByDate[dKey] || []);
      gridDays.push(dayData);
      daysMap[dKey] = dayData;
    }

    // 7c. Trailing days from next month to complete the 7-column grid
    const remainder = gridDays.length % 7;
    if (remainder !== 0) {
      const trailingCount = 7 - remainder;
      const nextMonth = addMonths(targetDate, 1);
      for (let dayNum = 1; dayNum <= trailingCount; dayNum++) {
        const d = new Date(nextMonth.getFullYear(), nextMonth.getMonth(), dayNum, 12, 0, 0);
        const dKey = format(d, 'yyyy-MM-dd');
        const dayData = this.buildDayCalendarData(d, dKey, dayNum, false, itemsByDate[dKey] || []);
        gridDays.push(dayData);
        daysMap[dKey] = dayData;
      }
    }

    // 8. Calculate Monthly Metrics
    let totalIncome = 0;
    let totalExpense = 0;
    let totalUpcomingCommitments = 0;

    for (const day of gridDays) {
      if (!day.isCurrentMonth) continue;
      totalIncome += day.totalIncome;
      totalExpense += day.totalExpense;
      totalUpcomingCommitments += day.totalUpcomingBills + day.totalUpcomingSubs;
    }

    const projectedNet = totalIncome - (totalExpense + totalUpcomingCommitments);

    return {
      year: targetDate.getFullYear(),
      month: targetDate.getMonth(),
      monthDate: targetDate,
      monthTitle: format(targetDate, 'MMMM yyyy').toUpperCase(),
      currency,
      totalIncome,
      totalExpense,
      totalUpcomingCommitments,
      projectedNet,
      gridDays,
      daysMap,
    };
  }

  /**
   * Constructs DayCalendarData with computed summary amounts and badge flags
   */
  private buildDayCalendarData(
    date: Date,
    dateKey: string,
    dayNumber: number,
    isCurrentMonth: boolean,
    items: CalendarItem[]
  ): DayCalendarData {
    let totalIncome = 0;
    let totalExpense = 0;
    let totalUpcomingBills = 0;
    let totalUpcomingSubs = 0;

    const transactions: CalendarItem[] = [];
    const recurringItems: CalendarItem[] = [];
    const subscriptions: CalendarItem[] = [];

    let hasIncome = false;
    let hasExpense = false;
    let hasRecurring = false;
    let hasSubscription = false;
    let hasUpcoming = false;
    let hasPastDue = false;

    for (const item of items) {
      if (item.type === 'transaction') {
        transactions.push(item);
        if (item.transactionType === 'income') {
          totalIncome += item.amount;
          hasIncome = true;
        } else if (item.transactionType === 'expense') {
          totalExpense += item.amount;
          hasExpense = true;
        }
      } else if (item.type === 'subscription') {
        subscriptions.push(item);
        hasSubscription = true;
        if (item.isUpcoming) {
          totalUpcomingSubs += item.amount;
          hasUpcoming = true;
        } else if (!item.isPaid && (item.daysUntil ?? 0) < 0) {
          hasPastDue = true;
        }
      } else if (item.type === 'recurring') {
        recurringItems.push(item);
        hasRecurring = true;
        const recType = item.recurring?.type;
        const isExpenseCommitment = !recType || recType === 'expense';
        if (item.isUpcoming && isExpenseCommitment) {
          totalUpcomingBills += item.amount;
          hasUpcoming = true;
        } else if (!item.isPaid && isExpenseCommitment && (item.daysUntil ?? 0) < 0) {
          hasPastDue = true;
        }
      }
    }

    return {
      date,
      dateKey,
      dayNumber,
      isCurrentMonth,
      isToday: isToday(date),
      items,
      transactions,
      recurringItems,
      subscriptions,
      totalIncome,
      totalExpense,
      totalUpcomingBills,
      totalUpcomingSubs,
      netCashFlow: totalIncome - totalExpense,
      hasIncome,
      hasExpense,
      hasRecurring,
      hasSubscription,
      hasUpcoming,
      hasPastDue,
    };
  }

  /**
   * Projects occurrence dates for a unified RecurringTransaction within [monthStart, monthEnd]
   */
  private calculateOccurrencesInMonth(
    item: RecurringTransaction,
    monthStart: Date,
    monthEnd: Date
  ): Date[] {
    const dates: Date[] = [];
    const monthStartMs = monthStart.getTime();
    const monthEndMs = monthEnd.getTime();

    const startBoundMs =
      item.startDate != null ? startOfDay(new Date(item.startDate)).getTime() : null;
    const endBoundMs =
      item.endDate != null ? endOfDay(new Date(item.endDate)).getTime() : null;

    if (startBoundMs !== null && startBoundMs > monthEndMs) return dates;
    if (endBoundMs !== null && endBoundMs < monthStartMs) return dates;

    const interval = Math.max(1, item.frequencyInterval || 1);
    const anchorDate = startOfDay(
      new Date(item.startDate ?? item.nextRunDate ?? item.createdAt)
    );
    const anchorNoon = new Date(
      anchorDate.getFullYear(),
      anchorDate.getMonth(),
      anchorDate.getDate(),
      12,
      0,
      0
    );

    const withinBounds = (ms: number) =>
      (startBoundMs === null || ms >= startBoundMs) &&
      (endBoundMs === null || ms <= endBoundMs);

    switch (item.frequencyUnit) {
      case 'month': {
        const diffMonths =
          (monthStart.getFullYear() - anchorDate.getFullYear()) * 12 +
          (monthStart.getMonth() - anchorDate.getMonth());

        if (diffMonths >= 0 && diffMonths % interval === 0) {
          const targetDay =
            item.billingDay && item.billingDay >= 1 && item.billingDay <= 31
              ? item.billingDay
              : anchorDate.getDate();
          const daysInMonth = getDaysInMonth(monthStart);
          const effectiveDay = Math.min(targetDay, daysInMonth);
          const occDate = new Date(
            monthStart.getFullYear(),
            monthStart.getMonth(),
            effectiveDay,
            12,
            0,
            0
          );

          if (withinBounds(occDate.getTime())) {
            dates.push(occDate);
          }
        }
        break;
      }

      case 'week': {
        let curr = anchorNoon;

        if (curr.getTime() < monthStartMs) {
          const daysBehind = differenceInCalendarDays(monthStart, curr);
          const skipCount = Math.floor(daysBehind / (interval * 7));
          if (skipCount > 0) {
            curr = addWeeks(curr, skipCount * interval);
          }
          while (curr.getTime() < monthStartMs) {
            curr = addWeeks(curr, interval);
          }
        }

        while (curr.getTime() <= monthEndMs) {
          if (withinBounds(curr.getTime())) {
            dates.push(curr);
          }
          curr = addWeeks(curr, interval);
        }
        break;
      }

      case 'day': {
        let curr = anchorNoon;

        if (curr.getTime() < monthStartMs) {
          const daysBehind = differenceInCalendarDays(monthStart, curr);
          const skipCount = Math.floor(daysBehind / interval);
          if (skipCount > 0) {
            curr = addDays(curr, skipCount * interval);
          }
          while (curr.getTime() < monthStartMs) {
            curr = addDays(curr, interval);
          }
        }

        while (curr.getTime() <= monthEndMs) {
          if (withinBounds(curr.getTime())) {
            dates.push(curr);
          }
          curr = addDays(curr, interval);
        }
        break;
      }

      case 'year': {
        if (anchorDate.getMonth() === monthStart.getMonth()) {
          const yearDiff = monthStart.getFullYear() - anchorDate.getFullYear();
          if (yearDiff >= 0 && yearDiff % interval === 0) {
            const effectiveDay = Math.min(anchorDate.getDate(), getDaysInMonth(monthStart));
            const occDate = new Date(
              monthStart.getFullYear(),
              monthStart.getMonth(),
              effectiveDay,
              12,
              0,
              0
            );

            if (withinBounds(occDate.getTime())) {
              dates.push(occDate);
            }
          }
        }
        break;
      }
    }

    return dates;
  }

  /**
   * Projects occurrence dates for legacy RecurringExpense within [monthStart, monthEnd]
   */
  private calculateLegacyRecOccurrencesInMonth(
    rec: RecurringExpense,
    monthStart: Date,
    monthEnd: Date
  ): Date[] {
    const dates: Date[] = [];
    const monthStartMs = monthStart.getTime();
    const monthEndMs = monthEnd.getTime();

    const startBoundMs =
      rec.startDate != null ? startOfDay(new Date(rec.startDate)).getTime() : null;
    const endBoundMs =
      rec.endDate != null ? endOfDay(new Date(rec.endDate)).getTime() : null;

    if (startBoundMs !== null && startBoundMs > monthEndMs) return dates;
    if (endBoundMs !== null && endBoundMs < monthStartMs) return dates;

    const interval = Math.max(1, rec.interval || 1);
    const anchorDate = startOfDay(
      new Date(rec.startDate ?? rec.nextOccurrence ?? rec.createdAt)
    );
    const anchorNoon = new Date(
      anchorDate.getFullYear(),
      anchorDate.getMonth(),
      anchorDate.getDate(),
      12,
      0,
      0
    );

    const withinBounds = (ms: number) =>
      (startBoundMs === null || ms >= startBoundMs) &&
      (endBoundMs === null || ms <= endBoundMs);

    switch (rec.frequency) {
      case 'monthly': {
        const diffMonths =
          (monthStart.getFullYear() - anchorDate.getFullYear()) * 12 +
          (monthStart.getMonth() - anchorDate.getMonth());
        if (diffMonths >= 0 && diffMonths % interval === 0) {
          const day = Math.min(anchorDate.getDate(), getDaysInMonth(monthStart));
          const occDate = new Date(monthStart.getFullYear(), monthStart.getMonth(), day, 12, 0, 0);
          if (withinBounds(occDate.getTime())) {
            dates.push(occDate);
          }
        }
        break;
      }
      case 'weekly': {
        let curr = anchorNoon;
        if (curr.getTime() < monthStartMs) {
          const daysBehind = differenceInCalendarDays(monthStart, curr);
          const skipCount = Math.floor(daysBehind / (interval * 7));
          if (skipCount > 0) {
            curr = addWeeks(curr, skipCount * interval);
          }
          while (curr.getTime() < monthStartMs) {
            curr = addWeeks(curr, interval);
          }
        }
        while (curr.getTime() <= monthEndMs) {
          if (withinBounds(curr.getTime())) {
            dates.push(curr);
          }
          curr = addWeeks(curr, interval);
        }
        break;
      }
      case 'daily': {
        let curr = anchorNoon;
        if (curr.getTime() < monthStartMs) {
          const daysBehind = differenceInCalendarDays(monthStart, curr);
          const skipCount = Math.floor(daysBehind / interval);
          if (skipCount > 0) {
            curr = addDays(curr, skipCount * interval);
          }
          while (curr.getTime() < monthStartMs) {
            curr = addDays(curr, interval);
          }
        }
        while (curr.getTime() <= monthEndMs) {
          if (withinBounds(curr.getTime())) {
            dates.push(curr);
          }
          curr = addDays(curr, interval);
        }
        break;
      }
      case 'yearly': {
        if (anchorDate.getMonth() === monthStart.getMonth()) {
          const yearDiff = monthStart.getFullYear() - anchorDate.getFullYear();
          if (yearDiff >= 0 && yearDiff % interval === 0) {
            const day = Math.min(anchorDate.getDate(), getDaysInMonth(monthStart));
            const occDate = new Date(monthStart.getFullYear(), monthStart.getMonth(), day, 12, 0, 0);
            if (withinBounds(occDate.getTime())) {
              dates.push(occDate);
            }
          }
        }
        break;
      }
    }

    return dates;
  }

  private formatCadence(unit: string, interval: number): string {
    if (interval === 1) {
      switch (unit) {
        case 'day':
          return 'Daily';
        case 'week':
          return 'Weekly';
        case 'month':
          return 'Monthly';
        case 'year':
          return 'Yearly';
        default:
          return unit;
      }
    }
    return `Every ${interval} ${unit}s`;
  }

  /**
   * Execute manual payment for a recurring commitment and advance its schedule
   */
  async payRecurringItem(
    accountId: string,
    item: CalendarItem,
    accountCurrency: string
  ): Promise<void> {
    const now = Date.now();
    const isIncome = item.recurring?.type === 'income';
    const txType: 'income' | 'expense' = isIncome ? 'income' : 'expense';

    let resolvedCategoryId =
      item.category?.id ||
      item.recurring?.categoryId ||
      item.legacySubscription?.categoryId ||
      item.legacyRecurringExpense?.categoryId ||
      '';

    if (!resolvedCategoryId) {
      const account = await this.accRepo.findById(accountId);
      const userId = account?.userId || '';
      const fallbackCategory = await this.catRepo.ensureTransferCategory(userId, txType);
      resolvedCategoryId = fallbackCategory.id;
    }

    // 1. Record the transaction in database
    await this.txRepo.create({
      accountId,
      type: txType,
      amount: item.amount,
      categoryId: resolvedCategoryId,
      description: `${item.title} (Recurring Payment)`,
      date: now,
      vaultType: resolveVaultType(item.walletId),
      walletId: item.walletId || 'main',
      isRecurring: true,
      subscriptionId:
        item.recurring?.isSubscription
          ? item.recurring.id
          : item.legacySubscription?.id,
      recurringExpenseId:
        item.recurring && !item.recurring.isSubscription
          ? item.recurring.id
          : item.legacyRecurringExpense?.id,
      currency: accountCurrency,
    });

    // 2. Advance the schedule and deactivate if past endDate
    if (item.recurring) {
      const nextDate = this.recurringRepo.calculateNextRunDate(
        item.recurring.nextRunDate,
        item.recurring.frequencyUnit,
        item.recurring.frequencyInterval,
        item.recurring.billingDay
      );
      const isPastEnd =
        item.recurring.endDate != null && nextDate > item.recurring.endDate;

      await this.recurringRepo.update(item.recurring.id, {
        lastRunDate: now,
        nextRunDate: nextDate,
        ...(isPastEnd ? { isActive: false } : {}),
      });
    } else if (item.legacySubscription) {
      const nextProcessing = calculateNextBillingDate(
        item.legacySubscription.billingDay,
        new Date(item.date)
      );
      const isPastEnd =
        item.legacySubscription.endDate != null &&
        nextProcessing > item.legacySubscription.endDate;
      await this.subRepo.update(item.legacySubscription.id, {
        lastProcessed: now,
        nextProcessing,
        ...(isPastEnd ? { isActive: false } : {}),
      });
    } else if (item.legacyRecurringExpense) {
      const nextOccurrence = calculateNextOccurrence(
        item.legacyRecurringExpense.frequency,
        item.legacyRecurringExpense.interval,
        new Date(item.date)
      );
      const isPastEnd =
        item.legacyRecurringExpense.endDate != null &&
        nextOccurrence > item.legacyRecurringExpense.endDate;
      await this.recExpenseRepo.update(item.legacyRecurringExpense.id, {
        lastProcessed: now,
        nextOccurrence,
        ...(isPastEnd ? { isActive: false } : {}),
      });
    }

    // 3. Keep wallet balances in sync
    await syncBalancesFromDatabase(accountId);
  }
}

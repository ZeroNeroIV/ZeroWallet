import { WalletRepository } from '../database/repositories/WalletRepository';
import { AccountRepository } from '../database/repositories/AccountRepository';
import { BudgetRepository } from '../database/repositories/BudgetRepository';
import { CalendarService } from './calendar/calendarService';
import { useSettingsStore } from '../store/settingsStore';
import { getNextPayDate } from './backgroundTasks/autoSalaryTask';
import type { SafeToSpendSummary, BudgetPacingStatus } from '../types/models';

export class SafeToSpendService {
  private walletRepo = new WalletRepository();
  private accountRepo = new AccountRepository();
  private budgetRepo = new BudgetRepository();
  private calendarService = new CalendarService();

  async getSafeToSpend(
    accountId: string,
    userId: string,
    now: Date = new Date()
  ): Promise<SafeToSpendSummary> {
    const [account, derivedBalances, monthData] = await Promise.all([
      this.accountRepo.findById(accountId),
      this.walletRepo.getDerivedBalances(accountId),
      this.calendarService.getMonthData(accountId, userId, now),
    ]);

    const currency = account?.currency || 'USD';
    const liquidBalance = Object.values(derivedBalances).reduce(
      (sum, val) => sum + (Number.isFinite(val) ? val : 0),
      0
    );

    const { salarySettings } = useSettingsStore.getState();
    const payDay = salarySettings.payDay ?? 1;
    const payTime = salarySettings.payTime || '09:00';
    const nextPayMs =
      salarySettings.isEnabled && salarySettings.nextProcessing && salarySettings.nextProcessing > now.getTime()
        ? salarySettings.nextProcessing
        : getNextPayDate(now, payDay, payTime).getTime();

    const msPerDay = 24 * 60 * 60 * 1000;
    const daysUntilPayday = Math.max(1, Math.ceil((nextPayMs - now.getTime()) / msPerDay));

    let upcomingBillsTotal = 0;
    for (const day of monthData.gridDays) {
      if (!day.isCurrentMonth) continue;
      const dayMs = day.date.getTime();
      if (dayMs >= now.getTime() - msPerDay && dayMs <= nextPayMs) {
        upcomingBillsTotal += day.totalUpcomingBills + day.totalUpcomingSubs;
      }
    }

    const safeToSpendTotal = Math.max(
      0,
      Math.round((liquidBalance - upcomingBillsTotal) * 1000) / 1000
    );
    const dailyAllowance = Math.round((safeToSpendTotal / daysUntilPayday) * 1000) / 1000;

    return {
      liquidBalance: Math.round(liquidBalance * 1000) / 1000,
      upcomingBillsTotal: Math.round(upcomingBillsTotal * 1000) / 1000,
      safeToSpendTotal,
      dailyAllowance,
      daysUntilPayday,
      currency,
    };
  }

  async getBudgetPacingStatuses(
    accountId: string,
    userId: string,
    now: Date = new Date()
  ): Promise<BudgetPacingStatus[]> {
    const statuses = await this.budgetRepo.getBudgetStatuses(accountId, now.getTime(), userId);
    const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    const monthElapsedPct = Math.max(1, (now.getDate() / daysInMonth) * 100);

    return statuses.map((s) => {
      const limit = s.budget.amount;
      const spentPct = limit > 0 ? (s.spent / limit) * 100 : 0;
      const burnRatio = spentPct / monthElapsedPct;
      return {
        categoryId: s.budget.categoryId,
        categoryName: s.category?.name || 'Category',
        spent: s.spent,
        limit,
        spentPct: Math.round(spentPct * 10) / 10,
        monthElapsedPct: Math.round(monthElapsedPct * 10) / 10,
        burnRatio: Math.round(burnRatio * 100) / 100,
        isBurningFast: burnRatio >= 1.15 && spentPct >= 50,
      };
    });
  }
}

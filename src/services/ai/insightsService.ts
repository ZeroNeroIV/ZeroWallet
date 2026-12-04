import { TransactionRepository } from '../../database/repositories/TransactionRepository';
import { CategoryRepository } from '../../database/repositories/CategoryRepository';
import { SubscriptionRepository } from '../../database/repositories/SubscriptionRepository';

export type InsightKind = 'price_hike' | 'category_spike' | 'dormant_subscription';

export interface ProactiveInsight {
  id: string;
  kind: InsightKind;
  severity: 'info' | 'warning' | 'alert';
  title: string;
  message: string;
  amountDelta?: number;
}

export class InsightsService {
  private txRepo = new TransactionRepository();
  private categoryRepo = new CategoryRepository();
  private subRepo = new SubscriptionRepository();

  async getProactiveInsights(
    accountId: string,
    userId: string,
    now: number = Date.now(),
  ): Promise<ProactiveInsight[]> {
    const [transactions, categories, subscriptions] = await Promise.all([
      this.txRepo.findByAccount(accountId),
      this.categoryRepo.findByUser(userId),
      this.subRepo.findActiveByAccount(accountId),
    ]);

    const insights: ProactiveInsight[] = [];
    const categoryMap = new Map(categories.map((c) => [c.id, c.name]));

    // 1. Subscription / recurring price hikes (>= 5% increase between latest 2 charges)
    const bySub = new Map<string, typeof transactions>();
    for (const tx of transactions) {
      if (tx.subscriptionId && tx.type === 'expense') {
        const list = bySub.get(tx.subscriptionId) || [];
        list.push(tx);
        bySub.set(tx.subscriptionId, list);
      }
    }
    for (const [subId, list] of bySub.entries()) {
      if (list.length < 2) continue;
      const sorted = [...list].sort((a, b) => b.date - a.date);
      const latest = sorted[0].convertedAmount ?? sorted[0].amount;
      const prev = sorted[1].convertedAmount ?? sorted[1].amount;
      if (prev > 0 && (latest - prev) / prev >= 0.05) {
        const subName =
          subscriptions.find((s) => s.id === subId)?.name ||
          sorted[0].description ||
          'Subscription';
        const pct = Math.round(((latest - prev) / prev) * 100);
        insights.push({
          id: `hike-${subId}`,
          kind: 'price_hike',
          severity: 'warning',
          title: `Price Hike Detected: ${subName}`,
          message: `${subName} increased by ${pct}% (${prev.toFixed(2)} -> ${latest.toFixed(2)}).`,
          amountDelta: Math.round((latest - prev) * 100) / 100,
        });
      }
    }

    // 2. Category spending spikes (current 30d vs prior 90d monthly avg, >= 35% and >= 25)
    const dayMs = 24 * 60 * 60 * 1000;
    const currentStart = now - 30 * dayMs;
    const baselineStart = now - 120 * dayMs;

    const currentSpend = new Map<string, number>();
    const baselineSpend = new Map<string, number>();

    for (const tx of transactions) {
      if (tx.type !== 'expense' || !tx.categoryId) continue;
      const amt = tx.convertedAmount ?? tx.amount;
      if (tx.date >= currentStart && tx.date <= now) {
        currentSpend.set(tx.categoryId, (currentSpend.get(tx.categoryId) || 0) + amt);
      } else if (tx.date >= baselineStart && tx.date < currentStart) {
        baselineSpend.set(tx.categoryId, (baselineSpend.get(tx.categoryId) || 0) + amt);
      }
    }

    for (const [catId, curr] of currentSpend.entries()) {
      const priorTotal = baselineSpend.get(catId) || 0;
      const monthlyAvg = priorTotal / 3;
      if (monthlyAvg >= 20 && curr >= 25 && (curr - monthlyAvg) / monthlyAvg >= 0.35) {
        const catName = categoryMap.get(catId) || 'Category';
        const pct = Math.round(((curr - monthlyAvg) / monthlyAvg) * 100);
        insights.push({
          id: `spike-${catId}`,
          kind: 'category_spike',
          severity: 'alert',
          title: `Spending Spike: ${catName}`,
          message: `${catName} is ${pct}% above your 3-month average (${curr.toFixed(2)} vs ${monthlyAvg.toFixed(2)}/mo).`,
          amountDelta: Math.round((curr - monthlyAvg) * 100) / 100,
        });
      }
    }

    // 3. Dormant subscriptions (active subscription with no charge in 60+ days)
    const sixtyDaysMs = 60 * dayMs;
    for (const sub of subscriptions) {
      const linked = transactions.filter((t) => t.subscriptionId === sub.id);
      if (linked.length === 0) continue;
      const latestDate = Math.max(...linked.map((t) => t.date));
      if (now - latestDate > sixtyDaysMs) {
        insights.push({
          id: `dormant-${sub.id}`,
          kind: 'dormant_subscription',
          severity: 'info',
          title: `Dormant Subscription: ${sub.name}`,
          message: `No recorded charge for ${sub.name} in over 60 days. Consider pausing or cancelling if unused.`,
        });
      }
    }

    return insights;
  }
}

import '../src/database';
import { parseReceiptJsonResponse } from '../src/services/ai/receiptScannerService';
import { InsightsService } from '../src/services/ai/insightsService';
import { WhatIfService } from '../src/services/ai/whatIfService';
import { DataQueryService } from '../src/services/ai/dataQueryService';
import { FUNCTION_DEFINITIONS } from '../src/services/ai/functionRegistry';
import { TransactionRepository } from '../src/database/repositories/TransactionRepository';
import { CategoryRepository } from '../src/database/repositories/CategoryRepository';
import { SubscriptionRepository } from '../src/database/repositories/SubscriptionRepository';
import { WalletRepository } from '../src/database/repositories/WalletRepository';
import { useAuthStore } from '../src/store/authStore';

describe('Phase 4: Receipt OCR, Proactive Insights & What-If Simulator', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
  });

  it('parses and sanitizes structured receipt JSON wrapped in markdown fences', () => {
    const raw = `\`\`\`json
    {
      "merchant": "  Trader Joe's  ",
      "amount": 48.756,
      "date": "2026-05-12",
      "currency": "usd",
      "categoryHint": "Groceries",
      "lineItems": [
        { "name": "Organic Milk", "amount": 5.99 },
        { "name": "", "amount": 10 }
      ],
      "confidence": 1.4
    }
    \`\`\``;

    const receipt = parseReceiptJsonResponse(raw);
    expect(receipt.merchant).toBe("Trader Joe's");
    expect(receipt.amount).toBe(48.76);
    expect(receipt.date).toBe('2026-05-12');
    expect(receipt.currency).toBe('USD');
    expect(receipt.categoryHint).toBe('Groceries');
    expect(receipt.lineItems).toEqual([{ name: 'Organic Milk', amount: 5.99 }]);
    expect(receipt.confidence).toBe(1);
  });

  it('detects price hikes, category spending spikes, and dormant subscriptions', async () => {
    const now = Date.UTC(2026, 4, 15);
    const day = 24 * 60 * 60 * 1000;

    jest.spyOn(CategoryRepository.prototype, 'findByUser').mockResolvedValue([
      {
        id: 'cat-dining',
        userId: 'user-1',
        name: 'Dining',
        type: 'expense',
        icon: 'food',
        color: '#ff6b6b',
        isDefault: true,
        createdAt: 0,
      },
    ]);
    jest.spyOn(SubscriptionRepository.prototype, 'findActiveByAccount').mockResolvedValue([
      {
        id: 'sub-netflix',
        accountId: 'acc-1',
        name: 'Netflix',
        amount: 20,
        billingDay: 1,
        categoryId: 'cat-dining',
        vaultType: 'main',
        isActive: true,
        lastProcessed: null,
        nextProcessing: now + 10 * day,
        createdAt: 0,
        updatedAt: 0,
      },
      {
        id: 'sub-gym',
        accountId: 'acc-1',
        name: 'Unused Gym',
        amount: 35,
        billingDay: 5,
        categoryId: 'cat-dining',
        vaultType: 'main',
        isActive: true,
        lastProcessed: null,
        nextProcessing: now + 5 * day,
        createdAt: 0,
        updatedAt: 0,
      },
    ]);

    jest.spyOn(TransactionRepository.prototype, 'findByAccount').mockResolvedValue([
      // Price hike on Netflix: 15 -> 20
      {
        id: 'tx-1',
        accountId: 'acc-1',
        walletId: 'main',
        type: 'expense',
        amount: 20,
        categoryId: 'cat-dining',
        description: 'Netflix',
        date: now - 5 * day,
        isRecurring: true,
        subscriptionId: 'sub-netflix',
        vaultType: 'main',
        currency: 'USD',
        createdAt: 0,
        updatedAt: 0,
      },
      {
        id: 'tx-2',
        accountId: 'acc-1',
        walletId: 'main',
        type: 'expense',
        amount: 15,
        categoryId: 'cat-dining',
        description: 'Netflix',
        date: now - 35 * day,
        isRecurring: true,
        subscriptionId: 'sub-netflix',
        vaultType: 'main',
        currency: 'USD',
        createdAt: 0,
        updatedAt: 0,
      },
      // Category spike in Dining: 300 in last 30d vs 100/mo prior 90d
      {
        id: 'tx-3',
        accountId: 'acc-1',
        walletId: 'main',
        type: 'expense',
        amount: 300,
        categoryId: 'cat-dining',
        description: 'Restaurants',
        date: now - 2 * day,
        isRecurring: false,
        vaultType: 'main',
        currency: 'USD',
        createdAt: 0,
        updatedAt: 0,
      },
      {
        id: 'tx-4',
        accountId: 'acc-1',
        walletId: 'main',
        type: 'expense',
        amount: 300,
        categoryId: 'cat-dining',
        description: 'Older Dining',
        date: now - 60 * day,
        isRecurring: false,
        vaultType: 'main',
        currency: 'USD',
        createdAt: 0,
        updatedAt: 0,
      },
      // Dormant subscription: last charge 75 days ago
      {
        id: 'tx-5',
        accountId: 'acc-1',
        walletId: 'main',
        type: 'expense',
        amount: 35,
        categoryId: 'cat-dining',
        description: 'Unused Gym',
        date: now - 75 * day,
        isRecurring: true,
        subscriptionId: 'sub-gym',
        vaultType: 'main',
        currency: 'USD',
        createdAt: 0,
        updatedAt: 0,
      },
    ]);

    const insights = await new InsightsService().getProactiveInsights('acc-1', 'user-1', now);
    expect(insights.some((i) => i.kind === 'price_hike')).toBe(true);
    expect(insights.some((i) => i.kind === 'category_spike')).toBe(true);
    expect(insights.some((i) => i.kind === 'dormant_subscription')).toBe(true);
  });

  it('simulates 1-12 month cashflow impact and detects negative balance month', async () => {
    const now = new Date('2026-05-01T00:00:00.000Z');
    jest.spyOn(WalletRepository.prototype, 'getDerivedBalances').mockResolvedValue({
      main: 1000,
      savings: 0,
      held: 0,
    });
    jest.spyOn(TransactionRepository.prototype, 'findByAccount').mockResolvedValue([
      {
        id: 'tx-net',
        accountId: 'acc-1',
        walletId: 'main',
        type: 'income',
        amount: 300,
        categoryId: 'cat-1',
        description: 'Net',
        date: now.getTime() - 10 * 24 * 60 * 60 * 1000,
        isRecurring: false,
        vaultType: 'main',
        currency: 'USD',
        createdAt: 0,
        updatedAt: 0,
      },
    ]);

    const result = await new WhatIfService().simulateCashflowImpact(
      'acc-1',
      { monthlyDelta: -500, oneTimeDelta: -200, months: 4 },
      now
    );

    expect(result.startingBalance).toBe(1000);
    expect(result.baselineMonthlyNet).toBe(100);
    expect(result.simulatedMonthlyNet).toBe(-400);
    expect(result.projections).toHaveLength(4);
    expect(result.firstNegativeMonth).toBe('Aug 2026');
    expect(result.endingSimulatedBalance).toBe(-800);
  });

  it('registers get_proactive_insights and simulate_cashflow_impact in functionRegistry and DataQueryService', async () => {
    const names = FUNCTION_DEFINITIONS.map((f) => f.name);
    expect(names).toContain('get_proactive_insights');
    expect(names).toContain('simulate_cashflow_impact');

    useAuthStore.setState({
      currentUser: { id: 'user-1', name: 'Test', email: 't@example.com', createdAt: 0 } as never,
    });
    jest.spyOn(InsightsService.prototype, 'getProactiveInsights').mockResolvedValue([]);
    jest.spyOn(WhatIfService.prototype, 'simulateCashflowImpact').mockResolvedValue({
      startingBalance: 500,
      baselineMonthlyNet: 0,
      simulatedMonthlyNet: 100,
      endingBaselineBalance: 500,
      endingSimulatedBalance: 800,
      cumulativeImpact: 300,
      firstNegativeMonth: null,
      projections: [],
    });

    const dq = new DataQueryService('acc-1');
    const res1 = await dq.executeFunction('get_proactive_insights', {});
    const res2 = await dq.executeFunction('simulate_cashflow_impact', { monthlyDelta: 100, months: 3 });
    expect(Array.isArray(res1.data)).toBe(true);
    expect((res2.data as { endingSimulatedBalance: number }).endingSimulatedBalance).toBe(800);
  });
});

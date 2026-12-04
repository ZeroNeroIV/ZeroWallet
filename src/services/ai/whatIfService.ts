import { WalletRepository } from '../../database/repositories/WalletRepository';
import { TransactionRepository } from '../../database/repositories/TransactionRepository';
import { addMonths, format } from 'date-fns';

export interface WhatIfSimulationParams {
  monthlyDelta: number; // positive = extra savings/income, negative = new monthly expense
  oneTimeDelta?: number; // immediate impact in month 1
  months?: number; // 1..12
  label?: string;
}

export interface WhatIfMonthProjection {
  monthIndex: number;
  label: string;
  baselineBalance: number;
  simulatedBalance: number;
  delta: number;
}

export interface WhatIfSimulationResult {
  startingBalance: number;
  baselineMonthlyNet: number;
  simulatedMonthlyNet: number;
  endingBaselineBalance: number;
  endingSimulatedBalance: number;
  cumulativeImpact: number;
  firstNegativeMonth: string | null;
  projections: WhatIfMonthProjection[];
}

export class WhatIfService {
  private walletRepo = new WalletRepository();
  private txRepo = new TransactionRepository();

  async simulateCashflowImpact(
    accountId: string,
    params: WhatIfSimulationParams,
    now: Date = new Date(),
  ): Promise<WhatIfSimulationResult> {
    const horizon = Math.max(1, Math.min(12, Math.floor(params.months ?? 6)));
    const oneTimeDelta = params.oneTimeDelta ?? 0;

    const [derivedBalances, transactions] = await Promise.all([
      this.walletRepo.getDerivedBalances(accountId),
      this.txRepo.findByAccount(accountId),
    ]);

    const startingBalance =
      Math.round(Object.values(derivedBalances).reduce((s, v) => s + (v || 0), 0) * 100) / 100;

    const ninetyDaysAgo = now.getTime() - 90 * 24 * 60 * 60 * 1000;
    let net90d = 0;
    for (const tx of transactions) {
      if (tx.date >= ninetyDaysAgo && tx.date <= now.getTime()) {
        const amt = tx.convertedAmount ?? tx.amount;
        net90d += tx.type === 'income' ? amt : -amt;
      }
    }
    const baselineMonthlyNet = Math.round((net90d / 3) * 100) / 100;
    const simulatedMonthlyNet = Math.round((baselineMonthlyNet + params.monthlyDelta) * 100) / 100;

    const projections: WhatIfMonthProjection[] = [];
    let baseline = startingBalance;
    let simulated = startingBalance + oneTimeDelta;
    let firstNegativeMonth: string | null = null;

    for (let i = 1; i <= horizon; i++) {
      const mDate = addMonths(now, i);
      const label = format(mDate, 'MMM yyyy');
      baseline = Math.round((baseline + baselineMonthlyNet) * 100) / 100;
      simulated = Math.round((simulated + simulatedMonthlyNet) * 100) / 100;
      if (simulated < 0 && !firstNegativeMonth) {
        firstNegativeMonth = label;
      }
      projections.push({
        monthIndex: i,
        label,
        baselineBalance: baseline,
        simulatedBalance: simulated,
        delta: Math.round((simulated - baseline) * 100) / 100,
      });
    }

    return {
      startingBalance,
      baselineMonthlyNet,
      simulatedMonthlyNet,
      endingBaselineBalance: baseline,
      endingSimulatedBalance: simulated,
      cumulativeImpact: Math.round((simulated - baseline) * 100) / 100,
      firstNegativeMonth,
      projections,
    };
  }
}

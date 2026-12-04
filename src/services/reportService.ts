import RNFS from 'react-native-fs';
import Share from 'react-native-share';
import { TransactionRepository } from '../database/repositories/TransactionRepository';
import { CategoryRepository } from '../database/repositories/CategoryRepository';
import { AccountRepository } from '../database/repositories/AccountRepository';

export interface ReportCategoryRow {
  categoryId: string;
  categoryName: string;
  amount: number;
  percentage: number;
}

export interface FinancialReport {
  title: string;
  periodLabel: string;
  currency: string;
  totalIncome: number;
  totalExpense: number;
  netSavings: number;
  savingsRatePct: number;
  transactionCount: number;
  topCategories: ReportCategoryRow[];
  generatedAt: string;
}

export async function generateFinancialReport(
  accountId: string,
  userId: string,
  startDate: Date,
  endDate: Date,
  title: string = 'ZeroWallet Financial Report',
): Promise<FinancialReport> {
  const [account, transactions, categories] = await Promise.all([
    new AccountRepository().findById(accountId),
    new TransactionRepository().findByAccount(accountId),
    new CategoryRepository().findByUser(userId),
  ]);

  const currency = account?.currency || 'USD';
  const catMap = new Map(categories.map((c) => [c.id, c.name]));
  const startMs = startDate.getTime();
  const endMs = endDate.getTime();

  let totalIncome = 0;
  let totalExpense = 0;
  let transactionCount = 0;
  const catTotals = new Map<string, number>();

  for (const tx of transactions) {
    if (tx.date < startMs || tx.date > endMs) continue;
    transactionCount += 1;
    const amt = tx.convertedAmount ?? tx.amount;
    if (tx.type === 'income') {
      totalIncome += amt;
    } else if (tx.type === 'expense') {
      totalExpense += amt;
      const cid = tx.categoryId || 'uncategorized';
      catTotals.set(cid, (catTotals.get(cid) || 0) + amt);
    }
  }

  const netSavings = Math.round((totalIncome - totalExpense) * 100) / 100;
  const savingsRatePct =
    totalIncome > 0 ? Math.round(((totalIncome - totalExpense) / totalIncome) * 1000) / 10 : 0;

  const topCategories: ReportCategoryRow[] = Array.from(catTotals.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([categoryId, amount]) => ({
      categoryId,
      categoryName: catMap.get(categoryId) || 'Uncategorized',
      amount: Math.round(amount * 100) / 100,
      percentage: totalExpense > 0 ? Math.round((amount / totalExpense) * 1000) / 10 : 0,
    }));

  return {
    title,
    periodLabel: `${startDate.toISOString().slice(0, 10)} to ${endDate.toISOString().slice(0, 10)}`,
    currency,
    totalIncome: Math.round(totalIncome * 100) / 100,
    totalExpense: Math.round(totalExpense * 100) / 100,
    netSavings,
    savingsRatePct,
    transactionCount,
    topCategories,
    generatedAt: new Date().toISOString(),
  };
}

export function formatReportAsMarkdown(report: FinancialReport): string {
  const lines = [
    `# ${report.title}`,
    `**Period:** ${report.periodLabel}`,
    `**Generated:** ${report.generatedAt}`,
    '',
    '## Summary KPIs',
    `- **Total Income:** ${report.totalIncome.toFixed(2)} ${report.currency}`,
    `- **Total Expense:** ${report.totalExpense.toFixed(2)} ${report.currency}`,
    `- **Net Savings:** ${report.netSavings.toFixed(2)} ${report.currency}`,
    `- **Savings Rate:** ${report.savingsRatePct}%`,
    `- **Transactions:** ${report.transactionCount}`,
    '',
    '## Top Spending Categories',
    '| Category | Amount | Share |',
    '| --- | ---: | ---: |',
    ...report.topCategories.map(
      (c) => `| ${c.categoryName} | ${c.amount.toFixed(2)} ${report.currency} | ${c.percentage}% |`
    ),
  ];
  return lines.join('\n');
}

export function formatReportAsHtml(report: FinancialReport): string {
  const rows = report.topCategories
    .map(
      (c) =>
        `<tr><td>${c.categoryName}</td><td style="text-align:right">${c.amount.toFixed(2)} ${report.currency}</td><td style="text-align:right">${c.percentage}%</td></tr>`
    )
    .join('');

  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><title>${report.title}</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, sans-serif; padding: 24px; color: #111; }
  .kpis { display: flex; gap: 12px; margin: 16px 0; flex-wrap: wrap; }
  .card { border: 1px solid #ddd; border-radius: 8px; padding: 12px 16px; min-width: 140px; }
  table { width: 100%; border-collapse: collapse; margin-top: 16px; }
  th, td { border-bottom: 1px solid #eee; padding: 8px; text-align: left; }
</style>
</head>
<body>
  <h1>${report.title}</h1>
  <p>Period: ${report.periodLabel}</p>
  <div class="kpis">
    <div class="card"><strong>Income</strong><div>${report.totalIncome.toFixed(2)} ${report.currency}</div></div>
    <div class="card"><strong>Expense</strong><div>${report.totalExpense.toFixed(2)} ${report.currency}</div></div>
    <div class="card"><strong>Net Savings</strong><div>${report.netSavings.toFixed(2)} ${report.currency}</div></div>
    <div class="card"><strong>Savings Rate</strong><div>${report.savingsRatePct}%</div></div>
  </div>
  <h2>Top Categories</h2>
  <table><thead><tr><th>Category</th><th style="text-align:right">Amount</th><th style="text-align:right">Share</th></tr></thead><tbody>${rows}</tbody></table>
</body>
</html>`;
}

export async function exportFinancialReport(
  report: FinancialReport,
  format: 'html' | 'md' = 'html',
): Promise<string> {
  const ext = format === 'html' ? 'html' : 'md';
  const fileName = `zerowallet-report-${Date.now()}.${ext}`;
  const path = `${RNFS.CachesDirectoryPath}/${fileName}`;
  const content = format === 'html' ? formatReportAsHtml(report) : formatReportAsMarkdown(report);
  await RNFS.writeFile(path, content, 'utf8');
  try {
    await Share.open({
      url: `file://${path}`,
      type: format === 'html' ? 'text/html' : 'text/markdown',
      filename: fileName,
      title: report.title,
      failOnCancel: false,
    });
  } finally {
    try { await RNFS.unlink(path); } catch {}
  }
  return path;
}

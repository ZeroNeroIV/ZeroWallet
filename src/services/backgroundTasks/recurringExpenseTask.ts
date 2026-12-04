/**
 * Purpose: Process recurring expenses based on scheduled occurrence dates on app open
 * 
 * Strategy:
 *   - On app open, check all active recurring expenses
 *   - If current date >= nextOccurrence date, process the expense
 *   - Only auto-process expenses with autoDeduct enabled
 *   - Handle multiple missed occurrences automatically
 *   - Update nextOccurrence date after processing
 */

import type { RecurringFrequency } from '../../types/models';

export function calculateNextOccurrence(
  frequency: RecurringFrequency,
  interval: number,
  fromDate: Date = new Date()
): number {
  const safeInterval = Math.max(1, Math.floor(interval) || 1);
  const nextDate = new Date(fromDate.getTime());

  switch (frequency) {
    case 'daily':
      nextDate.setDate(nextDate.getDate() + safeInterval);
      break;
    case 'weekly':
      nextDate.setDate(nextDate.getDate() + safeInterval * 7);
      break;
    case 'monthly': {
      const targetDay = nextDate.getDate();
      nextDate.setDate(1);
      nextDate.setMonth(nextDate.getMonth() + safeInterval);
      const daysInTargetMonth = new Date(
        nextDate.getFullYear(),
        nextDate.getMonth() + 1,
        0
      ).getDate();
      nextDate.setDate(Math.min(targetDay, daysInTargetMonth));
      break;
    }
    case 'yearly': {
      const targetDay = nextDate.getDate();
      nextDate.setDate(1);
      nextDate.setFullYear(nextDate.getFullYear() + safeInterval);
      const daysInTargetMonth = new Date(
        nextDate.getFullYear(),
        nextDate.getMonth() + 1,
        0
      ).getDate();
      nextDate.setDate(Math.min(targetDay, daysInTargetMonth));
      break;
    }
  }

  return nextDate.getTime();
}

/**
 * Purpose: Check and process all due recurring expenses on app open
 * 
 * Outputs:
 *   - Returns (Promise<{processed: number, totalAmount: number}>): Processing results
 * 
 * Side effects:
 *   - Creates expense transactions for due auto-deduct recurring expenses
 *   - Updates vault balances
 *   - Updates nextOccurrence dates
 */
export async function checkAndProcessRecurringExpenses(accountId: string): Promise<{ 
  processed: number; 
  totalAmount: number;
  expenses: Array<{name: string, amount: number, occurrences: number}>;
}> {
  console.log('[RecurringExpenseTask] Checking recurring expenses via HITL queue...');
  const { checkAndPromptHitlTasks } = await import('../hitl/hitlService');
  await checkAndPromptHitlTasks(accountId);
  return { processed: 0, totalAmount: 0, expenses: [] };
}

/**
 * Purpose: Get formatted text showing next occurrence date
 * 
 * Inputs:
 *   - nextOccurrence (number): Unix timestamp of next occurrence
 * 
 * Outputs:
 *   - Returns (string): Formatted date string
 * 
 * Side effects: None
 */
export function getNextOccurrenceDate(nextOccurrence: number): string {
  const date = new Date(nextOccurrence);
  return date.toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

/**
 * Purpose: Process subscriptions based on scheduled billing dates on app open
 * 
 * Strategy:
 *   - On app open, check all active subscriptions
 *   - If current date >= nextProcessing date, process the subscription
 *   - Handle multiple missed months automatically
 *   - Update nextProcessing date after processing
 */

export function calculateNextBillingDate(billingDay: number, fromDate: Date = new Date()): number {
  const safeBillingDay = Math.max(1, Math.min(31, Math.floor(billingDay) || 1));
  const nextDate = new Date(fromDate.getTime());
  nextDate.setDate(1);
  nextDate.setMonth(nextDate.getMonth() + 1);
  const daysInTargetMonth = new Date(
    nextDate.getFullYear(),
    nextDate.getMonth() + 1,
    0
  ).getDate();
  nextDate.setDate(Math.min(safeBillingDay, daysInTargetMonth));

  return nextDate.getTime();
}

/**
 * Purpose: Check and process all due subscriptions on app open
 * 
 * Outputs:
 *   - Returns (Promise<{processed: number, totalAmount: number}>): Processing results
 * 
 * Side effects:
 *   - Creates expense transactions for due subscriptions
 *   - Updates vault balances
 *   - Updates nextProcessing dates
 */
export async function checkAndProcessSubscriptions(accountId: string): Promise<{ 
  processed: number; 
  totalAmount: number;
  subscriptions: Array<{name: string, amount: number, cycles: number}>;
}> {
  console.log('[SubscriptionTask] Checking subscriptions via HITL queue...');
  const { checkAndPromptHitlTasks } = await import('../hitl/hitlService');
  await checkAndPromptHitlTasks(accountId);
  return { processed: 0, totalAmount: 0, subscriptions: [] };
}

/**
 * Purpose: Get formatted text showing next billing date
 * 
 * Inputs:
 *   - nextProcessing (number): Unix timestamp of next processing
 * 
 * Outputs:
 *   - Returns (string): Formatted date string
 * 
 * Side effects: None
 */
export function getNextBillingDate(nextProcessing: number): string {
  const date = new Date(nextProcessing);
  return date.toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

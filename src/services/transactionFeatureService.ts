import { TransactionRepository } from '../database/repositories/TransactionRepository';
import { SplitTransactionRepository } from '../database/repositories/SplitTransactionRepository';
import { TagRepository } from '../database/repositories/TagRepository';
import { DebtRepository } from '../database/repositories/DebtRepository';
import { MerchantRuleRepository } from '../database/repositories/MerchantRuleRepository';
import { AccountRepository } from '../database/repositories/AccountRepository';
import type {
  Transaction,
  TransactionInput,
  TransactionSplitInput,
  QuickTemplate,
  VaultType,
} from '../types/models';

function resolveVaultType(walletId?: string): VaultType {
  if (walletId === 'main' || walletId === 'savings' || walletId === 'held') {
    return walletId;
  }
  return 'main';
}

export interface EnhancedTransactionParams {
  input: TransactionInput;
  userId: string;
  splits?: Array<Omit<TransactionSplitInput, 'transactionId'>>;
  tagNames?: string[];
  reimbursableCounterparty?: string;
  reimbursableAmount?: number;
  applyMerchantAlias?: boolean;
}

export class TransactionFeatureService {
  private txRepo = new TransactionRepository();
  private splitRepo = new SplitTransactionRepository();
  private tagRepo = new TagRepository();
  private debtRepo = new DebtRepository();
  private ruleRepo = new MerchantRuleRepository();
  private accountRepo = new AccountRepository();

  async createEnhancedTransaction(params: EnhancedTransactionParams): Promise<{
    transaction: Transaction;
    debtId?: string;
  }> {
    const {
      input,
      userId,
      splits = [],
      tagNames = [],
      reimbursableCounterparty,
      reimbursableAmount,
      applyMerchantAlias = true,
    } = params;

    let finalInput: TransactionInput = { ...input };

    if (applyMerchantAlias && userId && finalInput.description) {
      const ruleMatch = await this.ruleRepo.matchDescription(userId, finalInput.description);
      if (ruleMatch) {
        finalInput.description = ruleMatch.normalizedDescription;
        if (!finalInput.categoryId) {
          finalInput.categoryId = ruleMatch.rule.categoryId;
        }
      }
    }

    let createdDebtId: string | undefined;
    if (finalInput.isReimbursable && reimbursableCounterparty?.trim()) {
      const debtAmount =
        reimbursableAmount && reimbursableAmount > 0 ? reimbursableAmount : finalInput.amount;
      const dueDate = new Date();
      dueDate.setDate(dueDate.getDate() + 30);

      const debt = await this.debtRepo.create({
        accountId: finalInput.accountId,
        type: 'lent',
        personName: reimbursableCounterparty.trim(),
        amount: Math.round(debtAmount * 1000) / 1000,
        amountPaid: 0,
        dueDate: dueDate.getTime(),
        description: `Reimbursable: ${finalInput.description || 'Shared expense'}`,
        categoryId: finalInput.categoryId,
      });
      createdDebtId = debt.id;
      finalInput.reimbursementDebtId = debt.id;
    }

    const tx = await this.txRepo.create(finalInput);

    if (splits.length > 0) {
      await this.splitRepo.replaceSplits(tx.id, tx.amount, splits);
    }

    if (tagNames.length > 0 && userId) {
      const tagIds: string[] = [];
      for (const name of tagNames) {
        const trimmed = name.trim();
        if (!trimmed) continue;
        const tag = await this.tagRepo.ensureTag(userId, trimmed);
        tagIds.push(tag.id);
      }
      if (tagIds.length > 0) {
        await this.tagRepo.setTransactionTags(tx.id, tagIds);
      }
    }

    return { transaction: tx, debtId: createdDebtId };
  }

  async logFromQuickTemplate(template: QuickTemplate): Promise<Transaction> {
    const account = await this.accountRepo.findById(template.accountId);
    const currency = account?.currency || 'USD';
    return this.txRepo.create({
      accountId: template.accountId,
      type: template.type,
      amount: template.amount,
      categoryId: template.categoryId,
      description: template.name,
      date: Date.now(),
      walletId: template.walletId || 'main',
      vaultType: resolveVaultType(template.walletId),
      currency,
    });
  }
}

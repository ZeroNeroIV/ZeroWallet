import * as dbModule from '../src/database';
import { SplitTransactionRepository } from '../src/database/repositories/SplitTransactionRepository';
import { TagRepository } from '../src/database/repositories/TagRepository';
import { MerchantRuleRepository } from '../src/database/repositories/MerchantRuleRepository';
import { QuickTemplateRepository } from '../src/database/repositories/QuickTemplateRepository';
import { SavedFilterRepository } from '../src/database/repositories/SavedFilterRepository';
import { BudgetRepository } from '../src/database/repositories/BudgetRepository';
import { TransactionFeatureService } from '../src/services/transactionFeatureService';
import { categorizeTransaction } from '../src/services/ai/categorizationService';

describe('Phase 1 — Splits, Tags, Merchant Rules, Quick Templates & Reimbursable Transactions', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('SplitTransactionRepository validates split totals and writes atomically in withTransaction', async () => {
    const repo = new SplitTransactionRepository();
    const txQueries: Array<{ sql: string; params: any[] }> = [];

    jest.spyOn(dbModule, 'withTransaction').mockImplementation(async (cb: any) => {
      return cb({
        executeSql: async (sql: string, params: any[] = []) => {
          txQueries.push({ sql, params });
          return [];
        },
      });
    });

    await expect(
      repo.replaceSplits('tx-1', 100, [
        { categoryId: 'cat-food', amount: 60 },
        { categoryId: 'cat-home', amount: 30 },
      ])
    ).rejects.toThrow('must equal transaction amount');

    const created = await repo.replaceSplits('tx-1', 100, [
      { categoryId: 'cat-food', amount: 65.5, note: 'Groceries' },
      { categoryId: 'cat-home', amount: 34.5, note: 'Soap' },
    ]);

    expect(created).toHaveLength(2);
    expect(txQueries[0].sql).toContain('DELETE FROM transaction_splits');
    expect(txQueries[1].sql).toContain('INSERT INTO transaction_splits');
    expect(txQueries[2].sql).toContain('INSERT INTO transaction_splits');
  });

  test('BudgetRepository.getCategorySpending attributes split slices without double-counting parent', async () => {
    const budgetRepo = new BudgetRepository();
    const executeSpy = jest.spyOn(dbModule, 'executeSql').mockResolvedValue([{ total: 65.5 }] as any);

    const spent = await budgetRepo.getCategorySpending('acc-1', 'cat-food', 1000, 2000);
    expect(spent).toBe(65.5);
    const [sql, params] = executeSpy.mock.calls[0];
    expect(sql).toContain('NOT EXISTS');
    expect(sql).toContain('FROM transaction_splits ts');
    expect(params).toEqual(['acc-1', 'cat-food', 1000, 2000, 'acc-1', 'cat-food', 1000, 2000]);
  });

  test('MerchantRuleRepository prioritizes exact > starts_with > contains and applies alias in categorizeTransaction', async () => {
    jest.spyOn(MerchantRuleRepository.prototype, 'findByUser').mockResolvedValue([
      {
        id: 'r-contains',
        userId: 'u-1',
        pattern: 'amzn',
        matchType: 'contains',
        aliasName: 'Amazon General',
        categoryId: 'cat-shop',
        priority: 10,
        isActive: true,
        createdAt: 1,
      },
      {
        id: 'r-exact',
        userId: 'u-1',
        pattern: 'AMZN MKTP AWS',
        matchType: 'exact',
        aliasName: 'AWS Cloud',
        categoryId: 'cat-work',
        priority: 1,
        isActive: true,
        createdAt: 2,
      },
    ]);

    const ruleRepo = new MerchantRuleRepository();
    const matched = await ruleRepo.matchDescription('u-1', 'AMZN MKTP AWS');
    expect(matched?.rule.id).toBe('r-exact');
    expect(matched?.normalizedDescription).toBe('AWS Cloud');

    const outcome = await categorizeTransaction(
      { description: 'AMZN MKTP AWS', type: 'expense' },
      {
        userId: 'u-1',
        categories: [
          {
            id: 'cat-shop',
            userId: 'u-1',
            name: 'Shopping',
            type: 'expense',
            icon: 'shopping',
            color: '#FFE66D',
            isDefault: true,
            createdAt: 1,
          },
          {
            id: 'cat-work',
            userId: 'u-1',
            name: 'Software',
            type: 'expense',
            icon: 'laptop',
            color: '#3B82F6',
            isDefault: false,
            createdAt: 1,
          },
        ],
      }
    );

    expect(outcome.kind).toBe('match');
    expect(outcome.choice.categoryId).toBe('cat-work');
    expect(outcome.choice.confidence).toBe(0.99);
  });

  test('TagRepository, QuickTemplateRepository, SavedFilterRepository, and TransactionFeatureService work end-to-end', async () => {
    const tagRepo = new TagRepository();
    const tplRepo = new QuickTemplateRepository();
    const filterRepo = new SavedFilterRepository();

    jest.spyOn(dbModule, 'executeSql').mockResolvedValue([] as any);
    jest.spyOn(dbModule, 'withTransaction').mockImplementation(async (cb: any) =>
      cb({ executeSql: async () => [] })
    );

    const tag = await tagRepo.ensureTag('u-1', '#tokyo-trip');
    expect(tag.name).toBe('tokyo-trip');

    const tpl = await tplRepo.create({
      accountId: 'acc-1',
      name: 'Morning Coffee',
      type: 'expense',
      amount: 4.5,
      categoryId: 'cat-food',
      walletId: 'main',
      icon: 'coffee',
      sortOrder: 0,
    });
    expect(tpl.amount).toBe(4.5);

    const saved = await filterRepo.create({
      accountId: 'acc-1',
      name: 'Tokyo Expenses',
      filterJson: JSON.stringify({ tagId: tag.id, type: 'expense' }),
    });
    expect(saved.name).toBe('Tokyo Expenses');

    const service = new TransactionFeatureService();
    jest.spyOn((service as any).ruleRepo, 'matchDescription').mockResolvedValue({
      rule: {
        id: 'r-1',
        userId: 'u-1',
        pattern: 'STARBUCKS',
        matchType: 'contains',
        aliasName: 'Starbucks',
        categoryId: 'cat-food',
        priority: 1,
        isActive: true,
        createdAt: 1,
      },
      normalizedDescription: 'Starbucks',
    });
    const debtCreateSpy = jest
      .spyOn((service as any).debtRepo, 'create')
      .mockResolvedValue({ id: 'debt-reimb-1' });
    const txCreateSpy = jest
      .spyOn((service as any).txRepo, 'create')
      .mockResolvedValue({ id: 'tx-100', amount: 20, accountId: 'acc-1' });
    const replaceSplitsSpy = jest
      .spyOn((service as any).splitRepo, 'replaceSplits')
      .mockResolvedValue([]);
    jest.spyOn((service as any).tagRepo, 'ensureTag').mockResolvedValue(tag);
    const setTagsSpy = jest
      .spyOn((service as any).tagRepo, 'setTransactionTags')
      .mockResolvedValue(undefined);

    const result = await service.createEnhancedTransaction({
      input: {
        accountId: 'acc-1',
        type: 'expense',
        amount: 20,
        categoryId: 'cat-food',
        description: 'STARBUCKS #1234',
        date: Date.now(),
        vaultType: 'main',
        walletId: 'main',
        currency: 'USD',
        isReimbursable: true,
      },
      userId: 'u-1',
      splits: [
        { categoryId: 'cat-food', amount: 12 },
        { categoryId: 'cat-work', amount: 8 },
      ],
      tagNames: ['tokyo-trip'],
      reimbursableCounterparty: 'Alex',
      reimbursableAmount: 10,
    });

    expect(debtCreateSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'lent',
        personName: 'Alex',
        amount: 10,
      })
    );
    expect(txCreateSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        description: 'Starbucks',
        reimbursementDebtId: 'debt-reimb-1',
      })
    );
    expect(replaceSplitsSpy).toHaveBeenCalledWith('tx-100', 20, expect.any(Array));
    expect(setTagsSpy).toHaveBeenCalledWith('tx-100', [tag.id]);
    expect(result.debtId).toBe('debt-reimb-1');
  });
});

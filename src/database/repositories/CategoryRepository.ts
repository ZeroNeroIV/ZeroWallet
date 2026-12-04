// Category Repository — extends BaseRepository
import { withTransaction } from '../index';
import { BaseRepository } from '../BaseRepository';
import type { Category, CategoryType } from '../../types/models';
import type { FieldMapping } from '../types';
import { useAccountStore } from '../../store/accountStore';

const FIELD_MAPPINGS: FieldMapping[] = [
  { field: 'userId', column: 'user_id' },
  { field: 'name', column: 'name' },
  { field: 'type', column: 'type' },
  { field: 'icon', column: 'icon' },
  { field: 'color', column: 'color' },
  { field: 'isDefault', column: 'is_default' },
];

const DEFAULT_EXPENSE_CATEGORIES = [
  { name: 'Food & Dining', icon: 'food', color: '#FF6B6B' },
  { name: 'Transportation', icon: 'car', color: '#4ECDC4' },
  { name: 'Shopping', icon: 'shopping', color: '#FFE66D' },
  { name: 'Entertainment', icon: 'movie', color: '#A8E6CF' },
  { name: 'Bills & Utilities', icon: 'receipt', color: '#FF8B94' },
  { name: 'Healthcare', icon: 'medical-bag', color: '#B4A7D6' },
  { name: 'Education', icon: 'school', color: '#89CFF0' },
  { name: 'Other', icon: 'dots-horizontal', color: '#C7CEEA' },
];

const DEFAULT_INCOME_CATEGORIES = [
  { name: 'Salary', icon: 'briefcase', color: '#06D6A0' },
  { name: 'Freelance', icon: 'laptop', color: '#118AB2' },
  { name: 'Investment', icon: 'trending-up', color: '#FFD166' },
  { name: 'Gift', icon: 'gift', color: '#EF476F' },
  { name: 'Other', icon: 'cash', color: '#26547C' },
];

export class CategoryRepository extends BaseRepository<Category> {
  protected tableName = 'categories';
  protected fieldMappings = FIELD_MAPPINGS;

  protected mapRow(row: Record<string, unknown>): Category {
    return {
      id: row.id as string,
      userId: row.user_id as string,
      name: row.name as string,
      type: row.type as CategoryType,
      icon: row.icon as string,
      color: row.color as string,
      isDefault: (row.is_default as number) === 1,
      createdAt: row.created_at as number,
    };
  }

  override async create(data: Partial<Category>): Promise<Category> {
    const created = await super.create(data);
    useAccountStore.getState().bumpDataRevision();
    return created;
  }

  override async update(id: string, updates: Partial<Category>): Promise<void> {
    await super.update(id, updates);
    useAccountStore.getState().bumpDataRevision();
  }

  async findByUser(userId: string): Promise<Category[]> {
    return this.rawQuery(
      'SELECT * FROM categories WHERE user_id = ? ORDER BY is_default DESC, name ASC',
      [userId],
    );
  }

  async findByUserAndType(userId: string, type: CategoryType): Promise<Category[]> {
    return this.rawQuery(
      'SELECT * FROM categories WHERE user_id = ? AND type = ? ORDER BY is_default DESC, name ASC',
      [userId, type],
    );
  }

  override async delete(id: string): Promise<void> {
    const category = await this.findById(id);
    if (!category) return;
    if (category.isDefault) {
      throw new Error('Cannot delete default category');
    }

    const otherRows = await this.rawQuery(
      'SELECT * FROM categories WHERE user_id = ? AND type = ? AND name = ? AND id != ? LIMIT 1',
      [category.userId, category.type, 'Other', id],
    );
    let fallbackCategory = otherRows[0];

    if (!fallbackCategory) {
      const anySameType = await this.rawQuery(
        'SELECT * FROM categories WHERE user_id = ? AND type = ? AND id != ? ORDER BY is_default DESC, created_at ASC LIMIT 1',
        [category.userId, category.type, id],
      );
      fallbackCategory = anySameType[0];
    }

    if (!fallbackCategory) {
      fallbackCategory = await this.create({
        userId: category.userId,
        name: 'Other',
        type: category.type,
        icon: category.type === 'expense' ? 'dots-horizontal' : 'cash',
        color: category.type === 'expense' ? '#C7CEEA' : '#26547C',
        isDefault: true,
      });
    }

    await withTransaction(async (tx) => {
      await tx.executeSql(
        'UPDATE transactions SET category_id = ? WHERE category_id = ?',
        [fallbackCategory.id, id],
      );
      await tx.executeSql(
        'UPDATE subscriptions SET category_id = ? WHERE category_id = ?',
        [fallbackCategory.id, id],
      );
      await tx.executeSql(
        'UPDATE recurring_expenses SET category_id = ? WHERE category_id = ?',
        [fallbackCategory.id, id],
      );
      await tx.executeSql(
        'UPDATE debts SET category_id = NULL WHERE category_id = ?',
        [id],
      );
      await tx.executeSql('DELETE FROM budgets WHERE category_id = ?', [id]);
      await tx.executeSql('DELETE FROM categories WHERE id = ?', [id]);
    });

    useAccountStore.getState().bumpDataRevision();
  }

  async findSalaryCategory(userId: string): Promise<Category | null> {
    const rows = await this.rawQuery(
      'SELECT * FROM categories WHERE user_id = ? AND type = ? AND name = ?',
      [userId, 'income', 'Salary'],
    );
    return rows[0] || null;
  }

  /**
   * Purpose: Find the user's Transfer category, creating it on demand
   *
   * Transfer transactions must point at a real category, otherwise they
   * become invisible in every list (category lookup fails). The category
   * is marked default so it cannot be deleted.
   */
  async ensureTransferCategory(userId: string, type: CategoryType): Promise<Category> {
    const rows = await this.rawQuery(
      'SELECT * FROM categories WHERE user_id = ? AND type = ? AND name = ?',
      [userId, type, 'Transfer'],
    );
    if (rows[0]) return rows[0];
    return this.create({
      userId,
      name: 'Transfer',
      type,
      icon: 'bank-transfer',
      color: '#118AB2',
      isDefault: true,
    });
  }
}

export async function createDefaultCategories(userId: string): Promise<void> {
  const repo = new CategoryRepository();
  const existing = await repo.findByUser(userId);
  const existingKeys = new Set(
    existing.map((c) => `${c.type}:${c.name.trim().toLowerCase()}`),
  );

  for (const cat of DEFAULT_EXPENSE_CATEGORIES) {
    if (!existingKeys.has(`expense:${cat.name.toLowerCase()}`)) {
      await repo.create({ ...cat, userId, type: 'expense', isDefault: true });
    }
  }
  for (const cat of DEFAULT_INCOME_CATEGORIES) {
    if (!existingKeys.has(`income:${cat.name.toLowerCase()}`)) {
      await repo.create({ ...cat, userId, type: 'income', isDefault: true });
    }
  }
}

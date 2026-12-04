// Account Repository — extends BaseRepository
import { executeSql, withTransaction } from '../index';
import { BaseRepository } from '../BaseRepository';
import type { Account } from '../../types/models';
import type { FieldMapping } from '../types';
import { useAccountStore } from '../../store/accountStore';

const FIELD_MAPPINGS: FieldMapping[] = [
  { field: 'userId', column: 'user_id' },
  { field: 'name', column: 'name' },
  { field: 'currency', column: 'currency' },
  { field: 'icon', column: 'icon' },
  { field: 'color', column: 'color' },
  { field: 'isDefault', column: 'is_default' },
  { field: 'sortOrder', column: 'sort_order' },
];

export class AccountRepository extends BaseRepository<Account> {
  protected tableName = 'accounts';
  protected fieldMappings = FIELD_MAPPINGS;

  protected mapRow(row: Record<string, unknown>): Account {
    return {
      id: row.id as string,
      userId: row.user_id as string,
      name: row.name as string,
      currency: row.currency as string,
      icon: row.icon as string,
      color: row.color as string,
      isDefault: (row.is_default as number) === 1,
      sortOrder: Number(row.sort_order ?? 0) || 0,
      createdAt: row.created_at as number,
      updatedAt: row.updated_at as number,
    };
  }

  async create(data: {
    userId: string;
    name: string;
    currency: string;
    icon: string;
    color: string;
    isDefault: boolean;
    sortOrder?: number;
  }): Promise<Account> {
    if (data.isDefault) {
      await executeSql(
        'UPDATE accounts SET is_default = 0 WHERE user_id = ?',
        [data.userId],
      );
    }

    const id = await this.insert(data as unknown as Record<string, unknown>);
    return (await this.findById(id)) as Account;
  }

  async findByUser(userId: string): Promise<Account[]> {
    return this.rawQuery(
      'SELECT * FROM accounts WHERE user_id = ? ORDER BY sort_order ASC, is_default DESC, created_at ASC',
      [userId],
    );
  }

  async findDefaultByUser(userId: string): Promise<Account | null> {
    const rows = await this.rawQuery(
      'SELECT * FROM accounts WHERE user_id = ? AND is_default = 1',
      [userId],
    );
    if (rows.length > 0) return rows[0];
    const all = await this.findByUser(userId);
    return all[0] || null;
  }

  async update(id: string, updates: Partial<Account>): Promise<void> {
    if (updates.isDefault) {
      const account = await this.findById(id);
      if (account) {
        await executeSql(
          'UPDATE accounts SET is_default = 0 WHERE user_id = ? AND id != ?',
          [account.userId, id],
        );
      }
    }
    await super.update(id, updates);
  }

  async reorderAccounts(userId: string, orderedAccountIds: string[]): Promise<void> {
    if (orderedAccountIds.length === 0) return;
    const now = Date.now();
    await withTransaction(async () => {
      for (let i = 0; i < orderedAccountIds.length; i++) {
        await executeSql(
          'UPDATE accounts SET sort_order = ?, updated_at = ? WHERE id = ? AND user_id = ?',
          [i, now, orderedAccountIds[i], userId],
        );
      }
    });
    useAccountStore.getState().bumpDataRevision();
  }
}

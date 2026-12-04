import { v4 as uuidv4 } from 'uuid';
import { executeSql } from '../index';
import type { SavedFilter, SavedFilterInput } from '../../types/models';
import { useAccountStore } from '../../store/accountStore';

export class SavedFilterRepository {
  private mapRow(row: Record<string, unknown>): SavedFilter {
    return {
      id: row.id as string,
      accountId: row.account_id as string,
      name: row.name as string,
      filterJson: row.filter_json as string,
      createdAt: Number(row.created_at ?? 0) || 0,
    };
  }

  async findByAccount(accountId: string): Promise<SavedFilter[]> {
    const rows = await executeSql<Record<string, unknown>>(
      'SELECT * FROM saved_filters WHERE account_id = ? ORDER BY created_at DESC',
      [accountId]
    );
    return rows.map((r) => this.mapRow(r));
  }

  async create(input: SavedFilterInput): Promise<SavedFilter> {
    if (!input.name.trim()) {
      throw new Error('Saved filter name cannot be empty');
    }
    const id = uuidv4();
    const now = Date.now();
    await executeSql(
      'INSERT INTO saved_filters (id, account_id, name, filter_json, created_at) VALUES (?, ?, ?, ?, ?)',
      [id, input.accountId, input.name.trim(), input.filterJson, now]
    );
    useAccountStore.getState().bumpDataRevision();
    return {
      id,
      accountId: input.accountId,
      name: input.name.trim(),
      filterJson: input.filterJson,
      createdAt: now,
    };
  }

  async delete(id: string): Promise<void> {
    await executeSql('DELETE FROM saved_filters WHERE id = ?', [id]);
    useAccountStore.getState().bumpDataRevision();
  }
}

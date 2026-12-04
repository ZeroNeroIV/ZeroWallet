import { v4 as uuidv4 } from 'uuid';
import { executeSql, withTransaction } from '../index';
import type { Tag } from '../../types/models';
import { useAccountStore } from '../../store/accountStore';

export class TagRepository {
  private mapRow(row: Record<string, unknown>): Tag {
    return {
      id: row.id as string,
      userId: row.user_id as string,
      name: row.name as string,
      color: (row.color as string) || '#3B82F6',
      createdAt: Number(row.created_at ?? 0) || 0,
    };
  }

  async findByUser(userId: string): Promise<Tag[]> {
    const rows = await executeSql<Record<string, unknown>>(
      'SELECT * FROM tags WHERE user_id = ? ORDER BY name ASC',
      [userId]
    );
    return rows.map((r) => this.mapRow(r));
  }

  async ensureTag(userId: string, rawName: string, color: string = '#3B82F6'): Promise<Tag> {
    const normalized = rawName.trim().replace(/^#/, '');
    if (!normalized) {
      throw new Error('Tag name cannot be empty');
    }

    const existing = await executeSql<Record<string, unknown>>(
      'SELECT * FROM tags WHERE user_id = ? AND LOWER(name) = LOWER(?) LIMIT 1',
      [userId, normalized]
    );
    if (existing.length > 0) {
      return this.mapRow(existing[0]);
    }

    const id = uuidv4();
    const now = Date.now();
    await executeSql(
      'INSERT INTO tags (id, user_id, name, color, created_at) VALUES (?, ?, ?, ?, ?)',
      [id, userId, normalized, color, now]
    );
    useAccountStore.getState().bumpDataRevision();
    return { id, userId, name: normalized, color, createdAt: now };
  }

  async getTagsForTransaction(transactionId: string): Promise<Tag[]> {
    const rows = await executeSql<Record<string, unknown>>(
      `SELECT t.* FROM tags t
       INNER JOIN transaction_tags tt ON tt.tag_id = t.id
       WHERE tt.transaction_id = ?
       ORDER BY t.name ASC`,
      [transactionId]
    );
    return rows.map((r) => this.mapRow(r));
  }

  async setTransactionTags(transactionId: string, tagIds: string[]): Promise<void> {
    const uniqueIds = Array.from(new Set(tagIds.filter(Boolean)));
    await withTransaction(async (tx) => {
      await tx.executeSql('DELETE FROM transaction_tags WHERE transaction_id = ?', [transactionId]);
      for (const tagId of uniqueIds) {
        await tx.executeSql(
          'INSERT INTO transaction_tags (transaction_id, tag_id) VALUES (?, ?)',
          [transactionId, tagId]
        );
      }
    });
    useAccountStore.getState().bumpDataRevision();
  }

  async getTransactionIdsByTag(tagId: string): Promise<string[]> {
    const rows = await executeSql<{ transaction_id: string }>(
      'SELECT transaction_id FROM transaction_tags WHERE tag_id = ?',
      [tagId]
    );
    return rows.map((r) => r.transaction_id);
  }

  async delete(id: string): Promise<void> {
    await executeSql('DELETE FROM tags WHERE id = ?', [id]);
    useAccountStore.getState().bumpDataRevision();
  }
}

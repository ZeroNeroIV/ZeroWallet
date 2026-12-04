import { v4 as uuidv4 } from 'uuid';
import { executeSql } from '../index';
import type { QuickTemplate, QuickTemplateInput } from '../../types/models';
import { useAccountStore } from '../../store/accountStore';

export class QuickTemplateRepository {
  private mapRow(row: Record<string, unknown>): QuickTemplate {
    return {
      id: row.id as string,
      accountId: row.account_id as string,
      name: row.name as string,
      type: (row.type as QuickTemplate['type']) || 'expense',
      amount: Number(row.amount ?? 0) || 0,
      categoryId: row.category_id as string,
      walletId: (row.wallet_id as string) || 'main',
      icon: (row.icon as string) || 'flash',
      sortOrder: Number(row.sort_order ?? 0) || 0,
      createdAt: Number(row.created_at ?? 0) || 0,
    };
  }

  async findByAccount(accountId: string): Promise<QuickTemplate[]> {
    const rows = await executeSql<Record<string, unknown>>(
      'SELECT * FROM quick_templates WHERE account_id = ? ORDER BY sort_order ASC, created_at DESC',
      [accountId]
    );
    return rows.map((r) => this.mapRow(r));
  }

  async create(input: QuickTemplateInput): Promise<QuickTemplate> {
    if (!input.name.trim()) {
      throw new Error('Template name cannot be empty');
    }
    if (!Number.isFinite(input.amount) || input.amount <= 0) {
      throw new Error('Template amount must be greater than zero');
    }
    const id = uuidv4();
    const now = Date.now();
    await executeSql(
      `INSERT INTO quick_templates (id, account_id, name, type, amount, category_id, wallet_id, icon, sort_order, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        input.accountId,
        input.name.trim(),
        input.type,
        Math.round(input.amount * 1000) / 1000,
        input.categoryId,
        input.walletId || 'main',
        input.icon || 'flash',
        input.sortOrder ?? 0,
        now,
      ]
    );
    useAccountStore.getState().bumpDataRevision();
    return {
      ...input,
      id,
      name: input.name.trim(),
      amount: Math.round(input.amount * 1000) / 1000,
      walletId: input.walletId || 'main',
      icon: input.icon || 'flash',
      createdAt: now,
    };
  }

  async delete(id: string): Promise<void> {
    await executeSql('DELETE FROM quick_templates WHERE id = ?', [id]);
    useAccountStore.getState().bumpDataRevision();
  }
}

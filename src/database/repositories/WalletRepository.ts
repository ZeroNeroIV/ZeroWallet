// Wallet Repository — extends BaseRepository
import { v4 as uuidv4 } from 'uuid';
import { executeSql, withTransaction } from '../index';
import { BaseRepository } from '../BaseRepository';
import type { Wallet } from '../../types/models';
import type { FieldMapping } from '../types';
import { WALLET_META } from '../../utils/wallets';
import { VAULT_TYPE_VALUES } from '../../domain/vault/VaultType';
import { roundMoney } from '../../utils/balanceCalculator';
import { useAccountStore } from '../../store/accountStore';

const FIELD_MAPPINGS: FieldMapping[] = [
  { field: 'accountId', column: 'account_id' },
  { field: 'name', column: 'name' },
  { field: 'icon', column: 'icon' },
  { field: 'color', column: 'color' },
  { field: 'isDefault', column: 'is_default' },
  { field: 'sortOrder', column: 'sort_order' },
];

export class WalletRepository extends BaseRepository<Wallet> {
  protected tableName = 'wallets';
  protected fieldMappings = FIELD_MAPPINGS;

  protected mapRow(row: Record<string, unknown>): Wallet {
    const rawDefault = row.is_default;
    const isDefault =
      rawDefault === 1 ||
      rawDefault === true ||
      rawDefault === '1' ||
      String(rawDefault).toLowerCase() === 'true';

    return {
      id: row.id as string,
      accountId: row.account_id as string,
      name: row.name as string,
      icon: row.icon as string,
      color: row.color as string,
      isDefault,
      sortOrder: Number(row.sort_order ?? 0) || 0,
      createdAt: Number(row.created_at ?? 0) || 0,
      updatedAt: Number(row.updated_at ?? 0) || 0,
    };
  }

  async findByAccount(accountId: string): Promise<Wallet[]> {
    return this.rawQuery(
      'SELECT * FROM wallets WHERE account_id = ? ORDER BY sort_order ASC, created_at ASC',
      [accountId],
    );
  }

  async findByAccountAndId(accountId: string, id: string): Promise<Wallet | null> {
    const rows = await this.rawQuery(
      'SELECT * FROM wallets WHERE account_id = ? AND id = ? LIMIT 1',
      [accountId, id],
    );
    return rows[0] ?? null;
  }

  override async findById(id: string, accountId?: string): Promise<Wallet | null> {
    if (accountId) {
      return this.findByAccountAndId(accountId, id);
    }
    const rows = await this.rawQuery('SELECT * FROM wallets WHERE id = ? LIMIT 1', [id]);
    return rows[0] ?? null;
  }

  override async create(data: Partial<Wallet> & { id?: string }): Promise<Wallet> {
    const accountId = data.accountId;
    if (!accountId) {
      throw new Error('accountId is required to create a wallet');
    }
    const id = data.id || slugWalletId(data.name || 'wallet');
    const now = Date.now();
    const name = data.name || 'Wallet';
    const icon = data.icon || 'wallet';
    const color = data.color || '#007AFF';
    const isDefault = data.isDefault ? 1 : 0;
    const sortOrder = data.sortOrder ?? 0;
    const createdAt = data.createdAt || now;
    const updatedAt = data.updatedAt || now;

    await executeSql(
      `INSERT INTO wallets (id, account_id, name, icon, color, is_default, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id, account_id) DO UPDATE SET
         name = excluded.name,
         icon = excluded.icon,
         color = excluded.color,
         sort_order = excluded.sort_order,
         updated_at = excluded.updated_at`,
      [id, accountId, name, icon, color, isDefault, sortOrder, createdAt, updatedAt]
    );

    useAccountStore.getState().bumpDataRevision();
    const created = await this.findByAccountAndId(accountId, id);
    return created!;
  }

  override async update(id: string, updates: Partial<Wallet>, accountId?: string): Promise<void> {
    const accId = accountId ?? updates.accountId;
    const flat = updates as Record<string, unknown>;
    const updateValues: Record<string, unknown> = {};

    for (const mapping of this.fieldMappings) {
      if (flat[mapping.field] !== undefined) {
        updateValues[mapping.column] = this.normalizeValue(flat[mapping.field]);
      }
    }

    if (Object.keys(updateValues).length === 0) return;
    updateValues.updated_at = Date.now();

    const qb = this.createQuery().update(updateValues).where('id', id);
    if (accId) {
      qb.where('account_id', accId);
    }
    await qb.execute();
    useAccountStore.getState().bumpDataRevision();
  }

  override async delete(id: string, accountId?: string, reassignToWalletId?: string): Promise<void> {
    if (accountId) {
      const allWallets = await this.findByAccount(accountId);
      if (allWallets.length <= 1) {
        throw new Error('Cannot delete your only remaining wallet. An account must have at least one wallet.');
      }
    }

    if (reassignToWalletId && reassignToWalletId === id) {
      throw new Error('Destination wallet must be different from the wallet being deleted.');
    }

    if (!reassignToWalletId) {
      const usage = await this.getWalletUsage(id, accountId);
      const totalUsage = usage.transactions + usage.subscriptions + usage.recurring;
      if (totalUsage > 0) {
        throw new Error('Cannot delete a wallet that has transactions or subscriptions without reassigning them.');
      }
    }

    const existing = accountId
      ? await this.findByAccountAndId(accountId, id)
      : await this.findById(id);
    const wasDefault = Boolean(existing?.isDefault);
    const targetAccountId = accountId ?? existing?.accountId;

    await withTransaction(async (tx) => {
      if (reassignToWalletId) {
        if (targetAccountId) {
          await tx.executeSql(
            'UPDATE transactions SET vault_type = ? WHERE vault_type = ? AND account_id = ?',
            [reassignToWalletId, id, targetAccountId]
          );
          await tx.executeSql(
            'UPDATE transactions SET wallet_id = ? WHERE wallet_id = ? AND account_id = ?',
            [reassignToWalletId, id, targetAccountId]
          );
          await tx.executeSql(
            'UPDATE transactions SET destination_wallet_id = ? WHERE destination_wallet_id = ? AND account_id = ?',
            [reassignToWalletId, id, targetAccountId]
          );
          await tx.executeSql(
            'UPDATE subscriptions SET vault_type = ? WHERE vault_type = ? AND account_id = ?',
            [reassignToWalletId, id, targetAccountId]
          );
          await tx.executeSql(
            'UPDATE recurring_expenses SET vault_type = ? WHERE vault_type = ? AND account_id = ?',
            [reassignToWalletId, id, targetAccountId]
          );
          try {
            await tx.executeSql(
              'UPDATE recurring_transactions SET wallet_id = ? WHERE wallet_id = ? AND account_id = ?',
              [reassignToWalletId, id, targetAccountId]
            );
            await tx.executeSql(
              'UPDATE recurring_transactions SET destination_wallet_id = ? WHERE destination_wallet_id = ? AND account_id = ?',
              [reassignToWalletId, id, targetAccountId]
            );
          } catch (rtErr) {
            console.warn('[WalletRepository] recurring_transactions reassign notice:', rtErr);
          }
        } else {
          await tx.executeSql('UPDATE transactions SET vault_type = ? WHERE vault_type = ?', [reassignToWalletId, id]);
          await tx.executeSql('UPDATE transactions SET wallet_id = ? WHERE wallet_id = ?', [reassignToWalletId, id]);
          await tx.executeSql('UPDATE transactions SET destination_wallet_id = ? WHERE destination_wallet_id = ?', [reassignToWalletId, id]);
          await tx.executeSql('UPDATE subscriptions SET vault_type = ? WHERE vault_type = ?', [reassignToWalletId, id]);
          await tx.executeSql('UPDATE recurring_expenses SET vault_type = ? WHERE vault_type = ?', [reassignToWalletId, id]);
          try {
            await tx.executeSql('UPDATE recurring_transactions SET wallet_id = ? WHERE wallet_id = ?', [reassignToWalletId, id]);
            await tx.executeSql('UPDATE recurring_transactions SET destination_wallet_id = ? WHERE destination_wallet_id = ?', [reassignToWalletId, id]);
          } catch (rtErr) {
            console.warn('[WalletRepository] recurring_transactions reassign notice:', rtErr);
          }
        }
      }

      if (targetAccountId) {
        await tx.executeSql('DELETE FROM wallets WHERE id = ? AND account_id = ?', [id, targetAccountId]);
      } else {
        await tx.executeSql('DELETE FROM wallets WHERE id = ?', [id]);
      }

      if (wasDefault && targetAccountId) {
        if (reassignToWalletId) {
          await tx.executeSql(
            'UPDATE wallets SET is_default = 1, updated_at = ? WHERE id = ? AND account_id = ?',
            [Date.now(), reassignToWalletId, targetAccountId]
          );
        } else {
          const remaining = await tx.executeSql<{ id: string }>(
            'SELECT id FROM wallets WHERE account_id = ? ORDER BY sort_order ASC, created_at ASC LIMIT 1',
            [targetAccountId]
          );
          if (remaining[0]?.id) {
            await tx.executeSql(
              'UPDATE wallets SET is_default = 1, updated_at = ? WHERE id = ? AND account_id = ?',
              [Date.now(), remaining[0].id, targetAccountId]
            );
          }
        }
      }
    });

    useAccountStore.getState().bumpDataRevision();
  }

  async countTransactions(walletId: string, accountId?: string): Promise<number> {
    const sql = accountId
      ? 'SELECT COUNT(*) as count FROM transactions WHERE (vault_type = ? OR wallet_id = ? OR destination_wallet_id = ?) AND account_id = ?'
      : 'SELECT COUNT(*) as count FROM transactions WHERE (vault_type = ? OR wallet_id = ? OR destination_wallet_id = ?)';
    const params = accountId ? [walletId, walletId, walletId, accountId] : [walletId, walletId, walletId];
    const rows = await executeSql<{ count: number }>(sql, params);
    return rows[0]?.count ?? 0;
  }

  async countSubscriptions(walletId: string, accountId?: string): Promise<number> {
    const sql = accountId
      ? 'SELECT COUNT(*) as count FROM subscriptions WHERE vault_type = ? AND account_id = ?'
      : 'SELECT COUNT(*) as count FROM subscriptions WHERE vault_type = ?';
    const params = accountId ? [walletId, accountId] : [walletId];
    const rows = await executeSql<{ count: number }>(sql, params);
    return rows[0]?.count ?? 0;
  }

  async countRecurring(walletId: string, accountId?: string): Promise<number> {
    const legacySql = accountId
      ? 'SELECT COUNT(*) as count FROM recurring_expenses WHERE vault_type = ? AND account_id = ?'
      : 'SELECT COUNT(*) as count FROM recurring_expenses WHERE vault_type = ?';
    const legacyParams = accountId ? [walletId, accountId] : [walletId];
    const legacyRows = await executeSql<{ count: number }>(legacySql, legacyParams);
    let total = legacyRows[0]?.count ?? 0;

    try {
      const unifiedSql = accountId
        ? 'SELECT COUNT(*) as count FROM recurring_transactions WHERE (wallet_id = ? OR destination_wallet_id = ?) AND account_id = ?'
        : 'SELECT COUNT(*) as count FROM recurring_transactions WHERE (wallet_id = ? OR destination_wallet_id = ?)';
      const unifiedParams = accountId ? [walletId, walletId, accountId] : [walletId, walletId];
      const unifiedRows = await executeSql<{ count: number }>(unifiedSql, unifiedParams);
      total += unifiedRows[0]?.count ?? 0;
    } catch (rtErr) {
      console.warn('[WalletRepository] recurring_transactions count notice:', rtErr);
    }

    return total;
  }

  async getWalletUsage(walletId: string, accountId?: string): Promise<{ transactions: number; subscriptions: number; recurring: number }> {
    const [transactions, subscriptions, recurring] = await Promise.all([
      this.countTransactions(walletId, accountId),
      this.countSubscriptions(walletId, accountId),
      this.countRecurring(walletId, accountId),
    ]);
    return { transactions, subscriptions, recurring };
  }

  /**
   * Purpose: Atomically update the sort_order of all wallets in an account.
   */
  async reorderWallets(accountId: string, orderedIds: string[]): Promise<void> {
    await withTransaction(async (tx) => {
      const now = Date.now();
      for (let i = 0; i < orderedIds.length; i++) {
        await tx.executeSql(
          'UPDATE wallets SET sort_order = ?, updated_at = ? WHERE id = ? AND account_id = ?;',
          [i, now, orderedIds[i], accountId]
        );
      }
    });
    useAccountStore.getState().bumpDataRevision();
  }

  /**
   * Purpose: Seed initial starter wallets for an account on initial creation.
   * If the account already has wallets (even if the user deleted some starter wallets),
   * do not resurrect deleted wallets.
   */
  async ensureDefaultWallets(accountId: string): Promise<Wallet[]> {
    const existing = await this.findByAccount(accountId);
    if (existing.length > 0) {
      return existing;
    }
    const now = Date.now();
    let orderIndex = 0;
    for (const key of VAULT_TYPE_VALUES) {
      const meta = WALLET_META[key as keyof typeof WALLET_META];
      if (!meta) continue;
      await executeSql(
        `INSERT OR IGNORE INTO wallets (id, account_id, name, icon, color, is_default, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [key, accountId, meta.name, meta.icon, meta.color, key === 'main' ? 1 : 0, orderIndex++, now, now]
      );
    }
    return this.findByAccount(accountId);
  }

  /**
   * Purpose: Calculate mathematically pure derived balances for all wallets
   * directly from the transactions ledger without mutable state.
   */
  async getDerivedBalances(accountId: string): Promise<Record<string, number>> {
    const rows = await executeSql<{
      wallet_id: string;
      inflow: number;
      outflow: number;
    }>(
      `SELECT
         w.id as wallet_id,
         COALESCE(SUM(CASE
           WHEN t.type = 'income' AND COALESCE(NULLIF(t.wallet_id, ''), t.vault_type, 'main') = w.id
             THEN COALESCE(t.converted_amount, t.amount)
           WHEN t.type = 'transfer' AND t.destination_wallet_id = w.id
             THEN COALESCE(t.converted_amount, t.amount)
           ELSE 0
         END), 0) as inflow,
         COALESCE(SUM(CASE
           WHEN t.type = 'expense' AND COALESCE(NULLIF(t.wallet_id, ''), t.vault_type, 'main') = w.id
             THEN COALESCE(t.converted_amount, t.amount)
           WHEN t.type = 'transfer' AND COALESCE(NULLIF(t.wallet_id, ''), t.vault_type, 'main') = w.id
             THEN COALESCE(t.converted_amount, t.amount)
           ELSE 0
         END), 0) as outflow
       FROM wallets w
       LEFT JOIN transactions t ON (
         COALESCE(NULLIF(t.wallet_id, ''), t.vault_type, 'main') = w.id
         OR (t.type = 'transfer' AND t.destination_wallet_id = w.id)
       ) AND t.account_id = w.account_id
       WHERE w.account_id = ?
       GROUP BY w.id`,
      [accountId]
    );

    const result: Record<string, number> = {};
    for (const r of rows) {
      const net = (Number(r.inflow) || 0) - (Number(r.outflow) || 0);
      result[r.wallet_id] = roundMoney(net);
    }
    return result;
  }
}

let slugSequence = 0;

/**
 * Purpose: Build a slug-based id for a user-created wallet.
 * Slugs keep ids (and therefore balance keys) readable and URL-safe.
 */
export function slugWalletId(name: string): string {
  const slug =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 24) || 'wallet';
  slugSequence = (slugSequence + 1) % 1679616;
  const seq = slugSequence.toString(36);
  const entropy = `${Math.random().toString(36).slice(2, 6)}${uuidv4().replace(/-/g, '').slice(0, 4)}`;
  const suffix = `${Date.now().toString(36).slice(-4)}${seq}${entropy}`;
  return `w_${slug}-${suffix}`;
}

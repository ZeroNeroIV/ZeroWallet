/**
 * Database Self-Healing and Backward Compatibility Migration Service
 *
 * Automatically detects, repairs, and converts legacy or corrupted data
 * into the latest schema and domain formats:
 * 1. Rescues orphaned transactions/subscriptions/debts by linking them to valid categories.
 * 2. Normalizes legacy vault types ('investment', 'cash', 'bills', null, etc.) to 7-wallet keys.
 * 3. Ensures the 7 built-in wallets exist in the wallets table for all accounts.
 * 4. Fixes null or missing transaction fields (currency, converted_amount).
 * 5. Cleans up broken foreign key references before foreign_keys = ON is enforced.
 * 6. Resynchronizes MMKV account store balances from verified transaction history.
 */

import type SQLite from 'react-native-sqlite-storage';
import { v4 as uuidv4 } from 'uuid';
import { VAULT_TYPE_VALUES } from '../domain/vault/VaultType';
import { WALLET_META } from '../utils/wallets';
import { calculateVaultBalances } from '../utils/balanceCalculator';
import { useAccountStore } from '../store/accountStore';
import { useAuthStore } from '../store/authStore';
import type { Transaction } from '../types/models';

export async function healDatabase(database: SQLite.SQLiteDatabase): Promise<void> {
  console.log('[DataHealer] Starting database self-healing pass...');

  try {
    // 1. Ensure basic account/user integrity
    await healUsersAndAccounts(database);

    // 2. Heal categories and orphaned foreign keys
    await healCategoriesAndReferences(database);

    // 3. Heal wallets and normalize vault types
    await healWalletsAndVaultTypes(database);

    // 4. Heal transactions fields
    await healTransactionsData(database);

    // 5. Clean up orphaned child rows
    await cleanOrphanedRows(database);

    // 6. Resynchronize in-memory/MMKV balances from true transaction history
    await resyncBalancesFromTransactions(database);

    console.log('[DataHealer] Database self-healing pass completed successfully');
  } catch (error) {
    console.error('[DataHealer] Error during self-healing pass (non-fatal):', error);
  }
}

/**
 * Ensures existing accounts have a corresponding user and at least one default account.
 */
async function healUsersAndAccounts(database: SQLite.SQLiteDatabase): Promise<void> {
  try {
    const [userRows] = await database.executeSql('SELECT id FROM users LIMIT 1');
    let fallbackUserId = userRows.rows.length > 0 ? userRows.rows.item(0).id : null;

    if (!fallbackUserId) {
      fallbackUserId = uuidv4();
      const now = Date.now();
      await database.executeSql(
        `INSERT OR IGNORE INTO users (id, email, password_hash, name, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [fallbackUserId, 'user@zerowallet.local', '', 'Default User', now, now]
      );
    }

    // Link any accounts with null/empty user_id to the fallback user
    await database.executeSql(
      'UPDATE accounts SET user_id = ? WHERE user_id IS NULL OR user_id = ?',
      [fallbackUserId, '']
    );

    // If no account exists, create a default account
    const [accountRows] = await database.executeSql('SELECT id FROM accounts LIMIT 1');
    if (accountRows.rows.length === 0) {
      const defaultAccountId = uuidv4();
      const now = Date.now();
      await database.executeSql(
        `INSERT OR IGNORE INTO accounts (id, user_id, name, currency, icon, color, is_default, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`,
        [defaultAccountId, fallbackUserId, 'Main Wallet', 'USD', 'wallet', '#007AFF', now, now]
      );
      useAuthStore.getState().switchAccount(defaultAccountId);
      useAccountStore.getState().setCurrentAccountId(defaultAccountId);
    }
  } catch (err) {
    console.warn('[DataHealer] healUsersAndAccounts warning:', err);
  }
}

/**
 * Ensures all transactions, subscriptions, recurring expenses, and debts
 * point to valid categories so foreign key constraints are 100% satisfied.
 */
async function healCategoriesAndReferences(database: SQLite.SQLiteDatabase): Promise<void> {
  try {
    const now = Date.now();

    // Normalize legacy category icons
    await database.executeSql(
      "UPDATE categories SET icon = 'shopping' WHERE icon = 'shopping-bag'"
    );

    // Find all distinct users with accounts
    const [userRows] = await database.executeSql('SELECT DISTINCT id FROM users');
    const userIds: string[] = [];
    for (let i = 0; i < userRows.rows.length; i++) {
      userIds.push(userRows.rows.item(i).id);
    }

    // Ensure each user has fallback "General" categories for both expense and income
    const userExpenseFallbackMap: Record<string, string> = {};
    const userIncomeFallbackMap: Record<string, string> = {};

    for (const userId of userIds) {
      const [expRows] = await database.executeSql(
        `SELECT id FROM categories WHERE user_id = ? AND type = 'expense' LIMIT 1`,
        [userId]
      );
      if (expRows.rows.length > 0) {
        userExpenseFallbackMap[userId] = expRows.rows.item(0).id;
      } else {
        const newCatId = uuidv4();
        await database.executeSql(
          `INSERT OR IGNORE INTO categories (id, user_id, name, type, icon, color, is_default, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`,
          [newCatId, userId, 'General', 'expense', 'tag', '#607D8B', now, now]
        );
        userExpenseFallbackMap[userId] = newCatId;
      }

      const [incRows] = await database.executeSql(
        `SELECT id FROM categories WHERE user_id = ? AND type = 'income' LIMIT 1`,
        [userId]
      );
      if (incRows.rows.length > 0) {
        userIncomeFallbackMap[userId] = incRows.rows.item(0).id;
      } else {
        const newIncCatId = uuidv4();
        await database.executeSql(
          `INSERT OR IGNORE INTO categories (id, user_id, name, type, icon, color, is_default, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`,
          [newIncCatId, userId, 'General', 'income', 'tag', '#4CAF50', now, now]
        );
        userIncomeFallbackMap[userId] = newIncCatId;
      }
    }

    // Default system fallback categories if user map doesn't catch it
    const defaultUserId = userIds[0] || 'default_user';
    const systemExpenseFallbackCatId = userExpenseFallbackMap[defaultUserId] || uuidv4();
    if (!userExpenseFallbackMap[defaultUserId]) {
      await database.executeSql(
        `INSERT OR IGNORE INTO categories (id, user_id, name, type, icon, color, is_default, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`,
        [systemExpenseFallbackCatId, defaultUserId, 'General', 'expense', 'tag', '#607D8B', now, now]
      );
    }

    const systemIncomeFallbackCatId = userIncomeFallbackMap[defaultUserId] || uuidv4();
    if (!userIncomeFallbackMap[defaultUserId]) {
      await database.executeSql(
        `INSERT OR IGNORE INTO categories (id, user_id, name, type, icon, color, is_default, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`,
        [systemIncomeFallbackCatId, defaultUserId, 'General', 'income', 'tag', '#4CAF50', now, now]
      );
    }

    // Heal orphaned transactions: re-link missing/NULL category_id to type-appropriate fallback category
    const [orphanedTx] = await database.executeSql(`
      SELECT t.id, a.user_id, t.type
      FROM transactions t
      LEFT JOIN accounts a ON t.account_id = a.id
      WHERE t.category_id IS NULL OR t.category_id = '' OR t.category_id NOT IN (SELECT id FROM categories)
    `);

    for (let i = 0; i < orphanedTx.rows.length; i++) {
      const row = orphanedTx.rows.item(i);
      const targetCatId =
        row.type === 'income'
          ? userIncomeFallbackMap[row.user_id] || systemIncomeFallbackCatId
          : userExpenseFallbackMap[row.user_id] || systemExpenseFallbackCatId;
      await database.executeSql('UPDATE transactions SET category_id = ? WHERE id = ?', [
        targetCatId,
        row.id,
      ]);
    }

    // Heal orphaned subscriptions
    const [orphanedSubs] = await database.executeSql(`
      SELECT s.id, a.user_id
      FROM subscriptions s
      LEFT JOIN accounts a ON s.account_id = a.id
      WHERE s.category_id IS NULL OR s.category_id = '' OR s.category_id NOT IN (SELECT id FROM categories)
    `);

    for (let i = 0; i < orphanedSubs.rows.length; i++) {
      const row = orphanedSubs.rows.item(i);
      const targetCatId = userExpenseFallbackMap[row.user_id] || systemExpenseFallbackCatId;
      await database.executeSql('UPDATE subscriptions SET category_id = ? WHERE id = ?', [
        targetCatId,
        row.id,
      ]);
    }

    // Heal orphaned recurring expenses
    const [orphanedRec] = await database.executeSql(`
      SELECT r.id, a.user_id
      FROM recurring_expenses r
      LEFT JOIN accounts a ON r.account_id = a.id
      WHERE r.category_id IS NULL OR r.category_id = '' OR r.category_id NOT IN (SELECT id FROM categories)
    `);

    for (let i = 0; i < orphanedRec.rows.length; i++) {
      const row = orphanedRec.rows.item(i);
      const targetCatId = userExpenseFallbackMap[row.user_id] || systemExpenseFallbackCatId;
      await database.executeSql('UPDATE recurring_expenses SET category_id = ? WHERE id = ?', [
        targetCatId,
        row.id,
      ]);
    }

    // Heal orphaned unified recurring_transactions
    try {
      const [orphanedRt] = await database.executeSql(`
        SELECT rt.id, a.user_id, rt.type
        FROM recurring_transactions rt
        LEFT JOIN accounts a ON rt.account_id = a.id
        WHERE rt.category_id IS NULL OR rt.category_id = '' OR rt.category_id NOT IN (SELECT id FROM categories)
      `);

      for (let i = 0; i < orphanedRt.rows.length; i++) {
        const row = orphanedRt.rows.item(i);
        const targetCatId =
          row.type === 'income'
            ? userIncomeFallbackMap[row.user_id] || systemIncomeFallbackCatId
            : userExpenseFallbackMap[row.user_id] || systemExpenseFallbackCatId;
        await database.executeSql('UPDATE recurring_transactions SET category_id = ? WHERE id = ?', [
          targetCatId,
          row.id,
        ]);
      }
    } catch (rtErr) {
      console.warn('[DataHealer] recurring_transactions category heal notice:', rtErr);
    }

    // Heal orphaned budgets without violating UNIQUE(account_id, category_id)
    try {
      const [orphanedBudgets] = await database.executeSql(`
        SELECT b.id, b.account_id, a.user_id
        FROM budgets b
        LEFT JOIN accounts a ON b.account_id = a.id
        WHERE b.category_id IS NULL OR b.category_id = '' OR b.category_id NOT IN (SELECT id FROM categories)
      `);

      for (let i = 0; i < orphanedBudgets.rows.length; i++) {
        const row = orphanedBudgets.rows.item(i);
        const targetCatId = userExpenseFallbackMap[row.user_id] || systemExpenseFallbackCatId;
        const [existingBudget] = await database.executeSql(
          'SELECT id FROM budgets WHERE account_id = ? AND category_id = ? AND id != ?',
          [row.account_id, targetCatId, row.id]
        );
        if (existingBudget.rows.length > 0) {
          await database.executeSql('DELETE FROM budgets WHERE id = ?', [row.id]);
        } else {
          await database.executeSql('UPDATE budgets SET category_id = ? WHERE id = ?', [
            targetCatId,
            row.id,
          ]);
        }
      }
    } catch (budgetErr) {
      console.warn('[DataHealer] budgets category heal notice:', budgetErr);
    }

    // Heal orphaned debts: set category_id to NULL
    await database.executeSql(`
      UPDATE debts
      SET category_id = NULL
      WHERE category_id IS NOT NULL AND category_id NOT IN (SELECT id FROM categories)
    `);
  } catch (err) {
    console.warn('[DataHealer] healCategoriesAndReferences warning:', err);
  }
}

export function formatWalletName(vaultKey: string): string {
  if (!vaultKey) return 'Wallet';
  const meta = WALLET_META[vaultKey as keyof typeof WALLET_META];
  if (meta?.name) return meta.name;

  let clean = vaultKey.startsWith('w_') ? vaultKey.slice(2) : vaultKey;
  clean = clean.replace(/-[a-z0-9]{4}$/i, '');
  clean = clean.replace(/[-_]+/g, ' ').trim();
  return (
    clean
      .split(' ')
      .filter(Boolean)
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
      .join(' ') || 'Wallet'
  );
}

/**
 * Normalizes legacy vault types in all relevant tables and ensures built-in wallets exist.
 */
async function healWalletsAndVaultTypes(database: SQLite.SQLiteDatabase): Promise<void> {
  try {
    const now = Date.now();

    // 1. Ensure initial starter wallets exist ONLY for accounts that have 0 wallets.
    // Never resurrect deleted starter wallets if the account already has active wallets!
    const [accRows] = await database.executeSql('SELECT id FROM accounts');
    for (let i = 0; i < accRows.rows.length; i++) {
      const accountId = accRows.rows.item(i).id;
      const [countRows] = await database.executeSql(
        'SELECT COUNT(*) as count FROM wallets WHERE account_id = ?',
        [accountId]
      );
      const count = countRows?.rows?.item(0)?.count ?? 0;
      if (count === 0) {
        for (const key of VAULT_TYPE_VALUES) {
          const meta = WALLET_META[key as keyof typeof WALLET_META];
          if (!meta) continue;
          await database.executeSql(
            `INSERT OR IGNORE INTO wallets (id, account_id, name, icon, color, is_default, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, 1, ?, ?)`,
            [key, accountId, meta.name, meta.icon, meta.color, now, now]
          );
        }
      }
    }

    // 2. Normalize legacy or alias vault/wallet IDs across transactions and recurring tables
    const normalizations: [string[], string][] = [
      [['investment', 'invest', 'spending', 'general', 'MAIN'], 'main'],
      [['recurring', 'bills', 'HELD'], 'held'],
      [['SAVINGS'], 'savings'],
      [['emergency_fund', 'emergency-fund', 'EMERGENCY'], 'emergency'],
      [['cash', 'PHYSICAL'], 'physical'],
      [['credit', 'debit', 'credit_card', 'credit-card', 'CARD'], 'card'],
      [['SALARY'], 'salary'],
    ];

    for (const [legacyValues, targetKey] of normalizations) {
      const placeholders = legacyValues.map(() => '?').join(', ');
      await database.executeSql(
        `UPDATE transactions SET vault_type = ? WHERE vault_type IN (${placeholders})`,
        [targetKey, ...legacyValues]
      );
      await database.executeSql(
        `UPDATE transactions SET wallet_id = ? WHERE wallet_id IN (${placeholders})`,
        [targetKey, ...legacyValues]
      );
      await database.executeSql(
        `UPDATE transactions SET destination_wallet_id = ? WHERE destination_wallet_id IN (${placeholders})`,
        [targetKey, ...legacyValues]
      );
      await database.executeSql(
        `UPDATE subscriptions SET vault_type = ? WHERE vault_type IN (${placeholders})`,
        [targetKey, ...legacyValues]
      );
      await database.executeSql(
        `UPDATE recurring_expenses SET vault_type = ? WHERE vault_type IN (${placeholders})`,
        [targetKey, ...legacyValues]
      );
      try {
        await database.executeSql(
          `UPDATE recurring_transactions SET wallet_id = ? WHERE wallet_id IN (${placeholders})`,
          [targetKey, ...legacyValues]
        );
        await database.executeSql(
          `UPDATE recurring_transactions SET destination_wallet_id = ? WHERE destination_wallet_id IN (${placeholders})`,
          [targetKey, ...legacyValues]
        );
      } catch (rtErr) {
        console.warn('[DataHealer] recurring_transactions alias heal notice:', rtErr);
      }
    }

    // Default any NULL or empty vault_type / wallet_id to 'main' (do NOT fill destination_wallet_id)
    await database.executeSql(
      "UPDATE transactions SET vault_type = 'main' WHERE vault_type IS NULL OR vault_type = ''"
    );
    await database.executeSql(
      "UPDATE transactions SET wallet_id = COALESCE(NULLIF(vault_type, ''), 'main') WHERE wallet_id IS NULL OR wallet_id = ''"
    );
    await database.executeSql(
      "UPDATE subscriptions SET vault_type = 'main' WHERE vault_type IS NULL OR vault_type = ''"
    );
    await database.executeSql(
      "UPDATE recurring_expenses SET vault_type = 'main' WHERE vault_type IS NULL OR vault_type = ''"
    );
    try {
      await database.executeSql(
        "UPDATE recurring_transactions SET wallet_id = 'main' WHERE wallet_id IS NULL OR wallet_id = ''"
      );
    } catch (rtDefaultErr) {
      console.warn('[DataHealer] recurring_transactions wallet_id default notice:', rtDefaultErr);
    }

    // 3. Register any custom or missing wallet IDs used across transactions and recurring tables
    const missingCandidates: Array<{ walletId: string; accountId: string }> = [];
    const [missingRows] = await database.executeSql(`
      SELECT DISTINCT t.vault_type AS wallet_id, t.account_id
      FROM transactions t
      WHERE t.vault_type IS NOT NULL AND t.vault_type != '' AND NOT EXISTS (
        SELECT 1 FROM wallets w WHERE w.id = t.vault_type AND w.account_id = t.account_id
      )
      UNION
      SELECT DISTINCT t.wallet_id AS wallet_id, t.account_id
      FROM transactions t
      WHERE t.wallet_id IS NOT NULL AND t.wallet_id != '' AND NOT EXISTS (
        SELECT 1 FROM wallets w WHERE w.id = t.wallet_id AND w.account_id = t.account_id
      )
      UNION
      SELECT DISTINCT t.destination_wallet_id AS wallet_id, t.account_id
      FROM transactions t
      WHERE t.destination_wallet_id IS NOT NULL AND t.destination_wallet_id != '' AND NOT EXISTS (
        SELECT 1 FROM wallets w WHERE w.id = t.destination_wallet_id AND w.account_id = t.account_id
      )
      UNION
      SELECT DISTINCT s.vault_type AS wallet_id, s.account_id
      FROM subscriptions s
      WHERE s.vault_type IS NOT NULL AND s.vault_type != '' AND NOT EXISTS (
        SELECT 1 FROM wallets w WHERE w.id = s.vault_type AND w.account_id = s.account_id
      )
      UNION
      SELECT DISTINCT r.vault_type AS wallet_id, r.account_id
      FROM recurring_expenses r
      WHERE r.vault_type IS NOT NULL AND r.vault_type != '' AND NOT EXISTS (
        SELECT 1 FROM wallets w WHERE w.id = r.vault_type AND w.account_id = r.account_id
      )
    `);

    for (let i = 0; i < missingRows.rows.length; i++) {
      const row = missingRows.rows.item(i);
      if (row.wallet_id && row.account_id) {
        missingCandidates.push({ walletId: row.wallet_id, accountId: row.account_id });
      }
    }

    try {
      const [missingRtRows] = await database.executeSql(`
        SELECT DISTINCT rt.wallet_id AS wallet_id, rt.account_id
        FROM recurring_transactions rt
        WHERE rt.account_id IS NOT NULL AND rt.account_id != ''
          AND rt.wallet_id IS NOT NULL AND rt.wallet_id != ''
          AND NOT EXISTS (
            SELECT 1 FROM wallets w WHERE w.id = rt.wallet_id AND w.account_id = rt.account_id
          )
        UNION
        SELECT DISTINCT rt.destination_wallet_id AS wallet_id, rt.account_id
        FROM recurring_transactions rt
        WHERE rt.account_id IS NOT NULL AND rt.account_id != ''
          AND rt.destination_wallet_id IS NOT NULL AND rt.destination_wallet_id != ''
          AND NOT EXISTS (
            SELECT 1 FROM wallets w WHERE w.id = rt.destination_wallet_id AND w.account_id = rt.account_id
          )
      `);
      for (let i = 0; i < missingRtRows.rows.length; i++) {
        const row = missingRtRows.rows.item(i);
        if (row.wallet_id && row.account_id) {
          missingCandidates.push({ walletId: row.wallet_id, accountId: row.account_id });
        }
      }
    } catch (rtMissingErr) {
      console.warn('[DataHealer] recurring_transactions missing wallets notice:', rtMissingErr);
    }

    const seenWallets = new Set<string>();
    for (const { walletId, accountId } of missingCandidates) {
      const dedupeKey = `${accountId}:${walletId}`;
      if (seenWallets.has(dedupeKey)) continue;
      seenWallets.add(dedupeKey);

      const meta = WALLET_META[walletId as keyof typeof WALLET_META];
      const isBuiltIn = !!meta;
      const name = isBuiltIn ? meta.name : formatWalletName(walletId);
      const icon = isBuiltIn ? meta.icon : 'wallet';
      const color = isBuiltIn ? meta.color : '#007AFF';
      await database.executeSql(
        `INSERT OR IGNORE INTO wallets (id, account_id, name, icon, color, is_default, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [walletId, accountId, name, icon, color, isBuiltIn ? 1 : 0, now, now]
      );
    }
  } catch (err) {
    console.warn('[DataHealer] healWalletsAndVaultTypes warning:', err);
  }
}

/**
 * Normalizes missing or NULL transaction columns.
 */
async function healTransactionsData(database: SQLite.SQLiteDatabase): Promise<void> {
  try {
    // Fill missing currencies
    await database.executeSql(
      "UPDATE transactions SET currency = 'USD' WHERE currency IS NULL OR currency = ''"
    );

    // Fill missing converted_amount
    await database.executeSql(
      'UPDATE transactions SET converted_amount = amount WHERE converted_amount IS NULL'
    );

    // Synchronize wallet_id and vault_type only where the counterpart column is empty
    await database.executeSql(
      "UPDATE transactions SET vault_type = wallet_id WHERE (vault_type IS NULL OR vault_type = '') AND wallet_id IS NOT NULL AND wallet_id != ''"
    );
    await database.executeSql(
      "UPDATE transactions SET wallet_id = vault_type WHERE (wallet_id IS NULL OR wallet_id = '') AND vault_type IS NOT NULL AND vault_type != ''"
    );
  } catch (err) {
    console.warn('[DataHealer] healTransactionsData warning:', err);
  }
}

/**
 * Removes dangling child rows whose parents were deleted in earlier versions.
 */
async function cleanOrphanedRows(database: SQLite.SQLiteDatabase): Promise<void> {
  try {
    await database.executeSql(
      'DELETE FROM transaction_images WHERE transaction_id NOT IN (SELECT id FROM transactions)'
    );

    const accountOwnedTables = [
      'transactions',
      'budgets',
      'goals',
      'debts',
      'wallets',
      'subscriptions',
      'recurring_expenses',
      'recurring_transactions',
    ];
    for (const table of accountOwnedTables) {
      try {
        await database.executeSql(
          `DELETE FROM ${table} WHERE account_id IS NOT NULL AND account_id NOT IN (SELECT id FROM accounts)`
        );
      } catch (err) {
        console.warn(`[DataHealer] cleanOrphanedRows skipped table ${table}:`, err);
      }
    }
  } catch (err) {
    console.warn('[DataHealer] cleanOrphanedRows warning:', err);
  }
}

/**
 * Recalculates accurate vault balances from verified transactions for every account
 * and updates Zustand / MMKV accountStore so users never see zero or NaN balances.
 */
async function resyncBalancesFromTransactions(database: SQLite.SQLiteDatabase): Promise<void> {
  try {
    const [accRows] = await database.executeSql('SELECT id, is_default FROM accounts');
    const accountStore = useAccountStore.getState();
    const authStore = useAuthStore.getState();

    let defaultAccountId: string | null = null;

    for (let i = 0; i < accRows.rows.length; i++) {
      const acc = accRows.rows.item(i);
      if (acc.is_default === 1 || !defaultAccountId) {
        defaultAccountId = acc.id;
      }

      // Query transactions for this account
      const [txRows] = await database.executeSql(
        'SELECT * FROM transactions WHERE account_id = ?',
        [acc.id]
      );

      const transactions: Transaction[] = [];
      for (let j = 0; j < txRows.rows.length; j++) {
        const r = txRows.rows.item(j);
        transactions.push({
          id: r.id,
          accountId: r.account_id,
          type: r.type,
          amount: Number(r.amount) || 0,
          categoryId: r.category_id,
          description: r.description,
          date: Number(r.date) || 0,
          vaultType: r.wallet_id || r.vault_type,
          walletId: r.wallet_id || r.vault_type,
          destinationWalletId: r.destination_wallet_id || undefined,
          isRecurring: r.is_recurring === 1,
          currency: r.currency || 'USD',
          convertedAmount:
            r.converted_amount !== null && r.converted_amount !== undefined
              ? Number(r.converted_amount)
              : Number(r.amount) || 0,
          createdAt: Number(r.created_at) || 0,
          updatedAt: Number(r.updated_at) || 0,
        });
      }

      const calculated = calculateVaultBalances(transactions);
      accountStore.replaceBalance(acc.id, calculated);
    }

    // Ensure active accountId is set in both stores
    if (!accountStore.currentAccountId && defaultAccountId) {
      accountStore.setCurrentAccountId(defaultAccountId);
    }
    if (!authStore.currentAccountId && defaultAccountId) {
      authStore.switchAccount(defaultAccountId);
    }
  } catch (err) {
    console.warn('[DataHealer] resyncBalancesFromTransactions warning:', err);
  }
}

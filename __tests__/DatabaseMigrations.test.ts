import { migration_v15 } from '../src/database/migrations';

interface SqlRecord {
  sql: string;
  params: unknown[];
}

function makeRows(items: Record<string, unknown>[]) {
  return {
    rows: {
      length: items.length,
      item: (index: number) => items[index],
    },
    rowsAffected: 0,
  };
}

function createMigrationMockDb(options?: {
  txImagesSql?: string;
  txSql?: string;
  rtColumns?: string[];
}) {
  const executed: SqlRecord[] = [];
  const rtColumns = options?.rtColumns ?? [
    'id',
    'title',
    'amount',
    'type',
    'frequency',
    'wallet_id',
    'destination_wallet_id',
    'category_id',
    'next_run_date',
    'is_active',
  ];

  const txImagesSql =
    options?.txImagesSql ??
    'CREATE TABLE transaction_images (id TEXT PRIMARY KEY, transaction_id TEXT NOT NULL, image_path TEXT NOT NULL, created_at INTEGER NOT NULL, FOREIGN KEY (transaction_id) REFERENCES "transactions_backup"(id) ON DELETE CASCADE)';

  const txSql =
    options?.txSql ??
    "CREATE TABLE transactions (id TEXT PRIMARY KEY, account_id TEXT NOT NULL, category_id TEXT NOT NULL, amount REAL NOT NULL, type TEXT NOT NULL CHECK(type IN ('income', 'expense')), description TEXT, date INTEGER NOT NULL, vault_type TEXT NOT NULL DEFAULT 'main', wallet_id TEXT DEFAULT 'main', destination_wallet_id TEXT, is_recurring INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)";

  const executeSql = jest.fn(async (sql: string, params: unknown[] = []) => {
    executed.push({ sql: sql.trim(), params });
    const normalized = sql.trim().replace(/\s+/g, ' ');

    if (
      normalized.includes("type = 'table'") &&
      normalized.includes("name = 'transaction_images'")
    ) {
      return [makeRows([{ sql: txImagesSql }])];
    }

    if (
      normalized.includes("type = 'index'") &&
      normalized.includes("tbl_name = 'transaction_images'")
    ) {
      return [
        makeRows([
          { sql: 'CREATE INDEX idx_tx_images_tx ON transaction_images(transaction_id)' },
        ]),
      ];
    }

    if (normalized === 'PRAGMA table_info(transaction_images);') {
      return [
        makeRows([
          { name: 'id' },
          { name: 'transaction_id' },
          { name: 'image_path' },
          { name: 'created_at' },
        ]),
      ];
    }

    if (
      normalized.includes("type = 'table'") &&
      normalized.includes("name = 'transactions'")
    ) {
      return [makeRows([{ sql: txSql }])];
    }

    if (
      normalized.includes("type = 'index'") &&
      normalized.includes("tbl_name = 'transactions'")
    ) {
      return [
        makeRows([
          { sql: 'CREATE INDEX idx_transactions_account ON transactions(account_id)' },
        ]),
      ];
    }

    if (normalized === 'PRAGMA table_info(transactions);') {
      return [
        makeRows([
          { name: 'id' },
          { name: 'account_id' },
          { name: 'category_id' },
          { name: 'amount' },
          { name: 'type' },
          { name: 'description' },
          { name: 'date' },
          { name: 'vault_type' },
          { name: 'wallet_id' },
          { name: 'destination_wallet_id' },
          { name: 'is_recurring' },
          { name: 'created_at' },
          { name: 'updated_at' },
        ]),
      ];
    }

    if (normalized === 'PRAGMA table_info(accounts);') {
      return [makeRows([{ name: 'id' }, { name: 'is_default' }])];
    }
    if (normalized === 'PRAGMA table_info(categories);') {
      return [makeRows([{ name: 'id' }, { name: 'is_default' }])];
    }
    if (normalized === 'PRAGMA table_info(goals);') {
      return [makeRows([{ name: 'id' }, { name: 'is_completed' }])];
    }
    if (normalized === 'PRAGMA table_info(wallets);') {
      return [makeRows([{ name: 'id' }, { name: 'is_default' }])];
    }
    if (normalized === 'PRAGMA table_info(budgets);') {
      return [makeRows([{ name: 'id' }, { name: 'account_id' }, { name: 'category_id' }, { name: 'rollover' }])];
    }
    if (normalized === 'PRAGMA table_info(recurring_transactions);') {
      return [makeRows(rtColumns.map((name) => ({ name })))];
    }

    if (normalized.includes("type = 'table'")) {
      return [makeRows([{ name: 'existing_table' }])];
    }

    return [makeRows([])];
  });

  return { db: { executeSql } as any, executed, executeSql };
}

describe('migration_v15', () => {
  it('repairs broken "transactions_backup" FK on transaction_images', async () => {
    const { db, executed } = createMigrationMockDb({
      txSql:
        "CREATE TABLE transactions (id TEXT PRIMARY KEY, type TEXT CHECK(type IN ('income', 'expense', 'transfer')))",
    });

    await migration_v15(db);

    const createNewImg = executed.find((r) =>
      r.sql.includes('CREATE TABLE transaction_images_new')
    );
    expect(createNewImg).toBeDefined();
    expect(createNewImg?.sql).toContain('REFERENCES transactions(id)');
    expect(createNewImg?.sql).not.toContain('transactions_backup');

    expect(
      executed.some((r) => r.sql.includes('INSERT INTO transaction_images_new'))
    ).toBe(true);
    expect(
      executed.some((r) =>
        r.sql.includes('ALTER TABLE transaction_images RENAME TO transaction_images_backup')
      )
    ).toBe(true);
    expect(
      executed.some((r) =>
        r.sql.includes('ALTER TABLE transaction_images_new RENAME TO transaction_images')
      )
    ).toBe(true);
    expect(
      executed.some((r) => r.sql.includes('DROP TABLE IF EXISTS transaction_images_backup'))
    ).toBe(true);
    expect(
      executed.some((r) =>
        r.sql.includes(
          'CREATE INDEX IF NOT EXISTS idx_tx_images_tx ON transaction_images(transaction_id)'
        )
      )
    ).toBe(true);
  });

  it('widens transactions.type CHECK to allow transfer and recreates standard indexes', async () => {
    const { db, executed } = createMigrationMockDb({
      txImagesSql:
        'CREATE TABLE transaction_images (id TEXT PRIMARY KEY, transaction_id TEXT REFERENCES transactions(id))',
    });

    await migration_v15(db);

    const createNewTx = executed.find((r) => r.sql.includes('CREATE TABLE transactions_new'));
    expect(createNewTx).toBeDefined();
    expect(createNewTx?.sql).toContain("CHECK(type IN ('income', 'expense', 'transfer'))");

    expect(
      executed.some((r) => r.sql.includes('ALTER TABLE transactions RENAME TO transactions_backup'))
    ).toBe(true);
    expect(
      executed.some((r) => r.sql.includes('ALTER TABLE transactions_new RENAME TO transactions'))
    ).toBe(true);
    expect(
      executed.some((r) => r.sql.includes('CREATE INDEX IF NOT EXISTS idx_tx_account_date'))
    ).toBe(true);
    expect(
      executed.some((r) => r.sql.includes('CREATE INDEX IF NOT EXISTS idx_tx_account_vault'))
    ).toBe(true);
    expect(
      executed.some((r) => r.sql.includes('CREATE INDEX IF NOT EXISTS idx_tx_category'))
    ).toBe(true);
    expect(executed.some((r) => r.sql.includes('CREATE INDEX IF NOT EXISTS idx_tx_date'))).toBe(
      true
    );
    expect(
      executed.some((r) => r.sql.includes('CREATE INDEX IF NOT EXISTS idx_tx_account_wallet'))
    ).toBe(true);
  });

  it('normalizes text booleans across all 6 boolean tables', async () => {
    const { db, executed } = createMigrationMockDb({
      txImagesSql:
        'CREATE TABLE transaction_images (id TEXT PRIMARY KEY, transaction_id TEXT REFERENCES transactions(id))',
      txSql:
        "CREATE TABLE transactions (id TEXT PRIMARY KEY, type TEXT CHECK(type IN ('income', 'expense', 'transfer')))",
    });

    await migration_v15(db);

    const expectedPairs: Array<[string, string]> = [
      ['accounts', 'is_default'],
      ['categories', 'is_default'],
      ['transactions', 'is_recurring'],
      ['goals', 'is_completed'],
      ['wallets', 'is_default'],
      ['budgets', 'rollover'],
    ];

    for (const [table, column] of expectedPairs) {
      const normalized = executed.some(
        (r) =>
          r.sql.includes(`UPDATE ${table}`) &&
          r.sql.includes(`SET ${column} = CASE`) &&
          r.sql.includes(`WHERE typeof(${column}) = 'text'`)
      );
      expect(normalized).toBe(true);
    }
  });

  it('adds recurring_transactions.account_id, backfills it, and creates its index', async () => {
    const { db, executed } = createMigrationMockDb({
      txImagesSql:
        'CREATE TABLE transaction_images (id TEXT PRIMARY KEY, transaction_id TEXT REFERENCES transactions(id))',
      txSql:
        "CREATE TABLE transactions (id TEXT PRIMARY KEY, type TEXT CHECK(type IN ('income', 'expense', 'transfer')))",
    });

    await migration_v15(db);

    expect(
      executed.some((r) => r.sql === 'ALTER TABLE recurring_transactions ADD COLUMN account_id TEXT;')
    ).toBe(true);
    expect(
      executed.some(
        (r) =>
          r.sql.includes('UPDATE recurring_transactions') && r.sql.includes('FROM subscriptions s')
      )
    ).toBe(true);
    expect(
      executed.some(
        (r) =>
          r.sql.includes('UPDATE recurring_transactions') &&
          r.sql.includes('FROM recurring_expenses re')
      )
    ).toBe(true);
    expect(
      executed.some(
        (r) => r.sql.includes('UPDATE recurring_transactions') && r.sql.includes('FROM wallets w')
      )
    ).toBe(true);
    expect(
      executed.some(
        (r) => r.sql.includes('UPDATE recurring_transactions') && r.sql.includes('FROM accounts')
      )
    ).toBe(true);
    expect(
      executed.some((r) =>
        r.sql.includes(
          'CREATE INDEX IF NOT EXISTS idx_recurring_tx_account ON recurring_transactions(account_id)'
        )
      )
    ).toBe(true);
  });

  it('does not re-add account_id if it already exists, and deduplicates budgets', async () => {
    const { db, executed } = createMigrationMockDb({
      txImagesSql:
        'CREATE TABLE transaction_images (id TEXT PRIMARY KEY, transaction_id TEXT REFERENCES transactions(id))',
      txSql:
        "CREATE TABLE transactions (id TEXT PRIMARY KEY, type TEXT CHECK(type IN ('income', 'expense', 'transfer')))",
      rtColumns: ['id', 'account_id', 'wallet_id', 'title'],
    });

    await migration_v15(db);

    expect(
      executed.some((r) => r.sql.includes('ALTER TABLE recurring_transactions ADD COLUMN account_id'))
    ).toBe(false);
    expect(executed.some((r) => r.sql.includes('DELETE FROM budgets'))).toBe(true);
    expect(
      executed.some((r) =>
        r.sql.includes(
          'CREATE UNIQUE INDEX IF NOT EXISTS idx_budgets_account_category ON budgets(account_id, category_id)'
        )
      )
    ).toBe(true);
  });
});

describe('deleteAllUserData', () => {
  it('deletes all 12 user tables including recurring_transactions and budgets', async () => {
    const executedSqls: string[] = [];

    jest.resetModules();
    jest.doMock('react-native-sqlite-storage', () => ({
      __esModule: true,
      default: {
        DEBUG: jest.fn(),
        enablePromise: jest.fn(),
        openDatabase: jest.fn(async () => ({
          executeSql: jest.fn(async (sql: string) => {
            const normalized = sql.trim().replace(/\s+/g, ' ');
            executedSqls.push(normalized);
            if (normalized.startsWith('PRAGMA user_version')) {
              return [makeRows([{ user_version: 15 }])];
            }
            if (normalized.includes('COUNT(*)')) {
              return [makeRows([{ count: 1 }])];
            }
            if (normalized.includes('sqlite_master') && normalized.includes("type = 'table'")) {
              return [makeRows([{ name: 'users' }])];
            }
            return [makeRows([])];
          }),
          transaction: jest.fn(async (cb: (tx: any) => Promise<void>) => {
            await cb({
              executeSql: jest.fn(async (sql: string) => {
                executedSqls.push(sql.trim().replace(/\s+/g, ' '));
                return [makeRows([])];
              }),
            });
          }),
          close: jest.fn(async () => undefined),
        })),
      },
    }));

    const dbModule = require('../src/database/index');
    await dbModule.initDatabase();
    executedSqls.length = 0;

    await dbModule.deleteAllUserData();

    const expectedDeletes = [
      'DELETE FROM transaction_images;',
      'DELETE FROM transactions;',
      'DELETE FROM subscriptions;',
      'DELETE FROM recurring_expenses;',
      'DELETE FROM recurring_transactions;',
      'DELETE FROM budgets;',
      'DELETE FROM goals;',
      'DELETE FROM debts;',
      'DELETE FROM wallets;',
      'DELETE FROM categories;',
      'DELETE FROM accounts;',
      'DELETE FROM users;',
    ];

    for (const stmt of expectedDeletes) {
      expect(executedSqls).toContain(stmt);
    }

    await dbModule.closeDatabase();
  });
});

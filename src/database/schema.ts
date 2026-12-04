// SQLite Database Schema Definitions

export const SCHEMA_VERSION = 18;

// All wallet keys allowed in vault_type columns (v6+)
export const VAULT_TYPE_CHECK = `('main', 'savings', 'held', 'salary', 'emergency', 'card', 'physical')`;

// ============================================
// Table Creation SQL
// ============================================

export const CREATE_USERS_TABLE = `
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    name TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
`;

export const CREATE_ACCOUNTS_TABLE = `
  CREATE TABLE IF NOT EXISTS accounts (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    name TEXT NOT NULL,
    currency TEXT NOT NULL DEFAULT 'USD',
    icon TEXT NOT NULL,
    color TEXT NOT NULL,
    is_default INTEGER NOT NULL DEFAULT 0,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );
`;

export const CREATE_CATEGORIES_TABLE = `
  CREATE TABLE IF NOT EXISTS categories (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    name TEXT NOT NULL,
    type TEXT NOT NULL CHECK(type IN ('income', 'expense')),
    icon TEXT NOT NULL,
    color TEXT NOT NULL,
    is_default INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );
`;

export const CREATE_TRANSACTIONS_TABLE = `
  CREATE TABLE IF NOT EXISTS transactions (
    id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL,
    type TEXT NOT NULL CHECK(type IN ('income', 'expense', 'transfer')),
    amount REAL NOT NULL,
    category_id TEXT NOT NULL,
    description TEXT,
    date INTEGER NOT NULL,
    vault_type TEXT NOT NULL,
    wallet_id TEXT,
    destination_wallet_id TEXT,
    is_recurring INTEGER NOT NULL DEFAULT 0,
    recurring_expense_id TEXT,
    subscription_id TEXT,
    image_path TEXT,
    currency TEXT NOT NULL DEFAULT 'USD',
    original_amount REAL,
    exchange_rate REAL,
    converted_amount REAL,
    is_reimbursable INTEGER NOT NULL DEFAULT 0,
    reimbursement_debt_id TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE,
    FOREIGN KEY (category_id) REFERENCES categories(id)
  );
`;

export const CREATE_SUBSCRIPTIONS_TABLE = `
  CREATE TABLE IF NOT EXISTS subscriptions (
    id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL,
    name TEXT NOT NULL,
    amount REAL NOT NULL,
    category_id TEXT NOT NULL,
    billing_day INTEGER NOT NULL CHECK(billing_day >= 1 AND billing_day <= 31),
    is_active INTEGER NOT NULL DEFAULT 1,
    vault_type TEXT NOT NULL,
    start_date INTEGER,
    end_date INTEGER,
    last_processed INTEGER,
    next_processing INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE,
    FOREIGN KEY (category_id) REFERENCES categories(id)
  );
`;

export const CREATE_RECURRING_EXPENSES_TABLE = `
  CREATE TABLE IF NOT EXISTS recurring_expenses (
    id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL,
    name TEXT NOT NULL,
    amount REAL NOT NULL,
    category_id TEXT NOT NULL,
    frequency TEXT NOT NULL CHECK(frequency IN ('daily', 'weekly', 'monthly', 'yearly')),
    interval INTEGER NOT NULL DEFAULT 1,
    next_occurrence INTEGER NOT NULL,
    vault_type TEXT NOT NULL,
    start_date INTEGER,
    end_date INTEGER,
    is_active INTEGER NOT NULL DEFAULT 1,
    auto_deduct INTEGER NOT NULL DEFAULT 1,
    last_processed INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE,
    FOREIGN KEY (category_id) REFERENCES categories(id)
  );
`;

export const CREATE_RECURRING_TRANSACTIONS_TABLE = `
  CREATE TABLE IF NOT EXISTS recurring_transactions (
    id TEXT PRIMARY KEY,
    account_id TEXT,
    wallet_id TEXT NOT NULL,
    destination_wallet_id TEXT,
    name TEXT NOT NULL,
    type TEXT NOT NULL CHECK(type IN ('expense', 'income', 'transfer')),
    amount REAL NOT NULL,
    category_id TEXT,
    frequency_unit TEXT NOT NULL CHECK(frequency_unit IN ('day', 'week', 'month', 'year')),
    frequency_interval INTEGER NOT NULL DEFAULT 1,
    billing_day INTEGER,
    start_date INTEGER,
    end_date INTEGER,
    next_run_date INTEGER NOT NULL,
    last_run_date INTEGER,
    auto_deduct INTEGER NOT NULL DEFAULT 1,
    reminder_days_before INTEGER NOT NULL DEFAULT 1,
    is_subscription INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
  );
`;

export const CREATE_GOALS_TABLE = `
  CREATE TABLE IF NOT EXISTS goals (
    id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL,
    name TEXT NOT NULL,
    target_amount REAL,
    current_amount REAL NOT NULL DEFAULT 0,
    funding_source TEXT NOT NULL CHECK(funding_source IN ('main', 'savings', 'both')),
    icon TEXT NOT NULL,
    color TEXT NOT NULL,
    is_completed INTEGER NOT NULL DEFAULT 0,
    completed_at INTEGER,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
  );
`;

export const CREATE_TRANSACTION_IMAGES_TABLE = `
  CREATE TABLE IF NOT EXISTS transaction_images (
    id TEXT PRIMARY KEY,
    transaction_id TEXT NOT NULL,
    image_path TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    FOREIGN KEY (transaction_id) REFERENCES transactions(id) ON DELETE CASCADE
  );
`;

export const CREATE_WALLETS_TABLE = `
  CREATE TABLE IF NOT EXISTS wallets (
    id TEXT NOT NULL,
    account_id TEXT NOT NULL,
    name TEXT NOT NULL,
    icon TEXT NOT NULL,
    color TEXT NOT NULL,
    is_default INTEGER NOT NULL DEFAULT 0,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (id, account_id),
    FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
  );
`;

export const CREATE_DEBTS_TABLE = `
  CREATE TABLE IF NOT EXISTS debts (
    id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL,
    type TEXT NOT NULL CHECK(type IN ('lent', 'borrowed')),
    person_name TEXT NOT NULL,
    amount REAL NOT NULL,
    amount_paid REAL NOT NULL DEFAULT 0,
    due_date INTEGER NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('pending', 'partial', 'paid')),
    description TEXT,
    category_id TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE,
    FOREIGN KEY (category_id) REFERENCES categories(id)
  );
`;

export const CREATE_BUDGETS_TABLE = `
  CREATE TABLE IF NOT EXISTS budgets (
    id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL,
    category_id TEXT NOT NULL,
    amount REAL NOT NULL,
    period TEXT NOT NULL DEFAULT 'monthly' CHECK(period IN ('monthly', 'weekly', 'yearly')),
    rollover INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE,
    FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE CASCADE
  );
`;

// ============================================
// Indexes for Performance
// ============================================

export const CREATE_INDEXES = [
  // Transactions indexes (most queried table)
  'CREATE INDEX IF NOT EXISTS idx_transactions_account ON transactions(account_id);',
  'CREATE INDEX IF NOT EXISTS idx_transactions_date ON transactions(date);',
  'CREATE INDEX IF NOT EXISTS idx_transactions_category ON transactions(category_id);',
  'CREATE INDEX IF NOT EXISTS idx_transactions_type ON transactions(type);',
  'CREATE INDEX IF NOT EXISTS idx_transactions_vault ON transactions(vault_type);',

  // Accounts indexes
  'CREATE INDEX IF NOT EXISTS idx_accounts_user ON accounts(user_id);',

  // Categories indexes
  'CREATE INDEX IF NOT EXISTS idx_categories_user ON categories(user_id);',
  'CREATE INDEX IF NOT EXISTS idx_categories_type ON categories(type);',

  // Subscriptions indexes
  'CREATE INDEX IF NOT EXISTS idx_subscriptions_account ON subscriptions(account_id);',
  'CREATE INDEX IF NOT EXISTS idx_subscriptions_active ON subscriptions(is_active);',

  // Recurring expenses indexes
  'CREATE INDEX IF NOT EXISTS idx_recurring_account ON recurring_expenses(account_id);',
  'CREATE INDEX IF NOT EXISTS idx_recurring_active ON recurring_expenses(is_active);',

  // Goals indexes
  'CREATE INDEX IF NOT EXISTS idx_goals_account ON goals(account_id);',
  'CREATE INDEX IF NOT EXISTS idx_goals_completed ON goals(is_completed);',

  // Transaction images indexes
  'CREATE INDEX IF NOT EXISTS idx_tx_images_tx ON transaction_images(transaction_id);',

  // Debts indexes
  'CREATE INDEX IF NOT EXISTS idx_debts_account ON debts(account_id);',
  'CREATE INDEX IF NOT EXISTS idx_debts_status ON debts(status);',
  'CREATE INDEX IF NOT EXISTS idx_debts_due_date ON debts(due_date);',
  'CREATE INDEX IF NOT EXISTS idx_debts_type ON debts(type);',

  // Wallets indexes
  'CREATE INDEX IF NOT EXISTS idx_wallets_account ON wallets(account_id);',

  // Budgets indexes
  'CREATE INDEX IF NOT EXISTS idx_budgets_account ON budgets(account_id);',
  'CREATE INDEX IF NOT EXISTS idx_budgets_category ON budgets(category_id);',
  'CREATE UNIQUE INDEX IF NOT EXISTS idx_budgets_account_category ON budgets(account_id, category_id);',

  // Unified Recurring Transactions indexes
  'CREATE INDEX IF NOT EXISTS idx_recurring_tx_account ON recurring_transactions(account_id);',
  'CREATE INDEX IF NOT EXISTS idx_recurring_tx_wallet ON recurring_transactions(wallet_id);',
  'CREATE INDEX IF NOT EXISTS idx_recurring_tx_next ON recurring_transactions(next_run_date);',
  'CREATE INDEX IF NOT EXISTS idx_recurring_tx_active ON recurring_transactions(is_active);',

  // Phase 1 indexes
  'CREATE INDEX IF NOT EXISTS idx_tx_splits_tx ON transaction_splits(transaction_id);',
  'CREATE INDEX IF NOT EXISTS idx_tx_splits_cat ON transaction_splits(category_id);',
  'CREATE INDEX IF NOT EXISTS idx_tags_user ON tags(user_id);',
  'CREATE INDEX IF NOT EXISTS idx_tx_tags_tag ON transaction_tags(tag_id);',
  'CREATE INDEX IF NOT EXISTS idx_merchant_rules_user ON merchant_rules(user_id);',
  'CREATE INDEX IF NOT EXISTS idx_quick_templates_account ON quick_templates(account_id);',
  'CREATE INDEX IF NOT EXISTS idx_saved_filters_account ON saved_filters(account_id);',
  'CREATE INDEX IF NOT EXISTS idx_payday_allocations_account ON payday_allocations(account_id);',
  'CREATE INDEX IF NOT EXISTS idx_net_worth_account_date ON net_worth_snapshots(account_id, date_key);',
];

export const CREATE_TRANSACTION_SPLITS_TABLE = `
  CREATE TABLE IF NOT EXISTS transaction_splits (
    id TEXT PRIMARY KEY,
    transaction_id TEXT NOT NULL,
    category_id TEXT NOT NULL,
    amount REAL NOT NULL,
    note TEXT,
    created_at INTEGER NOT NULL,
    FOREIGN KEY (transaction_id) REFERENCES transactions(id) ON DELETE CASCADE,
    FOREIGN KEY (category_id) REFERENCES categories(id)
  );
`;

export const CREATE_TAGS_TABLE = `
  CREATE TABLE IF NOT EXISTS tags (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    name TEXT NOT NULL,
    color TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );
`;

export const CREATE_TRANSACTION_TAGS_TABLE = `
  CREATE TABLE IF NOT EXISTS transaction_tags (
    transaction_id TEXT NOT NULL,
    tag_id TEXT NOT NULL,
    PRIMARY KEY (transaction_id, tag_id),
    FOREIGN KEY (transaction_id) REFERENCES transactions(id) ON DELETE CASCADE,
    FOREIGN KEY (tag_id) REFERENCES tags(id) ON DELETE CASCADE
  );
`;

export const CREATE_MERCHANT_RULES_TABLE = `
  CREATE TABLE IF NOT EXISTS merchant_rules (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    pattern TEXT NOT NULL,
    match_type TEXT NOT NULL DEFAULT 'contains',
    alias_name TEXT,
    category_id TEXT NOT NULL,
    priority INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE CASCADE
  );
`;

export const CREATE_QUICK_TEMPLATES_TABLE = `
  CREATE TABLE IF NOT EXISTS quick_templates (
    id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL,
    name TEXT NOT NULL,
    type TEXT NOT NULL CHECK(type IN ('income', 'expense')),
    amount REAL NOT NULL,
    category_id TEXT NOT NULL,
    wallet_id TEXT NOT NULL DEFAULT 'main',
    icon TEXT NOT NULL DEFAULT 'flash',
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE,
    FOREIGN KEY (category_id) REFERENCES categories(id)
  );
`;

export const CREATE_SAVED_FILTERS_TABLE = `
  CREATE TABLE IF NOT EXISTS saved_filters (
    id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL,
    name TEXT NOT NULL,
    filter_json TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
  );
`;

export const CREATE_PAYDAY_ALLOCATIONS_TABLE = `
  CREATE TABLE IF NOT EXISTS payday_allocations (
    id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL,
    target_type TEXT NOT NULL CHECK(target_type IN ('wallet', 'goal')),
    target_id TEXT NOT NULL,
    mode TEXT NOT NULL CHECK(mode IN ('percentage', 'fixed')),
    value REAL NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL,
    FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
  );
`;

export const CREATE_NET_WORTH_SNAPSHOTS_TABLE = `
  CREATE TABLE IF NOT EXISTS net_worth_snapshots (
    id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL,
    date_key TEXT NOT NULL,
    assets_total REAL NOT NULL,
    debts_owed REAL NOT NULL,
    debts_lent REAL NOT NULL,
    net_worth REAL NOT NULL,
    currency TEXT NOT NULL DEFAULT 'USD',
    created_at INTEGER NOT NULL,
    FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
  );
`;

// ============================================
// All Table Creation Statements
// ============================================

export const ALL_TABLES = [
  CREATE_USERS_TABLE,
  CREATE_ACCOUNTS_TABLE,
  CREATE_CATEGORIES_TABLE,
  CREATE_TRANSACTIONS_TABLE,
  CREATE_TRANSACTION_IMAGES_TABLE,
  CREATE_SUBSCRIPTIONS_TABLE,
  CREATE_RECURRING_EXPENSES_TABLE,
  CREATE_RECURRING_TRANSACTIONS_TABLE,
  CREATE_GOALS_TABLE,
  CREATE_DEBTS_TABLE,
  CREATE_WALLETS_TABLE,
  CREATE_BUDGETS_TABLE,
  CREATE_TRANSACTION_SPLITS_TABLE,
  CREATE_TAGS_TABLE,
  CREATE_TRANSACTION_TAGS_TABLE,
  CREATE_MERCHANT_RULES_TABLE,
  CREATE_QUICK_TEMPLATES_TABLE,
  CREATE_SAVED_FILTERS_TABLE,
  CREATE_PAYDAY_ALLOCATIONS_TABLE,
  CREATE_NET_WORTH_SNAPSHOTS_TABLE,
];

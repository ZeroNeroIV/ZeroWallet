// Core data models for the Money Tracking App

// ============================================
// User & Authentication
// ============================================

export interface User {
  id: string; // UUID
  email: string;
  passwordHash: string; // Hashed with crypto
  name: string;
  createdAt: number; // Unix timestamp
  updatedAt: number;
}

// ============================================
// Account & Balance
// ============================================

export interface Account {
  id: string; // UUID
  userId: string; // FK to User
  name: string;
  currency: string; // 'USD', 'EUR', etc.
  icon: string; // Icon name
  color: string; // Hex color
  isDefault: boolean;
  sortOrder?: number;
  createdAt: number;
  updatedAt: number;
}

// Balance Model (MMKV only - fast access)
export interface AccountBalance {
  accountId: string;
  mainBalance: number; // Investment wallet
  savingsBalance: number; // Savings wallet
  heldBalance: number; // Recurring wallet (reserved)
  salaryBalance: number; // Salary wallet
  emergencyBalance: number; // Emergency fund wallet
  cardBalance: number; // Card wallet
  physicalBalance: number; // Physical cash wallet
  totalBalance: number; // Computed: sum of all wallets
  availableBalance: number; // Computed: total minus held (excludes recurring)
  lastUpdated: number;
}

// ============================================
// Transactions
// ============================================

export type TransactionType = 'income' | 'expense' | 'transfer';
export type VaultType =
  | 'main'
  | 'savings'
  | 'held'
  | 'salary'
  | 'emergency'
  | 'card'
  | 'physical'
  | (string & {});

export interface Transaction {
  id: string; // UUID
  accountId: string; // FK to Account
  type: TransactionType;
  amount: number;
  categoryId: string; // FK to Category
  description: string;
  date: number; // Unix timestamp
  vaultType: VaultType; // Which vault affected
  walletId?: string; // Direct wallet foreign key (Unified model)
  destinationWalletId?: string | null; // For direct wallet-to-wallet transfers
  isRecurring: boolean; // Flag for recurring transaction
  recurringExpenseId?: string; // FK to RecurringExpense (if applicable)
  subscriptionId?: string; // FK to Subscription (if applicable)
  imagePath?: string; // Path to attached receipt/proof image (legacy single image)
  images?: string[]; // Paths to all attached images
  currency: string; // Currency code (e.g., 'USD', 'EUR', 'JOD')
  originalAmount?: number; // Amount in original currency (if different)
  exchangeRate?: number; // Exchange rate used for conversion
  convertedAmount?: number; // Amount in account's base currency
  isReimbursable?: boolean; // Whether expense is shared/reimbursable
  reimbursementDebtId?: string | null; // Linked lent debt ID if applicable
  createdAt: number;
  updatedAt: number;
}

// Input type for creating transactions (without generated fields)
export type TransactionInput = Omit<
  Transaction,
  'id' | 'createdAt' | 'updatedAt' | 'isRecurring'
> & {
  isRecurring?: boolean;
  recurringExpenseId?: string;
  subscriptionId?: string;
};

// ============================================
// Categories
// ============================================

export type CategoryType = 'income' | 'expense';

export interface Category {
  id: string; // UUID
  userId: string; // FK to User (user-specific categories)
  name: string;
  type: CategoryType;
  icon: string; // Icon name from react-native-vector-icons
  color: string; // Hex color
  isDefault: boolean; // System default vs user-created
  createdAt: number;
}

export type CategoryInput = Omit<Category, 'id' | 'createdAt'>;

// ============================================
// Wallets
// ============================================

export interface Wallet {
  id: string; // UUID, or a fixed vault key ('main', 'savings', ...) for defaults
  accountId: string; // FK to Account
  name: string;
  icon: string; // Icon name from react-native-vector-icons
  color: string; // Hex color
  isDefault: boolean; // Starter / default wallet
  sortOrder?: number; // Ordering in wallet list and balance display
  createdAt: number;
  updatedAt: number;
}

export type WalletInput = Omit<Wallet, 'id' | 'createdAt' | 'updatedAt'>;

// ============================================
// Subscriptions
// ============================================

export interface Subscription {
  id: string; // UUID
  accountId: string; // FK to Account
  name: string;
  amount: number;
  categoryId: string; // FK to Category
  billingDay: number; // 1-31 (day of month)
  isActive: boolean;
  vaultType: VaultType; // Which vault to deduct from
  startDate?: number | null; // Optional start date timestamp
  endDate?: number | null; // Optional end date timestamp
  lastProcessed: number | null; // Unix timestamp of last deduction
  nextProcessing: number; // Unix timestamp of next deduction
  createdAt: number;
  updatedAt: number;
}

export type SubscriptionInput = Omit<
  Subscription,
  'id' | 'createdAt' | 'updatedAt' | 'lastProcessed' | 'nextProcessing'
>;

// ============================================
// Recurring Expenses
// ============================================

export type RecurringFrequency = 'daily' | 'weekly' | 'monthly' | 'yearly';

export interface RecurringExpense {
  id: string; // UUID
  accountId: string; // FK to Account
  name: string;
  amount: number;
  categoryId: string; // FK to Category
  frequency: RecurringFrequency;
  interval: number; // Every X days/weeks/months/years
  nextOccurrence: number; // Unix timestamp
  vaultType: VaultType; // Which vault to deduct from
  startDate?: number | null; // Optional start date timestamp
  endDate?: number | null; // Optional end date timestamp
  isActive: boolean;
  autoDeduct: boolean; // If true, auto-create transaction
  lastProcessed: number | null; // Unix timestamp
  createdAt: number;
  updatedAt: number;
}

export type RecurringExpenseInput = Omit<
  RecurringExpense,
  'id' | 'createdAt' | 'updatedAt' | 'lastProcessed'
>;

// ============================================
// Unified Recurring Transactions (Subscriptions + Recurring Expenses)
// ============================================

export type FrequencyUnit = 'day' | 'week' | 'month' | 'year';

export interface RecurringTransaction {
  id: string; // UUID
  walletId: string; // FK to Wallets
  destinationWalletId?: string | null; // For recurring transfers
  name: string;
  type: 'expense' | 'income' | 'transfer';
  amount: number;
  categoryId?: string | null; // FK to Category
  frequencyUnit: FrequencyUnit;
  frequencyInterval: number; // Every X days/weeks/months/years
  billingDay?: number | null; // Optional day of month (1-31)
  startDate?: number | null;
  endDate?: number | null;
  nextRunDate: number;
  lastRunDate?: number | null;
  autoDeduct: boolean; // 1 = auto-logs transaction
  reminderDaysBefore: number;
  isSubscription: boolean; // Flag for filtering subscriptions vs recurring bills
  isActive: boolean;
  createdAt: number;
  updatedAt: number;
}

export type RecurringTransactionInput = Omit<
  RecurringTransaction,
  'id' | 'createdAt' | 'updatedAt' | 'lastRunDate'
>;

// ============================================
// Settings
// ============================================

export type ThemeFamily = 'swiss' | 'nordic' | 'cyber';

// Auto-Salary Settings (MMKV in settingsStore)
export interface SalarySettings {
  isEnabled: boolean;
  amount: number;
  categoryId: string; // FK to Category (salary category)
  targetVault: VaultType; // Where to deposit
  payDay: number; // Day of month salary arrives (1-31, default 1)
  payTime: string; // Time of day salary arrives, 24h "HH:MM" (default "09:00")
  lastProcessed: number | null; // Unix timestamp
  nextProcessing: number; // Unix timestamp (next payday)
}

// Notification Settings (MMKV) — all smart-nudge items live here and are
// managed from the Smart Nudges screen (Settings → Smart Nudges)
export interface NotificationSettings {
  nudgeTime: string; // '20:00' format for the daily nudge
  dailyNudgeEnabled: boolean;
  periodicNudgesEnabled: boolean; // every-4-hours nudges
  lowBalanceAlertEnabled: boolean;
  lowBalanceThreshold: number; // alert when any wallet drops below this
  lowBalanceLastAlert: Record<string, number>; // wallet key -> last alert timestamp (24h throttle)
  subscriptionRemindersEnabled: boolean;
  subscriptionDaysBefore: number; // days before billing to remind (0-7)
  recurringRemindersEnabled: boolean;
  recurringDaysBefore: number; // days before charge to remind (0-7)
  salaryReminderEnabled: boolean; // remind on salary day morning
}

// App Settings
export interface AppSettings {
  theme: 'light' | 'dark' | 'system';
  themeFamily?: ThemeFamily;
  hapticFeedback: boolean;
  currency: string; // Default currency
}

// Security Settings (MMKV)
export interface SecuritySettings {
  isEnabled: boolean; // Master toggle for app lock
  authType: 'biometric' | 'pin' | 'none'; // Authentication method
  biometricEnabled: boolean; // Device supports biometric
  pinHash: string | null; // SHA256 hashed PIN
  autoLockTimeout: number; // Seconds before requiring re-auth (0 = immediate)
  lastAuthTime: number | null; // Unix timestamp of last successful auth
  failedAttempts: number; // Track failed PIN attempts
  maxFailedAttempts: number; // Lock out after X attempts (default: 5)
  lockoutUntil: number | null; // Unix timestamp when lockout expires
  decoyPinHash?: string | null; // Optional duress/decoy PIN hash
  isDecoyMode?: boolean; // True when unlocked with decoy PIN
}

// Google Drive Backup Settings (MMKV)
export type BackupFrequency = 'daily' | 'weekly' | 'monthly' | 'manual';

export interface GoogleDriveSettings {
  isEnabled: boolean; // Master toggle for automated cloud backup
  isConnected: boolean; // Whether authorized with Google Drive
  accountEmail: string | null; // Authorized user email
  accountName: string | null; // Authorized user name
  accountPicture: string | null; // Authorized user profile picture
  accessToken: string | null; // OAuth2 Access Token
  refreshToken: string | null; // OAuth2 Refresh Token
  tokenExpiresAt: number | null; // Expiration timestamp ms
  clientId: string | null; // Optional custom Google Cloud OAuth2 Client ID
  frequency: BackupFrequency; // Schedule frequency
  backupTime: string; // Time of day for auto-backup in 24h "HH:MM" (default "02:00")
  keepBackupCount: number; // Number of historic cloud backups to retain (default: 5)
  wifiOnly: boolean; // Only perform cloud upload when connected to Wi-Fi
  notifyOnBackup: boolean; // Display notification upon backup completion
  lastBackupTime: number | null; // Unix timestamp ms of last successful backup
  lastBackupStatus: 'idle' | 'success' | 'failed';
  lastBackupError: string | null;
}

// Re-export AI types from ai.ts
export type { AISettings } from './ai';

// ============================================
// Analytics & Stats
// ============================================

export interface MonthlyStats {
  totalIncome: number;
  totalExpense: number;
  netChange: number;
  transactionCount: number;
  topCategory: string | null;
  topCategoryAmount: number;
}

export interface CategoryBreakdown {
  categoryId: string;
  categoryName: string;
  categoryIcon: string;
  categoryColor: string;
  totalAmount: number;
  transactionCount: number;
  percentage: number;
}

// ============================================
// Widget Data
// ============================================

// Widget data structure for Android home screen widget
export interface WidgetData {
  balance: number; // Total balance to display
  accountId: string; // Current account ID
  currencySymbol: string; // Currency symbol (e.g., '$', '€')
  lastUpdated: number; // Unix timestamp
}

// ============================================
// Helper Types
// ============================================

// For balance calculations
export interface BalanceUpdate {
  accountId: string;
  vaultType: VaultType;
  amount: number; // Positive for income, negative for expense
}

// For transaction history grouping
export interface TransactionGroup {
  date: string; // ISO date string (YYYY-MM-DD)
  transactions: Transaction[];
  totalIncome: number;
  totalExpense: number;
}

// ============================================
// Goals
// ============================================

export type GoalFundingSource = 'main' | 'savings' | 'both';

export interface Goal {
  id: string; // UUID
  accountId: string; // FK to Account
  name: string; // Goal name (e.g., "Buy a car", "Vacation")
  targetAmount: number | null; // null for goals without specific price
  currentAmount: number; // Current progress (auto-calculated from vaults)
  fundingSource: GoalFundingSource; // Which vault(s) to track
  icon: string; // Icon name for visual representation
  color: string; // Hex color for theming
  isCompleted: boolean; // True when goal is reached
  completedAt: number | null; // Unix timestamp when completed
  createdAt: number;
  updatedAt: number;
}

export type GoalInput = Omit<
  Goal,
  'id' | 'createdAt' | 'updatedAt' | 'currentAmount' | 'isCompleted' | 'completedAt'
> & {
  currentAmount?: number; // Optional initial amount
};

// ============================================
// Debts
// ============================================

export type DebtType = 'lent' | 'borrowed';
export type DebtStatus = 'pending' | 'partial' | 'paid';

export interface Debt {
  id: string; // UUID
  accountId: string; // FK to Account
  type: DebtType; // 'lent' (owed to me) or 'borrowed' (I owe)
  personName: string; // Name of the person
  amount: number; // Total debt amount
  amountPaid: number; // Amount paid so far (for partial payments)
  dueDate: number; // Unix timestamp when debt is due
  status: DebtStatus; // Payment status
  description: string; // Optional notes/description
  categoryId?: string; // Optional FK to Category
  createdAt: number;
  updatedAt: number;
}

export type DebtInput = Omit<
  Debt,
  'id' | 'createdAt' | 'updatedAt' | 'amountPaid' | 'status'
> & {
  amountPaid?: number; // Optional for initial partial payment
};

// Statistics for debts overview
export interface DebtStats {
  totalLent: number; // Total amount lent to others (pending + partial)
  totalBorrowed: number; // Total amount borrowed from others (pending + partial)
  totalLentPaid: number; // Total amount received back
  totalBorrowedPaid: number; // Total amount paid back
  overdueCount: number; // Number of overdue debts
  pendingLentCount: number; // Number of active debts owed to me
  pendingBorrowedCount: number; // Number of active debts I owe
}

// ============================================
// Budgets
// ============================================

export type BudgetPeriod = 'monthly' | 'weekly' | 'yearly';

export interface Budget {
  id: string; // UUID
  accountId: string; // FK to Account
  categoryId: string; // FK to Category
  amount: number; // Spending limit
  period: BudgetPeriod;
  rollover: boolean; // Roll over unspent/deficit
  createdAt: number;
  updatedAt: number;
}

export type BudgetInput = Omit<Budget, 'id' | 'createdAt' | 'updatedAt'>;

export interface BudgetStatus {
  budget: Budget;
  baseAmount?: number;
  category?: Category;
  spent: number;
  remaining: number;
  percentage: number;
  isWarning: boolean; // >= 80%
  isExceeded: boolean; // >= 100%
}

// ============================================
// Splits, Tags, Merchant Rules, Templates & Saved Filters
// ============================================

export interface TransactionSplit {
  id: string;
  transactionId: string;
  categoryId: string;
  amount: number;
  note?: string;
  createdAt: number;
}

export type TransactionSplitInput = Omit<TransactionSplit, 'id' | 'createdAt'>;

export interface Tag {
  id: string;
  userId: string;
  name: string;
  color: string;
  createdAt: number;
}

export type TagInput = Omit<Tag, 'id' | 'createdAt'>;

export type MerchantMatchType = 'exact' | 'starts_with' | 'contains';

export interface MerchantRule {
  id: string;
  userId: string;
  pattern: string;
  matchType: MerchantMatchType;
  aliasName?: string | null;
  categoryId: string;
  priority: number;
  isActive: boolean;
  createdAt: number;
}

export type MerchantRuleInput = Omit<MerchantRule, 'id' | 'createdAt'>;

export interface QuickTemplate {
  id: string;
  accountId: string;
  name: string;
  type: 'income' | 'expense';
  amount: number;
  categoryId: string;
  walletId: string;
  icon: string;
  sortOrder: number;
  createdAt: number;
}

export type QuickTemplateInput = Omit<QuickTemplate, 'id' | 'createdAt'>;

export interface SavedFilter {
  id: string;
  accountId: string;
  name: string;
  filterJson: string;
  createdAt: number;
}

export type SavedFilterInput = Omit<SavedFilter, 'id' | 'createdAt'>;

// ============================================
// Phase 2: Payday Allocations, Safe-to-Spend, Pacing & Net Worth
// ============================================

export type PaydayAllocationTargetType = 'wallet' | 'goal';
export type PaydayAllocationMode = 'percentage' | 'fixed';

export interface PaydayAllocation {
  id: string;
  accountId: string;
  targetType: PaydayAllocationTargetType;
  targetId: string;
  mode: PaydayAllocationMode;
  value: number;
  isActive: boolean;
  createdAt: number;
}

export type PaydayAllocationInput = Omit<PaydayAllocation, 'id' | 'createdAt'>;

export interface SafeToSpendSummary {
  liquidBalance: number;
  upcomingBillsTotal: number;
  safeToSpendTotal: number;
  dailyAllowance: number;
  daysUntilPayday: number;
  currency: string;
}

export interface BudgetPacingStatus {
  categoryId: string;
  categoryName: string;
  spent: number;
  limit: number;
  spentPct: number;
  monthElapsedPct: number;
  burnRatio: number;
  isBurningFast: boolean;
}

export interface NetWorthPoint {
  dateKey: string;
  label: string;
  assetsTotal: number;
  debtsOwed: number;
  debtsLent: number;
  netWorth: number;
}


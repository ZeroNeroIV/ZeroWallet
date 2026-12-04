import { withTransaction } from '../../database';
import { TransactionRepository } from '../../database/repositories/TransactionRepository';
import { MerchantRuleRepository } from '../../database/repositories/MerchantRuleRepository';
import { CategoryRepository } from '../../database/repositories/CategoryRepository';
import { AccountRepository } from '../../database/repositories/AccountRepository';
import { categorizeTransaction } from '../ai/categorizationService';
import { useAccountStore } from '../../store/accountStore';
import type { TransactionType, VaultType } from '../../types/models';

export interface CsvColumnMapping {
  dateCol: number;
  descriptionCol: number;
  amountCol: number;
  typeCol?: number;
  categoryCol?: number;
  debitCol?: number;
  creditCol?: number;
}

export interface ParsedCsvRow {
  rowIndex: number;
  date: number;
  dateStr: string;
  description: string;
  amount: number;
  type: TransactionType;
  categoryId: string;
  isDuplicate: boolean;
}

export interface CsvImportPreview {
  headers: string[];
  mapping: CsvColumnMapping;
  rows: ParsedCsvRow[];
  duplicateCount: number;
  skippedCount: number;
}

/**
 * RFC-4180 compliant CSV parser supporting quoted fields, escaped quotes (""), and CRLF/LF.
 */
export function parseCsvText(csvText: string): string[][] {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  const text = csvText.replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentField += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentField += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(currentField.trim());
      currentField = '';
    } else if (ch === '\r' && next === '\n') {
      currentRow.push(currentField.trim());
      if (currentRow.some((cell) => cell.length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentField = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      currentRow.push(currentField.trim());
      if (currentRow.some((cell) => cell.length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField.trim());
    if (currentRow.some((cell) => cell.length > 0)) {
      rows.push(currentRow);
    }
  }

  return rows;
}

export function detectCsvColumnMapping(headers: string[]): CsvColumnMapping {
  const normalized = headers.map((h) => h.toLowerCase().trim());
  const findCol = (patterns: string[]): number =>
    normalized.findIndex((h) => patterns.some((p) => h === p || h.includes(p)));

  const dateCol = Math.max(0, findCol(['date', 'posted', 'time', 'timestamp']));
  const descriptionCol = Math.max(
    0,
    findCol(['description', 'merchant', 'memo', 'payee', 'narrative', 'details', 'name'])
  );
  const amountCol = findCol(['amount', 'value', 'total']);
  const debitCol = findCol(['debit', 'withdrawal', 'outflow', 'spent']);
  const creditCol = findCol(['credit', 'deposit', 'inflow', 'received']);
  const typeCol = findCol(['type', 'direction', 'kind']);
  const categoryCol = findCol(['category', 'group', 'tag']);

  return {
    dateCol,
    descriptionCol: descriptionCol === dateCol && normalized.length > 1 ? 1 : descriptionCol,
    amountCol: amountCol >= 0 ? amountCol : Math.max(0, normalized.length - 1),
    typeCol: typeCol >= 0 ? typeCol : undefined,
    categoryCol: categoryCol >= 0 ? categoryCol : undefined,
    debitCol: debitCol >= 0 ? debitCol : undefined,
    creditCol: creditCol >= 0 ? creditCol : undefined,
  };
}

function parseNumericAmount(raw: string | undefined): number {
  if (!raw) return NaN;
  const cleaned = raw.replace(/[,$\s€£¥]/g, '').replace(/\((.+)\)/, '-$1');
  return Number(cleaned);
}

function buildDuplicateKey(dateMs: number, amount: number, description: string): string {
  const day = new Date(dateMs).toISOString().slice(0, 10);
  const rounded = Math.round(Math.abs(amount) * 100);
  const normDesc = description.toLowerCase().replace(/\s+/g, ' ').trim();
  return `${day}|${rounded}|${normDesc}`;
}

export async function previewCsvImport(
  csvText: string,
  accountId: string,
  userId: string,
  customMapping?: CsvColumnMapping
): Promise<CsvImportPreview> {
  const parsed = parseCsvText(csvText);
  if (parsed.length < 2) {
    throw new Error('CSV file must contain a header row and at least one transaction row');
  }

  const headers = parsed[0];
  const mapping = customMapping || detectCsvColumnMapping(headers);

  const [existingTxs, categories, merchantRules] = await Promise.all([
    new TransactionRepository().findByAccount(accountId),
    new CategoryRepository().findByUser(userId),
    new MerchantRuleRepository().findByUser(userId),
  ]);

  const existingKeys = new Set(
    existingTxs.map((t) => buildDuplicateKey(t.date, t.amount, t.description || ''))
  );
  const categoryByName = new Map(categories.map((c) => [c.name.toLowerCase(), c.id]));
  const defaultExpenseCategoryId =
    categories.find((c) => c.type === 'expense')?.id || categories[0]?.id || '';
  const defaultIncomeCategoryId =
    categories.find((c) => c.type === 'income')?.id || defaultExpenseCategoryId;

  const rows: ParsedCsvRow[] = [];
  let duplicateCount = 0;
  let skippedCount = 0;

  for (let i = 1; i < parsed.length; i++) {
    const cols = parsed[i];
    const rawDate = cols[mapping.dateCol];
    const description = (cols[mapping.descriptionCol] || '').trim() || 'Imported Transaction';
    const parsedDate = rawDate ? Date.parse(rawDate) : NaN;
    if (!Number.isFinite(parsedDate)) {
      skippedCount++;
      continue;
    }

    let amount = NaN;
    let type: TransactionType = 'expense';

    if (mapping.debitCol !== undefined || mapping.creditCol !== undefined) {
      const debit = parseNumericAmount(
        mapping.debitCol !== undefined ? cols[mapping.debitCol] : undefined
      );
      const credit = parseNumericAmount(
        mapping.creditCol !== undefined ? cols[mapping.creditCol] : undefined
      );
      if (Number.isFinite(credit) && credit > 0) {
        amount = credit;
        type = 'income';
      } else if (Number.isFinite(debit) && debit !== 0) {
        amount = Math.abs(debit);
        type = 'expense';
      }
    }

    if (!Number.isFinite(amount)) {
      const rawAmt = parseNumericAmount(cols[mapping.amountCol]);
      if (!Number.isFinite(rawAmt) || rawAmt === 0) {
        skippedCount++;
        continue;
      }
      amount = Math.abs(rawAmt);
      if (mapping.typeCol !== undefined) {
        const typeStr = (cols[mapping.typeCol] || '').toLowerCase();
        type = typeStr.includes('inc') || typeStr.includes('credit') || typeStr.includes('dep')
          ? 'income'
          : 'expense';
      } else {
        type = rawAmt > 0 ? 'income' : 'expense';
      }
    }

    let categoryId = '';
    const rule = merchantRules.find(
      (r) => r.isActive && description.toLowerCase().includes(r.pattern.toLowerCase())
    );
    if (rule) {
      categoryId = rule.categoryId;
    } else if (mapping.categoryCol !== undefined && cols[mapping.categoryCol]) {
      categoryId = categoryByName.get(cols[mapping.categoryCol].toLowerCase()) || '';
    }

    if (!categoryId) {
      const outcome = await categorizeTransaction(
        { description, type, amount },
        { userId, categories: categories.filter((c) => c.type === type), allowCreateNew: false }
      );
      categoryId =
        (outcome.kind === 'match' ? outcome.choice.categoryId : null) ||
        (type === 'income' ? defaultIncomeCategoryId : defaultExpenseCategoryId);
    }

    const dupKey = buildDuplicateKey(parsedDate, amount, description);
    const isDuplicate = existingKeys.has(dupKey);
    if (isDuplicate) duplicateCount++;

    rows.push({
      rowIndex: i,
      date: parsedDate,
      dateStr: new Date(parsedDate).toISOString().slice(0, 10),
      description,
      amount: Math.round(amount * 1000) / 1000,
      type,
      categoryId,
      isDuplicate,
    });
  }

  return { headers, mapping, rows, duplicateCount, skippedCount };
}

export async function commitCsvImport(
  rows: ParsedCsvRow[],
  accountId: string,
  vaultType: VaultType = 'main',
  skipDuplicates: boolean = true
): Promise<{ importedCount: number; skippedDuplicates: number }> {
  const toImport = skipDuplicates ? rows.filter((r) => !r.isDuplicate) : rows;
  const skippedDuplicates = rows.length - toImport.length;
  if (toImport.length === 0) {
    return { importedCount: 0, skippedDuplicates };
  }

  const account = await new AccountRepository().findById(accountId);
  const currency = account?.currency || 'USD';
  const txRepo = new TransactionRepository();

  await withTransaction(async () => {
    for (const row of toImport) {
      await txRepo.create({
        accountId,
        walletId: vaultType,
        vaultType,
        type: row.type,
        amount: row.amount,
        categoryId: row.categoryId,
        description: row.description,
        date: row.date,
        isRecurring: false,
        currency,
      });
    }
  });

  useAccountStore.getState().bumpDataRevision();
  return { importedCount: toImport.length, skippedDuplicates };
}

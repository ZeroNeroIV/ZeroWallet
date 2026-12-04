import * as dbModule from '../src/database';
import {
  parseCsvText,
  detectCsvColumnMapping,
  previewCsvImport,
  commitCsvImport,
} from '../src/services/dataTransfer/csvImportService';
import {
  encryptBackupPayload,
  decryptBackupPayload,
} from '../src/services/dataTransfer/cryptoBackupService';
import { hashPin, resolvePinUnlockMode } from '../src/services/biometric/pinUtils';
import { TransactionRepository } from '../src/database/repositories/TransactionRepository';
import { CategoryRepository } from '../src/database/repositories/CategoryRepository';
import { MerchantRuleRepository } from '../src/database/repositories/MerchantRuleRepository';
import { AccountRepository } from '../src/database/repositories/AccountRepository';

describe('Phase 3: CSV Import, Encrypted Backups & Decoy PIN Mode', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
  });

  it('parses RFC-4180 CSV with quoted commas and escaped quotes', () => {
    const csv = [
      'Date,Description,Amount',
      '2026-05-01,"Coffee, ""Espresso"" Bar",-4.50',
      '2026-05-02,Salary Deposit,2500.00',
    ].join('\r\n');

    const rows = parseCsvText(csv);
    expect(rows).toHaveLength(3);
    expect(rows[1]).toEqual(['2026-05-01', 'Coffee, "Espresso" Bar', '-4.50']);
    const mapping = detectCsvColumnMapping(rows[0]);
    expect(mapping.dateCol).toBe(0);
    expect(mapping.descriptionCol).toBe(1);
    expect(mapping.amountCol).toBe(2);
  });

  it('previews CSV import with merchant rule matching and duplicate detection, then commits non-duplicates', async () => {
    const existingDate = Date.parse('2026-05-01');
    jest.spyOn(TransactionRepository.prototype, 'findByAccount').mockResolvedValue([
      {
        id: 'tx-existing',
        accountId: 'acc-1',
        walletId: 'main',
        type: 'expense',
        amount: 4.5,
        categoryId: 'cat-coffee',
        description: 'Starbucks',
        date: existingDate,
        isRecurring: false,
        vaultType: 'main',
        currency: 'USD',
        createdAt: 0,
        updatedAt: 0,
      },
    ]);
    jest.spyOn(CategoryRepository.prototype, 'findByUser').mockResolvedValue([
      {
        id: 'cat-coffee',
        userId: 'user-1',
        name: 'Coffee',
        type: 'expense',
        icon: 'coffee',
        color: '#6f4e37',
        isDefault: false,
        createdAt: 0,
      },
      {
        id: 'cat-income',
        userId: 'user-1',
        name: 'Salary',
        type: 'income',
        icon: 'cash',
        color: '#00aa00',
        isDefault: true,
        createdAt: 0,
      },
    ]);
    jest.spyOn(MerchantRuleRepository.prototype, 'findByUser').mockResolvedValue([
      {
        id: 'rule-1',
        userId: 'user-1',
        pattern: 'starbucks',
        matchType: 'contains',
        aliasName: null,
        categoryId: 'cat-coffee',
        priority: 10,
        isActive: true,
        createdAt: 0,
      },
    ]);

    const csv = [
      'Date,Description,Amount',
      '2026-05-01,Starbucks,-4.50',
      '2026-05-03,Starbucks Reserve,-12.25',
      '2026-05-04,Freelance Payout,300.00',
    ].join('\n');

    const preview = await previewCsvImport(csv, 'acc-1', 'user-1');
    expect(preview.rows).toHaveLength(3);
    expect(preview.duplicateCount).toBe(1);
    expect(preview.rows[0].isDuplicate).toBe(true);
    expect(preview.rows[1].isDuplicate).toBe(false);
    expect(preview.rows[1].categoryId).toBe('cat-coffee');
    expect(preview.rows[2].type).toBe('income');

    jest.spyOn(AccountRepository.prototype, 'findById').mockResolvedValue({
      id: 'acc-1',
      userId: 'user-1',
      name: 'Main',
      currency: 'USD',
      icon: 'wallet',
      color: '#4ECDC4',
      isDefault: true,
      createdAt: 0,
      updatedAt: 0,
    });
    jest.spyOn(dbModule, 'withTransaction').mockImplementation(async (fn) => fn({} as never));
    const createSpy = jest
      .spyOn(TransactionRepository.prototype, 'create')
      .mockResolvedValue({} as never);

    const result = await commitCsvImport(preview.rows, 'acc-1', 'main', true);
    expect(result.importedCount).toBe(2);
    expect(result.skippedDuplicates).toBe(1);
    expect(createSpy).toHaveBeenCalledTimes(2);
  });

  it('encrypts and decrypts backup payloads with AES + HMAC-SHA256 and rejects wrong password or tampering', () => {
    const payload = JSON.stringify({ version: '1.2', accounts: 1, secret: 'zero-wallet-data' });
    const envelope = encryptBackupPayload(payload, 'S3cur3P@ss!');
    const envelopeJson = JSON.stringify(envelope);

    expect(decryptBackupPayload(envelopeJson, 'S3cur3P@ss!')).toBe(payload);
    expect(() => decryptBackupPayload(envelopeJson, 'WrongPass!')).toThrow(
      'Incorrect password or tampered backup'
    );

    const tampered = { ...envelope, ciphertext: envelope.ciphertext.slice(0, -2) + 'AA' };
    expect(() => decryptBackupPayload(JSON.stringify(tampered), 'S3cur3P@ss!')).toThrow(
      'Incorrect password or tampered backup'
    );
  });

  it('resolves primary PIN vs decoy PIN vs invalid PIN', () => {
    const primaryHash = hashPin('2580');
    const decoyHash = hashPin('9012');

    expect(resolvePinUnlockMode('2580', primaryHash, decoyHash)).toBe('primary');
    expect(resolvePinUnlockMode('9012', primaryHash, decoyHash)).toBe('decoy');
    expect(resolvePinUnlockMode('4444', primaryHash, decoyHash)).toBe('invalid');
  });
});

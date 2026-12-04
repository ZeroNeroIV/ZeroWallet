import * as dbModule from '../src/database';
import { WalletRepository, slugWalletId } from '../src/database/repositories/WalletRepository';
import { transferBetweenWallets } from '../src/services/walletTransferService';
import { TransactionRepository } from '../src/database/repositories/TransactionRepository';
import { CategoryRepository } from '../src/database/repositories/CategoryRepository';
import { useAccountStore } from '../src/store/accountStore';

describe('WalletOperations', () => {
  beforeEach(() => {
    useAccountStore.getState().clearAccounts();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('slugWalletId produces unique IDs on rapid consecutive calls', () => {
    const ids = new Set<string>();
    for (let i = 0; i < 25; i++) {
      ids.add(slugWalletId('Travel Fund'));
    }
    expect(ids.size).toBe(25);
  });

  it('ensureDefaultWallets sets is_default = 1 only for main wallet', async () => {
    const inserted: Array<{ id: string; isDefault: number }> = [];
    jest.spyOn(dbModule, 'executeSql').mockImplementation(async (sql: string, params: any[] = []) => {
      if (sql.includes('SELECT * FROM wallets WHERE account_id = ?')) {
        if (inserted.length === 0) return [] as any;
        return inserted.map((item) => ({
          id: item.id,
          account_id: 'acc-1',
          name: item.id,
          icon: 'wallet',
          color: '#000',
          is_default: item.isDefault,
          sort_order: 0,
          created_at: 1,
          updated_at: 1,
        })) as any;
      }
      if (sql.includes('INSERT OR IGNORE INTO wallets')) {
        inserted.push({ id: params[0], isDefault: params[5] });
      }
      return [] as any;
    });

    const repo = new WalletRepository();
    const seeded = await repo.ensureDefaultWallets('acc-1');

    expect(seeded.find((w) => w.id === 'main')?.isDefault).toBe(true);
    expect(seeded.filter((w) => w.isDefault).map((w) => w.id)).toEqual(['main']);
  });

  it('update normalizes boolean isDefault to integer 1/0', async () => {
    const queries: Array<{ sql: string; params: any[] }> = [];
    jest.spyOn(dbModule, 'executeSql').mockImplementation(async (sql: string, params: any[] = []) => {
      queries.push({ sql, params });
      return [] as any;
    });

    const repo = new WalletRepository();
    await repo.update('savings', { isDefault: true }, 'acc-1');

    const updateCall = queries.find((q) => q.sql.includes('UPDATE wallets SET'));
    expect(updateCall).toBeDefined();
    expect(updateCall?.params[0]).toBe(1);
  });

  it('countTransactions & countRecurring include wallet_id, destination_wallet_id, and recurring_transactions', async () => {
    const calls: Array<{ sql: string; params: any[] }> = [];
    jest.spyOn(dbModule, 'executeSql').mockImplementation(async (sql: string, params: any[] = []) => {
      calls.push({ sql, params });
      if (sql.includes('FROM transactions')) return [{ count: 3 }] as any;
      if (sql.includes('FROM recurring_expenses')) return [{ count: 1 }] as any;
      if (sql.includes('FROM recurring_transactions')) return [{ count: 2 }] as any;
      return [] as any;
    });

    const repo = new WalletRepository();
    const txCount = await repo.countTransactions('savings', 'acc-1');
    const recCount = await repo.countRecurring('savings', 'acc-1');

    expect(txCount).toBe(3);
    expect(recCount).toBe(3);
    expect(
      calls.some(
        (c) =>
          c.sql.includes('vault_type = ? OR wallet_id = ? OR destination_wallet_id = ?') &&
          c.params.length === 4
      )
    ).toBe(true);
    expect(calls.some((c) => c.sql.includes('FROM recurring_transactions'))).toBe(true);
  });

  it('delete promotes destination wallet to default when deleting the default wallet', async () => {
    const wallets = [
      { id: 'main', account_id: 'acc-1', name: 'Main', icon: 'wallet', color: '#000', is_default: 1, sort_order: 0, created_at: 1, updated_at: 1 },
      { id: 'card', account_id: 'acc-1', name: 'Card', icon: 'card', color: '#111', is_default: 0, sort_order: 1, created_at: 2, updated_at: 2 },
    ];
    const execSql = jest.fn(async (sql: string, params: any[] = []) => {
      if (sql.includes('SELECT * FROM wallets WHERE account_id = ? AND id = ?')) {
        return wallets.filter((w) => w.account_id === params[0] && w.id === params[1]) as any;
      }
      if (sql.includes('SELECT * FROM wallets WHERE account_id = ?')) {
        return wallets.filter((w) => w.account_id === params[0]) as any;
      }
      if (sql.includes('DELETE FROM wallets')) {
        const idx = wallets.findIndex((w) => w.id === params[0]);
        if (idx >= 0) wallets.splice(idx, 1);
      }
      if (sql.includes('UPDATE wallets SET is_default = 1')) {
        const target = wallets.find((w) => w.id === params[1]);
        if (target) target.is_default = 1;
      }
      return [] as any;
    });

    jest.spyOn(dbModule, 'executeSql').mockImplementation(execSql as any);
    jest.spyOn(dbModule, 'withTransaction').mockImplementation(async (cb: any) => cb({ executeSql: execSql }));

    await new WalletRepository().delete('main', 'acc-1', 'card');

    expect(wallets).toHaveLength(1);
    expect(wallets[0].id).toBe('card');
    expect(wallets[0].is_default).toBe(1);
  });

  it('transferBetweenWallets rejects non-finite values and wraps legs in withTransaction', async () => {
    await expect(
      transferBetweenWallets('acc-1', 'user-1', 'main', 'savings', Number.NaN)
    ).rejects.toThrow('Transfer amount must be positive');

    const withTxSpy = jest
      .spyOn(dbModule, 'withTransaction')
      .mockImplementation(async (cb: any) => cb({ executeSql: jest.fn() }));
    jest.spyOn(WalletRepository.prototype, 'findByAccountAndId').mockResolvedValue(null);
    jest.spyOn(WalletRepository.prototype, 'getDerivedBalances').mockResolvedValue({ main: 500, savings: 100 });
    jest.spyOn(CategoryRepository.prototype, 'ensureTransferCategory').mockResolvedValue({
      id: 'cat-transfer',
    } as any);
    const txCreateSpy = jest
      .spyOn(TransactionRepository.prototype, 'create')
      .mockResolvedValue({ id: 'tx-1' } as any);
    jest.spyOn(TransactionRepository.prototype, 'findByAccount').mockResolvedValue([]);

    await transferBetweenWallets('acc-1', 'user-1', 'main', 'savings', 123.4567);

    expect(withTxSpy).toHaveBeenCalledTimes(1);
    expect(txCreateSpy).toHaveBeenCalledTimes(2);
    expect(txCreateSpy.mock.calls[0][0].amount).toBe(123.457);
    expect(txCreateSpy.mock.calls[1][0].amount).toBe(123.457);
  });
});

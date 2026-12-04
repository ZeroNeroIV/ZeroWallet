import * as dbModule from '../src/database';
import { WalletRepository } from '../src/database/repositories/WalletRepository';
import { AccountRepository } from '../src/database/repositories/AccountRepository';

describe('Reorder Wallets & Accounts', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
  });

  it('persists wallet sort_order inside a transaction when reordering wallets', async () => {
    const txExecSpy = jest.fn().mockResolvedValue([]);
    jest
      .spyOn(dbModule, 'withTransaction')
      .mockImplementation(async (fn) => fn({ executeSql: txExecSpy } as never));

    await new WalletRepository().reorderWallets('acc-1', ['savings', 'held', 'main']);

    expect(txExecSpy).toHaveBeenCalledTimes(3);
    expect(txExecSpy).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining('UPDATE wallets SET sort_order = ?'),
      [0, expect.any(Number), 'savings', 'acc-1']
    );
    expect(txExecSpy).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining('UPDATE wallets SET sort_order = ?'),
      [1, expect.any(Number), 'held', 'acc-1']
    );
    expect(txExecSpy).toHaveBeenNthCalledWith(
      3,
      expect.stringContaining('UPDATE wallets SET sort_order = ?'),
      [2, expect.any(Number), 'main', 'acc-1']
    );
  });

  it('persists account sort_order inside a transaction when reordering accounts', async () => {
    jest.spyOn(dbModule, 'withTransaction').mockImplementation(async (fn) => fn({} as never));
    const sqlSpy = jest.spyOn(dbModule, 'executeSql').mockResolvedValue([]);

    await new AccountRepository().reorderAccounts('user-1', ['acc-2', 'acc-1']);

    expect(sqlSpy).toHaveBeenCalledTimes(2);
    expect(sqlSpy).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining('UPDATE accounts SET sort_order = ?'),
      [0, expect.any(Number), 'acc-2', 'user-1']
    );
    expect(sqlSpy).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining('UPDATE accounts SET sort_order = ?'),
      [1, expect.any(Number), 'acc-1', 'user-1']
    );
  });
});

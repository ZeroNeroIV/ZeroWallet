import { useAccountStore } from '../src/store/accountStore';
import { useDialogStore } from '../src/store/dialogStore';
import { dialogService } from '../src/services/dialogService';

describe('accountStore balance reactivity & safety', () => {
  beforeEach(() => {
    useAccountStore.getState().clearAccounts();
  });

  it('replaceBalance purges removed custom wallet keys while updateBalance tracks custom wallet equality', () => {
    const accId = 'acc-custom-1';
    useAccountStore.getState().initializeBalance(accId);

    useAccountStore.getState().updateBalance(accId, {
      mainBalance: 100,
      w_travelBalance: 250,
    } as any);

    const beforeReplace = useAccountStore.getState().getAccountBalance(accId) as any;
    expect(beforeReplace.w_travelBalance).toBe(250);
    expect(beforeReplace.totalBalance).toBe(350);

    // Trigger custom wallet balance change in updateBalance
    useAccountStore.getState().updateBalance(accId, {
      w_travelBalance: 300,
    } as any);
    expect((useAccountStore.getState().getAccountBalance(accId) as any).totalBalance).toBe(400);

    // replaceBalance omits w_travelBalance — stale custom wallet key must be removed
    useAccountStore.getState().replaceBalance(accId, {
      mainBalance: 100,
      savingsBalance: 50,
    });

    const afterReplace = useAccountStore.getState().getAccountBalance(accId) as any;
    expect(afterReplace.w_travelBalance).toBeUndefined();
    expect(afterReplace.totalBalance).toBe(150);
  });

  it('getCurrentBalance does not mutate currentAccountId during read', () => {
    const accId = 'acc-readonly-1';
    useAccountStore.getState().initializeBalance(accId);
    expect(useAccountStore.getState().currentAccountId).toBeNull();

    const bal = useAccountStore.getState().getCurrentBalance();
    expect(bal?.accountId).toBe(accId);
    expect(useAccountStore.getState().currentAccountId).toBeNull();
  });

  it('clearAccounts resets balances and currentAccountId to null', () => {
    useAccountStore.getState().setCurrentAccountId('acc-reset');
    useAccountStore.getState().initializeBalance('acc-reset');
    useAccountStore.getState().clearAccounts();

    expect(useAccountStore.getState().balances).toEqual({});
    expect(useAccountStore.getState().currentAccountId).toBeNull();
  });
});

describe('dialogStore dismiss lifecycle', () => {
  beforeEach(() => {
    useDialogStore.getState().closeDialog(false);
  });

  it('does not invoke onDismiss/onCancel when closing after confirm button press', () => {
    const onConfirm = jest.fn();
    const onCancel = jest.fn();

    dialogService.confirm('Confirm?', 'Proceed?', onConfirm, onCancel);
    expect(useDialogStore.getState().isOpen).toBe(true);

    useDialogStore.getState().closeDialog(false);
    expect(useDialogStore.getState().isOpen).toBe(false);
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('resets dialog state BEFORE invoking onDismiss so chained dialogs stay open', () => {
    const onDismiss = jest.fn(() => {
      dialogService.alert('Follow-up', 'Second dialog opened during dismiss');
    });

    useDialogStore.getState().showDialog({
      title: 'First',
      onDismiss,
    });

    useDialogStore.getState().closeDialog(true);

    expect(onDismiss).toHaveBeenCalledTimes(1);
    expect(useDialogStore.getState().isOpen).toBe(true);
    expect(useDialogStore.getState().config?.title).toBe('Follow-up');
  });
});

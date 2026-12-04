/**
 * Purpose: Load the current account's wallets (ensuring defaults exist)
 *
 * Inputs: None (reads current account from auth store)
 *
 * Outputs:
 *   - Returns (wallets, loading, refresh) for wallet pickers and lists
 *
 * Side effects:
 *   - Seeds the 7 built-in wallets on first load (idempotent)
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuthStore } from '../store/authStore';
import { useAccountStore } from '../store/accountStore';
import { WalletRepository } from '../database/repositories/WalletRepository';
import type { Wallet } from '../types/models';

export function useWallets() {
  const currentAccountId = useAuthStore((s) => s.currentAccountId);
  const dataRevision = useAccountStore((s) => s.dataRevision);
  const [wallets, setWallets] = useState<Wallet[]>([]);
  const [loading, setLoading] = useState(true);
  const requestIdRef = useRef(0);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const refresh = useCallback(async (): Promise<Wallet[]> => {
    const requestId = ++requestIdRef.current;

    if (!currentAccountId) {
      if (isMountedRef.current) {
        setWallets([]);
        setLoading(false);
      }
      return [];
    }

    if (isMountedRef.current) {
      setLoading(true);
    }

    try {
      const list = await new WalletRepository().ensureDefaultWallets(currentAccountId);
      if (isMountedRef.current && requestId === requestIdRef.current) {
        setWallets(list);
      }
      return list;
    } catch (error) {
      console.error('[useWallets] Failed to load wallets:', error);
      return [];
    } finally {
      if (isMountedRef.current && requestId === requestIdRef.current) {
        setLoading(false);
      }
    }
  }, [currentAccountId]);

  useEffect(() => {
    refresh();
  }, [refresh, dataRevision]);

  return { wallets, loading, refresh };
}

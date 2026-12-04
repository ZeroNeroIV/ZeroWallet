// Auth Store - Manages user authentication and current session
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import CryptoJS from 'crypto-js';
import { mmkvStorage } from './middleware/mmkvStorage';
import { useAccountStore } from './accountStore';
import { useSettingsStore } from './settingsStore';
import { useAIChatStore } from './aiChatStore';
import { useHitlStore } from './hitlStore';
import { useNavigationTabStore } from './navigationTabStore';
import { ChatContextManager } from '../services/ai/chatContextManager';
import { UserRepository } from '../database/repositories/UserRepository';
import { AccountRepository } from '../database/repositories/AccountRepository';
import { createDefaultCategories } from '../database/repositories/CategoryRepository';
import { WalletRepository } from '../database/repositories/WalletRepository';
import { TransactionRepository } from '../database/repositories/TransactionRepository';
import { calculateVaultBalances } from '../utils/balanceCalculator';
import type { AuthState } from '../types/store';

// ============================================
// Auth Store
// ============================================

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      // State
      currentUser: null,
      currentAccountId: null,
      isAuthenticated: false,
      isLoading: false,
      error: null,

      // Actions
      login: async (email: string, password: string) => {
        set({ isLoading: true, error: null });

        try {
          const userRepo = new UserRepository();

          // Find user by email
          const user = await userRepo.findByEmail(email);

          if (!user) {
            throw new Error('User not found');
          }

          // Verify password (using crypto-js)
          const hash = CryptoJS.SHA256(password).toString();

          if (user.passwordHash !== hash) {
            throw new Error('Invalid password');
          }

          // Get default account for user (or first available account)
          const accountRepo = new AccountRepository();
          const defaultAccount = await accountRepo.findDefaultByUser(user.id);
          const fallbackAccounts = defaultAccount ? [] : await accountRepo.findByUser(user.id);
          const activeAccount = defaultAccount || fallbackAccounts[0] || null;
          const accountId = activeAccount?.id || null;

          if (accountId) {
            await new WalletRepository().ensureDefaultWallets(accountId);
            const txs = await new TransactionRepository().findByAccount(accountId);
            const calculated = calculateVaultBalances(txs);
            useAccountStore.getState().replaceBalance(accountId, calculated);
          }

          useAccountStore.getState().setCurrentAccountId(accountId);
          useSettingsStore.getState().updateAppSettings({
            currency: activeAccount?.currency || 'USD',
          });
          useSettingsStore.getState().updateSecuritySettings({
            lastAuthTime: Date.now(),
          });

          set({
            currentUser: user,
            currentAccountId: accountId,
            isAuthenticated: true,
            isLoading: false,
            error: null,
          });

          console.log('[Auth] User logged in successfully:', user.email);
        } catch (error) {
          const errorMessage =
            error instanceof Error ? error.message : 'Login failed';
          set({
            isLoading: false,
            error: errorMessage,
            isAuthenticated: false,
          });
          throw error;
        }
      },

      signup: async (email: string, password: string, name: string, currency: string = 'USD') => {
        set({ isLoading: true, error: null });

        try {
          const userRepo = new UserRepository();

          // Check if user already exists
          const existingUser = await userRepo.findByEmail(email);
          if (existingUser) {
            throw new Error('User already exists');
          }

          // Hash password (using crypto-js)
          const passwordHash = CryptoJS.SHA256(password).toString();

          // Create user
          const newUser = await userRepo.create({
            email,
            passwordHash,
            name,
          });

          // Create default account with selected currency
          const accountRepo = new AccountRepository();
          const defaultAccount = await accountRepo.create({
            userId: newUser.id,
            name: 'My Wallet',
            currency: currency,
            icon: 'wallet',
            color: '#4ECDC4',
            isDefault: true,
          });

          // Create default categories and default wallets
          await createDefaultCategories(newUser.id);
          await new WalletRepository().ensureDefaultWallets(defaultAccount.id);

          // Initialize account balance and sync currency
          useAccountStore.getState().initializeBalance(defaultAccount.id);
          useAccountStore.getState().setCurrentAccountId(defaultAccount.id);
          useSettingsStore.getState().updateAppSettings({ currency });

          set({
            currentUser: newUser,
            currentAccountId: defaultAccount.id,
            isAuthenticated: true,
            isLoading: false,
            error: null,
          });

          console.log('[Auth] User signed up successfully:', newUser.email);

          // Return account info for welcome message
          return defaultAccount;
        } catch (error) {
          const errorMessage =
            error instanceof Error ? error.message : 'Signup failed';
          set({
            isLoading: false,
            error: errorMessage,
            isAuthenticated: false,
          });
          throw error;
        }
      },

      logout: () => {
        useAccountStore.getState().clearAccounts();
        useSettingsStore.getState().resetSettings();
        useAIChatStore.getState().clearMessages();
        useAIChatStore.getState().clearPendingActions();
        useHitlStore.getState().clearQueue();
        useNavigationTabStore.getState().scrollToTab(0);
        ChatContextManager.clearCache();

        set({
          currentUser: null,
          currentAccountId: null,
          isAuthenticated: false,
          error: null,
        });

        console.log('[Auth] User logged out');
      },

      switchAccount: (accountId: string) => {
        useAccountStore.getState().setCurrentAccountId(accountId);
        useAIChatStore.getState().clearPendingActions();
        useHitlStore.getState().clearQueue();
        ChatContextManager.clearCache();
        set({ currentAccountId: accountId });

        new AccountRepository()
          .findById(accountId)
          .then((acc) => {
            if (acc?.currency) {
              useSettingsStore.getState().updateAppSettings({ currency: acc.currency });
            }
          })
          .catch(() => {});

        console.log('[Auth] Switched to account:', accountId);
      },

      setCurrentUser: (user) => {
        set({ currentUser: user });
      },

      clearError: () => {
        set({ error: null });
      },
    }),
    {
      name: 'auth-storage',
      storage: mmkvStorage,
      onRehydrateStorage: () => (state) => {
        if (state?.currentAccountId) {
          const accountId = state.currentAccountId;
          queueMicrotask(() => {
            useAccountStore.getState().setCurrentAccountId(accountId);
          });
        }
      },
    }
  )
);

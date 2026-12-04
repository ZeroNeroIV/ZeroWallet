// Settings Store - Manages app settings (MMKV persisted)
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { mmkvStorage } from './middleware/mmkvStorage';
import type { SettingsState } from '../types/store';
import type { AISettings } from '../types/ai';
import type { GoogleDriveSettings } from '../types/models';

// ============================================
// Default Settings
// ============================================

const defaultSalarySettings = {
  isEnabled: false,
  amount: 0,
  categoryId: '',
  targetVault: 'main' as const,
  payDay: 1,
  payTime: '09:00',
  lastProcessed: null,
  nextProcessing: getNextFirstOfMonth(),
};

const defaultNotificationSettings = {
  nudgeTime: '20:00',
  dailyNudgeEnabled: true,
  periodicNudgesEnabled: false,
  lowBalanceAlertEnabled: true,
  lowBalanceThreshold: 50,
  lowBalanceLastAlert: {},
  subscriptionRemindersEnabled: true,
  subscriptionDaysBefore: 2,
  recurringRemindersEnabled: true,
  recurringDaysBefore: 2,
  salaryReminderEnabled: true,
};

const defaultAppSettings = {
  theme: 'system' as const,
  themeFamily: 'swiss' as const,
  hapticFeedback: true,
  currency: 'USD',
};

const defaultSecuritySettings = {
  isEnabled: false,
  authType: 'none' as const,
  biometricEnabled: false,
  pinHash: null,
  autoLockTimeout: 0, // 0 = immediate re-auth
  lastAuthTime: null,
  failedAttempts: 0,
  maxFailedAttempts: 5,
  lockoutUntil: null,
  decoyPinHash: null,
  isDecoyMode: false,
};

export const defaultGoogleDriveSettings: GoogleDriveSettings = {
  isEnabled: false,
  isConnected: false,
  accountEmail: null,
  accountName: null,
  accountPicture: null,
  accessToken: null,
  refreshToken: null,
  tokenExpiresAt: null,
  clientId: null,
  frequency: 'daily',
  backupTime: '02:00',
  keepBackupCount: 5,
  wifiOnly: false,
  notifyOnBackup: true,
  lastBackupTime: null,
  lastBackupStatus: 'idle',
  lastBackupError: null,
};

const defaultAISettings: AISettings = {
  provider: 'groq',
  apiKey: null,
  geminiApiKey: null,
  groqApiKey: null,
  openrouterApiKey: null,
  customApiKey: null,
  customBaseUrl: 'http://localhost:11434/v1',
  selectedModel: 'llama-3.2-3b-preview',
  system1Enabled: true,
  isConfigured: false,
  totalTokensUsed: 0,
  conversationCount: 0,
  lastUsed: null,
};

// ============================================
// Helper Functions
// ============================================

function getNextFirstOfMonth(): number {
  const now = new Date();
  const nextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  return nextMonth.getTime();
}

// ============================================
// Settings Store
// ============================================

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      // State
      salarySettings: defaultSalarySettings,
      notificationSettings: defaultNotificationSettings,
      appSettings: defaultAppSettings,
      securitySettings: defaultSecuritySettings,
      googleDriveSettings: defaultGoogleDriveSettings,
      aiSettings: defaultAISettings,
      hasSeenIntro: false,

      // Actions
      markIntroSeen: () => set({ hasSeenIntro: true }),

      updateSalarySettings: (settings) => {
        set((state) => ({
          salarySettings: {
            ...state.salarySettings,
            ...settings,
          },
        }));

        console.log('[SettingsStore] Salary settings updated:', settings);
      },

      updateNotificationSettings: (settings) => {
        set((state) => ({
          notificationSettings: {
            ...state.notificationSettings,
            ...settings,
          },
        }));

        console.log('[SettingsStore] Notification settings updated:', settings);
      },

      updateAppSettings: (settings) => {
        set((state) => ({
          appSettings: {
            ...state.appSettings,
            ...settings,
          },
        }));

        console.log('[SettingsStore] App settings updated:', settings);
      },

      updateSecuritySettings: (settings) => {
        set((state) => ({
          securitySettings: {
            ...state.securitySettings,
            ...settings,
          },
        }));

        const redacted = {
          ...settings,
          ...(settings.pinHash !== undefined
            ? { pinHash: settings.pinHash ? '[REDACTED]' : null }
            : {}),
        };
        console.log('[SettingsStore] Security settings updated:', redacted);
      },

      updateGoogleDriveSettings: (settings) => {
        set((state) => ({
          googleDriveSettings: {
            ...state.googleDriveSettings,
            ...settings,
          },
        }));

        const redacted = {
          ...settings,
          ...(settings.accessToken !== undefined
            ? { accessToken: settings.accessToken ? '[REDACTED]' : null }
            : {}),
          ...(settings.refreshToken !== undefined
            ? { refreshToken: settings.refreshToken ? '[REDACTED]' : null }
            : {}),
        };
        console.log('[SettingsStore] Google Drive settings updated:', redacted);
      },

      disconnectGoogleDrive: () => {
        set((state) => ({
          googleDriveSettings: {
            ...defaultGoogleDriveSettings,
            clientId: state.googleDriveSettings.clientId,
          },
        }));

        console.log('[SettingsStore] Google Drive disconnected');
      },

      updateAISettings: (settings) => {
        set((state) => ({
          aiSettings: {
            ...state.aiSettings,
            ...settings,
            // Honor explicit isConfigured (e.g. keyless custom_openai / Ollama), else derive from apiKey
            isConfigured:
              settings.isConfigured !== undefined
                ? settings.isConfigured
                : settings.apiKey !== undefined
                  ? settings.apiKey !== null && settings.apiKey.length > 0
                  : state.aiSettings.isConfigured,
          },
        }));

        const redacted = {
          ...settings,
          ...(settings.apiKey !== undefined ? { apiKey: settings.apiKey ? '[REDACTED]' : null } : {}),
          ...(settings.geminiApiKey !== undefined
            ? { geminiApiKey: settings.geminiApiKey ? '[REDACTED]' : null }
            : {}),
          ...(settings.groqApiKey !== undefined
            ? { groqApiKey: settings.groqApiKey ? '[REDACTED]' : null }
            : {}),
          ...(settings.openrouterApiKey !== undefined
            ? { openrouterApiKey: settings.openrouterApiKey ? '[REDACTED]' : null }
            : {}),
          ...(settings.customApiKey !== undefined
            ? { customApiKey: settings.customApiKey ? '[REDACTED]' : null }
            : {}),
        };
        console.log('[SettingsStore] AI settings updated:', redacted);
      },

      resetSettings: () => {
        set({
          salarySettings: defaultSalarySettings,
          notificationSettings: defaultNotificationSettings,
          appSettings: defaultAppSettings,
          securitySettings: defaultSecuritySettings,
          googleDriveSettings: defaultGoogleDriveSettings,
          aiSettings: defaultAISettings,
        });

        console.log('[SettingsStore] All settings reset to defaults');
      },
    }),
    {
      name: 'settings-storage',
      storage: mmkvStorage,
      version: 6,
      migrate: (persistedState: any, version: number) => {
        // v5: googleDriveSettings
        if (version < 5) {
          if (!persistedState?.googleDriveSettings) {
            persistedState.googleDriveSettings = defaultGoogleDriveSettings;
          }
        }
        // v4: salary payTime (arrival time e.g. "15:00")
        if (version < 4) {
          if (persistedState?.salarySettings && !persistedState.salarySettings.payTime) {
            persistedState.salarySettings.payTime = '09:00';
          }
        }

        // Migrate old model names to new ones
        if (persistedState?.aiSettings?.selectedModel) {
          const oldModel = persistedState.aiSettings.selectedModel;
          const modelMigration: Record<string, string> = {
            'gemini-1.5-flash': 'gemini-3.8-flash',
            'gemini-1.5-pro': 'gemini-3.1-pro-preview',
            'gemini-2.0-flash-lite': 'gemini-3.5-flash-lite',
            'gemini-2.0-flash': 'gemini-2.5-flash',
            'gemini-2.0-pro': 'gemini-3.1-pro-preview',
          };

          if (modelMigration[oldModel]) {
            console.log(`[SettingsStore] Migrating model: ${oldModel} → ${modelMigration[oldModel]}`);
            persistedState.aiSettings.selectedModel = modelMigration[oldModel];
          } else if (oldModel.startsWith('gemini-1.5')) {
            persistedState.aiSettings.selectedModel = 'gemini-3.8-flash';
          }
        }

        // v3: low-balance alert throttle timestamps
        if (version < 3) {
          const n3 = persistedState?.notificationSettings;
          if (n3 && n3.lowBalanceLastAlert === undefined) {
            n3.lowBalanceLastAlert = {};
          }
        }

        // v2: salary payday + merged smart-nudge settings
        if (version < 2) {
          if (persistedState?.salarySettings && persistedState.salarySettings.payDay === undefined) {
            persistedState.salarySettings.payDay = 1;
          }
          const n = persistedState?.notificationSettings;
          if (n) {
            persistedState.notificationSettings = {
              nudgeTime: n.nudgeTime ?? '20:00',
              dailyNudgeEnabled: n.dailyNudgeEnabled ?? n.nudgesEnabled ?? true,
              periodicNudgesEnabled: n.periodicNudgesEnabled ?? false,
              lowBalanceAlertEnabled: n.lowBalanceAlertEnabled ?? true,
              lowBalanceThreshold: n.lowBalanceThreshold ?? 50,
              lowBalanceLastAlert: n.lowBalanceLastAlert ?? {},
              subscriptionRemindersEnabled:
                n.subscriptionRemindersEnabled ?? n.subscriptionReminders ?? true,
              subscriptionDaysBefore: n.subscriptionDaysBefore ?? 2,
              recurringRemindersEnabled:
                n.recurringRemindersEnabled ?? n.recurringReminders ?? true,
              recurringDaysBefore: n.recurringDaysBefore ?? 2,
              salaryReminderEnabled: n.salaryReminderEnabled ?? true,
            };
          }
        }

        return persistedState;
      },
    }
  )
);

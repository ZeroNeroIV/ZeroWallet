// Root Navigator - Switches between Auth and Main stacks
import React, { useEffect, useState, useRef } from 'react';
import { NavigationContainer, DefaultTheme } from '@react-navigation/native';
import { createStackNavigator } from '@react-navigation/stack';
import type { RootStackParamList } from '../types/navigation';
import type { LinkingOptions } from '@react-navigation/native';
import { AuthNavigator } from './AuthNavigator';
import { MainNavigator } from './MainNavigator';
import { useAuthStore } from '../store/authStore';
import { useSettingsStore } from '../store/settingsStore';
import { initDatabase } from '../database';
import BiometricLockScreen from '../screens/security/BiometricLockScreen';
import SplashScreen from '../screens/SplashScreen';
import IntroScreen from '../screens/IntroScreen';
import { View, Modal, StyleSheet, AppState, AppStateStatus } from 'react-native';
import {
  initializeNotificationChannels,
  requestNotificationPermission,
} from '../services/notifications/notificationService';
import {
  runAllBackgroundTasks,
  runMissedTasks,
  schedulePeriodicTaskRunner,
  stopPeriodicTaskRunner,
} from '../services/backgroundTasks';
import { scheduleDailyNudge, schedulePeriodicNudges, scheduleSalaryReminder } from '../services/notifications/scheduleNudges';
import { useTheme } from '../contexts/ThemeContext';
import { useThemeColors } from '../hooks/useThemeColors';

const Stack = createStackNavigator<RootStackParamList>();

// Deep linking configuration
const linking: LinkingOptions<RootStackParamList> = {
  prefixes: ['wallet://'],
  config: {
    screens: {
      Main: {
        initialRouteName: 'Dashboard',
        screens: {
          AddTransaction: {
            path: 'add-transaction',
            parse: {
              type: (type: string) => type as 'income' | 'expense' | 'transfer',
            },
          },
          GoogleDriveBackup: 'oauth/google',
        },
      },
      Auth: {
        screens: {
          Login: 'login',
          Signup: 'signup',
        },
      },
    },
  },
};

export function RootNavigator() {
  const [isInitializing, setIsInitializing] = useState(true);
  const [needsBiometricAuth, setNeedsBiometricAuth] = useState(false);
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const hasSeenIntro = useSettingsStore((state) => state.hasSeenIntro);
  const securitySettings = useSettingsStore((state) => state.securitySettings);
  const taskRunnerIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const appState = useRef<AppStateStatus>(AppState.currentState);
  const hasCheckedInitialLockRef = useRef(false);
  const hasRunMissedTasksRef = useRef(false);
  const pendingResumeTasksRef = useRef(false);
  const backgroundedAtRef = useRef<number | null>(null);
  const { isDark } = useTheme();
  const themeColors = useThemeColors();

  // Initialize database, notifications, and periodic scheduler
  useEffect(() => {
    const initialize = async () => {
      try {
        console.log('[App] Initializing...');

        // 1. Initialize database
        await initDatabase();
        console.log('[App] Database initialized');

        // 2. Initialize notification channels (Android)
        await initializeNotificationChannels();
        console.log('[App] Notification channels initialized');

        // 3. Request notification permission
        await requestNotificationPermission();

        // 4. Schedule daily nudge, periodic nudges and salary reminder
        await scheduleDailyNudge();
        await schedulePeriodicNudges();
        await scheduleSalaryReminder();

        // 5. Start periodic task runner (runs every hour while app is active)
        taskRunnerIntervalRef.current = schedulePeriodicTaskRunner(60);
      } catch (error) {
        console.error('[App] Initialization error:', error);
      } finally {
        setIsInitializing(false);
      }
    };

    initialize();

    // Cleanup on unmount
    return () => {
      if (taskRunnerIntervalRef.current) {
        stopPeriodicTaskRunner(taskRunnerIntervalRef.current);
      }
    };
  }, []);

  // Cold-start lock check (runs once per authenticated session) & reset on logout
  useEffect(() => {
    if (!isAuthenticated) {
      hasCheckedInitialLockRef.current = false;
      hasRunMissedTasksRef.current = false;
      pendingResumeTasksRef.current = false;
      backgroundedAtRef.current = null;
      setNeedsBiometricAuth(false);
      return;
    }

    if (!isInitializing && !hasCheckedInitialLockRef.current) {
      hasCheckedInitialLockRef.current = true;
      if (securitySettings.isEnabled) {
        const now = Date.now();
        const lastAuth = securitySettings.lastAuthTime;
        const timeout = securitySettings.autoLockTimeout * 1000;
        if (timeout === 0 || !lastAuth || now - lastAuth > timeout) {
          setNeedsBiometricAuth(true);
        }
      }
    }
  }, [
    isInitializing,
    isAuthenticated,
    securitySettings.isEnabled,
    securitySettings.autoLockTimeout,
    securitySettings.lastAuthTime,
  ]);

  // Run startup missed tasks once initialized, authenticated, and unlocked
  useEffect(() => {
    if (isInitializing || !isAuthenticated || needsBiometricAuth) return;

    const currentAccountId = useAuthStore.getState().currentAccountId;
    if (!currentAccountId) return;

    if (!hasRunMissedTasksRef.current) {
      hasRunMissedTasksRef.current = true;
      pendingResumeTasksRef.current = false;
      runMissedTasks(currentAccountId).catch((err) =>
        console.error('[App] runMissedTasks failed:', err)
      );
    } else if (pendingResumeTasksRef.current) {
      pendingResumeTasksRef.current = false;
      runAllBackgroundTasks(currentAccountId).catch((err) =>
        console.error('[App] runAllBackgroundTasks failed:', err)
      );
    }
  }, [isInitializing, isAuthenticated, needsBiometricAuth]);

  // Listen to app state changes (background -> active) without locking on Face ID 'inactive' sheet
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextAppState) => {
      if (nextAppState === 'background' && backgroundedAtRef.current === null) {
        backgroundedAtRef.current = Date.now();
      }

      if (appState.current !== 'active' && nextAppState === 'active') {
        const backgroundedAt = backgroundedAtRef.current;
        backgroundedAtRef.current = null;

        if (backgroundedAt !== null && isAuthenticated) {
          const timeout = securitySettings.autoLockTimeout * 1000;
          const elapsed = Date.now() - backgroundedAt;
          const shouldLock =
            securitySettings.isEnabled && (timeout === 0 || elapsed >= timeout);

          if (shouldLock) {
            pendingResumeTasksRef.current = true;
            setNeedsBiometricAuth(true);
          } else {
            const foregroundAccountId = useAuthStore.getState().currentAccountId;
            if (foregroundAccountId && !needsBiometricAuth) {
              runAllBackgroundTasks(foregroundAccountId).catch((err) =>
                console.error('[App] runAllBackgroundTasks failed:', err)
              );
            }
          }
        }
      }

      appState.current = nextAppState;
    });

    return () => {
      subscription.remove();
    };
  }, [isAuthenticated, securitySettings.isEnabled, securitySettings.autoLockTimeout, needsBiometricAuth]);

  // Handle successful biometric/PIN authentication
  const handleBiometricAuthenticated = () => {
    setNeedsBiometricAuth(false);
  };

  if (isInitializing) {
    return <SplashScreen />;
  }

  // Show intro video for first-time users
  if (!hasSeenIntro) {
    return <IntroScreen />;
  }

  const navigationTheme = {
    dark: isDark,
    colors: {
      primary: themeColors.primary,
      background: themeColors.background,
      card: themeColors.surface,
      text: themeColors.text,
      border: themeColors.border,
      notification: themeColors.accent,
    },
    fonts: DefaultTheme.fonts,
  };

  const showLockOverlay = isAuthenticated && needsBiometricAuth;

  return (
    <View style={styles.rootContainer}>
      <NavigationContainer theme={navigationTheme} linking={linking}>
        <Stack.Navigator screenOptions={{ headerShown: false }}>
          {isAuthenticated ? (
            <Stack.Screen name="Main" component={MainNavigator} />
          ) : (
            <Stack.Screen name="Auth" component={AuthNavigator} />
          )}
        </Stack.Navigator>
      </NavigationContainer>
      <Modal
        visible={showLockOverlay}
        animationType="none"
        transparent={false}
        statusBarTranslucent
        onRequestClose={() => {}}
      >
        <View style={styles.lockOverlay}>
          <BiometricLockScreen onAuthenticated={handleBiometricAuthenticated} />
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  rootContainer: {
    flex: 1,
  },
  lockOverlay: {
    flex: 1,
  },
});

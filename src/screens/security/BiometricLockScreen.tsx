/**
 * BiometricLockScreen — Simplizum Architectural Edition
 *
 * Full-screen cryptographic authorization shield:
 * - Minimal, high-contrast, razor-thin aesthetic
 * - Native biometric prompt (Face ID / Fingerprint)
 * - Sharp numeric PIN entry fallback
 * - Hardware lockout tracking with second countdown
 */

import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  Alert,
  ActivityIndicator,
  BackHandler,
} from 'react-native';
import MaterialCommunityIcons from 'react-native-vector-icons/MaterialCommunityIcons';
import { useSettingsStore } from '../../store/settingsStore';
import {
  authenticateWithBiometrics,
  checkBiometricCapabilities,
  getBiometricIcon,
  getBiometricTypeName,
} from '../../services/biometric/biometricAuth';
import { validatePinFormat, hashPin, resolvePinUnlockMode } from '../../services/biometric/pinUtils';
import { lightHaptic, mediumHaptic, errorHaptic } from '../../services/haptics/hapticFeedback';
import { useThemeColors } from '../../hooks/useThemeColors';
import { spacing } from '../../theme/spacing';
import { typography } from '../../theme/typography';

interface BiometricLockScreenProps {
  onAuthenticated: () => void;
}

export const BiometricLockScreen: React.FC<BiometricLockScreenProps> = ({ onAuthenticated }) => {
  const themeColors = useThemeColors();
  const { securitySettings, updateSecuritySettings } = useSettingsStore();

  const [showPinInput, setShowPinInput] = useState(false);
  const [pin, setPin] = useState('');
  const [isAuthenticating, setIsAuthenticating] = useState(false);
  const [biometricType, setBiometricType] = useState<'fingerprint' | 'faceId' | 'iris' | 'none'>('none');
  const [isLocked, setIsLocked] = useState(false);
  const [lockoutRemaining, setLockoutRemaining] = useState(0);
  const [hasAuthenticated, setHasAuthenticated] = useState(false);

  const biometricTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isMountedRef = useRef(true);
  const isAuthenticatingRef = useRef(false);

  const styles = useMemo(() => createStyles(themeColors), [themeColors]);

  useEffect(() => {
    isMountedRef.current = true;
    const backSub = BackHandler.addEventListener('hardwareBackPress', () => true);

    return () => {
      isMountedRef.current = false;
      backSub.remove();
      if (biometricTimerRef.current) {
        clearTimeout(biometricTimerRef.current);
        biometricTimerRef.current = null;
      }
    };
  }, []);

  const handleBiometricAuth = useCallback(async () => {
    const activeLockoutUntil = useSettingsStore.getState().securitySettings.lockoutUntil;
    if (
      hasAuthenticated ||
      isAuthenticatingRef.current ||
      (activeLockoutUntil && activeLockoutUntil > Date.now())
    ) {
      return;
    }

    isAuthenticatingRef.current = true;
    setIsAuthenticating(true);
    lightHaptic();

    try {
      const result = await authenticateWithBiometrics();
      if (!isMountedRef.current) return;

      if (result.success) {
        setHasAuthenticated(true);
        mediumHaptic();
        updateSecuritySettings({
          isDecoyMode: false,
          lastAuthTime: Date.now(),
          failedAttempts: 0,
          lockoutUntil: null,
        });
        onAuthenticated();
      } else {
        errorHaptic();
        setShowPinInput(true);
      }
    } finally {
      isAuthenticatingRef.current = false;
      if (isMountedRef.current) {
        setIsAuthenticating(false);
      }
    }
  }, [hasAuthenticated, updateSecuritySettings, onAuthenticated]);

  // Manage hardware lockout countdown with full interval cleanup
  useEffect(() => {
    const lockoutUntil = securitySettings.lockoutUntil;
    if (!lockoutUntil) {
      setIsLocked(false);
      setLockoutRemaining(0);
      return;
    }

    const now = Date.now();
    if (now >= lockoutUntil) {
      setIsLocked(false);
      setLockoutRemaining(0);
      updateSecuritySettings({ lockoutUntil: null, failedAttempts: 0 });
      return;
    }

    setIsLocked(true);
    setLockoutRemaining(Math.ceil((lockoutUntil - now) / 1000));

    const interval = setInterval(() => {
      const newRemaining = Math.ceil((lockoutUntil - Date.now()) / 1000);
      if (newRemaining <= 0) {
        clearInterval(interval);
        setIsLocked(false);
        setLockoutRemaining(0);
        updateSecuritySettings({ lockoutUntil: null, failedAttempts: 0 });
      } else {
        setLockoutRemaining(newRemaining);
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [securitySettings.lockoutUntil, updateSecuritySettings]);

  // Check biometric capabilities and trigger auto-prompt only if not locked out
  useEffect(() => {
    if (hasAuthenticated) return;

    let cancelled = false;
    (async () => {
      const capabilities = await checkBiometricCapabilities();
      if (cancelled || !isMountedRef.current) return;

      setBiometricType(capabilities.biometricType);
      const lockoutActive =
        securitySettings.lockoutUntil !== null && securitySettings.lockoutUntil > Date.now();

      if (
        capabilities.isAvailable &&
        securitySettings.authType === 'biometric' &&
        !lockoutActive
      ) {
        if (biometricTimerRef.current) {
          clearTimeout(biometricTimerRef.current);
        }
        biometricTimerRef.current = setTimeout(() => {
          biometricTimerRef.current = null;
          handleBiometricAuth();
        }, 400);
      }
    })();

    return () => {
      cancelled = true;
      if (biometricTimerRef.current) {
        clearTimeout(biometricTimerRef.current);
        biometricTimerRef.current = null;
      }
    };
  }, [
    hasAuthenticated,
    securitySettings.authType,
    securitySettings.lockoutUntil,
    handleBiometricAuth,
  ]);

  const handlePinSubmit = () => {
    lightHaptic();

    const activeLockoutUntil = securitySettings.lockoutUntil;
    if (isLocked || (activeLockoutUntil && activeLockoutUntil > Date.now())) {
      const remaining = activeLockoutUntil
        ? Math.max(1, Math.ceil((activeLockoutUntil - Date.now()) / 1000))
        : lockoutRemaining;
      errorHaptic();
      Alert.alert(
        'HARDWARE LOCKOUT',
        `Too many failed attempts. Try again in ${remaining} seconds.`
      );
      return;
    }

    const validation = validatePinFormat(pin);
    if (!validation.valid) {
      errorHaptic();
      Alert.alert('INVALID PIN', validation.error);
      return;
    }

    setIsAuthenticating(true);

    const unlockMode = resolvePinUnlockMode(
      pin,
      securitySettings.pinHash,
      securitySettings.decoyPinHash
    );

    if (unlockMode === 'primary' || unlockMode === 'decoy') {
      setHasAuthenticated(true);
      mediumHaptic();
      const activeHash =
        unlockMode === 'primary' ? securitySettings.pinHash : securitySettings.decoyPinHash;
      const upgradedHash =
        activeHash && activeHash.startsWith('pbkdf2:') ? activeHash : hashPin(pin);
      updateSecuritySettings({
        ...(unlockMode === 'primary' ? { pinHash: upgradedHash } : { decoyPinHash: upgradedHash }),
        isDecoyMode: unlockMode === 'decoy',
        lastAuthTime: Date.now(),
        failedAttempts: 0,
        lockoutUntil: null,
      });
      setPin('');
      onAuthenticated();
    } else {
      errorHaptic();
      const newFailedAttempts = securitySettings.failedAttempts + 1;

      if (newFailedAttempts >= securitySettings.maxFailedAttempts) {
        const lockoutUntil = Date.now() + 5 * 60 * 1000;
        updateSecuritySettings({
          failedAttempts: newFailedAttempts,
          lockoutUntil,
        });
        setIsLocked(true);
        setLockoutRemaining(300);
        Alert.alert('LOCKOUT ACTIVATED', 'Account locked for 5 minutes due to repeated failed entries.');
      } else {
        updateSecuritySettings({ failedAttempts: newFailedAttempts });
        Alert.alert(
          'INCORRECT PIN',
          `${securitySettings.maxFailedAttempts - newFailedAttempts} attempts remaining before lockout.`
        );
      }
      setPin('');
    }

    setIsAuthenticating(false);
  };

  return (
    <View style={styles.root}>
      <View style={styles.centerCard}>
        {/* Architectural Header */}
        <View style={styles.cardHeader}>
          <Text style={styles.cardSuper}>HARDWARE ENCLAVE ACCESS</Text>
          <Text style={styles.cardTitle}>ZERO WALLET</Text>
        </View>

        {/* Lock status row */}
        <View style={styles.statusBox}>
          <MaterialCommunityIcons
            name={isLocked ? 'shield-alert' : 'shield-key-outline'}
            size={22}
            color={isLocked ? '#FF3B30' : themeColors.text}
          />
          <Text style={[styles.statusText, isLocked ? styles.statusTextDanger : null]}>
            {isLocked ? 'SYSTEM LOCKED' : 'AUTHENTICATION REQUIRED'}
          </Text>
        </View>

        {isLocked ? (
          <View style={styles.lockoutBox}>
            <Text style={styles.lockoutTitle}>LOCKOUT IN EFFECT</Text>
            <Text style={styles.lockoutSub}>
              Enclave locked for {lockoutRemaining}s due to invalid security attempts.
            </Text>
          </View>
        ) : (
          <>
            {!showPinInput && securitySettings.authType === 'biometric' ? (
              <View style={styles.authActionArea}>
                <TouchableOpacity
                  style={styles.primaryAuthButton}
                  onPress={handleBiometricAuth}
                  disabled={isAuthenticating}
                >
                  {isAuthenticating ? (
                    <ActivityIndicator color={themeColors.background} size="small" />
                  ) : (
                    <>
                      <MaterialCommunityIcons
                        name={getBiometricIcon(biometricType)}
                        size={20}
                        color={themeColors.background}
                      />
                      <Text style={styles.primaryAuthText}>
                        UNLOCK WITH {getBiometricTypeName(biometricType).toUpperCase()}
                      </Text>
                    </>
                  )}
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.fallbackButton}
                  onPress={() => {
                    lightHaptic();
                    setShowPinInput(true);
                  }}
                >
                  <Text style={styles.fallbackText}>USE MASTER PIN INSTEAD</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <View style={styles.authActionArea}>
                <Text style={styles.pinInstruction}>ENTER 4-6 DIGIT MASTER PIN</Text>
                <TextInput
                  style={styles.pinInput}
                  value={pin}
                  onChangeText={setPin}
                  keyboardType="numeric"
                  secureTextEntry
                  maxLength={6}
                  placeholder="····"
                  placeholderTextColor={themeColors.textSecondary}
                  onSubmitEditing={handlePinSubmit}
                  autoFocus
                />

                <TouchableOpacity
                  style={[styles.primaryAuthButton, pin.length < 4 ? styles.buttonMuted : null]}
                  onPress={handlePinSubmit}
                  disabled={isAuthenticating || pin.length < 4}
                >
                  {isAuthenticating ? (
                    <ActivityIndicator color={themeColors.background} size="small" />
                  ) : (
                    <Text style={styles.primaryAuthText}>VERIFY & AUTHORIZE</Text>
                  )}
                </TouchableOpacity>

                {securitySettings.authType === 'biometric' && (
                  <TouchableOpacity
                    style={styles.fallbackButton}
                    onPress={() => {
                      lightHaptic();
                      setShowPinInput(false);
                      setPin('');
                    }}
                  >
                    <Text style={styles.fallbackText}>
                      SWITCH TO {getBiometricTypeName(biometricType).toUpperCase()}
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
            )}
          </>
        )}
      </View>

      {/* Footer Info */}
      <View style={styles.footer}>
        <Text style={styles.footerText}>SECURE CRYPTOGRAPHIC ENCLAVE · PBKDF2 · SHA-256</Text>
      </View>
    </View>
  );
};

export default BiometricLockScreen;

const createStyles = (theme: any) =>
  StyleSheet.create({
    root: {
      flex: 1,
      backgroundColor: theme.background,
      justifyContent: 'center',
      alignItems: 'center',
      padding: spacing.lg,
    },
    centerCard: {
      width: '100%',
      maxWidth: 380,
      borderWidth: 1,
      borderColor: theme.hairline || theme.border,
      backgroundColor: theme.card || theme.surface,
      borderRadius: 2,
      padding: spacing.xl,
    },
    cardHeader: {
      borderBottomWidth: 1,
      borderBottomColor: theme.hairline || theme.border,
      paddingBottom: spacing.md,
      marginBottom: spacing.md,
    },
    cardSuper: {
      ...typography.caption,
      color: theme.textSecondary,
      fontSize: 10,
      letterSpacing: 1.5,
      fontWeight: '700',
      marginBottom: 2,
    },
    cardTitle: {
      ...typography.h2,
      color: theme.text,
      letterSpacing: 1,
      fontWeight: '700',
    },
    statusBox: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      borderWidth: 1,
      borderColor: theme.hairline || theme.border,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      borderRadius: 2,
      backgroundColor: theme.background,
      marginBottom: spacing.lg,
    },
    statusText: {
      ...typography.caption,
      color: theme.text,
      fontWeight: '700',
      fontSize: 11,
      letterSpacing: 0.8,
    },
    statusTextDanger: {
      color: '#FF3B30',
    },
    lockoutBox: {
      borderWidth: 1,
      borderColor: '#FF3B30',
      backgroundColor: '#FF3B3010',
      padding: spacing.md,
      borderRadius: 2,
    },
    lockoutTitle: {
      ...typography.caption,
      color: '#FF3B30',
      fontWeight: '700',
      letterSpacing: 1,
      marginBottom: 2,
    },
    lockoutSub: {
      ...typography.body,
      color: theme.text,
      fontSize: 12,
    },
    authActionArea: {
      width: '100%',
    },
    primaryAuthButton: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.xs + 2,
      backgroundColor: theme.text,
      paddingVertical: spacing.md,
      borderRadius: 2,
    },
    primaryAuthText: {
      ...typography.caption,
      color: theme.background,
      fontWeight: '700',
      letterSpacing: 1,
      fontSize: 12,
    },
    buttonMuted: {
      opacity: 0.4,
    },
    fallbackButton: {
      marginTop: spacing.md,
      paddingVertical: spacing.sm,
      alignItems: 'center',
    },
    fallbackText: {
      ...typography.caption,
      color: theme.textSecondary,
      fontSize: 11,
      fontWeight: '700',
      letterSpacing: 0.8,
      textDecorationLine: 'underline',
    },
    pinInstruction: {
      ...typography.caption,
      color: theme.textSecondary,
      fontSize: 10,
      fontWeight: '700',
      letterSpacing: 1,
      marginBottom: spacing.xs,
    },
    pinInput: {
      borderWidth: 1,
      borderColor: theme.hairline || theme.border,
      backgroundColor: theme.background,
      color: theme.text,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm + 2,
      borderRadius: 2,
      fontFamily: 'monospace',
      fontSize: 22,
      letterSpacing: 12,
      textAlign: 'center',
      marginBottom: spacing.md,
    },
    footer: {
      position: 'absolute',
      bottom: spacing.xl,
      alignItems: 'center',
    },
    footerText: {
      ...typography.caption,
      color: theme.textSecondary,
      fontSize: 9,
      letterSpacing: 1,
      opacity: 0.6,
    },
  });

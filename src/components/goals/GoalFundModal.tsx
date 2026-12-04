/**
 * Purpose: Direct Wallet Funding Modal for a Savings Goal.
 * 
 * Supports:
 * - Selecting source Wallet with derived real-time balance
 * - Quick contribution chips
 * - Immediate ledger logging and goal progress update
 */

import React, { useState, useEffect, useMemo, useCallback, memo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Alert,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import { useThemeColors } from '../../hooks/useThemeColors';
import { spacing, borderRadius } from '../../theme/spacing';
import { typography } from '../../theme/typography';
import { formatCurrency, getCurrencySymbol } from '../../utils/currencyFormatter';
import { triggerHaptic } from '../../services/haptics/hapticFeedback';
import { WalletRepository } from '../../database/repositories/WalletRepository';
import type { Goal, Wallet } from '../../types/models';

interface WalletWithDerivedBalance extends Wallet {
  derivedBalance: number;
}

interface GoalFundModalProps {
  visible: boolean;
  goal: Goal | null;
  currency: string;
  accountId: string;
  onClose: () => void;
  onConfirmFund: (params: {
    goalId: string;
    walletId?: string;
    amount: number;
  }) => Promise<void>;
}

export const GoalFundModal = memo(function GoalFundModal({
  visible,
  goal,
  currency,
  accountId,
  onClose,
  onConfirmFund,
}: GoalFundModalProps) {
  const themeColors = useThemeColors();
  const currencySymbol = useMemo(() => getCurrencySymbol(currency), [currency]);

  const [amount, setAmount] = useState('');
  const [wallets, setWallets] = useState<WalletWithDerivedBalance[]>([]);
  const [selectedWalletId, setSelectedWalletId] = useState<string | undefined>(undefined);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const loadWallets = useCallback(async () => {
    if (!accountId) return;
    try {
      const walletRepo = new WalletRepository();
      const [walletList, derivedBalances] = await Promise.all([
        walletRepo.findByAccount(accountId),
        walletRepo.getDerivedBalances(accountId),
      ]);
      const list: WalletWithDerivedBalance[] = walletList.map((w) => ({
        ...w,
        derivedBalance: derivedBalances[w.id] ?? 0,
      }));
      setWallets(list);
      if (list.length > 0) {
        const defaultWallet = list.find((w) => w.isDefault) || list[0];
        setSelectedWalletId(defaultWallet.id);
      } else {
        setSelectedWalletId(undefined);
      }
    } catch (err) {
      console.error('[GoalFundModal] Failed to load wallets:', err);
    }
  }, [accountId]);

  useEffect(() => {
    if (visible && accountId) {
      loadWallets();
      setAmount('');
    }
  }, [visible, accountId, loadWallets]);

  if (!goal) return null;

  const target = goal.targetAmount || 0;
  const current = goal.currentAmount || 0;
  const remaining = Math.max(0, target - current);

  const handleQuickAdd = (delta: number) => {
    triggerHaptic('impactLight');
    const cur = parseFloat(amount) || 0;
    const nextValue = Math.round((cur + delta) * 1000) / 1000;
    setAmount(nextValue.toString());
  };

  const handleFillRemaining = () => {
    triggerHaptic('impactMedium');
    if (remaining > 0) {
      setAmount(remaining.toString());
    }
  };

  const handleConfirm = async () => {
    const parsedAmount = parseFloat(amount);
    if (isNaN(parsedAmount) || parsedAmount <= 0) {
      Alert.alert('Invalid Amount', 'Please enter an amount greater than 0');
      return;
    }

    try {
      setIsSubmitting(true);
      triggerHaptic('notificationSuccess');
      await onConfirmFund({
        goalId: goal.id,
        walletId: selectedWalletId,
        amount: parsedAmount,
      });
      onClose();
    } catch (err: any) {
      console.error('[GoalFundModal] Funding failed:', err);
      Alert.alert('Error', err?.message || 'Failed to fund goal');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent={true}
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.modalOverlay}
      >
        <View
          style={[
            styles.sheetContainer,
            {
              backgroundColor: themeColors.surface,
              borderColor: themeColors.border,
            },
          ]}
        >
          {/* Header */}
          <View style={[styles.headerBar, { borderBottomColor: themeColors.borderSubtle }]}>
            <View>
              <Text style={[styles.headerSubtitle, { color: themeColors.textMuted }]}>
                CAPITAL ALLOCATION
              </Text>
              <Text style={[styles.headerTitle, { color: themeColors.text }]}>
                Fund {goal.name}
              </Text>
            </View>

            <TouchableOpacity
              onPress={onClose}
              style={[styles.closeButton, { borderColor: themeColors.borderSubtle }]}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            >
              <Icon name="close" size={18} color={themeColors.text} />
            </TouchableOpacity>
          </View>

          <ScrollView
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
          >
            {/* Goal Target Overview Card */}
            <View
              style={[
                styles.overviewCard,
                {
                  backgroundColor: themeColors.surfaceElevated,
                  borderColor: themeColors.border,
                },
              ]}
            >
              <View style={styles.overviewCol}>
                <Text style={[styles.metaLabel, { color: themeColors.textMuted }]}>
                  CURRENT SAVED
                </Text>
                <Text style={[styles.metaValue, { color: themeColors.text }]}>
                  {formatCurrency(current, currency)}
                </Text>
              </View>

              <View
                style={[
                  styles.metaDivider,
                  { backgroundColor: themeColors.borderSubtle },
                ]}
              />

              <View style={styles.overviewCol}>
                <Text style={[styles.metaLabel, { color: themeColors.textMuted }]}>
                  REMAINING TO TARGET
                </Text>
                <Text style={[styles.metaValue, { color: themeColors.accent }]}>
                  {remaining > 0 ? formatCurrency(remaining, currency) : 'Target Reached'}
                </Text>
              </View>
            </View>

            {/* Amount Input */}
            <View style={styles.inputSection}>
              <Text style={[styles.sectionHeading, { color: themeColors.textSecondary }]}>
                CONTRIBUTION AMOUNT ({currency})
              </Text>
              <View
                style={[
                  styles.amountInputRow,
                  {
                    backgroundColor: themeColors.surfaceElevated,
                    borderColor: themeColors.border,
                  },
                ]}
              >
                <Text style={[styles.currencyPrefix, { color: themeColors.textMuted }]}>
                  {currencySymbol}
                </Text>
                <TextInput
                  style={[styles.amountInput, { color: themeColors.text }]}
                  placeholder="0.00"
                  placeholderTextColor={themeColors.textMuted}
                  keyboardType="decimal-pad"
                  value={amount}
                  onChangeText={setAmount}
                  autoFocus={true}
                />
              </View>

              {/* Quick Increment Chips */}
              <View style={styles.quickChipsRow}>
                {[50, 100, 250, 500].map((inc) => (
                  <TouchableOpacity
                    key={inc}
                    style={[
                      styles.chipButton,
                      {
                        borderColor: themeColors.borderSubtle,
                        backgroundColor: themeColors.surfaceElevated,
                      },
                    ]}
                    onPress={() => handleQuickAdd(inc)}
                  >
                    <Text style={[styles.chipText, { color: themeColors.textSecondary }]}>
                      +{currencySymbol} {inc}
                    </Text>
                  </TouchableOpacity>
                ))}

                {remaining > 0 && (
                  <TouchableOpacity
                    style={[
                      styles.chipButton,
                      styles.fillChip,
                      {
                        borderColor: themeColors.accent,
                        backgroundColor: `${themeColors.accent}15`,
                      },
                    ]}
                    onPress={handleFillRemaining}
                  >
                    <Text style={[styles.chipText, { color: themeColors.accent }]}>
                      ALL REMAINING
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>

            {/* Source Wallet Selector */}
            {wallets.length > 0 && (
              <View style={styles.walletSection}>
                <Text style={[styles.sectionHeading, { color: themeColors.textSecondary }]}>
                  DEBIT FROM WALLET
                </Text>

                <View style={styles.walletsList}>
                  {wallets.map((w) => {
                    const isSelected = w.id === selectedWalletId;
                    return (
                      <TouchableOpacity
                        key={w.id}
                        style={[
                          styles.walletRow,
                          isSelected
                            ? { backgroundColor: themeColors.surfaceElevated }
                            : styles.walletRowUnselected,
                          {
                            borderColor: isSelected ? themeColors.text : themeColors.border,
                          },
                        ]}
                        onPress={() => {
                          triggerHaptic('selection');
                          setSelectedWalletId(w.id);
                        }}
                      >
                        <View style={styles.walletLeft}>
                          <Icon
                            name={isSelected ? 'check-circle' : 'circle-outline'}
                            size={16}
                            color={isSelected ? themeColors.text : themeColors.textMuted}
                          />
                          <Text style={[styles.walletName, { color: themeColors.text }]}>
                            {w.name}
                          </Text>
                        </View>

                        <Text style={[styles.walletBalance, { color: themeColors.textSecondary }]}>
                          {formatCurrency(w.derivedBalance, currency)}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>
            )}
          </ScrollView>

          {/* Footer Bar */}
          <View style={[styles.footerBar, { borderTopColor: themeColors.borderSubtle }]}>
            <TouchableOpacity
              style={[styles.cancelButton, { borderColor: themeColors.border }]}
              onPress={onClose}
              disabled={isSubmitting}
            >
              <Text style={[styles.cancelButtonText, { color: themeColors.textSecondary }]}>
                CANCEL
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.confirmButton, { backgroundColor: themeColors.text }]}
              onPress={handleConfirm}
              disabled={isSubmitting}
            >
              <Text style={[styles.confirmButtonText, { color: themeColors.background }]}>
                {isSubmitting ? 'PROCESSING...' : 'CONFIRM ALLOCATION'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
});

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    justifyContent: 'flex-end',
  },
  sheetContainer: {
    maxHeight: '85%',
    borderTopWidth: 1,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderTopLeftRadius: borderRadius.sm,
    borderTopRightRadius: borderRadius.sm,
  },
  headerBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderBottomWidth: 1,
  },
  headerSubtitle: {
    fontSize: 9,
    fontWeight: typography.weights.bold,
    letterSpacing: 1,
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: typography.weights.bold,
    letterSpacing: -0.3,
    marginTop: 2,
  },
  closeButton: {
    width: 32,
    height: 32,
    borderWidth: 1,
    borderRadius: borderRadius.xs,
    justifyContent: 'center',
    alignItems: 'center',
  },
  scroll: {
    paddingHorizontal: spacing.lg,
  },
  scrollContent: {
    paddingVertical: spacing.md,
    gap: spacing.lg,
  },
  overviewCard: {
    flexDirection: 'row',
    borderWidth: 1,
    borderRadius: borderRadius.xs,
    padding: spacing.md,
    alignItems: 'center',
  },
  overviewCol: {
    flex: 1,
    alignItems: 'center',
  },
  metaDivider: {
    width: 1,
    height: 28,
  },
  metaLabel: {
    fontSize: 8,
    fontWeight: typography.weights.bold,
    letterSpacing: 0.8,
    marginBottom: 4,
  },
  metaValue: {
    fontSize: 14,
    fontWeight: typography.weights.bold,
    fontVariant: ['tabular-nums'],
  },
  inputSection: {
    gap: spacing.xs,
  },
  sectionHeading: {
    fontSize: 9,
    fontWeight: typography.weights.bold,
    letterSpacing: 0.8,
  },
  amountInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: borderRadius.xs,
    paddingHorizontal: spacing.md,
  },
  currencyPrefix: {
    fontSize: 18,
    fontWeight: typography.weights.bold,
    marginRight: spacing.xs,
  },
  amountInput: {
    flex: 1,
    fontSize: 20,
    fontWeight: typography.weights.bold,
    fontVariant: ['tabular-nums'],
    paddingVertical: spacing.md,
  },
  quickChipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    marginTop: spacing.xs,
  },
  chipButton: {
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderWidth: 1,
    borderRadius: borderRadius.xs,
  },
  fillChip: {
    flexGrow: 1,
    alignItems: 'center',
  },
  chipText: {
    fontSize: 10,
    fontWeight: typography.weights.bold,
    fontVariant: ['tabular-nums'],
  },
  walletSection: {
    gap: spacing.xs,
  },
  walletsList: {
    gap: spacing.xs,
  },
  walletRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderWidth: 1,
    borderRadius: borderRadius.xs,
  },
  walletRowUnselected: {
    backgroundColor: 'transparent',
  },
  walletLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  walletName: {
    fontSize: 13,
    fontWeight: typography.weights.medium,
  },
  walletBalance: {
    fontSize: 13,
    fontWeight: typography.weights.bold,
    fontVariant: ['tabular-nums'],
  },
  footerBar: {
    flexDirection: 'row',
    padding: spacing.md,
    gap: spacing.md,
    borderTopWidth: 1,
  },
  cancelButton: {
    flex: 1,
    paddingVertical: spacing.md,
    borderWidth: 1,
    borderRadius: borderRadius.xs,
    alignItems: 'center',
  },
  cancelButtonText: {
    fontSize: 11,
    fontWeight: typography.weights.bold,
    letterSpacing: 0.8,
  },
  confirmButton: {
    flex: 2,
    paddingVertical: spacing.md,
    borderRadius: borderRadius.xs,
    alignItems: 'center',
  },
  confirmButtonText: {
    fontSize: 11,
    fontWeight: typography.weights.bold,
    letterSpacing: 0.8,
  },
});

// Accounts List Screen - Shows all accounts for the current user
import React, { useEffect, useState, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Alert,
  RefreshControl,
  } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { useNavigation, useFocusEffect } from '@react-navigation/native';
import type { StackNavigationProp } from '@react-navigation/stack';
import type { MainStackParamList } from '../../types/navigation';
import Icon from 'react-native-vector-icons/MaterialCommunityIcons';
import { useAuthStore } from '../../store/authStore';
import { useAccountStore } from '../../store/accountStore';
import { AccountRepository } from '../../database/repositories/AccountRepository';
import { TransactionRepository } from '../../database/repositories/TransactionRepository';
import { calculateVaultBalances, normalizeAccountBalance } from '../../utils/balanceCalculator';
import { formatCurrency } from '../../utils/currencyFormatter';
import type { Account } from '../../types/models';
import { colors } from '../../theme/colors';
import { spacing, borderRadius } from '../../theme/spacing';
import { typography } from '../../theme/typography';
import { Button } from '../../components/forms/Button';
import { useThemeColors } from '../../hooks/useThemeColors';

type AccountsListNavigationProp = StackNavigationProp<
  MainStackParamList,
  'AccountsList'
>;

export default function AccountsListScreen() {
  const navigation = useNavigation<AccountsListNavigationProp>();
  const currentUser = useAuthStore((state) => state.currentUser);
  const currentAccountId = useAuthStore((state) => state.currentAccountId);
  const switchAccount = useAuthStore((state) => state.switchAccount);
  const balances = useAccountStore((state) => state.balances);
  const dataRevision = useAccountStore((state) => state.dataRevision);
  const themeColors = useThemeColors();

  const [accounts, setAccounts] = useState<Account[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [isReordering, setIsReordering] = useState(false);

  const styles = useMemo(() => createStyles(themeColors), [themeColors]);

  const loadAccounts = useCallback(async () => {
    if (!currentUser) {
      setLoading(false);
      setRefreshing(false);
      return;
    }

    try {
      const accountRepo = new AccountRepository();
      const txRepo = new TransactionRepository();
      const userAccounts = await accountRepo.findByUser(currentUser.id);
      setAccounts(userAccounts);

      const accountStore = useAccountStore.getState();
      await Promise.all(
        userAccounts.map(async (acc) => {
          try {
            const txs = await txRepo.findByAccount(acc.id);
            const calc = calculateVaultBalances(txs);
            accountStore.replaceBalance(acc.id, calc);
          } catch (syncErr) {
            console.warn(`[AccountsList] Balance sync warning for ${acc.id}:`, syncErr);
          }
        })
      );
    } catch (error) {
      console.error('[AccountsList] Failed to load accounts:', error);
      Alert.alert('Error', 'Failed to load accounts');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [currentUser]);

  useFocusEffect(
    useCallback(() => {
      loadAccounts();
    }, [loadAccounts])
  );

  useEffect(() => {
    loadAccounts();
  }, [loadAccounts, dataRevision]);

  const handleRefresh = () => {
    setRefreshing(true);
    loadAccounts();
  };

  const handleSwitchAccount = (accountId: string) => {
    if (accountId === currentAccountId) return;

    Alert.alert(
      'Switch Account',
      'Are you sure you want to switch to this account?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Switch',
          onPress: () => {
            switchAccount(accountId);
            navigation.goBack();
          },
        },
      ]
    );
  };

  const handleMoveAccount = useCallback(
    async (index: number, direction: -1 | 1) => {
      if (!currentUser) return;
      const targetIndex = index + direction;
      if (targetIndex < 0 || targetIndex >= accounts.length) return;
      const next = [...accounts];
      const [moved] = next.splice(index, 1);
      next.splice(targetIndex, 0, moved);
      setAccounts(next);
      await new AccountRepository().reorderAccounts(
        currentUser.id,
        next.map((a) => a.id)
      );
    },
    [accounts, currentUser]
  );

  const renderAccount = ({ item, index }: { item: Account; index: number }) => {
    const isCurrent = item.id === currentAccountId;
    const rawBalance = balances[item.id];
    const balance = rawBalance ? normalizeAccountBalance(rawBalance, item.id) : null;

    return (
      <View
        style={[styles.accountCard, isCurrent && styles.accountCardActive]}
      >
        <TouchableOpacity
          style={styles.accountTouchable}
          onPress={() => handleSwitchAccount(item.id)}
          activeOpacity={0.7}
        >
          <View
            style={[styles.iconContainer, { backgroundColor: item.color + '20' }]}
          >
            <Icon name={item.icon} size={32} color={item.color} />
          </View>

          <View style={styles.accountInfo}>
            <View style={styles.accountHeader}>
              <Text style={styles.accountName}>{item.name}</Text>
              {isCurrent && (
                <View style={styles.currentBadge}>
                  <Text style={styles.currentBadgeText}>Current</Text>
                </View>
              )}
            </View>

            <Text style={styles.currency}>{item.currency}</Text>

            {balance && (
              <Text style={styles.balance}>
                {formatCurrency(balance.totalBalance, item.currency)}
              </Text>
            )}
          </View>

          <Icon
            name={isCurrent ? 'check-circle' : 'chevron-right'}
            size={24}
            color={isCurrent ? colors.semantic.success : themeColors.textSecondary}
          />
        </TouchableOpacity>

        {isReordering ? (
          <View style={styles.reorderCol}>
            <TouchableOpacity
              disabled={index === 0}
              onPress={() => handleMoveAccount(index, -1)}
              style={styles.reorderIconBtn}
              accessibilityLabel={`Move ${item.name} up`}
            >
              <Icon
                name="arrow-up"
                size={18}
                color={index === 0 ? themeColors.border : themeColors.text}
              />
            </TouchableOpacity>
            <TouchableOpacity
              disabled={index === accounts.length - 1}
              onPress={() => handleMoveAccount(index, 1)}
              style={styles.reorderIconBtn}
              accessibilityLabel={`Move ${item.name} down`}
            >
              <Icon
                name="arrow-down"
                size={18}
                color={index === accounts.length - 1 ? themeColors.border : themeColors.text}
              />
            </TouchableOpacity>
          </View>
        ) : (
          <TouchableOpacity
            style={styles.settingsButton}
            onPress={() => navigation.navigate('AccountSettings', { accountId: item.id })}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          >
            <Icon name="cog-outline" size={22} color={themeColors.textSecondary} />
          </TouchableOpacity>
        )}
      </View>
    );
  };

  if (loading) {
    return (
      <View style={styles.centerContainer}>
        <Text>Loading accounts...</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {accounts.length > 1 ? (
        <View style={styles.reorderBar}>
          <Text style={styles.reorderBarHint}>
            {isReordering ? 'Tap arrows to reorder accounts' : `${accounts.length} accounts`}
          </Text>
          <TouchableOpacity onPress={() => setIsReordering((prev) => !prev)}>
            <Text style={styles.reorderBarBtn}>{isReordering ? 'DONE' : 'REORDER'}</Text>
          </TouchableOpacity>
        </View>
      ) : null}
      <FlashList
        data={accounts}
        extraData={{ currentAccountId, balances, isReordering }}
        renderItem={renderAccount}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={handleRefresh} />
        }
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            <Icon name="wallet-outline" size={64} color={themeColors.textSecondary} />
            <Text style={styles.emptyText}>No accounts found</Text>
          </View>
        }
      />

      <View style={styles.footer}>
        <Button
          title="Create New Account"
          onPress={() => navigation.navigate('CreateAccount')}
          leftIcon={<Icon name="plus" size={20} color={themeColors.surface} />}
        />
      </View>
    </View>
  );
}

const createStyles = (themeColors: ReturnType<typeof useThemeColors>) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: themeColors.background,
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  listContent: {
    padding: spacing.md,
    flexGrow: 1,
  },
  accountCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: themeColors.surface,
    padding: spacing.md,
    borderRadius: borderRadius.lg,
    marginBottom: spacing.md,
    borderWidth: 2,
    borderColor: 'transparent',
    overflow: 'hidden',
  },
  accountCardActive: {
    borderColor: colors.semantic.success,
    backgroundColor: colors.semantic.successLight,
    marginHorizontal: -4,
    paddingHorizontal: spacing.md + 4,
  },
  accountTouchable: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  iconContainer: {
    width: 56,
    height: 56,
    borderRadius: borderRadius.md,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: spacing.md,
    flexShrink: 0,
  },
  accountInfo: {
    flex: 1,
  },
  accountHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: spacing.xs,
  },
  accountName: {
    fontSize: typography.fontSize.lg,
    fontWeight: typography.fontWeight.semiBold,
    color: themeColors.text,
    marginRight: spacing.sm,
  },
  currentBadge: {
    backgroundColor: colors.semantic.success,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: borderRadius.sm,
  },
  currentBadgeText: {
    fontSize: typography.fontSize.xs,
    fontWeight: typography.fontWeight.medium,
    color: themeColors.surface,
  },
  currency: {
    fontSize: typography.fontSize.sm,
    color: themeColors.textSecondary,
    marginBottom: spacing.xs,
  },
  balance: {
    fontSize: typography.fontSize.xl,
    fontWeight: typography.fontWeight.bold,
    color: themeColors.text,
  },
  settingsButton: {
    padding: spacing.sm,
    marginLeft: spacing.xs,
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: spacing.xxxl,
  },
  emptyText: {
    fontSize: typography.fontSize.md,
    color: themeColors.textSecondary,
    marginTop: spacing.md,
  },
  footer: {
    padding: spacing.md,
    backgroundColor: themeColors.surface,
    borderTopWidth: 1,
    borderTopColor: themeColors.border,
  },
  reorderBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: themeColors.border,
    backgroundColor: themeColors.surface,
  },
  reorderBarHint: {
    fontSize: typography.fontSize.xs,
    color: themeColors.textSecondary,
  },
  reorderBarBtn: {
    fontSize: typography.fontSize.xs,
    fontWeight: typography.fontWeight.bold,
    color: themeColors.primary,
    letterSpacing: 0.8,
  },
  reorderCol: {
    flexDirection: 'column',
    gap: 4,
    marginLeft: spacing.xs,
  },
  reorderIconBtn: {
    padding: 4,
  },
});

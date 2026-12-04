// Main Stack Navigator - All authenticated screens
import React from 'react';
import { createStackNavigator, CardStyleInterpolators } from '@react-navigation/stack';
import { useNavigation } from '@react-navigation/native';
import { Easing, Linking } from 'react-native';
import type { MainStackParamList } from '../types/navigation';
import { handleDeepLinkUrl } from '../services/deepLinkService';
import AccountSettingsScreen from '../screens/accounts/AccountSettingsScreen';
import AccountsListScreen from '../screens/accounts/AccountsListScreen';
import CreateAccountScreen from '../screens/accounts/CreateAccountScreen';
import { AddTransactionScreen } from '../screens/transactions/AddTransactionScreen';
import { TransactionHistoryScreen } from '../screens/transactions/TransactionHistoryScreen';
import { TransactionDetailsScreen } from '../screens/transactions/TransactionDetailsScreen';
import { VaultManagementScreen } from '../screens/vault/VaultManagementScreen';
import { MainTabScreen } from '../screens/main/MainTabScreen';
import { useNavigationTabStore } from '../store/navigationTabStore';
import CategoriesScreen from '../screens/categories/CategoriesScreen';
import CreateCategoryScreen from '../screens/categories/CreateCategoryScreen';
import AddSubscriptionScreen from '../screens/subscriptions/AddSubscriptionScreen';
import AddRecurringExpenseScreen from '../screens/recurring/AddRecurringExpenseScreen';
import SalarySettingsScreen from '../screens/settings/SalarySettingsScreen';
import SmartNudgesScreen from '../screens/settings/SmartNudgesScreen';
import WalletsScreen from '../screens/settings/WalletsScreen';
import GoogleDriveBackupScreen from '../screens/settings/GoogleDriveBackupScreen';
import SecuritySettingsScreen from '../screens/security/SecuritySettingsScreen';
import { GoalsDebtsHubScreen } from '../screens/goals/GoalsDebtsHubScreen';
import GoalsScreen from '../screens/goals/GoalsScreen';
import CreateGoalScreen from '../screens/goals/CreateGoalScreen';
import DebtsScreen from '../screens/debts/DebtsScreen';
import AddDebtScreen from '../screens/debts/AddDebtScreen';
import DebtDetailsScreen from '../screens/debts/DebtDetailsScreen';
import AISettingsScreen from '../screens/settings/AISettingsScreen';
import ChatScreen from '../screens/chat/ChatScreen';
import AllSectionsScreen from '../screens/sections/AllSectionsScreen';
import TransferScreen from '../screens/accounts/TransferScreen';
import WalletDetailScreen from '../screens/wallets/WalletDetailScreen';
import { AnalyticsScreen } from '../screens/analytics/AnalyticsScreen';
import { CalendarScreen } from '../screens/calendar/CalendarScreen';
import MerchantRulesScreen from '../screens/settings/MerchantRulesScreen';
import QuickTemplatesScreen from '../screens/transactions/QuickTemplatesScreen';
import CsvImportScreen from '../screens/settings/CsvImportScreen';
import FinancialReportScreen from '../screens/analytics/FinancialReportScreen';
import { useThemeColors } from '../hooks/useThemeColors';

const Stack = createStackNavigator<MainStackParamList>();

const RecurringTabRedirect: React.FC<{ navigation: any }> = ({ navigation }) => {
  React.useEffect(() => {
    useNavigationTabStore.getState().scrollToTab(2);
    if (navigation.canGoBack()) {
      navigation.goBack();
    }
  }, [navigation]);
  return null;
};

const SettingsTabRedirect: React.FC<{ navigation: any }> = ({ navigation }) => {
  React.useEffect(() => {
    useNavigationTabStore.getState().scrollToTab(3);
    if (navigation.canGoBack()) {
      navigation.goBack();
    }
  }, [navigation]);
  return null;
};

export function MainNavigator() {
  const themeColors = useThemeColors();
  const navigation = useNavigation<any>();

  React.useEffect(() => {
    Linking.getInitialURL()
      .then((url) => {
        if (url) {
          handleDeepLinkUrl(url, (screen, params) => navigation.navigate(screen, params));
        }
      })
      .catch(() => {});

    const sub = Linking.addEventListener('url', ({ url }) => {
      handleDeepLinkUrl(url, (screen, params) => navigation.navigate(screen, params));
    });
    return () => sub.remove();
  }, [navigation]);

  return (
    <Stack.Navigator
      screenOptions={{
        headerShown: true,
        gestureEnabled: true,
        gestureDirection: 'horizontal',
        cardStyleInterpolator: CardStyleInterpolators.forHorizontalIOS,
        transitionSpec: {
          open: {
            animation: 'timing',
            config: {
              duration: 220,
              easing: Easing.out(Easing.poly(4)),
            },
          },
          close: {
            animation: 'timing',
            config: {
              duration: 180,
              easing: Easing.out(Easing.poly(4)),
            },
          },
        },
        detachPreviousScreen: true,
        headerStyle: {
          backgroundColor: themeColors.surface,
          borderBottomWidth: 1,
          borderBottomColor: themeColors.hairline,
          elevation: 0,
          shadowOpacity: 0,
        },
        headerTintColor: themeColors.text,
        headerTitleStyle: {
          fontSize: 13,
          fontWeight: '700',
          letterSpacing: 1,
          color: themeColors.text,
          textTransform: 'uppercase',
        },
      }}
    >
      <Stack.Screen
        name="Dashboard"
        component={MainTabScreen}
        options={{ headerShown: false }}
      />
      <Stack.Screen
        name="AccountSettings"
        component={AccountSettingsScreen}
        options={{ title: 'Currency' }}
      />
      <Stack.Screen
        name="AccountsList"
        component={AccountsListScreen}
        options={{ title: 'Accounts' }}
      />
      <Stack.Screen
        name="CreateAccount"
        component={CreateAccountScreen}
        options={{ title: 'Create Account', presentation: 'modal' }}
      />
      <Stack.Screen
        name="Settings"
        component={SettingsTabRedirect}
        options={{ headerShown: false, animation: 'none' }}
      />
      <Stack.Screen
        name="AddTransaction"
        component={AddTransactionScreen}
        options={({ route }) => ({
          title:
            route.params && 'transactionId' in route.params && route.params.transactionId
              ? 'Edit Transaction'
              : 'Add Transaction',
          presentation: 'modal',
        })}
      />
      <Stack.Screen
        name="TransactionHistory"
        component={TransactionHistoryScreen}
        options={{ title: 'Transaction History' }}
      />
      <Stack.Screen
        name="TransactionDetails"
        component={TransactionDetailsScreen}
        options={{ title: 'Transaction Details' }}
      />
      <Stack.Screen
        name="VaultManagement"
        component={VaultManagementScreen}
        options={{ title: 'Vault Management' }}
      />
      <Stack.Screen
        name="CategoriesScreen"
        component={CategoriesScreen}
        options={{ title: 'Categories' }}
      />
      <Stack.Screen
        name="CreateCategory"
        component={CreateCategoryScreen}
        options={({ route }) => ({
          title:
            'mode' in route.params && route.params.mode === 'edit'
              ? 'Edit Category'
              : 'Create Category',
          presentation: 'modal',
        })}
      />
      <Stack.Screen
        name="Recurring"
        component={RecurringTabRedirect}
        options={{ headerShown: false, animation: 'none' }}
      />
      <Stack.Screen
        name="AddSubscription"
        component={AddSubscriptionScreen}
        options={({ route }) => ({
          title:
            route.params?.mode === 'edit'
              ? 'Edit Subscription'
              : 'Add Subscription',
          presentation: 'modal',
        })}
      />
      <Stack.Screen
        name="AddRecurring"
        component={AddRecurringExpenseScreen}
        options={({ route }) => ({
          title:
            route.params?.mode === 'edit'
              ? 'Edit Recurring Expense'
              : 'Add Recurring Expense',
          presentation: 'modal',
        })}
      />
      <Stack.Screen
        name="SalarySettings"
        component={SalarySettingsScreen}
        options={{ headerShown: false }}
      />
      <Stack.Screen
        name="SmartNudges"
        component={SmartNudgesScreen}
        options={{ headerShown: false }}
      />
      <Stack.Screen
        name="Wallets"
        component={WalletsScreen}
        options={{ headerShown: false }}
      />
      <Stack.Screen
        name="WalletDetails"
        component={WalletDetailScreen}
        options={{ title: 'Wallet Details' }}
      />
      <Stack.Screen
        name="SecuritySettings"
        component={SecuritySettingsScreen}
        options={{ headerShown: false }}
      />
      <Stack.Screen
        name="GoogleDriveBackup"
        component={GoogleDriveBackupScreen}
        options={{ headerShown: false }}
      />
      <Stack.Screen
        name="GoalsDebtsHub"
        component={GoalsDebtsHubScreen}
        options={{ headerShown: false }}
      />
      <Stack.Screen
        name="GoalsScreen"
        component={GoalsScreen}
        options={{ title: 'Goals' }}
      />
      <Stack.Screen
        name="CreateGoal"
        component={CreateGoalScreen}
        options={{ title: 'Create Goal', presentation: 'modal' }}
      />
      <Stack.Screen
        name="EditGoal"
        component={CreateGoalScreen}
        options={{ title: 'Edit Goal', presentation: 'modal' }}
      />
      <Stack.Screen
        name="GoalDetails"
        component={GoalsScreen}
        options={{ title: 'Goal Details' }}
      />
      <Stack.Screen
        name="DebtsScreen"
        component={DebtsScreen}
        options={{ title: 'Debts' }}
      />
      <Stack.Screen
        name="AddDebt"
        component={AddDebtScreen}
        options={({ route }) => ({
          title: route.params?.type === 'borrowed' ? 'I Borrowed Money' : 'I Lent Money',
          presentation: 'modal',
        })}
      />
      <Stack.Screen
        name="EditDebt"
        component={AddDebtScreen}
        options={{ title: 'Edit Debt', presentation: 'modal' }}
      />
      <Stack.Screen
        name="DebtDetails"
        component={DebtDetailsScreen}
        options={{ title: 'Debt Details' }}
      />
      <Stack.Screen
        name="AISettings"
        component={AISettingsScreen}
        options={{ headerShown: false }}
      />
      <Stack.Screen
        name="ChatScreen"
        component={ChatScreen}
        options={{ headerShown: false }}
      />
      <Stack.Screen
        name="AllSectionsScreen"
        component={AllSectionsScreen}
        options={{ title: 'All Sections' }}
      />
      <Stack.Screen
        name="Analytics"
        component={AnalyticsScreen}
        options={{ title: 'Analytics' }}
      />
      <Stack.Screen
        name="Transfer"
        component={TransferScreen}
        options={{ title: 'Transfer', presentation: 'modal' }}
      />
      <Stack.Screen
        name="Calendar"
        component={CalendarScreen}
        options={{ headerShown: false }}
      />
      <Stack.Screen
        name="MerchantRules"
        component={MerchantRulesScreen}
        options={{ title: 'Merchant Rules' }}
      />
      <Stack.Screen
        name="QuickTemplates"
        component={QuickTemplatesScreen}
        options={{ title: 'Quick Templates' }}
      />
      <Stack.Screen
        name="CsvImport"
        component={CsvImportScreen}
        options={{ title: 'Import Bank CSV' }}
      />
      <Stack.Screen
        name="FinancialReport"
        component={FinancialReportScreen}
        options={{ title: 'Financial Reports' }}
      />
    </Stack.Navigator>
  );
}

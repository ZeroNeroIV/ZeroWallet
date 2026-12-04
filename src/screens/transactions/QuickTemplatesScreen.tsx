import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Alert,
} from 'react-native';
import { FlashList } from '@shopify/flash-list';
import MaterialCommunityIcons from 'react-native-vector-icons/MaterialCommunityIcons';
import { useAuthStore } from '../../store/authStore';
import { useAccountStore } from '../../store/accountStore';
import { QuickTemplateRepository } from '../../database/repositories/QuickTemplateRepository';
import { CategoryRepository } from '../../database/repositories/CategoryRepository';
import { TransactionFeatureService } from '../../services/transactionFeatureService';
import { useThemeColors } from '../../hooks/useThemeColors';
import { spacing, borderRadius } from '../../theme/spacing';
import { typography } from '../../theme/typography';
import type { QuickTemplate, Category } from '../../types/models';

export default function QuickTemplatesScreen() {
  const currentUser = useAuthStore((s) => s.currentUser);
  const authAccountId = useAuthStore((s) => s.currentAccountId);
  const storeAccountId = useAccountStore((s) => s.currentAccountId);
  const currentAccountId = authAccountId || storeAccountId;
  const dataRevision = useAccountStore((s) => s.dataRevision);
  const themeColors = useThemeColors();
  const styles = useMemo(() => createStyles(themeColors), [themeColors]);

  const [templates, setTemplates] = useState<QuickTemplate[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState('');
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    if (!currentAccountId || !currentUser) return;
    try {
      const [tplList, catList] = await Promise.all([
        new QuickTemplateRepository().findByAccount(currentAccountId),
        new CategoryRepository().findByUser(currentUser.id),
      ]);
      setTemplates(tplList);
      const expenseCats = catList.filter((c) => c.type === 'expense');
      setCategories(expenseCats);
      if (!selectedCategoryId && expenseCats.length > 0) {
        setSelectedCategoryId(expenseCats[0].id);
      }
    } catch (err) {
      console.error('[QuickTemplatesScreen] Failed to load:', err);
    }
  }, [currentAccountId, currentUser, selectedCategoryId]);

  useEffect(() => {
    loadData();
  }, [loadData, dataRevision]);

  const handleCreate = async () => {
    if (!currentAccountId) return;
    const parsedAmount = parseFloat(amount);
    if (!name.trim() || isNaN(parsedAmount) || parsedAmount <= 0 || !selectedCategoryId) {
      Alert.alert('Invalid Input', 'Provide template name, amount > 0, and category');
      return;
    }
    try {
      setSaving(true);
      await new QuickTemplateRepository().create({
        accountId: currentAccountId,
        name: name.trim(),
        type: 'expense',
        amount: parsedAmount,
        categoryId: selectedCategoryId,
        walletId: 'main',
        icon: 'flash',
        sortOrder: templates.length,
      });
      setName('');
      setAmount('');
      await loadData();
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to create template');
    } finally {
      setSaving(false);
    }
  };

  const handleLogTemplate = async (tpl: QuickTemplate) => {
    try {
      await new TransactionFeatureService().logFromQuickTemplate(tpl);
      Alert.alert('Logged', `Recorded "${tpl.name}"`);
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to log transaction');
    }
  };

  const handleDelete = async (tpl: QuickTemplate) => {
    await new QuickTemplateRepository().delete(tpl.id);
    await loadData();
  };

  const renderTemplate = ({ item }: { item: QuickTemplate }) => (
    <View style={styles.card}>
      <TouchableOpacity style={styles.cardMain} onPress={() => handleLogTemplate(item)}>
        <MaterialCommunityIcons name="flash" size={20} color={themeColors.primary} />
        <View style={styles.cardText}>
          <Text style={styles.cardTitle}>{item.name}</Text>
          <Text style={styles.cardSub}>{item.amount.toFixed(3)} • Tap to log</Text>
        </View>
      </TouchableOpacity>
      <TouchableOpacity onPress={() => handleDelete(item)}>
        <MaterialCommunityIcons name="delete-outline" size={20} color={themeColors.error} />
      </TouchableOpacity>
    </View>
  );

  return (
    <View style={styles.container}>
      <View style={styles.formCard}>
        <Text style={styles.sectionTitle}>NEW QUICK TEMPLATE</Text>
        <TextInput
          style={styles.input}
          placeholder="Name (e.g. Morning Coffee)"
          placeholderTextColor={themeColors.textMuted}
          value={name}
          onChangeText={setName}
        />
        <TextInput
          style={styles.input}
          placeholder="Amount (e.g. 4.50)"
          placeholderTextColor={themeColors.textMuted}
          keyboardType="decimal-pad"
          value={amount}
          onChangeText={setAmount}
        />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.catScroll}>
          {categories.map((cat) => {
            const active = selectedCategoryId === cat.id;
            return (
              <TouchableOpacity
                key={cat.id}
                style={[styles.chip, active && styles.chipActive]}
                onPress={() => setSelectedCategoryId(cat.id)}
              >
                <Text style={[styles.chipText, active && styles.chipTextActive]}>
                  {cat.name}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
        <TouchableOpacity style={styles.addBtn} onPress={handleCreate} disabled={saving}>
          <Text style={styles.addBtnText}>{saving ? 'SAVING…' : 'CREATE TEMPLATE'}</Text>
        </TouchableOpacity>
      </View>

      <FlashList
        data={templates}
        keyExtractor={(item) => item.id}
        renderItem={renderTemplate}
        contentContainerStyle={styles.listContent}
        ListEmptyComponent={<Text style={styles.emptyText}>No quick templates yet.</Text>}
      />
    </View>
  );
}

const createStyles = (themeColors: ReturnType<typeof useThemeColors>) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: themeColors.background },
    formCard: {
      margin: spacing.md,
      padding: spacing.md,
      backgroundColor: themeColors.surface,
      borderRadius: borderRadius.md,
      borderWidth: 1,
      borderColor: themeColors.border,
      gap: spacing.sm,
    },
    sectionTitle: {
      fontSize: 11,
      fontWeight: typography.weights.bold,
      color: themeColors.textSecondary,
      letterSpacing: 0.8,
    },
    input: {
      borderWidth: 1,
      borderColor: themeColors.border,
      borderRadius: borderRadius.xs,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      color: themeColors.text,
      backgroundColor: themeColors.background,
    },
    catScroll: { maxHeight: 38 },
    chip: {
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: borderRadius.xs,
      borderWidth: 1,
      borderColor: themeColors.border,
      marginRight: spacing.xs,
    },
    chipActive: { backgroundColor: themeColors.text, borderColor: themeColors.text },
    chipText: { fontSize: 11, color: themeColors.textSecondary },
    chipTextActive: { color: themeColors.background, fontWeight: typography.weights.bold },
    addBtn: {
      backgroundColor: themeColors.text,
      paddingVertical: spacing.sm,
      borderRadius: borderRadius.xs,
      alignItems: 'center',
    },
    addBtnText: {
      color: themeColors.background,
      fontSize: 12,
      fontWeight: typography.weights.bold,
      letterSpacing: 0.6,
    },
    listContent: { paddingHorizontal: spacing.md, paddingBottom: spacing.xl },
    card: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      padding: spacing.md,
      marginBottom: spacing.sm,
      backgroundColor: themeColors.surface,
      borderRadius: borderRadius.sm,
      borderWidth: 1,
      borderColor: themeColors.border,
    },
    cardMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    cardText: { flex: 1 },
    cardTitle: { fontSize: 14, fontWeight: typography.weights.bold, color: themeColors.text },
    cardSub: { fontSize: 12, color: themeColors.textSecondary, marginTop: 2 },
    emptyText: { textAlign: 'center', color: themeColors.textMuted, marginTop: spacing.lg },
  });

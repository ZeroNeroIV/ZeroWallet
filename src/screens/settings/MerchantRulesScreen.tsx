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
import { MerchantRuleRepository } from '../../database/repositories/MerchantRuleRepository';
import { CategoryRepository } from '../../database/repositories/CategoryRepository';
import { useThemeColors } from '../../hooks/useThemeColors';
import { spacing, borderRadius } from '../../theme/spacing';
import { typography } from '../../theme/typography';
import type { MerchantRule, MerchantMatchType, Category } from '../../types/models';

const MATCH_TYPES: Array<{ id: MerchantMatchType; label: string }> = [
  { id: 'contains', label: 'Contains' },
  { id: 'starts_with', label: 'Starts With' },
  { id: 'exact', label: 'Exact' },
];

export default function MerchantRulesScreen() {
  const currentUser = useAuthStore((s) => s.currentUser);
  const dataRevision = useAccountStore((s) => s.dataRevision);
  const themeColors = useThemeColors();
  const styles = useMemo(() => createStyles(themeColors), [themeColors]);

  const [rules, setRules] = useState<MerchantRule[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [pattern, setPattern] = useState('');
  const [aliasName, setAliasName] = useState('');
  const [matchType, setMatchType] = useState<MerchantMatchType>('contains');
  const [selectedCategoryId, setSelectedCategoryId] = useState('');
  const [saving, setSaving] = useState(false);

  const loadData = useCallback(async () => {
    if (!currentUser) return;
    try {
      const [ruleList, catList] = await Promise.all([
        new MerchantRuleRepository().findByUser(currentUser.id),
        new CategoryRepository().findByUser(currentUser.id),
      ]);
      setRules(ruleList);
      const expenseCats = catList.filter((c) => c.type === 'expense');
      setCategories(expenseCats);
      if (!selectedCategoryId && expenseCats.length > 0) {
        setSelectedCategoryId(expenseCats[0].id);
      }
    } catch (err) {
      console.error('[MerchantRulesScreen] Failed to load:', err);
    }
  }, [currentUser, selectedCategoryId]);

  useEffect(() => {
    loadData();
  }, [loadData, dataRevision]);

  const handleAddRule = async () => {
    if (!currentUser) return;
    if (!pattern.trim()) {
      Alert.alert('Required', 'Enter a merchant pattern (e.g. UBER, AMZN)');
      return;
    }
    if (!selectedCategoryId) {
      Alert.alert('Required', 'Select a category');
      return;
    }
    try {
      setSaving(true);
      await new MerchantRuleRepository().create({
        userId: currentUser.id,
        pattern: pattern.trim(),
        matchType,
        aliasName: aliasName.trim() || null,
        categoryId: selectedCategoryId,
        priority: 10,
        isActive: true,
      });
      setPattern('');
      setAliasName('');
      await loadData();
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Failed to save rule');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteRule = (rule: MerchantRule) => {
    Alert.alert('Delete Rule', `Remove rule "${rule.pattern}"?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await new MerchantRuleRepository().delete(rule.id);
          await loadData();
        },
      },
    ]);
  };

  const categoryMap = useMemo(() => {
    const map = new Map<string, Category>();
    categories.forEach((c) => map.set(c.id, c));
    return map;
  }, [categories]);

  const renderRule = ({ item }: { item: MerchantRule }) => {
    const cat = categoryMap.get(item.categoryId);
    return (
      <View style={styles.ruleCard}>
        <View style={styles.ruleLeft}>
          <Text style={styles.rulePattern}>{item.pattern}</Text>
          <Text style={styles.ruleMeta}>
            {item.matchType.toUpperCase()} → {cat?.name || 'Category'}
            {item.aliasName ? ` • Rename: "${item.aliasName}"` : ''}
          </Text>
        </View>
        <TouchableOpacity onPress={() => handleDeleteRule(item)}>
          <MaterialCommunityIcons name="delete-outline" size={20} color={themeColors.error} />
        </TouchableOpacity>
      </View>
    );
  };

  return (
    <View style={styles.container}>
      <View style={styles.formCard}>
        <Text style={styles.sectionTitle}>NEW MERCHANT RULE</Text>
        <TextInput
          style={styles.input}
          placeholder="Match pattern (e.g. AMZN MKTP)"
          placeholderTextColor={themeColors.textMuted}
          value={pattern}
          onChangeText={setPattern}
        />
        <TextInput
          style={styles.input}
          placeholder="Clean display alias (optional, e.g. Amazon)"
          placeholderTextColor={themeColors.textMuted}
          value={aliasName}
          onChangeText={setAliasName}
        />
        <View style={styles.row}>
          {MATCH_TYPES.map((mt) => {
            const active = matchType === mt.id;
            return (
              <TouchableOpacity
                key={mt.id}
                style={[styles.chip, active && styles.chipActive]}
                onPress={() => setMatchType(mt.id)}
              >
                <Text style={[styles.chipText, active && styles.chipTextActive]}>
                  {mt.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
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
        <TouchableOpacity
          style={styles.addBtn}
          onPress={handleAddRule}
          disabled={saving}
        >
          <Text style={styles.addBtnText}>{saving ? 'SAVING…' : 'ADD RULE'}</Text>
        </TouchableOpacity>
      </View>

      <FlashList
        data={rules}
        keyExtractor={(item) => item.id}
        renderItem={renderRule}
        contentContainerStyle={styles.listContent}
        ListEmptyComponent={
          <Text style={styles.emptyText}>No custom merchant rules yet.</Text>
        }
      />
    </View>
  );
}

const createStyles = (themeColors: ReturnType<typeof useThemeColors>) =>
  StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: themeColors.background,
    },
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
    row: {
      flexDirection: 'row',
      gap: spacing.xs,
    },
    catScroll: {
      maxHeight: 38,
    },
    chip: {
      paddingHorizontal: 10,
      paddingVertical: 6,
      borderRadius: borderRadius.xs,
      borderWidth: 1,
      borderColor: themeColors.border,
      marginRight: spacing.xs,
    },
    chipActive: {
      backgroundColor: themeColors.text,
      borderColor: themeColors.text,
    },
    chipText: {
      fontSize: 11,
      color: themeColors.textSecondary,
    },
    chipTextActive: {
      color: themeColors.background,
      fontWeight: typography.weights.bold,
    },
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
    listContent: {
      paddingHorizontal: spacing.md,
      paddingBottom: spacing.xl,
    },
    ruleCard: {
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
    ruleLeft: {
      flex: 1,
      marginRight: spacing.sm,
    },
    rulePattern: {
      fontSize: 14,
      fontWeight: typography.weights.bold,
      color: themeColors.text,
    },
    ruleMeta: {
      fontSize: 12,
      color: themeColors.textSecondary,
      marginTop: 2,
    },
    emptyText: {
      textAlign: 'center',
      color: themeColors.textMuted,
      marginTop: spacing.lg,
    },
  });

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ScrollView, ActivityIndicator, Alert } from 'react-native';
import { startOfMonth, endOfMonth, startOfYear, endOfYear } from 'date-fns';
import { useAuthStore } from '../../store/authStore';
import {
  generateFinancialReport,
  exportFinancialReport,
  type FinancialReport,
} from '../../services/reportService';
import { useThemeColors } from '../../hooks/useThemeColors';
import { spacing } from '../../theme/spacing';
import { typography } from '../../theme/typography';

export default function FinancialReportScreen() {
  const themeColors = useThemeColors();
  const currentUser = useAuthStore((s) => s.currentUser);
  const currentAccountId = useAuthStore((s) => s.currentAccountId);

  const [horizon, setHorizon] = useState<'month' | 'year'>('month');
  const [report, setReport] = useState<FinancialReport | null>(null);
  const [loading, setLoading] = useState(false);

  const styles = useMemo(() => createStyles(themeColors), [themeColors]);

  const loadReport = useCallback(async () => {
    if (!currentAccountId || !currentUser?.id) return;
    setLoading(true);
    try {
      const now = new Date();
      const start = horizon === 'month' ? startOfMonth(now) : startOfYear(now);
      const end = horizon === 'month' ? endOfMonth(now) : endOfYear(now);
      const title = horizon === 'month' ? 'Monthly Financial Report' : 'Year-in-Review Report';
      const data = await generateFinancialReport(currentAccountId, currentUser.id, start, end, title);
      setReport(data);
    } finally {
      setLoading(false);
    }
  }, [currentAccountId, currentUser?.id, horizon]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  const handleExport = useCallback(
    async (format: 'html' | 'md') => {
      if (!report) return;
      try {
        await exportFinancialReport(report, format);
      } catch (err: any) {
        Alert.alert('Export Error', err?.message || 'Could not share report');
      }
    },
    [report]
  );

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <View style={styles.toggleRow}>
        <TouchableOpacity
          style={[styles.toggleBtn, horizon === 'month' && styles.toggleActive]}
          onPress={() => setHorizon('month')}
        >
          <Text style={[styles.toggleText, horizon === 'month' && styles.toggleTextActive]}>
            THIS MONTH
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.toggleBtn, horizon === 'year' && styles.toggleActive]}
          onPress={() => setHorizon('year')}
        >
          <Text style={[styles.toggleText, horizon === 'year' && styles.toggleTextActive]}>
            YEAR IN REVIEW
          </Text>
        </TouchableOpacity>
      </View>

      {loading ? <ActivityIndicator style={styles.loader} /> : null}

      {report ? (
        <View style={styles.card}>
          <Text style={styles.title}>{report.title}</Text>
          <Text style={styles.period}>{report.periodLabel}</Text>
          <View style={styles.kpiRow}>
            <Text style={styles.kpiLabel}>Income</Text>
            <Text style={styles.kpiValue}>
              {report.totalIncome.toFixed(2)} {report.currency}
            </Text>
          </View>
          <View style={styles.kpiRow}>
            <Text style={styles.kpiLabel}>Expenses</Text>
            <Text style={styles.kpiValue}>
              {report.totalExpense.toFixed(2)} {report.currency}
            </Text>
          </View>
          <View style={styles.kpiRow}>
            <Text style={styles.kpiLabel}>Net Savings ({report.savingsRatePct}%)</Text>
            <Text style={styles.kpiValue}>
              {report.netSavings.toFixed(2)} {report.currency}
            </Text>
          </View>

          <View style={styles.exportRow}>
            <TouchableOpacity style={styles.exportBtn} onPress={() => handleExport('html')}>
              <Text style={styles.exportBtnText}>EXPORT HTML</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.exportBtn} onPress={() => handleExport('md')}>
              <Text style={styles.exportBtnText}>EXPORT MARKDOWN</Text>
            </TouchableOpacity>
          </View>
        </View>
      ) : null}
    </ScrollView>
  );
}

const createStyles = (colors: ReturnType<typeof useThemeColors>) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },
    content: { padding: spacing.md, gap: spacing.md },
    toggleRow: { flexDirection: 'row', gap: spacing.sm },
    toggleBtn: {
      flex: 1,
      paddingVertical: 10,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: 'center',
      backgroundColor: colors.surface,
    },
    toggleActive: { backgroundColor: colors.primary, borderColor: colors.primary },
    toggleText: { ...typography.caption, color: colors.text, fontWeight: '700' },
    toggleTextActive: { color: '#FFFFFF' },
    loader: { marginVertical: spacing.lg },
    card: {
      backgroundColor: colors.surface,
      borderRadius: 12,
      padding: spacing.md,
      borderWidth: 1,
      borderColor: colors.border,
      gap: spacing.sm,
    },
    title: { ...typography.h3, color: colors.text },
    period: { ...typography.caption, color: colors.textSecondary },
    kpiRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      paddingVertical: 6,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    kpiLabel: { ...typography.body, color: colors.textSecondary },
    kpiValue: { ...typography.body, color: colors.text, fontWeight: '700' },
    exportRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
    exportBtn: {
      flex: 1,
      backgroundColor: colors.primary,
      paddingVertical: 12,
      borderRadius: 8,
      alignItems: 'center',
    },
    exportBtnText: { ...typography.caption, color: '#FFFFFF', fontWeight: '700' },
  });

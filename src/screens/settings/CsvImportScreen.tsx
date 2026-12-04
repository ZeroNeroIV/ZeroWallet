import React, { useState, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Alert,
  ActivityIndicator,
  Switch,
} from 'react-native';
import { FlashList } from '@shopify/flash-list';
import RNFS from 'react-native-fs';
import { pick, keepLocalCopy } from '@react-native-documents/picker';
import MaterialCommunityIcons from 'react-native-vector-icons/MaterialCommunityIcons';
import { useAuthStore } from '../../store/authStore';
import {
  previewCsvImport,
  commitCsvImport,
  type CsvImportPreview,
  type ParsedCsvRow,
} from '../../services/dataTransfer/csvImportService';
import { useThemeColors } from '../../hooks/useThemeColors';
import { spacing } from '../../theme/spacing';
import { typography } from '../../theme/typography';

export default function CsvImportScreen({ navigation }: any) {
  const themeColors = useThemeColors();
  const currentUser = useAuthStore((s) => s.currentUser);
  const currentAccountId = useAuthStore((s) => s.currentAccountId);

  const [preview, setPreview] = useState<CsvImportPreview | null>(null);
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [isLoading, setIsLoading] = useState(false);

  const styles = useMemo(() => createStyles(themeColors), [themeColors]);

  const handlePickCsv = useCallback(async () => {
    if (!currentAccountId || !currentUser?.id) return;
    setIsLoading(true);
    try {
      const [result] = await pick({ allowMultiSelection: false });
      const [localCopy] = await keepLocalCopy({
        files: [{ uri: result.uri, fileName: result.name ?? 'import.csv' }],
        destination: 'cachesDirectory',
      });
      if (localCopy.status === 'error') {
        throw new Error(localCopy.copyError ?? 'Failed to read CSV file');
      }
      const filePath = decodeURIComponent(localCopy.localUri.replace('file://', ''));
      const csvText = await RNFS.readFile(filePath, 'utf8');
      const parsed = await previewCsvImport(csvText, currentAccountId, currentUser.id);
      setPreview(parsed);
    } catch (error: any) {
      if (error?.code !== 'DOCUMENT_PICKER_CANCELED') {
        Alert.alert('CSV Import Error', error?.message || 'Could not parse CSV file');
      }
    } finally {
      setIsLoading(false);
    }
  }, [currentAccountId, currentUser?.id]);

  const handleCommit = useCallback(async () => {
    if (!preview || !currentAccountId) return;
    setIsLoading(true);
    try {
      const res = await commitCsvImport(preview.rows, currentAccountId, 'main', skipDuplicates);
      Alert.alert(
        'Import Complete',
        `Imported ${res.importedCount} transactions (${res.skippedDuplicates} duplicates skipped).`,
        [{ text: 'OK', onPress: () => navigation.goBack() }]
      );
    } catch (error: any) {
      Alert.alert('Import Failed', error?.message || 'Failed to import transactions');
    } finally {
      setIsLoading(false);
    }
  }, [preview, currentAccountId, skipDuplicates, navigation]);

  const renderRow = useCallback(
    ({ item }: { item: ParsedCsvRow }) => (
      <View style={styles.rowCard}>
        <View style={styles.rowLeft}>
          <Text style={styles.rowDesc} numberOfLines={1}>
            {item.description}
          </Text>
          <Text style={styles.rowMeta}>
            {item.dateStr} {item.isDuplicate ? '• DUPLICATE' : ''}
          </Text>
        </View>
        <Text
          style={[
            styles.rowAmount,
            item.type === 'income' ? styles.incomeText : styles.expenseText,
          ]}
        >
          {item.type === 'income' ? '+' : '-'}
          {item.amount.toFixed(2)}
        </Text>
      </View>
    ),
    [styles]
  );

  return (
    <View style={styles.container}>
      <View style={styles.headerCard}>
        <TouchableOpacity style={styles.pickBtn} onPress={handlePickCsv} disabled={isLoading}>
          <MaterialCommunityIcons name="file-delimited-outline" size={20} color="#FFFFFF" />
          <Text style={styles.pickBtnText}>SELECT BANK CSV</Text>
        </TouchableOpacity>
        {preview ? (
          <View style={styles.summaryRow}>
            <Text style={styles.summaryText}>
              {preview.rows.length} rows • {preview.duplicateCount} duplicates • {preview.skippedCount} skipped
            </Text>
            <View style={styles.switchRow}>
              <Text style={styles.switchLabel}>Skip duplicates</Text>
              <Switch value={skipDuplicates} onValueChange={setSkipDuplicates} />
            </View>
          </View>
        ) : null}
      </View>

      {isLoading ? <ActivityIndicator style={styles.loader} /> : null}

      {preview ? (
        <View style={styles.listWrapper}>
          <FlashList
            data={preview.rows}
            renderItem={renderRow}
            keyExtractor={(item) => String(item.rowIndex)}
          />
        </View>
      ) : null}

      {preview && preview.rows.length > 0 ? (
        <TouchableOpacity style={styles.commitBtn} onPress={handleCommit} disabled={isLoading}>
          <Text style={styles.commitBtnText}>IMPORT TRANSACTIONS</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const createStyles = (colors: ReturnType<typeof useThemeColors>) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background, padding: spacing.md },
    headerCard: {
      padding: spacing.md,
      borderRadius: 12,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      marginBottom: spacing.md,
    },
    pickBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      backgroundColor: colors.primary,
      paddingVertical: 12,
      borderRadius: 8,
    },
    pickBtnText: { ...typography.button, color: '#FFFFFF', fontWeight: '700' },
    summaryRow: { marginTop: spacing.sm, gap: spacing.xs },
    summaryText: { ...typography.caption, color: colors.textSecondary },
    switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    switchLabel: { ...typography.body, color: colors.text },
    loader: { marginVertical: spacing.md },
    listWrapper: { flex: 1 },
    rowCard: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: 10,
      paddingHorizontal: 12,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    rowLeft: { flex: 1, marginRight: spacing.sm },
    rowDesc: { ...typography.body, color: colors.text, fontWeight: '600' },
    rowMeta: { ...typography.caption, color: colors.textSecondary },
    rowAmount: { ...typography.body, fontWeight: '700' },
    incomeText: { color: colors.success },
    expenseText: { color: colors.error },
    commitBtn: {
      backgroundColor: colors.primary,
      paddingVertical: 14,
      borderRadius: 10,
      alignItems: 'center',
      marginTop: spacing.sm,
    },
    commitBtnText: { ...typography.button, color: '#FFFFFF', fontWeight: '700' },
  });

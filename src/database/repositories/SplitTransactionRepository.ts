import { v4 as uuidv4 } from 'uuid';
import { executeSql, withTransaction } from '../index';
import type { TransactionSplit, TransactionSplitInput } from '../../types/models';
import { useAccountStore } from '../../store/accountStore';

export class SplitTransactionRepository {
  private mapRow(row: Record<string, unknown>): TransactionSplit {
    return {
      id: row.id as string,
      transactionId: row.transaction_id as string,
      categoryId: row.category_id as string,
      amount: Number(row.amount ?? 0) || 0,
      note: (row.note as string) || undefined,
      createdAt: Number(row.created_at ?? 0) || 0,
    };
  }

  async findByTransaction(transactionId: string): Promise<TransactionSplit[]> {
    const rows = await executeSql<Record<string, unknown>>(
      'SELECT * FROM transaction_splits WHERE transaction_id = ? ORDER BY created_at ASC',
      [transactionId]
    );
    return rows.map((r) => this.mapRow(r));
  }

  async replaceSplits(
    transactionId: string,
    expectedTotal: number,
    splits: Array<Omit<TransactionSplitInput, 'transactionId'>>
  ): Promise<TransactionSplit[]> {
    if (splits.length === 0) {
      await executeSql('DELETE FROM transaction_splits WHERE transaction_id = ?', [transactionId]);
      useAccountStore.getState().bumpDataRevision();
      return [];
    }

    for (const s of splits) {
      if (!Number.isFinite(s.amount) || s.amount <= 0) {
        throw new Error('Split amount must be greater than zero');
      }
      if (!s.categoryId) {
        throw new Error('Each split item must have a category');
      }
    }

    const totalSplits = splits.reduce((sum, s) => sum + s.amount, 0);
    if (Math.abs(totalSplits - expectedTotal) > 0.005) {
      throw new Error(
        `Split total (${totalSplits.toFixed(3)}) must equal transaction amount (${expectedTotal.toFixed(3)})`
      );
    }

    const now = Date.now();
    const created: TransactionSplit[] = [];

    await withTransaction(async (tx) => {
      await tx.executeSql('DELETE FROM transaction_splits WHERE transaction_id = ?', [transactionId]);
      for (const s of splits) {
        const id = uuidv4();
        const roundedAmount = Math.round(s.amount * 1000) / 1000;
        await tx.executeSql(
          `INSERT INTO transaction_splits (id, transaction_id, category_id, amount, note, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [id, transactionId, s.categoryId, roundedAmount, s.note?.trim() || null, now]
        );
        created.push({
          id,
          transactionId,
          categoryId: s.categoryId,
          amount: roundedAmount,
          note: s.note?.trim() || undefined,
          createdAt: now,
        });
      }
    });

    useAccountStore.getState().bumpDataRevision();
    return created;
  }

  async deleteByTransaction(transactionId: string): Promise<void> {
    await executeSql('DELETE FROM transaction_splits WHERE transaction_id = ?', [transactionId]);
    useAccountStore.getState().bumpDataRevision();
  }
}

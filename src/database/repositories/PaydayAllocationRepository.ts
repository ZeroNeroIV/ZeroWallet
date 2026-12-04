import { v4 as uuidv4 } from 'uuid';
import { executeSql } from '../index';
import type {
  PaydayAllocation,
  PaydayAllocationInput,
  PaydayAllocationMode,
  PaydayAllocationTargetType,
} from '../../types/models';
import { useAccountStore } from '../../store/accountStore';

export class PaydayAllocationRepository {
  private mapRow(row: Record<string, unknown>): PaydayAllocation {
    return {
      id: row.id as string,
      accountId: row.account_id as string,
      targetType: row.target_type as PaydayAllocationTargetType,
      targetId: row.target_id as string,
      mode: row.mode as PaydayAllocationMode,
      value: Number(row.value ?? 0) || 0,
      isActive: (row.is_active as number) === 1,
      createdAt: Number(row.created_at ?? 0) || 0,
    };
  }

  async findByAccount(accountId: string): Promise<PaydayAllocation[]> {
    const rows = await executeSql<Record<string, unknown>>(
      'SELECT * FROM payday_allocations WHERE account_id = ? ORDER BY created_at ASC',
      [accountId]
    );
    return rows.map((r) => this.mapRow(r));
  }

  async findActiveByAccount(accountId: string): Promise<PaydayAllocation[]> {
    const all = await this.findByAccount(accountId);
    return all.filter((a) => a.isActive);
  }

  async create(input: PaydayAllocationInput): Promise<PaydayAllocation> {
    if (!Number.isFinite(input.value) || input.value <= 0) {
      throw new Error('Allocation value must be greater than zero');
    }
    if (input.mode === 'percentage' && input.value > 100) {
      throw new Error('Percentage allocation cannot exceed 100%');
    }

    const id = uuidv4();
    const now = Date.now();
    await executeSql(
      `INSERT INTO payday_allocations (id, account_id, target_type, target_id, mode, value, is_active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        input.accountId,
        input.targetType,
        input.targetId,
        input.mode,
        Math.round(input.value * 1000) / 1000,
        input.isActive ? 1 : 0,
        now,
      ]
    );
    useAccountStore.getState().bumpDataRevision();
    return {
      ...input,
      id,
      value: Math.round(input.value * 1000) / 1000,
      createdAt: now,
    };
  }

  async delete(id: string): Promise<void> {
    await executeSql('DELETE FROM payday_allocations WHERE id = ?', [id]);
    useAccountStore.getState().bumpDataRevision();
  }
}

// Goal Repository — extends BaseRepository
import { BaseRepository } from '../BaseRepository';
import type { Goal, GoalInput } from '../../types/models';
import type { FieldMapping } from '../types';
import { useAccountStore } from '../../store/accountStore';

const FIELD_MAPPINGS: FieldMapping[] = [
  { field: 'accountId', column: 'account_id' },
  { field: 'name', column: 'name' },
  { field: 'targetAmount', column: 'target_amount' },
  { field: 'currentAmount', column: 'current_amount' },
  { field: 'fundingSource', column: 'funding_source' },
  { field: 'icon', column: 'icon' },
  { field: 'color', column: 'color' },
  { field: 'isCompleted', column: 'is_completed' },
  { field: 'completedAt', column: 'completed_at' },
];

export class GoalRepository extends BaseRepository<Goal, GoalInput> {
  protected tableName = 'goals';
  protected fieldMappings = FIELD_MAPPINGS;

  protected mapRow(row: Record<string, unknown>): Goal {
    return {
      id: row.id as string,
      accountId: row.account_id as string,
      name: row.name as string,
      targetAmount:
        row.target_amount !== null && row.target_amount !== undefined
          ? Number(row.target_amount)
          : null,
      currentAmount: Number(row.current_amount ?? 0) || 0,
      fundingSource: row.funding_source as Goal['fundingSource'],
      icon: row.icon as string,
      color: row.color as string,
      isCompleted: (row.is_completed as number) === 1,
      completedAt:
        row.completed_at !== null && row.completed_at !== undefined
          ? Number(row.completed_at)
          : null,
      createdAt: Number(row.created_at) || Date.now(),
      updatedAt: Number(row.updated_at) || Date.now(),
    };
  }

  override async create(data: GoalInput): Promise<Goal> {
    const created = await super.create(data);
    useAccountStore.getState().bumpDataRevision();
    return created;
  }

  override async update(id: string, updates: Partial<Goal>): Promise<void> {
    const finalUpdates: Partial<Goal> = { ...updates };
    if (finalUpdates.currentAmount !== undefined) {
      finalUpdates.currentAmount = Math.max(0, Math.round(finalUpdates.currentAmount * 1000) / 1000);
    }

    if (
      finalUpdates.isCompleted === undefined &&
      (finalUpdates.currentAmount !== undefined || finalUpdates.targetAmount !== undefined)
    ) {
      const existing = await this.findById(id);
      if (existing) {
        const nextCurrent = finalUpdates.currentAmount ?? existing.currentAmount;
        const nextTarget =
          finalUpdates.targetAmount !== undefined ? finalUpdates.targetAmount : existing.targetAmount;
        if (nextTarget !== null && nextTarget > 0) {
          if (nextCurrent >= nextTarget && !existing.isCompleted) {
            finalUpdates.isCompleted = true;
            finalUpdates.completedAt = finalUpdates.completedAt ?? Date.now();
          } else if (nextCurrent < nextTarget && existing.isCompleted) {
            finalUpdates.isCompleted = false;
            finalUpdates.completedAt = null;
          }
        } else if (existing.isCompleted) {
          finalUpdates.isCompleted = false;
          finalUpdates.completedAt = null;
        }
      }
    }

    await super.update(id, finalUpdates);
    useAccountStore.getState().bumpDataRevision();
  }

  override async delete(id: string): Promise<void> {
    await super.delete(id);
    useAccountStore.getState().bumpDataRevision();
  }

  async getActiveGoals(accountId: string): Promise<Goal[]> {
    return this.rawQuery(
      'SELECT * FROM goals WHERE account_id = ? AND is_completed = 0 ORDER BY created_at DESC',
      [accountId],
    );
  }

  async getCompletedGoals(accountId: string): Promise<Goal[]> {
    return this.rawQuery(
      'SELECT * FROM goals WHERE account_id = ? AND is_completed = 1 ORDER BY completed_at DESC',
      [accountId],
    );
  }

  async updateProgress(id: string, currentAmount: number): Promise<void> {
    const safeAmount = Math.max(0, Math.round(currentAmount * 1000) / 1000);
    await this.queryScalar(
      'UPDATE goals SET current_amount = ?, updated_at = ? WHERE id = ?',
      [safeAmount, Date.now(), id],
    );
    useAccountStore.getState().bumpDataRevision();
  }

  async markCompleted(id: string): Promise<void> {
    const now = Date.now();
    await this.queryScalar(
      'UPDATE goals SET is_completed = 1, completed_at = ?, updated_at = ? WHERE id = ?',
      [now, now, id],
    );
    useAccountStore.getState().bumpDataRevision();
  }

  async reopenGoal(id: string): Promise<void> {
    await this.queryScalar(
      'UPDATE goals SET is_completed = 0, completed_at = NULL, updated_at = ? WHERE id = ?',
      [Date.now(), id],
    );
    useAccountStore.getState().bumpDataRevision();
  }

  async getGoalsCount(accountId: string): Promise<{
    total: number;
    active: number;
    completed: number;
  }> {
    const rows = await this.queryScalar<{
      total: number;
      active: number;
      completed: number;
    }>(
      `SELECT
        COUNT(*) as total,
        SUM(CASE WHEN is_completed = 0 THEN 1 ELSE 0 END) as active,
        SUM(CASE WHEN is_completed = 1 THEN 1 ELSE 0 END) as completed
       FROM goals WHERE account_id = ?`,
      [accountId],
    );
    const row = rows[0] || { total: 0, active: 0, completed: 0 };
    return {
      total: row.total || 0,
      active: row.active || 0,
      completed: row.completed || 0,
    };
  }

  async findByAccount(accountId: string): Promise<Goal[]> {
    return this.rawQuery(
      'SELECT * FROM goals WHERE account_id = ? ORDER BY is_completed ASC, created_at DESC',
      [accountId],
    );
  }
}

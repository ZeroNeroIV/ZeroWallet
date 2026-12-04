import { v4 as uuidv4 } from 'uuid';
import { executeSql } from '../index';
import type { MerchantRule, MerchantRuleInput, MerchantMatchType } from '../../types/models';
import { useAccountStore } from '../../store/accountStore';

const MATCH_WEIGHT: Record<MerchantMatchType, number> = {
  exact: 3,
  starts_with: 2,
  contains: 1,
};

export class MerchantRuleRepository {
  private mapRow(row: Record<string, unknown>): MerchantRule {
    return {
      id: row.id as string,
      userId: row.user_id as string,
      pattern: row.pattern as string,
      matchType: (row.match_type as MerchantMatchType) || 'contains',
      aliasName: (row.alias_name as string) || null,
      categoryId: row.category_id as string,
      priority: Number(row.priority ?? 0) || 0,
      isActive: (row.is_active as number) === 1,
      createdAt: Number(row.created_at ?? 0) || 0,
    };
  }

  async findByUser(userId: string): Promise<MerchantRule[]> {
    const rows = await executeSql<Record<string, unknown>>(
      'SELECT * FROM merchant_rules WHERE user_id = ? ORDER BY priority DESC, created_at DESC',
      [userId]
    );
    return rows.map((r) => this.mapRow(r));
  }

  async create(input: MerchantRuleInput): Promise<MerchantRule> {
    const pattern = input.pattern.trim();
    if (!pattern) {
      throw new Error('Rule pattern cannot be empty');
    }
    const id = uuidv4();
    const now = Date.now();
    await executeSql(
      `INSERT INTO merchant_rules (id, user_id, pattern, match_type, alias_name, category_id, priority, is_active, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        input.userId,
        pattern,
        input.matchType,
        input.aliasName?.trim() || null,
        input.categoryId,
        input.priority ?? 0,
        input.isActive ? 1 : 0,
        now,
      ]
    );
    useAccountStore.getState().bumpDataRevision();
    return {
      id,
      userId: input.userId,
      pattern,
      matchType: input.matchType,
      aliasName: input.aliasName?.trim() || null,
      categoryId: input.categoryId,
      priority: input.priority ?? 0,
      isActive: input.isActive,
      createdAt: now,
    };
  }

  async delete(id: string): Promise<void> {
    await executeSql('DELETE FROM merchant_rules WHERE id = ?', [id]);
    useAccountStore.getState().bumpDataRevision();
  }

  async matchDescription(
    userId: string,
    description: string
  ): Promise<{ rule: MerchantRule; normalizedDescription: string } | null> {
    const normalizedInput = description.trim().toLowerCase();
    if (!normalizedInput) return null;

    const rules = (await this.findByUser(userId)).filter((r) => r.isActive);
    const matches = rules.filter((r) => {
      const p = r.pattern.trim().toLowerCase();
      if (!p) return false;
      switch (r.matchType) {
        case 'exact':
          return normalizedInput === p;
        case 'starts_with':
          return normalizedInput.startsWith(p);
        case 'contains':
        default:
          return normalizedInput.includes(p);
      }
    });

    if (matches.length === 0) return null;

    matches.sort((a, b) => {
      const weightDiff = MATCH_WEIGHT[b.matchType] - MATCH_WEIGHT[a.matchType];
      if (weightDiff !== 0) return weightDiff;
      return b.priority - a.priority;
    });

    const best = matches[0];
    return {
      rule: best,
      normalizedDescription: best.aliasName?.trim() || description.trim(),
    };
  }
}

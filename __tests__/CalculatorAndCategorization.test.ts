import { evaluateExpression } from '../src/utils/calculator';
import {
  categorizeTransaction,
  deriveCategoryName,
  isAutoApplicable,
} from '../src/services/ai/categorizationService';
import type { Category } from '../src/types/models';
import type { CategorizationOutcome } from '../src/types/categorization';

describe('Calculator & LAYA Categorization Utilities', () => {
  describe('evaluateExpression', () => {
    it('supports unary minus, operator precedence, and scientific notation', () => {
      expect(evaluateExpression('-5+20')).toBe(15);
      expect(evaluateExpression('2+3*4')).toBe(14);
      expect(evaluateExpression('10*-2')).toBe(-20);
      expect(evaluateExpression('1e-7 + 1')).toBe(1);
      expect(evaluateExpression('0.1 + 0.2')).toBe(0.3);
      expect(evaluateExpression('10 ÷ 4')).toBe(2.5);
    });

    it('rejects division by zero and malformed alphanumeric tokens', () => {
      expect(evaluateExpression('10/0')).toBeNull();
      expect(evaluateExpression('10÷0')).toBeNull();
      expect(evaluateExpression('12abc+5')).toBeNull();
      expect(evaluateExpression('   ')).toBeNull();
    });
  });

  describe('categorizationService', () => {
    it('preserves Unicode characters in deriveCategoryName', () => {
      expect(deriveCategoryName('مقهى القهوة at the')).toBe('مقهى القهوة');
      expect(deriveCategoryName('the coffee shop')).toBe('Coffee Shop');
    });

    it('supports explicit numeric thresholds in isAutoApplicable', () => {
      const matchOutcome: CategorizationOutcome = {
        kind: 'match',
        choice: {
          categoryName: 'Food & Dining',
          categoryId: 'cat-food',
          confidence: 0.78,
          reasoning: 'Matched keyword',
        },
        shouldCreateNew: false,
        newCategory: null,
        source: 'laya',
      };

      expect(isAutoApplicable(matchOutcome, 0.75)).toBe(true);
      expect(isAutoApplicable(matchOutcome, 0.85)).toBe(false);
    });

    it('uses word-boundary matching in guessIcon so substrings do not false-match', async () => {
      const dummyCategories: Category[] = [
        {
          id: 'cat-other',
          userId: 'u-1',
          name: 'Other',
          type: 'expense',
          icon: 'dots-horizontal',
          color: '#CCCCCC',
          isDefault: true,
          createdAt: Date.now(),
        },
      ];

      // 'Woolen Scarf' contains 'car' as substring and 'Business Consulting' contains 'bus'
      const scarfOutcome = await categorizeTransaction(
        { description: 'Woolen Scarf', type: 'expense' },
        { categories: dummyCategories, allowCreateNew: true },
      );
      expect(scarfOutcome.kind).toBe('create_new');
      if (scarfOutcome.kind === 'create_new') {
        expect(scarfOutcome.newCategory.icon).not.toBe('car');
      }

      const businessOutcome = await categorizeTransaction(
        { description: 'Business Consulting', type: 'expense' },
        { categories: dummyCategories, allowCreateNew: true },
      );
      expect(businessOutcome.kind).toBe('create_new');
      if (businessOutcome.kind === 'create_new') {
        expect(businessOutcome.newCategory.icon).not.toBe('car');
      }

      // Whole word 'bus' should match car icon
      const busOutcome = await categorizeTransaction(
        { description: 'City Bus Ticket', type: 'expense' },
        { categories: dummyCategories, allowCreateNew: true },
      );
      expect(busOutcome.kind).toBe('create_new');
      if (busOutcome.kind === 'create_new') {
        expect(busOutcome.newCategory.icon).toBe('car');
      }
    });
  });
});

/**
 * Calculator utility functions for safe mathematical expression evaluation
 */

/**
 * Evaluates a mathematical expression safely (without using eval())
 * Supports: +, -, *, / operators with left-to-right evaluation
 * @param expression - The mathematical expression string (e.g., "100 + 50 - 20")
 * @returns The calculated result or null if invalid
 */
export function evaluateExpression(expression: string): number | null {
  try {
    const cleaned = expression.replace(/\s+/g, '');
    if (!cleaned) return null;

    // Tokenize numbers (including scientific notation like 1e-7) and operators
    const tokens: string[] = [];
    let i = 0;
    while (i < cleaned.length) {
      const ch = cleaned[i];
      if ('+-×÷*/'.includes(ch)) {
        tokens.push(ch);
        i++;
        continue;
      }
      if ((ch >= '0' && ch <= '9') || ch === '.') {
        let j = i;
        let hasDot = false;
        let hasExp = false;
        while (j < cleaned.length) {
          const c = cleaned[j];
          if (c >= '0' && c <= '9') {
            j++;
          } else if (c === '.' && !hasDot && !hasExp) {
            hasDot = true;
            j++;
          } else if ((c === 'e' || c === 'E') && !hasExp && j > i) {
            hasExp = true;
            j++;
            if (j < cleaned.length && (cleaned[j] === '+' || cleaned[j] === '-')) {
              j++;
            }
          } else {
            break;
          }
        }
        const rawNum = cleaned.slice(i, j);
        // Reject stray letters immediately following a number (e.g. "12abc")
        if (j < cleaned.length && !'+-×÷*/'.includes(cleaned[j])) {
          return null;
        }
        if (!/^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(rawNum)) {
          return null;
        }
        tokens.push(rawNum);
        i = j;
        continue;
      }
      return null;
    }

    if (tokens.length === 0) return null;

    let pos = 0;

    const parseFactor = (): number | null => {
      if (pos >= tokens.length) return null;
      const tok = tokens[pos];
      if (tok === '+' || tok === '-') {
        pos++;
        const operand = parseFactor();
        if (operand === null) return null;
        return tok === '-' ? -operand : operand;
      }
      if ('×÷*/'.includes(tok)) return null;
      const num = Number(tok);
      if (!Number.isFinite(num)) return null;
      pos++;
      return num;
    };

    const parseTerm = (): number | null => {
      let left = parseFactor();
      if (left === null) return null;
      while (pos < tokens.length && (tokens[pos] === '*' || tokens[pos] === '×' || tokens[pos] === '/' || tokens[pos] === '÷')) {
        const op = tokens[pos++];
        const right = parseFactor();
        if (right === null) return null;
        if (op === '/' || op === '÷') {
          if (right === 0) return null;
          left = left / right;
        } else {
          left = left * right;
        }
      }
      return left;
    };

    const parseExpr = (): number | null => {
      let left = parseTerm();
      if (left === null) return null;
      while (pos < tokens.length && (tokens[pos] === '+' || tokens[pos] === '-')) {
        const op = tokens[pos++];
        const right = parseTerm();
        if (right === null) return null;
        left = op === '+' ? left + right : left - right;
      }
      return left;
    };

    const result = parseExpr();
    if (result === null || pos !== tokens.length || !Number.isFinite(result)) {
      return null;
    }

    return Number(result.toFixed(6));
  } catch {
    return null;
  }
}

/**
 * Formats an expression for display
 * Ensures proper spacing around operators
 * @param expression - The raw expression string
 * @returns Formatted expression
 */
export function formatExpression(expression: string): string {
  return expression
    .replace(/\s+/g, '') // Remove existing spaces
    .replace(/([+\-×÷*/])/g, ' $1 ') // Add spaces around operators
    .replace(/\s+/g, ' ') // Normalize multiple spaces
    .trim();
}

/**
 * Validates if a character can be added to the current expression
 * @param char - The character to add
 * @param currentExpression - The current expression
 * @returns True if the character is valid
 */
export function isValidCalculatorInput(
  char: string,
  currentExpression: string
): boolean {
  const lastChar = currentExpression.slice(-1);
  const operators = ['+', '-', '×', '÷', '*', '/'];

  // Always allow first character if it's a number or decimal
  if (!currentExpression) {
    return /[0-9.]/.test(char);
  }

  // Check for decimal point rules
  if (char === '.') {
    // Don't allow multiple decimals in the same number
    const parts = currentExpression.split(/[+\-×÷*/]/);
    const lastNumber = parts[parts.length - 1];
    return !lastNumber.includes('.');
  }

  // Check for operator rules
  if (operators.includes(char)) {
    // Don't allow operator as first character
    if (!currentExpression) return false;
    // Don't allow consecutive operators
    if (operators.includes(lastChar)) return false;
    // Don't allow operator after decimal point
    if (lastChar === '.') return false;
    return true;
  }

  // Allow numbers
  if (/[0-9]/.test(char)) {
    return true;
  }

  return false;
}

/**
 * Checks if the expression is complete and valid for evaluation
 * @param expression - The expression to check
 * @returns True if the expression can be evaluated
 */
export function isCompleteExpression(expression: string): boolean {
  if (!expression) return false;

  const trimmed = expression.trim();
  const lastChar = trimmed.slice(-1);
  const operators = ['+', '-', '×', '÷', '*', '/'];

  // Expression should not end with an operator or decimal
  if (operators.includes(lastChar) || lastChar === '.') {
    return false;
  }

  return true;
}

/**
 * Formats a number result for display in the amount field
 * @param value - The numeric value
 * @param decimals - Number of decimal places (default: 2)
 * @returns Formatted string
 */
export function formatCalculatorResult(
  value: number,
  decimals: number = 2
): string {
  return value.toFixed(decimals);
}

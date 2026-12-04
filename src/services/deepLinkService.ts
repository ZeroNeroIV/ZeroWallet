import type { MainStackParamList } from '../types/navigation';

export interface DeepLinkTarget {
  screen: keyof MainStackParamList;
  params?: Record<string, unknown>;
}

function parseQueryString(query: string): Record<string, string> {
  const result: Record<string, string> = {};
  if (!query) return result;
  for (const part of query.split('&')) {
    const [rawKey, rawVal = ''] = part.split('=');
    if (!rawKey) continue;
    result[decodeURIComponent(rawKey)] = decodeURIComponent(rawVal.replace(/\+/g, ' '));
  }
  return result;
}

export function parseDeepLink(url: string): DeepLinkTarget | null {
  if (!url || !url.startsWith('zerowallet://')) {
    return null;
  }

  const withoutScheme = url.slice('zerowallet://'.length);
  const [rawPath, rawQuery = ''] = withoutScheme.split('?');
  const hostOrPath = rawPath.replace(/^\/+|\/+$/g, '').toLowerCase();
  const query = parseQueryString(rawQuery);

  switch (hostOrPath) {
    case 'add-transaction': {
      const amountNum = query.amount ? Number(query.amount) : undefined;
      return {
        screen: 'AddTransaction',
        params: {
          ...(query.type === 'income' || query.type === 'expense' ? { initialType: query.type } : {}),
          ...(Number.isFinite(amountNum) && (amountNum as number) > 0 ? { initialAmount: amountNum } : {}),
          ...(query.description ? { initialDescription: query.description } : {}),
        },
      };
    }
    case 'transfer':
      return { screen: 'Transfer' };
    case 'calendar':
      return { screen: 'Calendar' };
    case 'reports':
      return { screen: 'FinancialReport' };
    case 'csv-import':
      return { screen: 'CsvImport' };
    case 'chat':
      return { screen: 'ChatScreen' };
    case 'merchant-rules':
      return { screen: 'MerchantRules' };
    case 'quick-templates':
      return { screen: 'QuickTemplates' };
    case 'dashboard':
    case 'home':
      return { screen: 'Dashboard' };
    default:
      return null;
  }
}

export function handleDeepLinkUrl(
  url: string,
  navigate: (screen: keyof MainStackParamList, params?: Record<string, unknown>) => void,
): boolean {
  const target = parseDeepLink(url);
  if (!target) return false;
  navigate(target.screen, target.params);
  return true;
}

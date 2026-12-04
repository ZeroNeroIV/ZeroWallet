import { useSettingsStore } from '../../store/settingsStore';

export interface ReceiptLineItem {
  name: string;
  amount: number;
}

export interface ScannedReceipt {
  merchant: string;
  amount: number;
  date: string; // YYYY-MM-DD
  currency: string;
  categoryHint: string;
  lineItems: ReceiptLineItem[];
  confidence: number;
}

export function parseReceiptJsonResponse(rawText: string): ScannedReceipt {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  let parsed: any;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (!match) {
      throw new Error('Could not parse receipt data from AI response');
    }
    parsed = JSON.parse(match[0]);
  }

  const amount = Number(parsed?.amount ?? parsed?.total ?? 0);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error('Receipt total amount could not be detected');
  }

  const merchant =
    typeof parsed?.merchant === 'string' && parsed.merchant.trim()
      ? parsed.merchant.trim().slice(0, 80)
      : 'Unknown Merchant';

  const rawDate = typeof parsed?.date === 'string' ? parsed.date.trim() : '';
  const date = /^\d{4}-\d{2}-\d{2}$/.test(rawDate)
    ? rawDate
    : new Date().toISOString().slice(0, 10);

  const currency =
    typeof parsed?.currency === 'string' && /^[A-Z]{3}$/.test(parsed.currency.trim().toUpperCase())
      ? parsed.currency.trim().toUpperCase()
      : 'USD';

  const categoryHint =
    typeof parsed?.categoryHint === 'string' && parsed.categoryHint.trim()
      ? parsed.categoryHint.trim()
      : 'Shopping';

  const lineItems: ReceiptLineItem[] = Array.isArray(parsed?.lineItems)
    ? parsed.lineItems
        .map((item: any) => ({
          name: typeof item?.name === 'string' ? item.name.trim() : '',
          amount: Number(item?.amount ?? 0),
        }))
        .filter((item: ReceiptLineItem) => item.name.length > 0 && Number.isFinite(item.amount) && item.amount >= 0)
    : [];

  const rawConfidence = Number(parsed?.confidence ?? 0.8);
  const confidence = Number.isFinite(rawConfidence)
    ? Math.max(0, Math.min(1, rawConfidence))
    : 0.8;

  return {
    merchant,
    amount: Math.round(amount * 100) / 100,
    date,
    currency,
    categoryHint,
    lineItems,
    confidence,
  };
}

export async function scanReceiptImage(
  imageBase64: string,
  mimeType: string = 'image/jpeg',
): Promise<ScannedReceipt> {
  const { geminiApiKey, apiKey, selectedModel } = useSettingsStore.getState().aiSettings as {
    geminiApiKey?: string | null;
    apiKey?: string | null;
    selectedModel?: string | null;
  };
  const key = geminiApiKey || apiKey;
  if (!key) {
    throw new Error('Gemini API key is required for receipt scanning');
  }

  const model = selectedModel || 'gemini-2.5-flash';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`;

  const prompt =
    'Extract receipt details as strict JSON only with keys: merchant (string), amount (number), date (YYYY-MM-DD), currency (3-letter ISO code), categoryHint (string), lineItems (array of {name, amount}), confidence (0..1).';

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [
        {
          role: 'user',
          parts: [
            { text: prompt },
            { inline_data: { mime_type: mimeType, data: imageBase64 } },
          ],
        },
      ],
      generationConfig: { temperature: 0.1, maxOutputTokens: 512 },
    }),
  });

  if (!response.ok) {
    throw new Error(`Receipt scan failed with HTTP ${response.status}`);
  }

  const data = await response.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  return parseReceiptJsonResponse(text);
}

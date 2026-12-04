import CryptoJS from 'crypto-js';
import { hashPin, verifyPin, isPinTooSimple, validatePinFormat } from '../src/services/biometric/pinUtils';
import { useSettingsStore } from '../src/store/settingsStore';

describe('pinUtils security hardening', () => {
  it('generates salted PBKDF2 hashes with distinct salts per invocation', () => {
    const first = hashPin('2580');
    const second = hashPin('2580');

    expect(first).toMatch(/^pbkdf2:[a-f0-9]+:[a-f0-9]{64}$/i);
    expect(second).toMatch(/^pbkdf2:[a-f0-9]+:[a-f0-9]{64}$/i);
    expect(first).not.toBe(second);
    expect(verifyPin('2580', first)).toBe(true);
    expect(verifyPin('2580', second)).toBe(true);
    expect(verifyPin('2581', first)).toBe(false);
  });

  it('maintains backward-compatible verification for legacy unsalted SHA-256 hashes', () => {
    const legacyHash = CryptoJS.SHA256('4917').toString();

    expect(verifyPin('4917', legacyHash)).toBe(true);
    expect(verifyPin('0000', legacyHash)).toBe(false);
    expect(verifyPin('', legacyHash)).toBe(false);
    expect(verifyPin('4917', '')).toBe(false);
    expect(verifyPin('4917', 'pbkdf2::bad')).toBe(false);
  });

  it('rejects 4-6 digit sequential, reverse sequential, and repeating PINs', () => {
    expect(isPinTooSimple('1234')).toBe(true);
    expect(isPinTooSimple('12345')).toBe(true);
    expect(isPinTooSimple('123456')).toBe(true);
    expect(isPinTooSimple('654321')).toBe(true);
    expect(isPinTooSimple('98765')).toBe(true);
    expect(isPinTooSimple('0000')).toBe(true);
    expect(isPinTooSimple('777777')).toBe(true);

    expect(isPinTooSimple('2580')).toBe(false);
    expect(isPinTooSimple('491726')).toBe(false);
    expect(validatePinFormat('2580').valid).toBe(true);
  });
});

describe('settingsStore AI configuration', () => {
  it('respects explicit isConfigured: true for keyless custom_openai provider', () => {
    useSettingsStore.getState().resetSettings();
    useSettingsStore.getState().updateAISettings({
      provider: 'custom_openai',
      apiKey: null,
      isConfigured: true,
    });

    const { aiSettings } = useSettingsStore.getState();
    expect(aiSettings.provider).toBe('custom_openai');
    expect(aiSettings.apiKey).toBeNull();
    expect(aiSettings.isConfigured).toBe(true);
  });
});

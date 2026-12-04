/**
 * Purpose: Secure PIN handling utilities
 *
 * Features:
 * - Hash PIN using CryptoJS (same as password hashing)
 * - Verify PIN against stored hash
 * - Generate secure PIN hash
 */

import CryptoJS from 'crypto-js';
import { v4 as uuidv4 } from 'uuid';

const PBKDF2_PREFIX = 'pbkdf2';
const PBKDF2_ITERATIONS = 10000;
const PBKDF2_KEY_SIZE_WORDS = 8; // 256 bits

function generatePinSalt(): string {
  try {
    return CryptoJS.lib.WordArray.random(16).toString();
  } catch {
    return uuidv4().replace(/-/g, '');
  }
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Hash a PIN using salted PBKDF2-SHA256
 */
export function hashPin(pin: string): string {
  const salt = generatePinSalt();
  const derived = CryptoJS.PBKDF2(pin, salt, {
    keySize: PBKDF2_KEY_SIZE_WORDS,
    iterations: PBKDF2_ITERATIONS,
    hasher: CryptoJS.algo.SHA256,
  }).toString();
  return `${PBKDF2_PREFIX}:${salt}:${derived}`;
}

/**
 * Verify PIN against stored salted PBKDF2 hash or legacy SHA-256 hash
 */
export function verifyPin(pin: string, storedHash: string): boolean {
  if (!pin || !storedHash) return false;

  if (storedHash.startsWith(`${PBKDF2_PREFIX}:`)) {
    const parts = storedHash.split(':');
    if (parts.length !== 3 || !parts[1] || !parts[2]) {
      return false;
    }
    const [, salt, expectedHash] = parts;
    const derived = CryptoJS.PBKDF2(pin, salt, {
      keySize: PBKDF2_KEY_SIZE_WORDS,
      iterations: PBKDF2_ITERATIONS,
      hasher: CryptoJS.algo.SHA256,
    }).toString();
    return constantTimeEqual(derived, expectedHash);
  }

  const legacyHash = CryptoJS.SHA256(pin).toString();
  return constantTimeEqual(legacyHash, storedHash);
}

export function resolvePinUnlockMode(
  pin: string,
  primaryHash: string | null | undefined,
  decoyHash?: string | null,
): 'primary' | 'decoy' | 'invalid' {
  if (primaryHash && verifyPin(pin, primaryHash)) {
    return 'primary';
  }
  if (decoyHash && verifyPin(pin, decoyHash)) {
    return 'decoy';
  }
  return 'invalid';
}

/**
 * Validate PIN format (4-6 digits)
 */
export function validatePinFormat(pin: string): { valid: boolean; error?: string } {
  if (!pin || pin.length < 4) {
    return { valid: false, error: 'PIN must be at least 4 digits' };
  }
  if (pin.length > 6) {
    return { valid: false, error: 'PIN must be at most 6 digits' };
  }
  if (!/^\d+$/.test(pin)) {
    return { valid: false, error: 'PIN must contain only numbers' };
  }
  return { valid: true };
}

/**
 * Check if PIN is too simple (e.g., 1234, 123456, 654321, 0000)
 */
export function isPinTooSimple(pin: string): boolean {
  if (!pin || pin.length < 4) return true;

  const isRepeating = /^(\d)\1+$/.test(pin);
  const isAscending = '0123456789'.includes(pin);
  const isDescending = '9876543210'.includes(pin);

  return isRepeating || isAscending || isDescending;
}

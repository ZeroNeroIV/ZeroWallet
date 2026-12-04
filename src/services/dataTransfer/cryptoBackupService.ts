import CryptoJS from 'crypto-js';

export const ENCRYPTED_BACKUP_FORMAT = 'zerowallet-enc-v1';
const KDF_ITERATIONS = 15000;

export interface EncryptedBackupEnvelope {
  format: typeof ENCRYPTED_BACKUP_FORMAT;
  salt: string;
  iv: string;
  ciphertext: string;
  hmac: string;
  createdAt: string;
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function deriveKeys(password: string, saltHex: string): {
  encKey: CryptoJS.lib.WordArray;
  macKey: CryptoJS.lib.WordArray;
} {
  const derived = CryptoJS.PBKDF2(password, CryptoJS.enc.Hex.parse(saltHex), {
    keySize: 16, // 512 bits: 256-bit AES key + 256-bit HMAC key
    iterations: KDF_ITERATIONS,
    hasher: CryptoJS.algo.SHA256,
  });

  const words = derived.words;
  const encKey = CryptoJS.lib.WordArray.create(words.slice(0, 8), 32);
  const macKey = CryptoJS.lib.WordArray.create(words.slice(8, 16), 32);
  return { encKey, macKey };
}

export function encryptBackupPayload(
  plaintext: string,
  password: string
): EncryptedBackupEnvelope {
  if (!password || password.length < 4) {
    throw new Error('Backup password must be at least 4 characters');
  }

  const salt = CryptoJS.lib.WordArray.random(16).toString(CryptoJS.enc.Hex);
  const iv = CryptoJS.lib.WordArray.random(16);
  const ivHex = iv.toString(CryptoJS.enc.Hex);
  const { encKey, macKey } = deriveKeys(password, salt);

  const encrypted = CryptoJS.AES.encrypt(plaintext, encKey, {
    iv,
    mode: CryptoJS.mode.CBC,
    padding: CryptoJS.pad.Pkcs7,
  });
  const ciphertext = encrypted.ciphertext.toString(CryptoJS.enc.Base64);

  const macInput = `${ENCRYPTED_BACKUP_FORMAT}:${salt}:${ivHex}:${ciphertext}`;
  const hmac = CryptoJS.HmacSHA256(macInput, macKey).toString(CryptoJS.enc.Hex);

  return {
    format: ENCRYPTED_BACKUP_FORMAT,
    salt,
    iv: ivHex,
    ciphertext,
    hmac,
    createdAt: new Date().toISOString(),
  };
}

export function decryptBackupPayload(envelopeJson: string, password: string): string {
  if (!password) {
    throw new Error('Password is required to decrypt this backup');
  }

  let envelope: EncryptedBackupEnvelope;
  try {
    envelope = JSON.parse(envelopeJson);
  } catch {
    throw new Error('Invalid encrypted backup format');
  }

  if (
    !envelope ||
    envelope.format !== ENCRYPTED_BACKUP_FORMAT ||
    !envelope.salt ||
    !envelope.iv ||
    !envelope.ciphertext ||
    !envelope.hmac
  ) {
    throw new Error('Unsupported or corrupted encrypted backup');
  }

  const { encKey, macKey } = deriveKeys(password, envelope.salt);
  const macInput = `${envelope.format}:${envelope.salt}:${envelope.iv}:${envelope.ciphertext}`;
  const expectedHmac = CryptoJS.HmacSHA256(macInput, macKey).toString(CryptoJS.enc.Hex);

  if (!constantTimeEqual(expectedHmac, envelope.hmac)) {
    throw new Error('Incorrect password or tampered backup');
  }

  const cipherParams = CryptoJS.lib.CipherParams.create({
    ciphertext: CryptoJS.enc.Base64.parse(envelope.ciphertext),
  });
  const decrypted = CryptoJS.AES.decrypt(cipherParams, encKey, {
    iv: CryptoJS.enc.Hex.parse(envelope.iv),
    mode: CryptoJS.mode.CBC,
    padding: CryptoJS.pad.Pkcs7,
  });

  const plaintext = decrypted.toString(CryptoJS.enc.Utf8);
  if (!plaintext) {
    throw new Error('Failed to decrypt backup payload');
  }

  return plaintext;
}

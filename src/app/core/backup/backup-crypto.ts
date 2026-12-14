/**
 * Password lock for backup files, in the same .igbackup format as the original backup-crypto.js:
 * "IGBK", version 1, PBKDF2 iterations, 16 byte salt, 12 byte IV, then the ZIP locked with AES-256-GCM.
 * The 37 header bytes are covered by the check too. The password is never stored.
 */
const MAGIC = [0x49, 0x47, 0x42, 0x4b];
const VERSION = 1;
const ITERATIONS = 600000;
const HEADER = 4 + 1 + 4 + 16 + 12;
const MAX_ITERATIONS = 5000000; // a bigger number in a file is not ours: refuse it instead of hanging the page
export const MIN_PASSWORD = 8;
export const PROTECTED_EXT = 'igbackup';

async function deriveKey(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<CryptoKey> {
  if (!globalThis.crypto?.subtle) {
    throw new Error('This browser cannot lock backups with a password. Use a current Chrome or Edge, opened from the app address (https).');
  }
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(password.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function encryptBackup(zip: ArrayBuffer, password: string): Promise<Blob> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const header = new Uint8Array(HEADER);
  header.set(MAGIC, 0);
  header[4] = VERSION;
  new DataView(header.buffer).setUint32(5, ITERATIONS);
  header.set(salt, 9);
  header.set(iv, 25);
  const key = await deriveKey(password, salt, ITERATIONS);
  const locked = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: header }, key, zip);
  return new Blob([header, locked], { type: 'application/octet-stream' });
}

/** Each refusal has its own message; a wrong password and a changed file cannot be told apart. */
export async function decryptBackup(file: ArrayBuffer, password: string): Promise<ArrayBuffer> {
  const bytes = new Uint8Array(file);
  if (bytes.length < HEADER + 16 || !MAGIC.every((byte, i) => bytes[i] === byte)) throw new Error('That file is not a protected backup.');
  if (bytes[4] !== VERSION) throw new Error('This backup was made by a newer version of the app. Update the app and try again.');
  const header = bytes.slice(0, HEADER);
  const iterations = new DataView(header.buffer).getUint32(5);
  if (iterations < 1 || iterations > MAX_ITERATIONS) throw new Error('That file is not a valid protected backup.');
  const key = await deriveKey(password, header.slice(9, 25), iterations);
  try {
    return await crypto.subtle.decrypt({ name: 'AES-GCM', iv: header.slice(25, 37), additionalData: header }, key, bytes.slice(HEADER));
  } catch {
    throw new Error('That password is not right, or the file was changed.');
  }
}

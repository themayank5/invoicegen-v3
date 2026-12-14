/** Form checks, with the same rules and messages as the original app. */
import { STATES } from './values';

export function phoneProblem(value: string): string {
  const text = value.trim();
  if (!text) return '';
  if (!/^\+?[\d\s().-]+$/.test(text) || (text.match(/\+/g) || []).length > 1) return 'The phone number can only have digits, spaces, + and -.';
  let digits = text.replace(/\D/g, '');
  if (text.startsWith('+') && !digits.startsWith('91')) {
    return digits.length >= 8 && digits.length <= 15 ? '' : 'An international number needs 8 to 15 digits after the +.';
  }
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  else if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  if (!/^[1-9]\d{9}$/.test(digits)) return 'Enter a 10-digit phone number. You can add +91 or a leading 0.';
  if (/^(\d)\1{9}$/.test(digits)) return 'This phone number does not look real (all the digits are the same).';
  return '';
}

export function emailProblem(value: string): string {
  const text = value.trim();
  if (!text) return '';
  const ok = text.length <= 254 && !text.includes('..')
    && /^[A-Za-z0-9](?:[A-Za-z0-9._%+'-]{0,62}[A-Za-z0-9_%+'-])?@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*\.[A-Za-z]{2,24}$/.test(text);
  return ok ? '' : 'Enter a valid email address, for example name@example.com.';
}

const GSTIN_FORMAT = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const GSTIN_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const PAN_HOLDER_TYPES: Record<string, string> = {
  A: 'Association of persons', B: 'Body of individuals', C: 'Company', F: 'Firm / LLP', G: 'Government',
  H: 'Hindu undivided family', J: 'Artificial juridical person', L: 'Local authority', P: 'Individual / proprietor', T: 'Trust',
};

export const GST_PORTAL_URL = 'https://services.gst.gov.in/services/searchtp';

export function gstinCheckChar(first14: string): string {
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const product = GSTIN_CHARS.indexOf(first14[i]) * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(product / 36) + (product % 36);
  }
  return GSTIN_CHARS[(36 - (sum % 36)) % 36];
}

export interface GstinCheck {
  status: 'empty' | 'ok' | 'warn' | 'error';
  gstin: string;
  message: string;
  stateCode?: string;
  stateName?: string;
  pan?: string;
  holderType?: string;
}

/** error: cannot be a GSTIN, so saving is blocked. warn: looks mistyped, so ask before saving. */
export function checkGstin(value: string): GstinCheck {
  const gstin = value.trim().toUpperCase();
  if (!gstin) return { status: 'empty', gstin: '', message: '' };
  if (!GSTIN_FORMAT.test(gstin)) {
    return { status: 'error', gstin, message: gstin.length !== 15 ? `A GSTIN has 15 characters (this has ${gstin.length}).` : 'Format looks wrong. A GSTIN looks like 27AAAPL1234C1Z5.' };
  }
  const stateCode = gstin.slice(0, 2);
  const stateName = STATES.find(([code]) => code === stateCode)?.[1]
    || ({ '97': 'Other Territory', '99': 'Centre Jurisdiction' } as Record<string, string>)[stateCode] || '';
  if (!stateName) return { status: 'error', gstin, message: `State code ${stateCode} is not a valid GST state code.` };
  const pan = gstin.slice(2, 12);
  const holderType = PAN_HOLDER_TYPES[pan[3]] || '';
  const info = { gstin, stateCode, stateName, pan, holderType };
  if (gstinCheckChar(gstin) !== gstin[14]) {
    return { status: 'warn', ...info, message: 'The last (check) character does not match the rest, so a character may be mistyped. Use Verify to look it up on the GST portal.' };
  }
  if (!holderType) {
    return { status: 'warn', ...info, message: `The PAN inside this GSTIN has an unusual type letter “${pan[3]}”. Use Verify to look it up on the GST portal.` };
  }
  return { status: 'ok', ...info, message: `Looks valid · ${stateName} · PAN ${pan} · ${holderType}` };
}

export const IFSC_PATTERN = /^[A-Z]{4}0[A-Z0-9]{6}$/;
export const GSTIN_PATTERN = GSTIN_FORMAT;

export function accountProblem(value: string): string {
  const text = value.replace(/\s/g, '');
  return !text || /^\d{9,18}$/.test(text) ? '' : 'The account number should be 9 to 18 digits, with no letters.';
}

export function upiProblem(value: string): string {
  const text = value.trim();
  return !text || /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z][a-zA-Z0-9.-]{1,63}$/.test(text) ? '' : 'Enter a valid UPI ID, for example name@okhdfcbank.';
}

/** The first two digits of a GSTIN are the state code, so they must match the state chosen for the business. */
export function gstinStateProblem(gstin: string, state: string): string {
  const code = gstin.trim().slice(0, 2);
  if (!code || !state || !/^\d{2}$/.test(code) || code === state) return '';
  const name = (c: string) => STATES.find(([s]) => s === c)?.[1] || c;
  return `The GSTIN starts with ${code} (${name(code)}), but the state chosen is ${state} (${name(state)}). Check the GSTIN or the state.`;
}

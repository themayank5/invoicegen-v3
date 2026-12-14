/** Money and dates as the app shows them. */
import { signal } from '@angular/core';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const amount = (value: number): string =>
  Number(value || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const rupees = (value: number): string => `₹${amount(value)}`;

const HINDI_MONTHS = ['जन॰', 'फ़र॰', 'मार्च', 'अप्रैल', 'मई', 'जून', 'जुल॰', 'अग॰', 'सित॰', 'अक्टू॰', 'नव॰', 'दिस॰'];

/** The language month names are written in. Dates on screen follow it. */
export const dateLanguage = signal<'en' | 'hi'>('en');

/** "2026-11-06" becomes "6 Nov 2026"; anything else becomes ''. */
export function shortDate(value: string): string {
  const parts = (value || '').split('-');
  return parts.length === 3 ? `${+parts[2]} ${(dateLanguage() === 'hi' ? HINDI_MONTHS : MONTHS)[+parts[1] - 1]} ${parts[0]}` : '';
}

/** The computer's own date, not UTC. */
export function isoDate(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export const sameName = (a: unknown, b: unknown): boolean =>
  String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

export const escapeHtml = (value: unknown): string =>
  String(value ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

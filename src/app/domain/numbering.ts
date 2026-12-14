/** Invoice numbers, made by the app: INV/26-27/001, starting again every April. Quotations use QTN/. */
import { InvoiceRecord } from './invoices';

export const NUMBERING_KEY = 'gst_invoice_numbering_v1';
const PREFIX = 'INV';
const QUOTE_PREFIX = 'QTN';

export interface Numbering {
  auto: boolean;
  prefix: string;
  counters: Record<string, number>;
  ignored: string[]; // numbers skipped after a test reset
}

export function readNumbering(raw: unknown): Numbering {
  const saved = (raw && typeof raw === 'object' ? raw : {}) as Partial<Numbering>;
  return {
    auto: true,
    prefix: PREFIX,
    counters: saved.counters && typeof saved.counters === 'object' ? { ...saved.counters } : {},
    ignored: Array.isArray(saved.ignored) ? [...saved.ignored] : [],
  };
}

export function financialYearLabel(date: string): string {
  const parsed = date ? new Date(`${date}T00:00:00`) : new Date();
  const d = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  const start = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1;
  return `${String(start).slice(-2)}-${String(start + 1).slice(-2)}`;
}

export function parseNumber(no: string): { prefix: string; fy: string; seq: number } | null {
  const match = String(no || '').trim().match(/^(.+)\/(\d{2}-\d{2})\/(\d+)$/);
  return match ? { prefix: match[1], fy: match[2], seq: Number(match[3]) } : null;
}

/** One more than the highest number used in the date's financial year. */
export function nextNumber(
  date: string, numbering: Numbering, invoices: readonly Pick<InvoiceRecord, 'invoiceNo' | 'status'>[], { current = '', quote = false } = {},
): string {
  const fy = financialYearLabel(date);
  const prefix = quote ? QUOTE_PREFIX : numbering.prefix;
  const seqIn = (no: string) => {
    const p = parseNumber(no);
    return p && p.fy === fy && p.prefix.toUpperCase() === prefix ? p.seq : 0;
  };
  let max = Number(numbering.counters[quote ? `Q:${fy}` : fy]) || 0;
  for (const invoice of invoices) {
    if (invoice.status !== 'draft' && !numbering.ignored.includes(invoice.invoiceNo.toLowerCase())) max = Math.max(max, seqIn(invoice.invoiceNo));
  }
  max = Math.max(max, seqIn(current));
  return `${prefix}/${fy}/${String(max + 1).padStart(3, '0')}`;
}

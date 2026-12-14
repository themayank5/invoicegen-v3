/**
 * Credit and debit notes to customers (section 34 of the CGST Act), the same rules as
 * creditnotes.js in the original app.
 *
 * A note is a copy of the invoice it is for, with only the lines it changes. A credit note
 * lowers what the invoice is worth; a debit note raises it.
 */
import { taxModeOf } from './draft';
import { calc, round2 } from './invoice-calc';
import { creditRaw } from './invoice-changes';
import { notesAgainst } from './invoice-list';
import { InvoiceRecord, InvoiceSnapshot } from './invoices';
import { Books, paymentState } from './ledger';
import { financialYearLabel, parseNumber } from './numbering';
import { PaymentMode } from './payments';
import { money2 } from './values';

export { creditRaw };
type Loose = Record<string, any>;
export type NoteKind = 'credit' | 'debit';
export type NoteMode = 'return' | 'amount';
type Reason = [key: string, label: string, mode: NoteMode];

export const NOTE_REASONS: Record<NoteKind, Reason[]> = {
  credit: [
    ['return', 'Goods returned', 'return'],
    ['damaged', 'Damaged or defective goods returned', 'return'],
    ['rate', 'Wrong rate or amount charged', 'amount'],
    ['discount', 'Discount given after the sale', 'amount'],
    ['other', 'Other correction', 'amount'],
  ],
  debit: [
    ['rate', 'Rate was too low or wrong amount charged', 'amount'],
    ['extra', 'Extra item or quantity not billed', 'amount'],
    ['other', 'Other correction', 'amount'],
  ],
};
const LINE_SUFFIX: Record<NoteKind, Record<string, string>> = {
  credit: { rate: 'rate difference', discount: 'discount after sale', other: 'adjustment' },
  debit: { rate: 'rate difference', extra: 'additional charge', other: 'adjustment' },
};

export const noteReason = (key: string, kind: NoteKind): Reason => NOTE_REASONS[kind].find(([k]) => k === key) ?? NOTE_REASONS[kind][0];
export const noteWord = (kind: NoteKind): string => (kind === 'debit' ? 'debit note' : 'credit note');

const total = (list: readonly InvoiceRecord[]) => money2(list.reduce((sum, r) => sum + money2(r.total), 0));
export const creditedTotal = (books: Books, no: string): number => total(notesAgainst(books, 'creditnote', no));
export const debitedTotal = (books: Books, no: string): number => total(notesAgainst(books, 'debitnote', no));

export interface CreditableLine {
  i: number; name: string; unit: string; sold: number; gst: number; value: number; unitValue: number;
  returnedQty: number; creditedValue: number; qtyLeft: number; valueLeft: number;
}

const discountFactor = (c: { beforeDiscount: number; taxable: number }) => (c.beforeDiscount > 0 ? c.taxable / c.beforeDiscount : 1);

/** Each line of an invoice: what was sold, what is already credited, and what can still be credited. */
export function creditableLines(books: Books, record: InvoiceRecord): CreditableLine[] {
  const snapshot = record.snapshot as Loose;
  const C = calc(snapshot);
  const factor = discountFactor(C);
  const lines = ((snapshot['items'] ?? []) as Loose[])
    .map((line, i) => {
      const row = C.rows[i];
      return {
        i, filled: row.filled, name: String(line['name'] || '').trim() || `Line ${i + 1}`, unit: String(line['unit'] || ''),
        sold: +line['qty'] || 0, gst: row.g, value: money2(row.tx * factor), unitValue: row.q ? (row.tx * factor) / row.q : 0,
        returnedQty: 0, creditedValue: 0,
      };
    })
    .filter((line) => line.filled);
  for (const note of notesAgainst(books, 'creditnote', record.invoiceNo)) {
    const doc = note.snapshot as Loose;
    const calculated = calc(doc);
    const f = discountFactor(calculated);
    ((doc['items'] ?? []) as Loose[]).forEach((item, j) => {
      const target = lines.find((line) => line.i === item['cnLine']);
      if (!target) return;
      if (doc['creditNote']?.mode === 'return') target.returnedQty = money2(target.returnedQty + (+item['qty'] || 0));
      target.creditedValue = money2(target.creditedValue + calculated.rows[j].tx * f);
    });
  }
  return lines.map(({ filled: _filled, ...line }) => ({
    ...line, qtyLeft: money2(Math.max(0, line.sold - line.returnedQty)), valueLeft: money2(Math.max(0, line.value - line.creditedValue)),
  }));
}

/** Saved invoices a note can be made for, newest first. */
export function creditableInvoices(books: Books, customerName: string, kind: NoteKind): InvoiceRecord[] {
  const name = String(customerName || '').trim().toLowerCase();
  return books.invoices
    .filter((r) => r.status === 'saved' && (!name || r.customerName.trim().toLowerCase() === name))
    .filter((r) => kind === 'debit' || money2(r.total) + debitedTotal(books, r.invoiceNo) - creditedTotal(books, r.invoiceNo) > 0.009)
    .sort((a, b) => String(b.invoiceDate).localeCompare(String(a.invoiceDate)));
}

export interface Refund { amount: number; mode: PaymentMode; reference: string; date: string }
export interface NoteForm {
  kind: NoteKind; reason: string; date: string; qty: Record<number, number>; amount: Record<number, number>;
  restock: boolean; note: string; taxReturned: string; refund: Refund | null;
}

/** The note as a document: the invoice's own details with only the lines the note is about. */
export function noteSnapshot(books: Books, record: InvoiceRecord, form: NoteForm, no: string): InvoiceSnapshot {
  const original = record.snapshot as Loose;
  const debit = form.kind === 'debit';
  const [reason, reasonText, mode] = noteReason(form.reason, form.kind);
  const lines = creditableLines(books, record);
  const doc = structuredClone(original);
  if (!Array.isArray(doc['terms']?.list)) doc['terms'] = { ...doc['terms'], list: String(doc['terms']?.text ?? '').split(/\r?\n/).map((t) => t.trim()).filter(Boolean) };
  let items: Loose[];
  if (mode === 'return') {
    const factor = discountFactor(calc(original));
    items = lines.filter((l) => (form.qty[l.i] || 0) > 0).map((l) => {
      const quantity = form.qty[l.i];
      const line = structuredClone(original['items'][l.i]) as Loose;
      return { ...line, qty: quantity, disc: round2(((+line['disc'] || 0) * quantity) / (l.sold || 1)), cnLine: l.i };
    });
    doc['discount'] = factor < 0.99995 ? { type: 'percent', value: String(Math.round((1 - factor) * 1e6) / 1e4) } : { type: 'percent', value: '' };
  } else {
    items = lines.filter((l) => (form.amount[l.i] || 0) > 0).map((l) => {
      const line = original['items'][l.i] as Loose;
      return { name: `${l.name} (${LINE_SUFFIX[form.kind][reason] || 'adjustment'})`, hsn: line['hsn'] || '', unit: '', qty: 1, rate: form.amount[l.i], disc: 0, gst: line['gst'], cnLine: l.i };
    });
    doc['priceMode'] = 'excl';
    doc['discount'] = { type: 'percent', value: '' };
  }
  doc['round'] = false;
  doc['items'] = items;
  doc['docType'] = debit ? 'debitnote' : 'creditnote';
  doc['watermark'] = '';
  for (const key of ['payMode', 'paidAmount', 'draftId', 'quoteRef', 'convertedTo']) delete doc[key];
  doc['meta'] = { ...doc['meta'], no, date: form.date, due: '', valid: '' };
  doc['bank'] = { ...doc['bank'], upi: '' }; // no "pay using UPI" QR on a note
  delete doc['creditNote'];
  delete doc['debitNote'];
  const about = { against: record.invoiceNo, againstDate: record.invoiceDate, reason, reasonText, mode };
  if (debit) doc['debitNote'] = { ...about, mode: 'amount', note: form.note };
  else {
    doc['creditNote'] = {
      ...about, taxReturned: form.taxReturned, restock: mode === 'return' && form.restock, note: form.note,
      refund: form.refund && form.refund.amount > 0 ? form.refund : null,
    };
  }
  return doc as InvoiceSnapshot;
}

export function noteFigures(books: Books, record: InvoiceRecord, form: NoteForm) {
  const debit = form.kind === 'debit';
  const doc = noteSnapshot(books, record, { ...form, refund: null }, debit ? 'DN' : 'CN');
  const C = doc.items.length ? calc(doc) : { taxable: 0, total: 0 };
  const amount = money2(C.total);
  const already = creditedTotal(books, record.invoiceNo);
  const debitedBefore = debitedTotal(books, record.invoiceNo);
  const worth = money2(record.total) + debitedBefore - already; // what the invoice is worth now
  const paid = paymentState(books, record).paid;
  const netBefore = money2(Math.max(0, money2(record.total) - already + debitedBefore));
  const netAfter = money2(Math.max(0, debit ? worth + amount : worth - amount));
  // only the extra money this credit note creates
  const excess = debit ? 0 : money2(Math.max(0, paid - netAfter) - money2(Math.max(0, paid - netBefore)));
  return {
    taxable: money2(C.taxable), tax: money2(C.total - C.taxable), total: amount, already, debitedBefore, paid,
    dueAfter: money2(Math.max(0, netAfter - paid)), excess: Math.max(0, excess), maxCredit: debit ? Infinity : money2(worth),
  };
}

/** One series for credit notes (CN/) and one for debit notes (DN/), the latter shared with debit notes to suppliers. */
export function nextNoteNumber(
  kind: NoteKind, date: string, counters: Record<string, number>, books: Books, supplierNotes: readonly string[] = [],
): string {
  const fy = financialYearLabel(date);
  const prefix = kind === 'debit' ? 'DN' : 'CN';
  let max = Number(counters[`${kind === 'debit' ? 'D' : 'C'}:${fy}`]) || 0;
  for (const no of [...books.invoices.map((r) => r.invoiceNo), ...(kind === 'debit' ? supplierNotes : [])]) {
    const p = parseNumber(no);
    if (p && p.fy === fy && p.prefix.toUpperCase() === prefix) max = Math.max(max, p.seq);
  }
  return `${prefix}/${fy}/${String(max + 1).padStart(3, '0')}`;
}

/* ---------- section 34(2): the last date for a credit note ---------- */
const deadlineYear = (invoiceDate: string) => (+invoiceDate.slice(5, 7) >= 4 ? +invoiceDate.slice(0, 4) + 1 : +invoiceDate.slice(0, 4));
const dated = (value: string) => /^\d{4}-\d{2}-\d{2}/.test(String(value || ''));
export const noteDeadlineText = (invoiceDate: string): string => (dated(invoiceDate) ? `30 November ${deadlineYear(invoiceDate)}` : '');
export const noteIsLate = (invoiceDate: string, noteDate: string): boolean =>
  dated(invoiceDate) && String(noteDate || '').slice(0, 10) > `${deadlineYear(invoiceDate)}-11-30`;

/** A credit note to a buyer without a GSTIN cuts the seller's tax only if the GST was given back. */
export const needsTaxReturned = (record: InvoiceRecord, kind: NoteKind): boolean => {
  const snapshot = record.snapshot as Loose;
  return kind !== 'debit' && taxModeOf(snapshot['seller']) === 'gst' && !String(snapshot['customer']?.gstin || '').trim();
};

/** What the tax on this invoice is called: GST, your own fee, or nothing (a plain bill). */
export function noteTaxWord(record: InvoiceRecord): string {
  const seller = (record.snapshot as Loose)['seller'];
  const mode = taxModeOf(seller);
  return mode === 'gst' ? 'GST' : mode === 'own' ? String(seller?.taxName || '').trim() || 'Fee' : '';
}

/**
 * Payments, cancelling, restoring and deleting. Each takes the files as they are right now and gives the new
 * lists, or refuses with the message the original app shows.
 */
import { isoDate, rupees, shortDate } from './format';
import { canDelete, invoiceLabel, isNote, notesAgainst } from './invoice-list';
import { InvoiceRecord } from './invoices';
import { Books, paymentState } from './ledger';
import { Payment, PaymentMode } from './payments';
import { money2, newRecordId } from './values';

type Loose = Record<string, any>;
export type BooksChange = (books: Books) => Books;

export const CANCEL_REASONS = ['Entered by mistake', 'Wrong customer or details', 'The sale did not happen', 'Duplicate invoice', 'Other'];
export const NOTE_CANCEL_REASONS = ['Made by mistake', 'Wrong invoice picked', 'Wrong amount', 'Not needed any more', 'Other'];

const CHANGED = 'This invoice was changed or deleted elsewhere. Reload the page and try again.';
const key = (no: unknown) => String(no || '').trim().toLowerCase();
const same = (a: unknown, b: unknown) => key(a) === key(b);

/** The record as it is in the file now. */
export function position(invoices: readonly InvoiceRecord[], r: InvoiceRecord): number {
  const draftId = r.snapshot['draftId'];
  const wanted = JSON.stringify(r);
  let index = invoices.findIndex((x) => JSON.stringify(x) === wanted);
  if (index < 0 && draftId) index = invoices.findIndex((x) => x.snapshot['draftId'] === draftId);
  if (index < 0) index = invoices.findIndex((x) => x.status === r.status && x.invoiceNo === r.invoiceNo && x.customerName === r.customerName);
  if (index < 0) throw new Error(CHANGED);
  return index;
}

/* ---------- a month marked as filed in GST Return is locked ---------- */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function period(id: string): { from: string; to: string; label: string } {
  const [kind, value] = id.split(':');
  if (kind === 'M') {
    const [y, m] = value.split('-').map(Number);
    return { from: `${value}-01`, to: isoDate(new Date(y, m, 0)), label: `${MONTHS[m - 1]} ${y}` };
  }
  const [fy, q] = value.split('-').map(Number);
  const start = 3 + (q - 1) * 3;   // April = 3
  const from = new Date(fy, start, 1), to = new Date(fy, start + 3, 0);
  return { from: isoDate(from), to: isoDate(to), label: `${MONTHS[from.getMonth()]}–${MONTHS[to.getMonth()]} ${to.getFullYear()} (Q${q}, FY ${fy}-${String(fy + 1).slice(2)})` };
}

export function filedMessage(filed: readonly string[], date: string, what: string): string {
  const d = String(date || '').slice(0, 10);
  const p = d ? filed.map(period).find((x) => d >= x.from && d <= x.to) : undefined;
  return p ? `${p.label} is marked as filed in GST Return, so ${what} is not allowed: it would change the return you filed. Make a credit note or debit note dated in an open month instead (or untick "I have filed" in GST Return if it is not really filed).` : '';
}

/* ---------- customer credit ---------- */

/** Paid more than the invoices are now worth, less refunds and credit already used. */
export function creditRaw(books: Books, customerName: string): number {
  const name = key(customerName);
  if (!name) return 0;
  const mine = books.invoices.filter((r) => key(r.customerName) === name);
  const saved = mine.filter((r) => r.status === 'saved');
  const excess = saved.reduce((sum, r) => {
    const sumOf = (status: 'creditnote' | 'debitnote') => notesAgainst(books, status, r.invoiceNo).reduce((s, n) => s + money2(n.total), 0);
    const net = money2(Math.max(0, money2(r.total) - sumOf('creditnote') + sumOf('debitnote')));
    return sum + money2(Math.max(0, paymentState(books, r).paid - net));
  }, 0);
  const refunded = mine
    .filter((r) => r.status === 'creditnote' && !r.snapshot['cancelled'])
    .reduce((sum, r) => sum + money2((r.snapshot['creditNote'] as Loose)?.['refund']?.['amount']), 0);
  const numbers = new Set(saved.map((r) => key(r.invoiceNo)));
  const used = books.payments.filter((p) => p.mode === 'credit' && numbers.has(key(p.invoiceNo))).reduce((sum, p) => sum + money2(p.amount), 0);
  return money2(excess - refunded - used);
}
export const creditAvailable = (books: Books, customerName: string): number => money2(Math.max(0, creditRaw(books, customerName)));

/* ---------- payments ---------- */

export interface PaymentForm { amount: string; date: string; mode: PaymentMode; reference: string; note: string }
export interface Problem { message: string; field?: 'amount' | 'date' }

export function paymentProblem(books: Books, r: InvoiceRecord, form: PaymentForm): Problem | null {
  const due = paymentState(books, r).due;
  const text = form.amount.replace(/[,\s₹]/g, '');
  const amount = money2(text);
  if (!/^\d+(\.\d{1,2})?$/.test(text) || !(amount > 0)) return { message: 'Enter the amount received, for example 5000 or 5000.50.', field: 'amount' };
  if (amount > due + 0.001) return { message: `The amount is more than the balance due (${rupees(due)}).`, field: 'amount' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(form.date)) return { message: 'Choose the date the payment was received.', field: 'date' };
  if (r.invoiceDate && form.date < r.invoiceDate) return { message: `The payment date is before the invoice date (${shortDate(r.invoiceDate)}).`, field: 'date' };
  if (form.mode === 'credit') {
    const credit = creditAvailable(books, r.customerName);
    if (amount > credit + 0.001) return { message: `Only ${rupees(credit)} of customer credit is available.`, field: 'amount' };
  }
  return null;
}

export const addPayment = (record: InvoiceRecord, form: PaymentForm): BooksChange => (books) => {
  const r = books.invoices[position(books.invoices, record)];
  const problem = paymentProblem(books, r, form);
  if (problem) throw new Error(problem.message);
  const payment: Payment = {
    id: newRecordId('P'), date: form.date, invoiceNo: r.invoiceNo, customerName: r.customerName,
    amount: money2(form.amount.replace(/[,\s₹]/g, '')), mode: form.mode, reference: form.reference.trim(), note: form.note.trim(), auto: false,
  };
  return { ...books, payments: [...books.payments, payment] };
};

export const removePayment = (id: string): BooksChange => (books) => ({ ...books, payments: books.payments.filter((p) => p.id !== id) });

/* ---------- cancel and restore ---------- */

/** Why a document cannot be cancelled or restored right now, or ''. */
export function cancelBlock(books: Books, filed: readonly string[], r: InvoiceRecord, cancel: boolean): string {
  if (!isNote(r)) return filedMessage(filed, r.invoiceDate, cancel ? 'cancelling this invoice' : 'restoring this invoice');
  const word = r.status === 'debitnote' ? 'debit note' : 'credit note';
  const lock = filedMessage(filed, r.invoiceDate, `${cancel ? 'cancelling' : 'restoring'} this ${word}`);
  if (lock) return lock;
  const debit = r.status === 'debitnote';
  const note = (r.snapshot[debit ? 'debitNote' : 'creditNote'] as Loose) || {};
  if (cancel) {
    if (debit) return '';
    const refunded = money2(note['refund']?.['amount']);
    if (refunded > 0) return `A refund of ${rupees(refunded)} was paid on credit note ${r.invoiceNo}, so it cannot be cancelled.`;
    const without = { ...books, invoices: books.invoices.map((x) => (x === r ? { ...x, snapshot: { ...x.snapshot, cancelled: { date: isoDate() } } } : x)) };
    return creditRaw(without, r.customerName) < -0.005
      ? `The customer has already used credit from ${r.invoiceNo} on another invoice. Take that credit off first, then cancel this credit note.` : '';
  }
  const against = books.invoices.find((x) => x.status === 'saved' && same(x.invoiceNo, note['against']));
  if (!against) return `The invoice ${note['against'] || ''} is not a saved invoice any more, so this ${word} cannot be restored.`;
  if (debit) return '';
  const sum = (status: 'creditnote' | 'debitnote') => notesAgainst(books, status, against.invoiceNo).reduce((s, n) => s + money2(n.total), 0);
  return money2(r.total) > money2(against.total) + money2(sum('debitnote')) - money2(sum('creditnote')) + 0.009
    ? `Invoice ${against.invoiceNo} has since been credited again, so ${r.invoiceNo} is more than what is left on it.` : '';
}

export interface CancelDetails { reason: string; note: string }

export const cancelRecord = (record: InvoiceRecord, filed: readonly string[], details: CancelDetails | null): BooksChange => (books) => {
  const index = position(books.invoices, record);
  const r = books.invoices[index];
  const cancel = !!details;
  const block = cancelBlock(books, filed, r, cancel);
  if (block) throw new Error(block);
  if (cancel && !isNote(r)) {
    const notes = [...notesAgainst(books, 'creditnote', r.invoiceNo), ...notesAgainst(books, 'debitnote', r.invoiceNo)];
    if (notes.length) throw new Error(`Invoice ${r.invoiceNo} has credit or debit notes, so it cannot be cancelled.`);
  }
  const own = books.payments.filter((p) => same(p.invoiceNo, r.invoiceNo));
  const snapshot: Loose = { ...r.snapshot };
  const reason = details?.reason || 'Other';
  const audit = [...((r.snapshot['audit'] as Loose[]) || []), { action: cancel ? 'Cancelled' : 'Restored', date: isoDate(), reason: cancel ? reason : '' }];
  // the original app adds the history before the reason on an invoice and after it on a note: the file keeps that order
  if (!isNote(r)) snapshot['audit'] = audit;
  if (cancel) snapshot['cancelled'] = { date: isoDate(), reason, note: details.note, ...(isNote(r) ? {} : { payments: structuredClone(own) }) };
  else delete snapshot['cancelled'];
  if (isNote(r)) snapshot['audit'] = audit;
  const status = isNote(r) ? r.status : cancel ? 'cancelled' : 'saved';
  const next: Books = { ...books, invoices: books.invoices.map((x, i) => (i === index ? { ...x, status, snapshot: snapshot as InvoiceRecord['snapshot'] } : x)) };
  if (isNote(r)) return next;
  if (cancel) return { ...next, payments: books.payments.filter((p) => !same(p.invoiceNo, r.invoiceNo)) };

  // put the same payments back; customer credit only as far as the customer still has it
  const kept = ((r.snapshot['cancelled'] as Loose)?.['payments'] || []) as Payment[];
  let credit = creditAvailable(next, r.customerName);
  const back: Payment[] = [];
  for (const p of kept) {
    if (p.mode !== 'credit') back.push(p);
    else {
      const amount = money2(Math.min(money2(p.amount), credit));
      if (amount > 0) {
        back.push({ ...p, amount });
        credit = money2(credit - amount);
      }
    }
  }
  return { ...next, payments: [...books.payments.filter((p) => !back.some((b) => b.id === p.id)), ...back] };
};

/* ---------- delete (drafts and quotations; numbered documents only as a test tool) ---------- */

export const deleteRecord = (record: InvoiceRecord, testOnly: boolean): BooksChange => (books) => {
  const index = position(books.invoices, record);
  const r = books.invoices[index];
  if (!canDelete(r) && !testOnly) throw new Error('A numbered invoice cannot be deleted, so the number series has no gaps. Cancel it instead.');
  if (r.status === 'saved') {
    const notes = [...notesAgainst(books, 'creditnote', r.invoiceNo), ...notesAgainst(books, 'debitnote', r.invoiceNo)];
    const one = notes.length === 1;
    if (notes.length) throw new Error(`Invoice ${r.invoiceNo} has credit note${one ? '' : 's'} ${notes.map((n) => n.invoiceNo).join(', ')}. Delete ${one ? 'it' : 'them'} first (Credit Notes tab).`);
  }
  return { ...books, invoices: books.invoices.filter((_, i) => i !== index) };
};

export function restoreRecord(record: InvoiceRecord, at: number): BooksChange {
  return (books) => {
    if (record.invoiceNo && books.invoices.some((x) => x.invoiceNo === record.invoiceNo && x.status === record.status)) {
      throw new Error(`${invoiceLabel(record)} already exists, so it was not restored again.`);
    }
    const invoices = [...books.invoices];
    invoices.splice(Math.min(Math.max(at, 0), invoices.length), 0, record);
    return { ...books, invoices };
  };
}

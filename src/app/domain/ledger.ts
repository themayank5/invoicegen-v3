/**
 * What a customer has been billed, has paid and still owes. The same rules as the
 * original app (payments.js, creditnotes.js, statement.js).
 */
import { isoDate, sameName } from './format';
import { invoiceDiscount } from './invoice-calc';
import { InvoiceRecord, InvoiceSnapshot } from './invoices';
import { Payment } from './payments';
import { money2 } from './values';

type Loose = Record<string, any>;
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const invoiceKey = (no: unknown) => String(no || '').trim().toLowerCase();

export interface Books {
  invoices: InvoiceRecord[];
  payments: Payment[];
}

/* ---------- amounts inside one saved invoice ---------- */

/** Share of the invoice left after the discount. */
export function netFactor(snapshot: InvoiceSnapshot): number {
  const inclusive = snapshot['priceMode'] === 'incl';
  let grossBefore = 0;
  const taxableBefore = (snapshot.items as Loose[]).reduce((sum, line) => {
    const g = +line['gst'] || 0;
    const base = Math.max(0, (+line['rate'] || 0) * (+line['qty'] || 0) - (+line['disc'] || 0));
    grossBefore += inclusive ? base : base * (1 + g / 100);
    return sum + (inclusive ? base / (1 + g / 100) : base);
  }, 0);
  const discount = invoiceDiscount(taxableBefore, snapshot['discount'] as Loose | undefined, grossBefore).amount;
  return taxableBefore > 0 ? 1 - discount / taxableBefore : 1;
}

/** Amount billed for one line: GST included, line discount taken off. */
export function lineAmount(line: Loose, inclusive: boolean): number {
  const g = +line['gst'] || 0;
  const base = (+line['rate'] || 0) * (+line['qty'] || 0) - (+line['disc'] || 0);
  return inclusive ? base : base + (base * g) / 100;
}

export function gstAmount(invoice: InvoiceRecord): number {
  const snapshot = invoice.snapshot;
  const mode = (snapshot['seller'] as Loose | undefined)?.['taxMode'];
  if (mode === 'none' || mode === 'composition' || mode === 'own') return 0;
  const inclusive = snapshot['priceMode'] === 'incl';
  return (snapshot.items as Loose[]).reduce((sum, line) => {
    const g = +line['gst'] || 0;
    const base = (+line['rate'] || 0) * (+line['qty'] || 0) - (+line['disc'] || 0);
    return sum + (inclusive ? base - base / (1 + g / 100) : (base * g) / 100);
  }, 0) * netFactor(snapshot);
}

export interface ItemBought { name: string; qty: number; amount: number; unit: string }

/** What was bought, biggest amount first. */
export function itemsBought(invoices: readonly InvoiceRecord[]): ItemBought[] {
  const totals = new Map<string, ItemBought>();
  for (const { snapshot } of invoices) {
    for (const line of snapshot.items as Loose[]) {
      const name = String(line['name'] || '').trim();
      if (!name) continue;
      const entry = totals.get(name.toLowerCase()) ?? { name, qty: 0, amount: 0, unit: line['unit'] || '' };
      entry.qty += +line['qty'] || 0;
      entry.amount += lineAmount(line, snapshot['priceMode'] === 'incl') * netFactor(snapshot);
      totals.set(name.toLowerCase(), entry);
    }
  }
  return [...totals.values()].sort((a, b) => b.amount - a.amount);
}

export const quantityText = (n: number): string => String(round2(n));

/* ---------- credit notes, debit notes and payments ---------- */

const note = (record: InvoiceRecord, kind: 'creditNote' | 'debitNote'): Loose => (record.snapshot[kind] as Loose) || {};
// a cancelled note keeps its number but counts nowhere
const isLive = (record: InvoiceRecord) => !record.snapshot['cancelled'];

function notesTotal(books: Books, status: 'creditnote' | 'debitnote', invoiceNo: string): number {
  const key = invoiceKey(invoiceNo);
  if (!key) return 0;
  const kind = status === 'creditnote' ? 'creditNote' : 'debitNote';
  return money2(books.invoices
    .filter((r) => r.status === status && isLive(r) && invoiceKey(note(r, kind)['against']) === key)
    .reduce((sum, r) => sum + money2(r.total), 0));
}

export interface PaymentState {
  state: 'paid' | 'part' | 'notpaid' | 'credited';
  paid: number;
  due: number;
  rows: Payment[];
  legacy: boolean; // saved as "Paid" before payments were recorded
}

export function paymentState(books: Books, record: InvoiceRecord): PaymentState {
  const total = money2(record.total);
  const credited = record.status === 'saved' ? notesTotal(books, 'creditnote', record.invoiceNo) : 0;
  const debited = record.status === 'saved' ? notesTotal(books, 'debitnote', record.invoiceNo) : 0;
  const net = money2(Math.max(0, total - credited + debited));
  const key = invoiceKey(record.invoiceNo);
  const rows = books.payments.filter((p) => invoiceKey(p.invoiceNo) === key).sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const legacy = !rows.length && record.snapshot['watermark'] === 'paid';
  const paid = legacy ? total : money2(rows.reduce((sum, p) => sum + money2(p.amount), 0));
  const due = money2(Math.max(0, net - paid));
  const state = due > 0 ? (paid > 0 ? 'part' : 'notpaid') : paid > 0 || !(credited > 0) ? 'paid' : 'credited';
  return { state, paid, due, rows, legacy };
}

export interface DueInfo { overdue: boolean; days: number }

/** Overdue: money still due and the due date has passed. */
export function dueInfo(record: InvoiceRecord, state: PaymentState, today = isoDate()): DueInfo {
  const due = String((record.snapshot.meta as Loose)['due'] || '').slice(0, 10);
  if (!(state.due > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(due)) return { overdue: false, days: 0 };
  const day = (iso: string) => {
    const [y, m, d] = iso.split('-').map(Number);
    return Date.UTC(y, m - 1, d) / 86400000;
  };
  const left = day(due) - day(today);
  return { overdue: left < 0, days: Math.abs(left) };
}

/* ---------- the statement ---------- */

export type EntryKind = 'invoice' | 'debitnote' | 'payment' | 'creditnote' | 'refund' | 'info';

export interface Entry {
  kind: EntryKind;
  date: string;
  invoiceNo: string;
  debit: number;
  credit: number;
  amount?: number; // customer credit used: shown, but no new money
  mode?: string;
  reference?: string;
  note?: string;
  against?: string;
  reason?: string;
  due?: string;
  overdue?: DueInfo;
}

/** Every entry for a customer, oldest first. Debit adds to what is owed, credit takes it down. */
export function ledger(books: Books, customerName: string, today = isoDate()): Entry[] {
  const entries: Entry[] = [];
  const mine = (status: string) => books.invoices.filter((r) => r.status === status && sameName(r.customerName, customerName));
  const day = (value: unknown) => String(value || '').slice(0, 10);

  for (const record of mine('saved')) {
    const date = day(record.invoiceDate);
    const state = paymentState(books, record);
    const invoiceNo = record.invoiceNo;
    entries.push({
      kind: 'invoice', date, invoiceNo, debit: money2(record.total), credit: 0,
      due: (record.snapshot.meta as Loose)['due'] || '', overdue: dueInfo(record, state, today),
    });
    if (state.legacy) {
      entries.push({ kind: 'payment', date, invoiceNo, debit: 0, credit: money2(record.total), mode: '', reference: '', note: 'Marked as paid on the invoice' });
      continue;
    }
    for (const p of state.rows) {
      entries.push(p.mode === 'credit'
        ? { kind: 'info', date: day(p.date || date), invoiceNo, debit: 0, credit: 0, amount: money2(p.amount) }
        : { kind: 'payment', date: day(p.date || date), invoiceNo, debit: 0, credit: money2(p.amount), mode: p.mode, reference: p.reference, note: p.note });
    }
  }
  for (const record of mine('creditnote').filter(isLive)) {
    const date = day(record.invoiceDate);
    const info = note(record, 'creditNote');
    entries.push({ kind: 'creditnote', date, invoiceNo: record.invoiceNo, against: info['against'], reason: info['reasonText'], debit: 0, credit: money2(record.total) });
    const refund = info['refund'];
    if (refund?.amount > 0) {
      entries.push({ kind: 'refund', date: day(refund.date || date), invoiceNo: record.invoiceNo, debit: money2(refund.amount), credit: 0, mode: refund.mode, reference: refund.reference });
    }
  }
  for (const record of mine('debitnote').filter(isLive)) {
    const info = note(record, 'debitNote');
    entries.push({ kind: 'debitnote', date: day(record.invoiceDate), invoiceNo: record.invoiceNo, against: info['against'], reason: info['reasonText'], debit: money2(record.total), credit: 0 });
  }
  const order: Record<EntryKind, number> = { invoice: 0, debitnote: 1, payment: 2, creditnote: 3, refund: 4, info: 5 };
  return entries.sort((a, b) => a.date.localeCompare(b.date) || order[a.kind] - order[b.kind]);
}

export const STATEMENT_RANGES = [
  ['this-month', 'This month'], ['last-month', 'Last month'], ['this-quarter', 'This quarter'],
  ['this-fy', 'This financial year'], ['last-fy', 'Last financial year'], ['all', 'All time'], ['custom', 'Custom range'],
] as const;
export type StatementRange = (typeof STATEMENT_RANGES)[number][0];

export function rangeBounds(range: StatementRange, custom: readonly [string, string], now = new Date()): [string, string] {
  const year = now.getFullYear();
  const month = now.getMonth();
  const fy = month >= 3 ? year : year - 1;
  const span = (from: Date, to: Date): [string, string] => [isoDate(from), isoDate(to)];
  switch (range) {
    case 'this-month': return span(new Date(year, month, 1), new Date(year, month + 1, 0));
    case 'last-month': return span(new Date(year, month - 1, 1), new Date(year, month, 0));
    case 'this-quarter': {
      const q = Math.floor(month / 3) * 3;
      return span(new Date(year, q, 1), new Date(year, q + 3, 0));
    }
    case 'this-fy': return [`${fy}-04-01`, `${fy + 1}-03-31`];
    case 'last-fy': return [`${fy - 1}-04-01`, `${fy}-03-31`];
    case 'custom': return [custom[0], custom[1]];
    default: return ['', ''];
  }
}

export interface Statement {
  from: string;
  to: string;
  shownTo: string; // never later than today
  firstDate: string;
  rows: (Entry & { balance: number })[];
  opening: number;
  invoiced: number;
  received: number;
  credits: number;
  hasCredits: boolean;
  totalDebit: number;
  totalCredit: number;
  closing: number;
  owedNow: number; // whatever the period
  overdue: number;
  hasAny: boolean;
}

export function statement(books: Books, customerName: string, bounds: readonly [string, string], today = isoDate()): Statement {
  const [from, to] = bounds;
  const all = ledger(books, customerName, today);
  const net = (list: Entry[]) => money2(list.reduce((sum, e) => sum + e.debit - e.credit, 0));
  const inPeriod = all.filter((e) => (!from || e.date >= from) && (!to || e.date <= to));
  const opening = net(all.filter((e) => from && e.date < from));
  let balance = opening;
  const rows = inPeriod.map((e) => ({ ...e, balance: (balance = money2(balance + e.debit - e.credit)) }));
  const sum = (kind: EntryKind, side: 'debit' | 'credit') => money2(inPeriod.filter((e) => e.kind === kind).reduce((s, e) => s + e[side], 0));
  return {
    from,
    to,
    shownTo: !to || to > today ? today : to,
    firstDate: all[0]?.date || '',
    rows,
    opening,
    invoiced: money2(sum('invoice', 'debit') + sum('debitnote', 'debit')),
    received: sum('payment', 'credit'),
    credits: money2(sum('creditnote', 'credit') - sum('refund', 'debit')),
    hasCredits: inPeriod.some((e) => e.kind === 'creditnote' || e.kind === 'refund'),
    totalDebit: money2(inPeriod.reduce((s, e) => s + e.debit, 0)),
    totalCredit: money2(inPeriod.reduce((s, e) => s + e.credit, 0)),
    closing: balance,
    owedNow: net(all),
    overdue: all.filter((e) => e.kind === 'invoice' && e.overdue?.overdue).length,
    hasAny: all.length > 0,
  };
}

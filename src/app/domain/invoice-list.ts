/**
 * The View All Invoices list: tabs, periods, the payment filter, sorting, the figures on the cards and the
 * check for invoices that may have been issued wrongly. The same rules as the original app.
 */
import { isoDate, shortDate } from './format';
import { InvoiceRecord } from './invoices';
import { Books, DueInfo, PaymentState, paymentState } from './ledger';
import { STATES, money2 } from './values';

type Loose = Record<string, any>;

export type InvoiceTab = 'saved' | 'draft' | 'quotation' | 'creditnote' | 'debitnote';
export type InvoiceKind = InvoiceTab | 'cancelled';

export const INVOICE_TABS: [InvoiceTab, string][] = [
  ['saved', 'Saved Invoices'], ['draft', 'Draft Invoices'], ['quotation', 'Quotations'],
  ['creditnote', 'Credit Notes'], ['debitnote', 'Debit Notes'],
];

export function invoiceKind(r: InvoiceRecord): InvoiceKind {
  if (r.status === 'draft') return r.snapshot['docType'] === 'quotation' ? 'quotation' : 'draft';
  return r.status;
}

// cancelled invoices are listed with the saved ones
export const inTab = (r: InvoiceRecord, tab: InvoiceTab): boolean => {
  const kind = invoiceKind(r);
  return kind === tab || (tab === 'saved' && kind === 'cancelled');
};

export const isNote = (r: InvoiceRecord): boolean => r.status === 'creditnote' || r.status === 'debitnote';
/** Cancelled invoices and cancelled notes: the number is kept, nothing else counts. */
export const isCancelled = (r: InvoiceRecord): boolean => r.status === 'cancelled' || (isNote(r) && !!r.snapshot['cancelled']);
export const canDelete = (r: InvoiceRecord): boolean => r.status === 'draft' || r.status === 'quotation';

export function invoiceLabel(r: InvoiceRecord): string {
  if (r.status === 'cancelled') return `Cancelled invoice ${r.invoiceNo}`;
  if (r.status === 'creditnote') return `Credit note ${r.invoiceNo}`;
  if (r.status === 'debitnote') return `Debit note ${r.invoiceNo}`;
  const quote = r.status === 'quotation' || r.snapshot['docType'] === 'quotation';
  if (r.status === 'draft') return `Draft ${quote ? 'quotation' : 'invoice'}`;
  return `${quote ? 'Quotation' : 'Invoice'} ${r.invoiceNo}`;
}

/* ---------- period ---------- */

export const PERIODS = [
  ['all', 'All time'], ['this-month', 'This month'], ['last-month', 'Last month'],
  ['this-quarter', 'This quarter'], ['this-fy', 'This financial year'], ['custom', 'Custom range'],
] as const;
export type Period = (typeof PERIODS)[number][0];
export type Bounds = readonly [string, string];

export function monthBounds(offset: number, now = new Date()): [string, string] {
  return [isoDate(new Date(now.getFullYear(), now.getMonth() + offset, 1)), isoDate(new Date(now.getFullYear(), now.getMonth() + offset + 1, 0))];
}

export function inBounds(r: InvoiceRecord, [from, to]: Bounds): boolean {
  if (!from && !to) return true;
  const date = String(r.invoiceDate || '');
  return !!date && (!from || date >= from) && (!to || date <= to);
}

/* ---------- payments ---------- */

export const DUE_SOON_DAYS = 7;

export interface DueTag { text: string; cls: 'is-overdue' | 'is-soon'; title: string }

export interface Money { state: PaymentState; net: number; credited: number; overdue: boolean; days: number; tag: DueTag | null }

const day = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d) / 86400000;
};

export function notesAgainst(books: Books, status: 'creditnote' | 'debitnote', invoiceNo: string): InvoiceRecord[] {
  const key = String(invoiceNo || '').trim().toLowerCase();
  if (!key) return [];
  const part = status === 'creditnote' ? 'creditNote' : 'debitNote';
  return books.invoices
    .filter((r) => r.status === status && !r.snapshot['cancelled'] && String((r.snapshot[part] as Loose)?.['against'] || '').trim().toLowerCase() === key)
    .sort((a, b) => String(a.invoiceDate).localeCompare(String(b.invoiceDate)));
}

const total = (list: readonly InvoiceRecord[]) => money2(list.reduce((sum, r) => sum + (+r.total || 0), 0));

/** What has been received for a saved invoice, and whether it is late. */
export function moneyOf(books: Books, r: InvoiceRecord, today = isoDate()): Money {
  const state = paymentState(books, r);
  const saved = r.status === 'saved';
  const credited = saved ? total(notesAgainst(books, 'creditnote', r.invoiceNo)) : 0;
  const debited = saved ? total(notesAgainst(books, 'debitnote', r.invoiceNo)) : 0;
  const net = money2(Math.max(0, money2(r.total) - credited + debited));
  const due = String((r.snapshot.meta as Loose)['due'] || '').slice(0, 10);
  let tag: DueTag | null = null;
  let overdue = false;
  let days = 0;
  if (state.due > 0 && /^\d{4}-\d{2}-\d{2}$/.test(due)) {
    const left = day(due) - day(today);
    overdue = left < 0;
    days = Math.abs(left);
    if (overdue) tag = { cls: 'is-overdue', text: `Overdue · ${days} day${days === 1 ? '' : 's'}`, title: `Due date ${shortDate(due)}` };
    else if (left <= DUE_SOON_DAYS) tag = { cls: 'is-soon', text: left === 0 ? 'Due today' : left === 1 ? 'Due tomorrow' : `Due in ${left} days`, title: `Due date ${shortDate(due)}` };
  }
  return { state, net, credited, overdue, days, tag };
}

export type { DueInfo };

export const PAY_FILTERS = [
  ['all', 'All statuses'], ['paid', 'Paid'], ['part', 'Part paid'], ['notpaid', 'Not paid'],
  ['due', 'Not paid or part paid'], ['overdue', 'Overdue'], ['cancelled', 'Cancelled'],
] as const;
export type PayFilter = (typeof PAY_FILTERS)[number][0];

function matchesPay(books: Books, r: InvoiceRecord, filter: PayFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'cancelled' || r.status === 'cancelled') return filter === 'cancelled' && r.status === 'cancelled';
  const m = moneyOf(books, r);
  if (filter === 'overdue') return m.overdue;
  const state = m.state.state;
  if (filter === 'paid') return state === 'paid' || state === 'credited';
  return filter === 'due' ? state !== 'paid' && state !== 'credited' : state === filter;
}

/* ---------- the rows ---------- */

export type InvoiceSortKey = 'invoiceNo' | 'customerName' | 'total' | 'payment' | 'balance' | 'invoiceDate';
export interface InvoiceSort { key: InvoiceSortKey | null; dir: 'asc' | 'desc' }

export const nextInvoiceSort = (s: InvoiceSort, key: InvoiceSortKey): InvoiceSort =>
  ({ key, dir: s.key === key && s.dir === 'asc' ? 'desc' : 'asc' });

export interface Row { record: InvoiceRecord; index: number }

function sortValue(books: Books, r: InvoiceRecord, key: InvoiceSortKey): string | number {
  switch (key) {
    case 'invoiceNo': return String(r.invoiceNo || '').toLowerCase();
    case 'customerName': return String(r.customerName || '').toLowerCase();
    case 'total': return +r.total || 0;
    case 'invoiceDate': return String(r.invoiceDate || '');
    case 'balance': return paymentState(books, r).due;
    case 'payment': {   // overdue first, then the most owed
      const m = moneyOf(books, r);
      return { notpaid: 0, part: 1, paid: 2, credited: 2 }[m.state.state] * 1e12 - m.state.due - (m.overdue ? 1e11 : 0);
    }
  }
}

export interface ListView { tab: InvoiceTab; bounds: Bounds; search: string; pay: PayFilter; sort: InvoiceSort }

export function invoiceRows(books: Books, view: ListView): Row[] {
  const query = view.search.trim().toLowerCase();
  const rows = books.invoices
    .map((record, index) => ({ record, index }))
    .filter(({ record }) => inTab(record, view.tab) && inBounds(record, view.bounds))
    .filter(({ record }) => !query || record.invoiceNo.toLowerCase().includes(query) || record.customerName.toLowerCase().includes(query))
    .filter(({ record }) => view.tab !== 'saved' || matchesPay(books, record, view.pay));
  const { key, dir } = view.sort;
  // no column chosen: newest first (invoices.csv keeps them oldest first)
  if (!key) return rows.sort((a, b) => b.index - a.index);
  const direction = dir === 'asc' ? 1 : -1;
  return rows.sort((a, b) => {
    const x = sortValue(books, a.record, key), y = sortValue(books, b.record, key);
    const result = typeof x === 'string' ? x.localeCompare(y as string, undefined, { numeric: true, sensitivity: 'base' }) : x - (y as number);
    return result * direction || a.index - b.index;
  });
}

/* ---------- the cards ---------- */

export function invoiceFigures(invoices: readonly InvoiceRecord[], books: Books, bounds: Bounds, now = new Date()) {
  const of = (list: readonly InvoiceRecord[], kind: InvoiceKind) => list.filter((r) => invoiceKind(r) === kind && (!isNote(r) || !r.snapshot['cancelled']));
  const inRange = invoices.filter((r) => inBounds(r, bounds));
  const saved = of(inRange, 'saved');
  const credits = of(inRange, 'creditnote');
  const credited = total(credits) - total(of(inRange, 'debitnote'));   // credit notes less debit notes

  // this month against last month, whatever period is chosen
  const month = (offset: number) => {
    const within = invoices.filter((r) => inBounds(r, monthBounds(offset, now)));
    return total(of(within, 'saved')) - total(of(within, 'creditnote')) + total(of(within, 'debitnote'));
  };
  const thisMonth = month(0), lastMonth = month(-1);

  const byCustomer = new Map<string, { name: string; total: number; count: number }>();
  for (const r of saved) {
    const name = String(r.customerName || '').trim();
    if (!name) continue;
    const entry = byCustomer.get(name.toLowerCase()) ?? { name, total: 0, count: 0 };
    entry.total += +r.total || 0;
    entry.count += 1;
    byCustomer.set(name.toLowerCase(), entry);
  }
  for (const note of credits) {
    const entry = byCustomer.get(String(note.customerName || '').trim().toLowerCase());
    if (entry) entry.total -= +note.total || 0;
  }

  const money = saved.map((r) => moneyOf(books, r));
  const owing = money.filter((m) => m.state.due > 0);
  return {
    saved: saved.length,
    invoiced: total(saved) - credited,
    credited,
    thisMonth,
    lastMonth,
    average: saved.length ? total(saved) / saved.length : 0,
    top: [...byCustomer.values()].sort((a, b) => b.total - a.total)[0] ?? null,
    owed: owing.reduce((sum, m) => sum + m.state.due, 0),
    owing: owing.length,
    overdue: money.filter((m) => m.overdue).length,
  };
}

/* ---------- invoices that may have been issued wrongly ---------- */

export function invoiceIssues(r: InvoiceRecord): string[] {
  const snap = r.snapshot as Loose;
  const issues: string[] = [];
  const stateName = (code: string) => STATES.find(([c]) => c === code)?.[1] || code;
  const sellerState = String(snap['seller']?.['state'] || '');
  const pos = String(snap['meta']?.['pos'] || '');
  const gstState = String(snap['customer']?.['gstin'] || '').trim().slice(0, 2);
  const charged = sellerState && pos && sellerState === pos ? 'CGST + SGST' : 'IGST';
  if (STATES.some(([c]) => c === gstState) && sellerState) {
    const due = gstState === sellerState ? 'CGST + SGST' : 'IGST';
    if (due !== charged) issues.push(`Wrong tax type: charged ${charged}, but the customer's GSTIN is from ${stateName(gstState)}, so ${due} was due.`);
  }
  if (!pos) issues.push('No place of supply, so IGST was charged.');
  if (!String(r.invoiceDate || '').trim()) issues.push('No invoice date, so it is left out of date-based reports.');
  const named = ((snap['items'] || []) as Loose[]).filter((item) => String(item['name'] || '').trim());
  if (!named.length || !(+r.total > 0)) issues.push('No items, or a total of ₹0.');
  else if (named.some((item) => !(+item['qty'] > 0))) issues.push('An item has no quantity.');
  const date = String(snap['meta']?.['date'] || r.invoiceDate || ''), dueDate = String(snap['meta']?.['due'] || '');
  if (date && dueDate && dueDate < date) issues.push('The due date is before the invoice date.');
  return issues;
}

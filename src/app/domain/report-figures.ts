/**
 * The figures behind Reports, as far as the Dashboard shows them: sales, GST,
 * purchases, expenses, profit, the best customers and items, and money owed.
 * The same rules as the original app (app.js, the reports part).
 */
import { taxModeOf } from './draft';
import { expenseClaimable, expenseGst } from './expense-rows';
import { isoDate } from './format';
import { Bounds, inBounds, invoiceKind, isNote } from './invoice-list';
import { InvoiceRecord } from './invoices';
import { Item } from './items';
import { Books, dueInfo, netFactor, paymentState } from './ledger';
import { billReturned, supplyBill } from './purchase-figures';
import { Purchase, Supplier, Supply } from './purchases';
import { Expense } from './expenses';

type Loose = Record<string, any>;
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export interface ReportBooks extends Books {
  items: Item[];
  suppliers: Supplier[];
  purchases: Purchase[];
  supplies: Supply[];
  expenses: Expense[];
}

export interface ReportLine { name: string; qty: number; g: number; taxable: number; tax: number }
export interface Group { key: string; label: string; count: number; qty: number; taxable: number; tax: number; total: number }

/** One saved invoice, credit note or debit note of the period. A credit note's figures are in minus. */
export interface Entry {
  record: InvoiceRecord;
  lines: ReportLine[];
  taxable: number;
  tax: number;
  total: number;
  intra: boolean; // within the seller's state: CGST and SGST, not IGST
  isCreditNote: boolean;
}

export interface Aggregate {
  invoices: InvoiceRecord[];
  customers: Map<string, Group>;
  items: Map<string, Group>;
  months: Map<string, Group>;
  totals: { count: number; taxable: number; tax: number; total: number; creditNotes: number; debitNotes: number; credited: number };
  records: Entry[];
}

export const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const monthLabel = (ym: string): string => `${MONTH_NAMES[(+ym.slice(5, 7) || 1) - 1]} ${ym.slice(0, 4)}`;

/** The lines of one document with their taxable value and GST (after any bill-level discount). */
function reportLines(record: InvoiceRecord): ReportLine[] {
  const snap = record.snapshot as Loose;
  const gstDoc = taxModeOf(snap['seller']) === 'gst'; // a plain bill or your own fee carries no GST
  const inclusive = snap['priceMode'] === 'incl';
  const factor = netFactor(record.snapshot);
  return ((snap['items'] as Loose[] | undefined) ?? []).filter((line) => String(line['name'] || '').trim() || +line['rate']).map((line) => {
    const g = gstDoc ? +line['gst'] || 0 : 0, q = +line['qty'] || 0, r = +line['rate'] || 0, d = +line['disc'] || 0;
    const base = Math.max(0, r * q - d);
    const taxable = (inclusive ? base / (1 + g / 100) : base) * factor;
    return { name: String(line['name'] || '').trim() || '(no name)', qty: q, g, taxable, tax: (taxable * g) / 100 };
  });
}

const noteBaseName = (name: string) => name.replace(/ \((rate difference|discount after sale|adjustment|additional charge)\)$/, '');

/** Saved invoices of a period, less its credit notes, plus its debit notes. */
export function aggregate(books: ReportBooks, bounds: Bounds): Aggregate {
  const inPeriod = books.invoices.filter((r) => inBounds(r, bounds));
  const invoices = inPeriod.filter((r) => invoiceKind(r) === 'saved');
  const notes = (status: string) => inPeriod.filter((r) => r.status === status && isNote(r) && !r.snapshot['cancelled']);
  const creditNotes = notes('creditnote'), debitNotes = notes('debitnote');
  const customers = new Map<string, Group>(), items = new Map<string, Group>(), months = new Map<string, Group>();
  const totals = { count: invoices.length, taxable: 0, tax: 0, total: 0, creditNotes: creditNotes.length, debitNotes: debitNotes.length, credited: 0 };
  const records: Entry[] = [];
  const add = (map: Map<string, Group>, key: string, label: string, v: Omit<Group, 'key' | 'label'>) => {
    const entry = map.get(key) ?? { key, label, count: 0, qty: 0, taxable: 0, tax: 0, total: 0 };
    entry.count += v.count; entry.qty += v.qty; entry.taxable += v.taxable; entry.tax += v.tax; entry.total += v.total;
    map.set(key, entry);
  };
  const documents: [InvoiceRecord, number][] = [
    ...invoices.map((r): [InvoiceRecord, number] => [r, 1]),
    ...creditNotes.map((r): [InvoiceRecord, number] => [r, -1]),
    ...debitNotes.map((r): [InvoiceRecord, number] => [r, 1]),
  ];
  for (const [record, sign] of documents) {
    const isCreditNote = sign < 0, debit = record.status === 'debitnote';
    const snap = record.snapshot as Loose;
    const returned = isCreditNote && snap['creditNote']?.['mode'] === 'return';
    const lines = reportLines(record).map((l) => (isCreditNote
      ? { ...l, name: noteBaseName(l.name), qty: returned ? -l.qty : 0, taxable: -l.taxable, tax: -l.tax }
      : debit ? { ...l, name: noteBaseName(l.name), qty: 0 } : l));
    const taxable = lines.reduce((a, l) => a + l.taxable, 0), tax = lines.reduce((a, l) => a + l.tax, 0);
    const total = (+record.total || 0) * sign;
    const state = snap['seller']?.['state'];
    const intra = Boolean(state && snap['meta']?.['pos'] && state === snap['meta']['pos']);
    records.push({ record, lines, taxable, tax, total, intra, isCreditNote });
    totals.taxable += taxable; totals.tax += tax; totals.total += total;
    if (isCreditNote) totals.credited -= total;
    const count = isCreditNote || debit ? 0 : 1;
    const name = String(record.customerName || '').trim() || '(no customer)';
    add(customers, name.toLowerCase(), name, { count, qty: 0, taxable, tax, total });
    const month = String(record.invoiceDate || '').slice(0, 7) || 'unknown';
    add(months, month, month === 'unknown' ? 'No date' : monthLabel(month), { count, qty: 0, taxable, tax, total });
    for (const line of lines) {
      add(items, line.name.toLowerCase(), line.name, { count, qty: line.qty, taxable: line.taxable, tax: line.tax, total: line.taxable + line.tax });
    }
  }
  return { invoices, customers, items, months, totals, records };
}

export const byTotal = (map: Map<string, Group>): Group[] => [...map.values()].sort((a, b) => b.total - a.total);

export interface TaxHeads { cgst: number; sgst: number; igst: number }

const heads = (list: readonly { cgst: number; sgst: number; igst: number }[]): TaxHeads =>
  list.reduce((a, x) => ({ cgst: a.cgst + (+x.cgst || 0), sgst: a.sgst + (+x.sgst || 0), igst: a.igst + (+x.igst || 0) }), { cgst: 0, sgst: 0, igst: 0 });
export const headsTotal = (h: TaxHeads): number => round2(h.cgst + h.sgst + h.igst);

/** Purchases, returns to suppliers and expenses of a period, and the GST credit they give. */
export function buying(books: ReportBooks, [from, to]: Bounds) {
  const inRange = (d: string) => Boolean(d) && (!from || d >= from) && (!to || d <= to);
  const bills = books.purchases.filter((b) => inRange(b.billDate));
  const unbilled = books.supplies.filter((s) => !supplyBill(s, books.purchases) && inRange(s.date));
  const returns = books.purchases.flatMap((bill) => bill.returns.map((r) => ({ ...r, bill }))).filter((r) => inRange(r.date));
  const spent = books.expenses.filter((x) => inRange(x.date));
  // a supplier without a GSTIN, or a bill marked as blocked credit (section 17(5)), gives no credit
  const hasGstin = (b: Purchase) => Boolean(books.suppliers.find((s) => s.id === b.supplierId)?.gstin) && !b.blocked;
  return {
    bills, unbilled, returns, spent, hasGstin,
    itcBills: heads(bills.filter(hasGstin)),
    itcReturns: heads(returns.filter((r) => hasGstin(r.bill))),
    itcExpenses: heads(spent.filter(expenseClaimable)),
    lostGst: round2(bills.filter((b) => !hasGstin(b)).reduce((a, b) => a + b.cgst + b.sgst + b.igst, 0)
      + spent.filter((x) => !expenseClaimable(x)).reduce((a, x) => a + expenseGst(x), 0)),
  };
}

export const itemCosts = (items: readonly Item[]): Map<string, number> =>
  new Map(items.map((i) => [String(i.name || '').trim().toLowerCase(), +i.cost > 0 ? +i.cost : 0]));

/** Sales − what the goods sold cost − expenses, all before GST. */
export function profitAndLoss(books: ReportBooks, agg: Aggregate, buy: ReturnType<typeof buying>) {
  const costs = itemCosts(books.items);
  let cogs = 0, uncosted = 0, uncostedSales = 0;
  for (const row of byTotal(agg.items)) {
    const cost = costs.get(row.key) || 0;
    if (cost) cogs += cost * row.qty;
    else if (row.taxable) { uncosted++; uncostedSales += row.taxable; }
  }
  // an expense counts without its GST when the GST is claimed back; otherwise the GST is part of the cost
  const byCategory = new Map<string, number>();
  for (const x of buy.spent) byCategory.set(x.category, (byCategory.get(x.category) || 0) + (expenseClaimable(x) ? x.taxable : x.total));
  const categories = [...byCategory.entries()].sort((a, b) => b[1] - a[1]);
  const sales = agg.totals.taxable, gross = sales - cogs;
  const expenses = categories.reduce((a, [, v]) => a + v, 0);
  const net = gross - expenses;
  const bought = buy.bills.reduce((a, b) => a + b.taxable, 0) + buy.unbilled.reduce((a, s) => a + s.taxable, 0) - buy.returns.reduce((a, r) => a + r.taxable, 0);
  return { sales, cogs, gross, expenses, net, bought, uncosted, uncostedSales, categories, margin: sales ? (net / sales) * 100 : 0 };
}

export interface PeriodFigures {
  invoices: number; sales: number; taxable: number; gst: number;
  purchases: number; expenses: number; profit: number; gstPosition: number;
}

/** Sales, GST, purchases, expenses, profit and the estimated GST position for a date range. */
export function periodFigures(books: ReportBooks, bounds: Bounds): PeriodFigures {
  const agg = aggregate(books, bounds), buy = buying(books, bounds);
  const credit = round2(headsTotal(buy.itcBills) - headsTotal(buy.itcReturns) + headsTotal(buy.itcExpenses));
  return {
    invoices: agg.totals.count,
    sales: round2(agg.totals.total),
    taxable: round2(agg.totals.taxable),
    gst: round2(agg.totals.tax),
    purchases: round2(buy.bills.reduce((a, b) => a + b.total - billReturned(b), 0)),
    expenses: round2(buy.spent.reduce((a, x) => a + x.total, 0)),
    profit: round2(profitAndLoss(books, agg, buy).net),
    gstPosition: round2(agg.totals.tax - credit),
  };
}

export interface TopRow { name: string; total: number; count: number; qty: number }

/** The five biggest customers and items by sales in a date range. */
export function topSellers(books: ReportBooks, bounds: Bounds): { customers: TopRow[]; items: TopRow[] } {
  const agg = aggregate(books, bounds);
  const top = (map: Map<string, Group>): TopRow[] => byTotal(map).slice(0, 5)
    .map((r) => ({ name: r.label, total: round2(r.total), count: r.count, qty: r.qty }));
  return { customers: top(agg.customers), items: top(agg.items) };
}

export type AgeBucket = 'nodue' | 'current' | 'd30' | 'd60' | 'd90' | 'd90p';

export interface Debtor { name: string; count: number; owed: number; overdue: number; oldestDue: string; daysLate: number }

export interface Receivables {
  buckets: Record<AgeBucket, { amount: number; count: number }>;
  totals: { owed: number; count: number; overdue: number; overdueCount: number; soon: number; soonCount: number };
  people: Debtor[];
}

/** Money owed today on saved invoices dated in the range (none: on every saved invoice), by customer and by lateness. */
export function receivables(books: Books, [from, to]: Bounds = ['', ''], today = isoDate()): Receivables {
  const empty = () => ({ amount: 0, count: 0 });
  const buckets: Receivables['buckets'] = { nodue: empty(), current: empty(), d30: empty(), d60: empty(), d90: empty(), d90p: empty() };
  const people = new Map<string, Debtor>();
  const totals = { owed: 0, count: 0, overdue: 0, overdueCount: 0, soon: 0, soonCount: 0 };
  for (const record of books.invoices) {
    if (invoiceKind(record) !== 'saved') continue;
    const day = String(record.invoiceDate || '').slice(0, 10);
    if ((from && day < from) || (to && day > to)) continue;
    const state = paymentState(books, record);
    if (!(state.due > 0)) continue;
    const due = dueInfo(record, state, today);
    const dueDate = String((record.snapshot.meta as Loose)['due'] || '').slice(0, 10);
    const dated = /^\d{4}-\d{2}-\d{2}$/.test(dueDate);
    const bucket: AgeBucket = !dueDate ? 'nodue' : !due.overdue ? 'current' : due.days <= 30 ? 'd30' : due.days <= 60 ? 'd60' : due.days <= 90 ? 'd90' : 'd90p';
    buckets[bucket].amount = round2(buckets[bucket].amount + state.due);
    buckets[bucket].count++;
    totals.owed = round2(totals.owed + state.due);
    totals.count++;
    if (due.overdue) { totals.overdue = round2(totals.overdue + state.due); totals.overdueCount++; }
    else if (dated && due.days <= 7) { totals.soon = round2(totals.soon + state.due); totals.soonCount++; }
    const name = String(record.customerName || '').trim() || '(no customer)';
    const person = people.get(name.toLowerCase()) ?? { name, count: 0, owed: 0, overdue: 0, oldestDue: '', daysLate: 0 };
    person.count++;
    person.owed = round2(person.owed + state.due);
    if (due.overdue) { person.overdue = round2(person.overdue + state.due); person.daysLate = Math.max(person.daysLate, due.days); }
    if (dueDate && (!person.oldestDue || dueDate < person.oldestDue)) person.oldestDue = dueDate;
    people.set(name.toLowerCase(), person);
  }
  return { buckets, totals, people: [...people.values()].sort((a, b) => b.owed - a.owed || b.overdue - a.overdue) };
}

/** Challans that no bill holds yet. */
export const unbilledSupplies = (books: Pick<ReportBooks, 'supplies' | 'purchases'>): Supply[] =>
  books.supplies.filter((s) => !supplyBill(s, books.purchases));

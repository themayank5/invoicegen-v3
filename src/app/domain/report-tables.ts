/**
 * The eight reports. Each is one table, and the page, the CSV, the Excel file and the
 * PDF are all made from it. The same rules and words as the original app.
 */
import { rupees, shortDate } from './format';
import { Bounds } from './invoice-list';
import { InvoiceRecord } from './invoices';
import { paymentState } from './ledger';
import { expenseClaimable, expenseGst } from './expense-rows';
import {
  Aggregate, Receivables, ReportBooks, TaxHeads, buying, byTotal, itemCosts, monthLabel, profitAndLoss, receivables,
} from './report-figures';

type Loose = Record<string, any>;
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export type ReportType = 'sales' | 'pl' | 'gstpay' | 'gst' | 'profit' | 'daybook' | 'party' | 'receivables';
export type SalesGroup = 'customer' | 'item' | 'month';

export const REPORT_TYPES: readonly (readonly [ReportType, string])[] = [
  ['sales', 'Sales'], ['pl', 'Profit & loss'], ['gstpay', 'Estimated GST position'], ['gst', 'GST by rate'],
  ['profit', 'Profit by item'], ['daybook', 'Day book'], ['party', 'Party-wise'], ['receivables', 'Receivables'],
];
export const REPORT_RANGES: readonly (readonly [string, string])[] = [
  ['all', 'All time'], ['this-month', 'This month'], ['last-month', 'Last month'],
  ['this-quarter', 'This quarter'], ['this-fy', 'This financial year'], ['custom', 'Custom range'],
];
/** GST reports are only for a business that charges GST. */
export const reportTypes = (gst: boolean) => REPORT_TYPES.filter(([key]) => gst || (key !== 'gst' && key !== 'gstpay'));

export type Kind = 'text' | 'int' | 'money' | 'pct';
/** null: not known (no purchase price). '': left empty. */
export type Cell = string | number | null;

export interface Table {
  title: string;
  file: string;
  note?: string;
  empty?: string;
  cols: { h: string; kind: Kind }[];
  rows: Cell[][];
  foot: Cell[] | null;
  strong?: number[];
  partyLinks?: boolean;
  statementLinks?: boolean;
  asOf?: boolean; // as of today, whatever period is chosen
  pl?: ReturnType<typeof profitAndLoss>;
  gstpay?: { out: TaxHeads; credit: TaxHeads; lost: number };
  profit?: { revenue: number; cost: number; profit: number; margin: number; missing: number };
  receivables?: Receivables;
}

const column = (h: string, kind: Kind = 'text') => ({ h, kind });
const money = (v: number | null): number | null => (v === null ? null : round2(v));
const signedRupees = (v: number) => (v < 0 ? `−${rupees(-v)}` : rupees(v));
/** What a cell shows: in the table and in the PDF. */
export function cellText(value: Cell, kind: Kind): string {
  if (value === null) return '—';
  if (value === '') return '';
  if (kind === 'money') return signedRupees(+value);
  if (kind === 'pct') return `${(+value).toFixed(1)}%`;
  return String(value);
}

const sumOf = (rows: Cell[][], index: number) => round2(rows.reduce((a, r) => a + (r[index] as number), 0));
const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const PAID_WORDS: Record<string, string> = { paid: 'Paid', part: 'Part paid', notpaid: 'Not paid' };
const against = (record: InvoiceRecord) => `Credit note (against ${(record.snapshot as Loose)['creditNote']?.['against'] || ''})`;

export interface TableRequest {
  type: ReportType;
  group: SalesGroup;
  party: string;
  bounds: Bounds;
}

export function reportTable(books: ReportBooks, agg: Aggregate, request: TableRequest): Table {
  const { type, group, party, bounds } = request;
  const paidWord = (record: InvoiceRecord) => PAID_WORDS[paymentState(books, record).state] ?? '';

  if (type === 'pl') {
    const pl = profitAndLoss(books, agg, buying(books, bounds));
    const spent = buying(books, bounds).spent.length;
    const { sales, cogs, gross, expenses, net, bought, uncosted, uncostedSales, categories } = pl;
    const rows: Cell[][] = [
      ['Sales (before GST)', money(sales), agg.totals.creditNotes
        ? `${agg.totals.count} invoices, less ${count(agg.totals.creditNotes, 'credit note')}` : count(agg.totals.count, 'saved invoice')],
      ['Cost of the goods sold', money(-cogs), 'Quantity sold × purchase price in Item Details'],
      ['Gross profit', money(gross), sales ? `${((gross / sales) * 100).toFixed(1)}% of sales` : ''],
      ...categories.map(([name, value]): Cell[] => [`Expense: ${name}`, money(-value), '']),
      ['Total expenses', money(-expenses), count(spent, 'expense')],
    ];
    const missing = uncosted
      ? ` ${uncosted} item${uncosted === 1 ? ' has' : 's have'} no purchase price (sales ${rupees(round2(uncostedSales))}), so ${uncosted === 1 ? 'its' : 'their'} cost is missing and the profit is higher than it really is. Add the price in Item Details.`
      : '';
    return {
      title: 'Profit & loss', file: 'profit-and-loss', strong: [0, 2, rows.length - 1], empty: 'No sales or expenses in this period yet.', pl,
      note: `Net profit = sales − cost of the goods sold − expenses (all before GST). Stock you bought is counted as a cost when it is sold, not when you buy it: goods bought in this period cost ${rupees(round2(bought))} before GST${bought > cogs ? ', and what is not sold yet is still in your stock' : ''}.${missing}`,
      cols: [column('Particulars'), column('Amount', 'money'), column('How it is worked out')],
      rows, foot: ['Net profit', money(net), net >= 0 ? 'Profit' : 'Loss'],
    };
  }

  if (type === 'gstpay') {
    const buy = buying(books, bounds);
    const months = new Map<string, { out: number; bills: number; exp: number }>();
    const add = (date: string, key: 'out' | 'bills' | 'exp', value: number) => {
      const month = String(date).slice(0, 7);
      const entry = months.get(month) ?? { out: 0, bills: 0, exp: 0 };
      entry[key] += value;
      months.set(month, entry);
    };
    for (const r of agg.records) add(r.record.invoiceDate, 'out', r.tax);
    for (const b of buy.bills.filter(buy.hasGstin)) add(b.billDate, 'bills', b.cgst + b.sgst + b.igst);
    for (const r of buy.returns.filter((x) => buy.hasGstin(x.bill))) add(r.date, 'bills', -(r.cgst + r.sgst + r.igst));
    for (const x of buy.spent.filter(expenseClaimable)) add(x.date, 'exp', expenseGst(x));
    const rows: Cell[][] = [...months.entries()].sort((a, b) => a[0].localeCompare(b[0]))
      .map(([month, e]) => [monthLabel(month), money(e.out), money(e.bills), money(e.exp), money(e.out - e.bills - e.exp)]);
    const out = { cgst: 0, sgst: 0, igst: 0 };
    for (const r of agg.records) {
      if (r.intra) { out.cgst += r.tax / 2; out.sgst += r.tax / 2; } else out.igst += r.tax;
    }
    const head = (key: keyof TaxHeads) => buy.itcBills[key] - buy.itcReturns[key] + buy.itcExpenses[key];
    return {
      title: 'Estimated GST position, by month', file: 'gst-to-pay', empty: 'No sales, purchases or expenses in this period yet.',
      gstpay: { out, credit: { cgst: head('cgst'), sgst: head('sgst'), igst: head('igst') }, lost: buy.lostGst },
      note: 'Estimated GST position = GST collected on sales − GST credit (input tax credit) on purchase bills and expenses. This is NOT your return. Credit here counts bills from suppliers with a GSTIN that are not marked as blocked, less GST on goods returned to suppliers. In the real return, credit is allowed only if the supplier has filed their return and the bill shows in your GSTR-2B, and the blocked credit of section 17(5), reversals, reverse charge and interest are not worked out here. Compare with GSTR-2B and ask your accountant before paying or filing.',
      cols: [column('Month'), column('GST collected', 'money'), column('Credit: purchases', 'money'), column('Credit: expenses', 'money'), column('GST to pay', 'money')],
      rows, foot: rows.length ? ['Total', sumOf(rows, 1), sumOf(rows, 2), sumOf(rows, 3), sumOf(rows, 4)] : null,
    };
  }

  if (type === 'gst') {
    const byRate = new Map<number, { taxable: number } & TaxHeads>();
    for (const record of agg.records) {
      for (const line of record.lines) {
        const e = byRate.get(line.g) ?? { taxable: 0, cgst: 0, sgst: 0, igst: 0 };
        e.taxable += line.taxable;
        if (record.intra) { e.cgst += line.tax / 2; e.sgst += line.tax / 2; } else e.igst += line.tax;
        byRate.set(line.g, e);
      }
    }
    const rows: Cell[][] = [...byRate.entries()].sort((a, b) => a[0] - b[0])
      .map(([g, e]) => [`${g}%`, money(e.taxable), money(e.cgst), money(e.sgst), money(e.igst), money(e.cgst + e.sgst + e.igst)]);
    const credited = agg.totals.creditNotes ? `, less ${count(agg.totals.creditNotes, 'credit note')} (${rupees(round2(agg.totals.credited))})` : ' only';
    return {
      title: 'GST collected by rate', file: 'gst-by-rate', note: `CGST and SGST are for sales within your state, IGST for sales to other states. Saved invoices${credited}.`,
      cols: [column('GST rate'), column('Taxable value', 'money'), column('CGST', 'money'), column('SGST / UTGST', 'money'), column('IGST', 'money'), column('Total GST', 'money')],
      rows, foot: rows.length ? ['Total', sumOf(rows, 1), sumOf(rows, 2), sumOf(rows, 3), sumOf(rows, 4), sumOf(rows, 5)] : null,
    };
  }

  if (type === 'daybook') {
    const ordered = [...agg.records].sort((a, b) => String(a.record.invoiceDate).localeCompare(String(b.record.invoiceDate))
      || String(a.record.invoiceNo).localeCompare(String(b.record.invoiceNo)));
    const rows: Cell[][] = ordered.map((r) => [shortDate(r.record.invoiceDate), r.record.invoiceNo, r.record.customerName,
      money(r.taxable), money(r.tax), money(r.total), r.isCreditNote ? against(r.record) : paidWord(r.record)]);
    return {
      title: 'Day book', file: 'day-book', note: 'Every saved invoice and credit note in date order. Credit notes are shown in minus. The last column is the payment status.',
      cols: [column('Date'), column('Invoice no.'), column('Customer'), column('Taxable', 'money'), column('GST', 'money'), column('Total', 'money'), column('Status')],
      rows, foot: rows.length ? ['', '', 'Total', money(agg.totals.taxable), money(agg.totals.tax), money(agg.totals.total), ''] : null,
    };
  }

  if (type === 'receivables') {
    const data = receivables(books);
    return {
      title: 'Money owed by customer', file: 'receivables', asOf: true, statementLinks: true, receivables: data,
      empty: 'Nobody owes you money. Every saved invoice is paid.',
      note: 'Money owed today on all saved invoices (the period does not apply). Click a customer to see their statement.',
      cols: [column('Customer'), column('Invoices due', 'int'), column('Money owed', 'money'), column('Overdue', 'money'), column('Oldest due date'), column('Days late', 'int')],
      rows: data.people.map((p) => [p.name, p.count, p.owed, p.overdue || '', p.oldestDue ? shortDate(p.oldestDue) : '', p.daysLate || '']),
      foot: data.people.length ? ['Total', data.totals.count, data.totals.owed, data.totals.overdue, '', ''] : null,
    };
  }

  if (type === 'party') {
    if (party) {
      const mine = partyRecords(agg, party).sort((a, b) => String(a.record.invoiceDate).localeCompare(String(b.record.invoiceDate)));
      const rows: Cell[][] = mine.map((r) => {
        const start = [shortDate(r.record.invoiceDate), r.record.invoiceNo, money(r.taxable), money(r.tax), money(r.total)];
        if (r.isCreditNote) return [...start, 0, 0, against(r.record)];
        const state = paymentState(books, r.record);
        return [...start, money(state.paid), money(state.due), paidWord(r.record)];
      });
      return {
        title: `Invoices of ${party}`, file: `party-${party.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'customer'}`,
        note: 'Received and balance due follow the payments recorded.',
        cols: [column('Date'), column('Invoice no.'), column('Taxable', 'money'), column('GST', 'money'), column('Total', 'money'), column('Received', 'money'), column('Balance due', 'money'), column('Status')],
        rows, foot: rows.length ? ['', 'Total', sumOf(rows, 2), sumOf(rows, 3), sumOf(rows, 4), sumOf(rows, 5), sumOf(rows, 6), ''] : null,
      };
    }
    const parties = new Map<string, { name: string; count: number; total: number; paid: number; due: number; last: string }>();
    for (const r of agg.records) {
      const name = String(r.record.customerName || '').trim() || '(no customer)';
      const e = parties.get(name.toLowerCase()) ?? { name, count: 0, total: 0, paid: 0, due: 0, last: '' };
      e.total += r.total;
      if (!r.isCreditNote) {
        e.count++;
        const state = paymentState(books, r.record);
        e.paid += state.paid;
        e.due += state.due;
      }
      if (String(r.record.invoiceDate) > e.last) e.last = String(r.record.invoiceDate);
      parties.set(name.toLowerCase(), e);
    }
    const rows: Cell[][] = [...parties.values()].sort((a, b) => b.total - a.total)
      .map((e) => [e.name, e.count, money(e.total), money(e.paid), money(e.due), e.last ? shortDate(e.last) : '']);
    return {
      title: 'Party-wise sales', file: 'party-wise', partyLinks: true,
      note: 'Click a customer to see their invoices. Total billed is after credit notes. Received and balance due follow the payments recorded (including part payments).',
      cols: [column('Customer'), column('Invoices', 'int'), column('Total billed', 'money'), column('Received', 'money'), column('Balance due', 'money'), column('Last invoice')],
      rows, foot: rows.length ? ['Total', rows.reduce((a, r) => a + (r[1] as number), 0), sumOf(rows, 2), sumOf(rows, 3), sumOf(rows, 4), ''] : null,
    };
  }

  if (type === 'profit') {
    const costs = itemCosts(books.items);
    const items = byTotal(agg.items).map((r) => {
      const cost = costs.get(r.key) || 0;
      if (!cost) return { label: r.label, qty: r.qty, revenue: r.taxable, cost: null, profit: null, margin: null };
      const total = cost * r.qty;
      return { label: r.label, qty: r.qty, revenue: r.taxable, cost: total, profit: r.taxable - total, margin: r.taxable ? ((r.taxable - total) / r.taxable) * 100 : 0 };
    }).sort((a, b) => (b.profit === null ? -Infinity : b.profit) - (a.profit === null ? -Infinity : a.profit));
    const costed = items.filter((i) => i.cost !== null);
    const missing = items.length - costed.length;
    const revenue = costed.reduce((a, i) => a + i.revenue, 0), cost = costed.reduce((a, i) => a + (i.cost ?? 0), 0);
    const margin = revenue ? ((revenue - cost) / revenue) * 100 : 0;
    return {
      title: 'Profit by item', file: 'profit-by-item', profit: { revenue, cost, profit: revenue - cost, margin, missing },
      note: `Profit = sales before GST minus quantity sold × the purchase price in Item Details.${missing ? ` ${missing} item${missing === 1 ? ' has' : 's have'} no purchase price, so ${missing === 1 ? 'it is' : 'they are'} shown as “—” and left out of the totals.` : ''}`,
      cols: [column('Item'), column('Qty sold', 'int'), column('Sales (before GST)', 'money'), column('Cost', 'money'), column('Profit', 'money'), column('Margin %', 'pct')],
      rows: items.map((i) => [i.label, round2(i.qty), money(i.revenue), money(i.cost), money(i.profit), i.margin === null ? null : round2(i.margin)]),
      foot: costed.length ? ['Total (items with a cost)', '', money(revenue), money(cost), money(revenue - cost), revenue ? round2(margin) : 0] : null,
    };
  }

  // sales
  const grouped = group === 'month' ? [...agg.months.values()].sort((a, b) => a.key.localeCompare(b.key)) : byTotal(group === 'item' ? agg.items : agg.customers);
  const showQty = group === 'item';
  const label = { customer: 'Customer', item: 'Item', month: 'Month' }[group];
  const grand = agg.totals.total || 1;
  const credits = agg.totals.creditNotes
    ? ` Credit notes in this period (${rupees(round2(agg.totals.credited))}) are taken off${showQty ? ', and returned quantities off the quantity sold' : ''}.` : '';
  return {
    title: `Sales by ${label.toLowerCase()}`, file: `sales-by-${group}`,
    note: `${showQty ? 'The invoice count is the number of invoices the item appears on.' : 'Saved invoices only. Drafts, quotations and cancelled invoices are not counted.'}${credits}`,
    cols: [column(label), column('Invoices', 'int'), ...(showQty ? [column('Qty sold', 'int')] : []), column('Taxable', 'money'), column('GST', 'money'), column('Total', 'money'), column('Share %', 'pct')],
    rows: grouped.map((r) => [r.label, r.count, ...(showQty ? [round2(r.qty)] : []), money(r.taxable), money(r.tax), money(r.total), round2((r.total / grand) * 100)]),
    foot: grouped.length ? ['Total', showQty ? '' : agg.totals.count, ...(showQty ? [''] : []), money(agg.totals.taxable), money(agg.totals.tax), money(agg.totals.total), 100] : null,
  };
}

export const partyRecords = (agg: Aggregate, party: string) =>
  agg.records.filter((r) => String(r.record.customerName || '').trim().toLowerCase() === party.toLowerCase());

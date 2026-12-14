/** What the Expenses page shows and works out, as expenses.js does it. */
import { readTable } from './csv';
import { Expense, parseExpenses } from './expenses';
import { StatementRange, rangeBounds } from './ledger';
import { stateFromGstin } from './purchases';
import { money2 } from './values';

export const EXPENSE_CATEGORIES = ['Rent', 'Electricity', 'Salaries & wages', 'Transport & delivery', 'Phone & internet', 'Repairs & maintenance', 'Office & shop supplies', 'Fuel', 'Bank charges', 'Advertising', 'Accountant & legal fees', 'Packing material', 'Water', 'Tea & refreshments', 'Other'];

export const EXPENSE_RANGES: [StatementRange, string][] = [['this-month', 'This month'], ['last-month', 'Last month'], ['this-quarter', 'This quarter'], ['this-fy', 'This financial year'], ['last-fy', 'Last financial year'], ['all', 'All time']];

export const expenseGst = (x: Expense): number => money2(x.cgst + x.sgst + x.igst);

/** GST credit needs the supplier's GSTIN on the bill. */
export const expenseClaimable = (x: Expense): boolean => Boolean(x.gstin) && expenseGst(x) > 0 && !x.blocked;

export function inExpenseRange(x: Expense, range: StatementRange, now = new Date()): boolean {
  const [from, to] = rangeBounds(range, ['', ''], now);
  return (!from || x.date >= from) && (!to || x.date <= to);
}

export const expenseSum = (list: readonly Expense[]): number => money2(list.reduce((a, x) => a + x.total, 0));

/** The GST inside an amount paid (the amount paid includes GST). An unknown state counts as the seller's own. */
export function expenseSplit(paid: number | string, rate: number, gstin: string, ownState: string) {
  const total = money2(paid);
  const taxable = rate ? money2((total * 100) / (100 + rate)) : total;
  const tax = money2(total - taxable);
  const theirs = gstin ? stateFromGstin(gstin) : '';
  const intra = !ownState || !theirs || ownState === theirs;
  return { taxable, tax, cgst: intra ? money2(tax / 2) : 0, sgst: intra ? money2(tax - money2(tax / 2)) : 0, igst: intra ? 0 : tax, total };
}

export const categoriesInUse = (list: readonly Expense[]): string[] =>
  [...new Set([...EXPENSE_CATEGORIES, ...list.map((x) => x.category)].filter(Boolean))];

/** Totals by category, biggest first. */
export function byCategory(list: readonly Expense[]): [string, number][] {
  const totals = new Map<string, number>();
  for (const x of list) totals.set(x.category, money2((totals.get(x.category) ?? 0) + x.total));
  return [...totals.entries()].sort((a, b) => b[1] - a[1]);
}

export function expenseFigures(list: readonly Expense[], now = new Date()) {
  const within = (range: StatementRange) => list.filter((x) => inExpenseRange(x, range, now));
  const month = within('this-month'), lastMonth = within('last-month'), year = within('this-fy');
  return {
    month: expenseSum(month),
    monthCount: month.length,
    lastMonthCount: lastMonth.length,
    difference: money2(expenseSum(month) - expenseSum(lastMonth)),
    year: expenseSum(year),
    yearCount: year.length,
    credit: money2(year.filter(expenseClaimable).reduce((a, x) => a + expenseGst(x), 0)),
    top: byCategory(month)[0] ?? null,
  };
}

export type ExpenseSortKey = 'date' | 'category' | 'paidTo' | 'gst' | 'total' | 'mode';
export interface ExpenseSort { key: ExpenseSortKey | null; dir: 'asc' | 'desc' }

export const EXPENSE_COLUMNS: [ExpenseSortKey, string, string][] = [
  ['date', 'Date', ''], ['category', 'Category', ''], ['paidTo', 'Paid To', ''],
  ['gst', 'GST', 'text-end'], ['total', 'Amount Paid', 'text-end'], ['mode', 'Paid By', ''],
];

const sortValue: Record<ExpenseSortKey, (x: Expense) => string | number> = {
  date: (x) => x.date,
  category: (x) => x.category.toLowerCase(),
  paidTo: (x) => x.paidTo.toLowerCase(),
  gst: expenseGst,
  total: (x) => x.total,
  mode: (x) => x.payMode,
};

/** Unsorted means newest first. Rows that sort the same keep the order of the file. */
export function expenseList(list: readonly Expense[], category: string, search: string, sort: ExpenseSort): Expense[] {
  const q = search.trim().toLowerCase();
  const rows = list
    .map((x, index) => ({ x, index }))
    .filter(({ x }) => (!category || x.category === category) && (!q || [x.category, x.paidTo, x.billNo, x.note, x.reference].some((v) => v.toLowerCase().includes(q))))
    .sort((a, b) => b.x.date.localeCompare(a.x.date) || b.x.created.localeCompare(a.x.created));
  if (sort.key) {
    const value = sortValue[sort.key];
    const direction = sort.dir === 'asc' ? 1 : -1;
    rows.sort((a, b) => {
      const x = value(a.x), y = value(b.x);
      const result = typeof x === 'string' ? x.localeCompare(y as string, undefined, { numeric: true, sensitivity: 'base' }) : x - (y as number);
      return result * direction || a.index - b.index;
    });
  }
  return rows.map((r) => r.x);
}

/** A click cycles: ascending, descending, unsorted. */
export const nextExpenseSort = (sort: ExpenseSort, key: ExpenseSortKey): ExpenseSort =>
  sort.key !== key ? { key, dir: 'asc' } : sort.dir === 'asc' ? { key, dir: 'desc' } : { key: null, dir: 'asc' };

/** Category cards on one line, "All" included. With more, the smallest go behind "+ N more". */
export const TILES_PER_LINE = 8;

export function categoryTiles(periodList: readonly Expense[], chosen: string, expanded: boolean) {
  const all = byCategory(periodList);
  const total = expenseSum(periodList);
  const tooMany = all.length + 1 > TILES_PER_LINE;
  const open = tooMany && (expanded || all.findIndex(([c]) => c === chosen) >= TILES_PER_LINE - 2);
  const shown = tooMany && !open ? all.slice(0, TILES_PER_LINE - 2) : all;
  const rest = all.slice(shown.length);
  const share = (value: number) => {
    const pct = total ? (value / total) * 100 : 0;
    return pct && pct < 1 ? '<1%' : `${Math.round(pct)}%`;
  };
  return {
    count: all.length,
    columns: Math.max(5, Math.min(all.length + 1, TILES_PER_LINE)),
    tiles: [
      { value: '', name: 'All', share: all.length ? '100%' : '0%', amount: total, width: all.length ? 100 : 0 },
      ...shown.map(([name, amount]) => ({ value: name, name, share: share(amount), amount, width: total ? (amount / total) * 100 : 0 })),
    ],
    more: tooMany ? { open, hidden: rest.length, amount: money2(rest.reduce((a, [, v]) => a + v, 0)) } : null,
  };
}

/** Why rewriting expenses.csv would lose data, or ''. */
export function expensesSaveRisk(text: string): string {
  const table = readTable(text);
  const fields = [['id'], ['date'], ['category'], ['paidto', 'payee'], ['billno'], ['gstin'], ['taxable', 'amount'], ['gstrate', 'gst'], ['cgst'], ['sgst'], ['igst'], ['total'], ['paymode', 'mode'], ['reference'], ['note'], ['created'], ['creditblocked']];
  if (fields.filter((names) => table.column(...names) >= 0).length !== table.headers.length) return 'it has columns the app does not know';
  const skipped = table.rows.length - parseExpenses(text).length;
  return skipped ? `${skipped} row(s) have no date or amount` : '';
}

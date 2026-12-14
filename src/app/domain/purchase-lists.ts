/** What the three tabs of the Purchase Bills page list, and its cards. */
import { isoDate, rupees } from './format';
import { Books, billGst, billPayState, billReturned, billReturnedGst, supplierKey, supplyBill, supplyPayState, sumPaid } from './purchase-figures';
import { Line, Purchase, Supply } from './purchases';
import { money2 } from './values';

export type PurchaseTab = 'bills' | 'supplies' | 'items';
export type BillFilter = 'all' | 'paid' | 'part' | 'notpaid' | 'due' | 'overdue';
export type SupplyFilter = 'unbilled' | 'billed' | 'all';

export const BILL_FILTERS: [BillFilter, string][] = [['all', 'All statuses'], ['paid', 'Paid'], ['part', 'Part paid'], ['notpaid', 'Not paid'], ['due', 'Not paid or part paid'], ['overdue', 'Overdue']];
export const SUPPLY_FILTERS: [SupplyFilter, string][] = [['unbilled', 'Not billed'], ['billed', 'Billed'], ['all', 'All challans']];

export const SORT_COLUMNS: Record<PurchaseTab, [string, string, string][]> = {
  bills: [['billNo', 'Bill No.', ''], ['supplier', 'Supplier', ''], ['date', 'Bill Date', ''], ['gst', 'GST Paid', 'text-end'], ['total', 'Total', 'text-end'], ['payment', 'Payment', ''], ['balance', 'Balance Due', 'text-end']],
  supplies: [['challan', 'Challan No.', ''], ['supplier', 'Supplier', ''], ['date', 'Supply Date', ''], ['total', 'Value', 'text-end'], ['advance', 'Paid in Advance', 'text-end'], ['status', 'Status', '']],
  items: [['item', 'Item', ''], ['supplier', 'Supplier', ''], ['times', 'Times Bought', 'text-center'], ['qty', 'Total Qty', 'text-end'], ['rate', 'Last Rate', 'text-end'], ['last', 'Last Bought', ''], ['amount', 'Amount (before GST)', 'text-end']],
};

export interface Sort { key: string | null; dir: 'asc' | 'desc' }

/** A click cycles: ascending, descending, unsorted. */
export const nextSort = (sort: Sort, key: string): Sort =>
  sort.key !== key ? { key, dir: 'asc' } : sort.dir === 'asc' ? { key, dir: 'desc' } : { key: null, dir: 'asc' };

type Values<T> = Record<string, (row: T) => string | number>;

/** Sorts a list already in its own order; rows that sort the same keep the order of the file. */
function sorted<T>(rows: { row: T; index: number }[], sort: Sort, values: Values<T>): T[] {
  const value = sort.key ? values[sort.key] : undefined;
  if (value) {
    const direction = sort.dir === 'asc' ? 1 : -1;
    rows.sort((a, b) => {
      const x = value(a.row), y = value(b.row);
      const result = typeof x === 'string' ? x.localeCompare(y as string, undefined, { numeric: true, sensitivity: 'base' }) : x - (y as number);
      return result * direction || a.index - b.index;
    });
  }
  return rows.map((r) => r.row);
}

const indexed = <T>(list: readonly T[]) => list.map((row, index) => ({ row, index }));
const has = (value: unknown, q: string) => String(value || '').toLowerCase().includes(q);

export const lineMatches = (lines: readonly Line[], search: string): boolean => {
  const q = search.trim().toLowerCase();
  return Boolean(q) && lines.some((l) => has(l.name, q));
};

export function billList(books: Books, supplierId: string, search: string, filter: BillFilter, sort: Sort, today = isoDate()): Purchase[] {
  const q = search.trim().toLowerCase();
  const state = (b: Purchase) => billPayState(b, books.supplies, today);
  const matches = (b: Purchase) => {
    if (filter === 'all') return true;
    const x = state(b);
    return filter === 'due' ? x.due > 0 : filter === 'overdue' ? x.overdue : x.state === filter;
  };
  const rows = indexed(books.purchases.filter((b) => !supplierId || b.supplierId === supplierId))
    .filter(({ row: b }) => (!q || [b.billNo, b.supplierName].some((v) => has(v, q)) || lineMatches(b.lines, q)) && matches(b))
    .sort((x, y) => (y.row.created || y.row.billDate).localeCompare(x.row.created || x.row.billDate));
  return sorted(rows, sort, {
    billNo: (b) => b.billNo.toLowerCase(),
    supplier: (b) => b.supplierName.toLowerCase(),
    date: (b) => b.billDate,
    gst: billGst,
    total: (b) => b.total,
    payment: (b) => { const x = state(b); return { notpaid: 0, part: 1, paid: 2 }[x.state] * 1e12 - x.due - (x.overdue ? 1e11 : 0); },
    balance: (b) => state(b).due,
  });
}

export function supplyList(books: Books, supplierId: string, search: string, filter: SupplyFilter, sort: Sort): Supply[] {
  const q = search.trim().toLowerCase();
  const billed = (s: Supply) => Boolean(supplyBill(s, books.purchases));
  const rows = indexed(books.supplies.filter((s) => !supplierId || s.supplierId === supplierId))
    .filter(({ row: s }) => filter === 'all' || (filter === 'billed') === billed(s))
    .filter(({ row: s }) => !q || [s.challanNo, s.supplierName].some((v) => has(v, q)) || lineMatches(s.lines, q))
    .sort((x, y) => y.row.date.localeCompare(x.row.date) || y.row.created.localeCompare(x.row.created));
  return sorted(rows, sort, {
    challan: (s) => s.challanNo.toLowerCase(),
    supplier: (s) => s.supplierName.toLowerCase(),
    date: (s) => s.date,
    total: (s) => s.total,
    advance: (s) => sumPaid(s.payments),
    status: (s) => (billed(s) ? 1 : 0),
  });
}

export interface ItemBoughtRow {
  name: string; supplierId: string; supplier: string; unit: string;
  qty: number; amount: number; times: number; lastDate: string; lastRate: number; lastNo: string;
}

/** Each item from each supplier: from supplies and one-delivery bills (a final bill repeats its supplies). */
function itemTotals(books: Books, supplierId: string): ItemBoughtRow[] {
  const mine = (r: { supplierId: string }) => !supplierId || r.supplierId === supplierId;
  const totals = new Map<string, ItemBoughtRow>();
  const add = (record: { supplierId: string; supplierName: string; lines: Line[] }, date: string, number: string) => {
    for (const l of record.lines) {
      const key = `${supplierKey(l.name)}|${record.supplierId}`;
      const e = totals.get(key) ?? { name: l.name, supplierId: record.supplierId, supplier: record.supplierName, unit: l.unit || 'Nos', qty: 0, amount: 0, times: 0, lastDate: '', lastRate: 0, lastNo: '' };
      e.qty = money2(e.qty + (Number(l.qty) || 0));
      e.amount = money2(e.amount + (Number(l.qty) || 0) * (Number(l.rate) || 0));
      e.times++;
      if (date >= e.lastDate) {
        e.lastDate = date;
        e.lastRate = Number(l.rate) || 0;
        e.lastNo = number;
      }
      totals.set(key, e);
    }
  };
  books.supplies.filter(mine).forEach((s) => add(s, s.date, `Challan ${s.challanNo}`));
  books.purchases.filter((b) => mine(b) && !b.fromSupplies.length).forEach((b) => add(b, b.billDate, `Bill ${b.billNo}`));
  return [...totals.values()];
}

export function itemBoughtList(books: Books, supplierId: string, search: string, sort: Sort): ItemBoughtRow[] {
  const q = search.trim().toLowerCase();
  const rows = indexed(itemTotals(books, supplierId))
    .filter(({ row: e }) => !q || has(e.name, q) || has(e.supplier, q))
    .sort((x, y) => y.row.lastDate.localeCompare(x.row.lastDate) || x.row.name.localeCompare(y.row.name));
  return sorted(rows, sort, {
    item: (e) => e.name.toLowerCase(),
    supplier: (e) => e.supplier.toLowerCase(),
    times: (e) => e.times,
    qty: (e) => e.qty,
    rate: (e) => e.lastRate,
    last: (e) => e.lastDate,
    amount: (e) => e.amount,
  });
}

export function tabCounts(books: Books, supplierId: string) {
  const mine = (r: { supplierId: string }) => !supplierId || r.supplierId === supplierId;
  return {
    bills: books.purchases.filter(mine).length,
    supplies: books.supplies.filter((s) => mine(s) && !supplyBill(s, books.purchases)).length,
    items: itemTotals(books, supplierId).length,
  };
}

export function purchaseFigures(books: Books, today = isoDate()) {
  const month = today.slice(0, 7);
  const thisMonth = books.purchases.filter((b) => b.billDate.slice(0, 7) === month);
  const unbilled = books.supplies.filter((s) => !supplyBill(s, books.purchases));
  const unbilledMonth = unbilled.filter((s) => s.date.slice(0, 7) === month);
  // input tax credit: only on bills (not supplies yet), and only from suppliers with a GSTIN
  const claimable = (b: Purchase) => Boolean(books.suppliers.find((s) => s.id === b.supplierId)?.gstin) && !b.blocked;
  const netGst = (b: Purchase) => billGst(b) - billReturnedGst(b); // GST on goods returned is not claimed
  const add = <T>(list: readonly T[], value: (item: T) => number) => list.reduce((a, item) => a + value(item), 0);
  const owing = books.purchases.map((b) => billPayState(b, books.supplies, today)).filter((x) => x.due > 0);
  return {
    total: money2(add(books.purchases, (b) => b.total - billReturned(b)) + add(unbilled, (s) => s.total)),
    bills: books.purchases.length,
    unbilled: unbilled.length,
    month: money2(add(thisMonth, (b) => b.total - billReturned(b)) + add(unbilledMonth, (s) => s.total)),
    monthBills: thisMonth.length,
    monthSupplies: unbilledMonth.length,
    credit: money2(add(books.purchases.filter(claimable), netGst)),
    creditMonth: money2(add(thisMonth.filter(claimable), netGst)),
    notClaimable: money2(add(books.purchases.filter((b) => !claimable(b)), netGst)),
    owed: money2(add(owing, (x) => x.due) + add(unbilled, (s) => supplyPayState(s).due)),
    owingBills: owing.length,
    overdue: owing.filter((x) => x.overdue).length,
  };
}

const supplies = (n: number) => `${n} suppl${n === 1 ? 'y' : 'ies'}`;
const bills = (n: number) => `${n} bill${n === 1 ? '' : 's'}`;

/** The three cards that are not buttons, and the words of "You Owe". */
export function purchaseCards(f: ReturnType<typeof purchaseFigures>) {
  return {
    cards: [
      { color: 'kpi-blue', label: 'Total Purchases', value: rupees(f.total), sub: bills(f.bills) + (f.unbilled ? ` + ${supplies(f.unbilled)} not billed` : '') },
      { color: 'kpi-green', label: "This Month's Purchases", value: rupees(f.month), sub: bills(f.monthBills) + (f.monthSupplies ? ` + ${supplies(f.monthSupplies)}` : '') },
      {
        color: 'kpi-violet', label: 'GST paid on purchases (estimate)', value: rupees(f.credit),
        sub: `${rupees(f.creditMonth)} this month${f.notClaimable ? ` · ${rupees(f.notClaimable)} not claimable (no supplier GSTIN, or marked as blocked credit)` : ''}${f.unbilled ? ' · supplies count once billed' : ''}`,
      },
    ],
    owed: {
      value: rupees(f.owed),
      sub: (f.owingBills ? `${bills(f.owingBills)} not fully paid` : 'Every bill is paid') + (f.unbilled ? ` · ${supplies(f.unbilled)} not billed yet` : ''),
      overdue: f.overdue,
    },
  };
}

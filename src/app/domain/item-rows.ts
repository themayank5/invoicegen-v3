import { isoDate } from './format';
import { InvoiceRecord } from './invoices';
import { Item, ItemRules, PricePoint, hsnFormatOk, isLegacyGst, marginOf, nameKey, quantity, stockState } from './items';
import { lineAmount, netFactor } from './ledger';
import { money2 } from './values';

export const RECENT_DAYS = 90;

export interface SaleLine { invoice: InvoiceRecord; qty: number; amount: number; date: string }

export interface ItemRow {
  item: Item;
  index: number;
  qty: number;
  revenue: number;
  last: string;
  sold: boolean;
  recent: boolean;
  margin: number | null;
  invalidHsn: boolean;
  duplicate: boolean;
  missing: boolean;
}

type Line = Record<string, unknown>;
const key = (name: unknown) => String(name || '').trim().toLowerCase();

/** Every line billed on a saved invoice, grouped by item name, newest first. */
export function salesByItem(invoices: readonly InvoiceRecord[]): Map<string, SaleLine[]> {
  const sales = new Map<string, SaleLine[]>();
  for (const invoice of invoices) {
    if (invoice.status !== 'saved') continue;
    const inclusive = invoice.snapshot['priceMode'] === 'incl';
    const factor = netFactor(invoice.snapshot);
    for (const line of invoice.snapshot.items as Line[]) {
      const name = key(line['name']);
      if (!name) continue;
      const list = sales.get(name) ?? [];
      list.push({ invoice, qty: Number(line['qty']) || 0, amount: lineAmount(line, inclusive) * factor, date: String(invoice.invoiceDate || '') });
      sales.set(name, list);
    }
  }
  for (const list of sales.values()) list.sort((a, b) => b.date.localeCompare(a.date));
  return sales;
}

export const salesOf = (sales: Map<string, SaleLine[]>, item: Item) => sales.get(key(item.name)) ?? [];

export function itemRows(items: readonly Item[], invoices: readonly InvoiceRecord[], rules: ItemRules, now = new Date()): ItemRow[] {
  const sales = salesByItem(invoices);
  const cutoff = new Date(now);
  cutoff.setDate(cutoff.getDate() - RECENT_DAYS);
  const cutoffIso = isoDate(cutoff);
  const names = new Map<string, number>();
  for (const item of items) names.set(nameKey(item.name), (names.get(nameKey(item.name)) ?? 0) + 1);

  return items.map((item, index) => {
    const lines = salesOf(sales, item);
    const last = lines.reduce((latest, l) => (l.date > latest ? l.date : latest), '');
    const invalidHsn = rules.taxMode === 'gst' && !hsnFormatOk(item.hsn, rules.bigTurnover);
    return {
      item, index,
      qty: lines.reduce((sum, l) => sum + l.qty, 0),
      revenue: lines.reduce((sum, l) => sum + l.amount, 0),
      last,
      sold: Boolean(last),
      recent: Boolean(last) && last >= cutoffIso,
      margin: marginOf(item.rate, item.cost),
      invalidHsn,
      duplicate: (names.get(nameKey(item.name)) ?? 0) > 1,
      missing: invalidHsn || !(item.rate > 0),
    };
  });
}

export const ITEM_FILTERS = [
  ['all', 'All items'], ['active', 'Active only'], ['inactive', 'Inactive only'], ['sold', 'Sold'],
  ['unsold', 'Not sold (90 days)'], ['lowstock', 'Low stock (under 10)'], ['missing', 'Missing / invalid HSN or rate'],
  ['duplicate', 'Possible duplicates'], ['oldgst', 'Old GST rate (12% / 28%)'],
] as const;
export type ItemFilter = (typeof ITEM_FILTERS)[number][0];

export const lowStock = (r: ItemRow) => ['warning', 'danger', 'out'].includes(stockState(r.item));

export const matchesItemFilter: Record<ItemFilter, (r: ItemRow) => boolean> = {
  all: () => true,
  active: (r) => r.item.active,
  inactive: (r) => !r.item.active,
  sold: (r) => r.sold,
  unsold: (r) => !r.recent,
  lowstock: lowStock,
  missing: (r) => r.missing,
  duplicate: (r) => r.duplicate,
  oldgst: (r) => isLegacyGst(r.item.gst),
};

export const matchesItemSearch = (row: ItemRow, query: string): boolean => {
  const { item } = row;
  return [item.name, item.hsn, item.rate].some((value) => String(value).toLowerCase().includes(query.trim().toLowerCase()));
};

export type ItemSortKey = 'name' | 'cost' | 'rate' | 'wholesale' | 'stock' | 'unit' | 'gst' | 'qty' | 'revenue' | 'last' | 'status';
export interface ItemSort { key: ItemSortKey | null; dir: 'asc' | 'desc' }

/** Ascending, then descending, then back to the order in the file. */
export function nextItemSort(sort: ItemSort, column: ItemSortKey): ItemSort {
  if (sort.key !== column) return { key: column, dir: 'asc' };
  return sort.dir === 'asc' ? { key: column, dir: 'desc' } : { key: null, dir: 'desc' };
}

export function sortItemRows(rows: ItemRow[], sort: ItemSort, rules: ItemRules): ItemRow[] {
  const values: Record<ItemSortKey, (r: ItemRow) => string | number> = {
    name: (r) => r.item.name.toLowerCase(),
    cost: (r) => r.item.cost,
    rate: (r) => r.item.rate,
    wholesale: (r) => r.item.wholesaleRate,
    stock: (r) => r.item.stock ?? -Infinity,
    unit: (r) => r.item.unit.toLowerCase(),
    gst: (r) => (rules.taxMode === 'own' ? r.item.fee : r.item.gst),
    qty: (r) => r.qty,
    revenue: (r) => r.revenue,
    last: (r) => r.last,
    status: (r) => (r.item.active ? 1 : 0),
  };
  if (!sort.key) return rows;
  const value = values[sort.key];
  const direction = sort.dir === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    const x = value(a), y = value(b);
    const result = typeof x === 'string' ? x.localeCompare(y as string, undefined, { numeric: true, sensitivity: 'base' }) : x - (y as number);
    return result * direction || a.index - b.index;
  });
}

/* ---------- bulk price and stock changes ---------- */

export interface PlanRow {
  item: Item;
  oldValue: number | null;
  next: number | null;
  reason: string;
  unchanged: boolean;
}

export type PriceField = 'rate' | 'wholesaleRate' | 'cost';
export type PriceMethod = 'pct-up' | 'pct-down' | 'amt-up' | 'amt-down' | 'set' | 'margin';
export type Rounding = 'none' | '1' | '5' | '10' | '99';

function roundPrice(value: number, mode: Rounding): number {
  if (mode === '1') return Math.round(value);
  if (mode === '5') return Math.round(value / 5) * 5;
  if (mode === '10') return Math.round(value / 10) * 10;
  if (mode === '99') return Math.floor(value) + 0.99;
  return money2(value);
}

const entered = (raw: string) => (raw.trim() === '' ? NaN : Number(raw));

export function pricePlan(items: readonly Item[], field: PriceField, method: PriceMethod, raw: string, rounding: Rounding): PlanRow[] {
  const n = entered(raw);
  return items.map((item) => {
    const oldValue = item[field] || 0;
    const base = oldValue || (field === 'wholesaleRate' ? item.rate : 0); // an unset wholesale rate starts from the retail rate
    let next: number | null = null;
    let reason = '';
    if (!Number.isFinite(n) || n < 0) reason = 'Enter a value';
    else if (method === 'margin') {
      if (!(item.cost > 0)) reason = 'No purchase price';
      else if (n >= 100) reason = 'Margin must be under 100%';
      else next = item.cost / (1 - n / 100);
    } else if (method === 'pct-up') next = base * (1 + n / 100);
    else if (method === 'pct-down') next = base * (1 - n / 100);
    else if (method === 'amt-up') next = base + n;
    else if (method === 'amt-down') next = base - n;
    else next = n;
    if (next !== null) {
      next = roundPrice(next, rounding);
      if (!Number.isFinite(next) || next < 0) {
        next = null;
        reason = 'Would go below ₹0';
      }
    }
    return { item, oldValue, next, reason, unchanged: next !== null && money2(next) === money2(oldValue) };
  });
}

export function stockPlan(items: readonly Item[], method: 'add' | 'sub' | 'set', raw: string): PlanRow[] {
  const n = entered(raw);
  return items.map((item) => {
    const oldValue = item.stock;
    let next: number | null = null;
    let reason = '';
    if (!Number.isFinite(n) || n < 0) reason = 'Enter a quantity';
    else if (method === 'set') next = n;
    else if (item.stock === null) reason = 'Stock not tracked';
    else next = method === 'add' ? item.stock + n : item.stock - n;
    if (next !== null) next = money2(next);
    return { item, oldValue, next, reason, unchanged: next !== null && oldValue !== null && next === oldValue };
  });
}

/** A new retail rate is remembered in the price history. */
export function withRate(item: Item, rate: number, today = isoDate()): Partial<Item> {
  const history: PricePoint[] = [...item.history];
  if (!history.length) history.push({ date: '', rate: item.rate });
  history.push({ date: today, rate });
  return { rate, history };
}

export const planSummary = (rows: readonly PlanRow[]) => {
  const changing = rows.filter((r) => r.next !== null && !r.unchanged);
  const skipped = rows.filter((r) => r.next === null).length;
  return { changing, skipped, unchanged: rows.length - changing.length - skipped };
};

export { quantity };

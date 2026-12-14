/** One row of the customer list: the customer and what the saved invoices say about them. */
import { Customer } from './customers';
import { isoDate, sameName } from './format';
import { Books, dueInfo, paymentState } from './ledger';
import { money2 } from './values';

export const ACTIVE_DAYS = 90;

export interface CustomerRow {
  customer: Customer;
  index: number;
  total: number;
  count: number;
  first: string;
  last: string;
  owed: number;
  overdue: number;
  active: boolean; // billed in the last 90 days
  isNew: boolean; // first invoice this month
  enabled: boolean;
  noPhone: boolean;
  noGstin: boolean;
}

export function customerRows(customers: readonly Customer[], books: Books, now = new Date()): CustomerRow[] {
  const key = (name: string) => String(name || '').trim().toLowerCase();
  const stats = new Map<string, { total: number; count: number; first: string; last: string; owed: number; overdue: number }>();
  const today = isoDate(now);
  for (const invoice of books.invoices) {
    if (invoice.status !== 'saved' || !key(invoice.customerName)) continue;
    const entry = stats.get(key(invoice.customerName)) ?? { total: 0, count: 0, first: '', last: '', owed: 0, overdue: 0 };
    const date = String(invoice.invoiceDate || '');
    const state = paymentState(books, invoice);
    entry.owed = money2(entry.owed + state.due);
    if (dueInfo(invoice, state, today).overdue) entry.overdue += 1;
    entry.total += invoice.total || 0;
    entry.count += 1;
    if (date && (!entry.first || date < entry.first)) entry.first = date;
    if (date > entry.last) entry.last = date;
    stats.set(key(invoice.customerName), entry);
  }
  const cutoff = new Date(now);
  cutoff.setDate(cutoff.getDate() - ACTIVE_DAYS);
  const since = isoDate(cutoff);
  const month = today.slice(0, 7);
  return customers.map((customer, index) => {
    const s = stats.get(key(customer.name)) ?? { total: 0, count: 0, first: '', last: '', owed: 0, overdue: 0 };
    return {
      customer, index, ...s,
      active: Boolean(s.last) && s.last >= since,
      isNew: s.first.slice(0, 7) === month,
      enabled: customer.active,
      noPhone: !customer.phone.trim(),
      noGstin: !customer.gstin.trim(),
    };
  });
}

export const FILTERS = [
  ['all', 'All customers'], ['enabled', 'Status: Active'], ['disabled', 'Status: Inactive'],
  ['active', 'Billed in last 90 days'], ['inactive', 'Not billed in 90+ days'],
  ['new', 'New this month'], ['missing', 'Missing phone / GSTIN'],
] as const;
export type Filter = (typeof FILTERS)[number][0];

export const matchesFilter: Record<Filter, (r: CustomerRow) => boolean> = {
  all: () => true,
  enabled: (r) => r.enabled,
  disabled: (r) => !r.enabled,
  active: (r) => r.active,
  inactive: (r) => !r.active,
  new: (r) => r.isNew,
  missing: (r) => r.noPhone || r.noGstin,
};

export const matchesSearch = (row: CustomerRow, query: string): boolean => {
  const c = row.customer;
  return [c.name, c.billing, c.phone, c.email, c.gstin].some((value) => value.toLowerCase().includes(query.trim().toLowerCase()));
};

export const COLUMNS = [
  ['name', 'Name', ''], ['billing', 'Address', ''], ['phone', 'Phone', 'cust-phone-col'], ['email', 'Email', ''], ['gstin', 'GSTIN', ''],
  ['total', 'Total Billed', 'text-end'], ['owed', 'Money Owed', 'text-end cust-owed-col'], ['count', 'Invoices', 'text-center'],
  ['last', 'Last Invoice', ''], ['status', 'Active', 'text-center'],
] as const;
export type SortKey = (typeof COLUMNS)[number][0];
export interface Sort { key: SortKey | null; dir: 'asc' | 'desc' }

const sortValue: Record<SortKey, (r: CustomerRow) => string | number> = {
  name: (r) => r.customer.name.toLowerCase(),
  billing: (r) => r.customer.billing.toLowerCase(),
  phone: (r) => r.customer.phone,
  email: (r) => r.customer.email.toLowerCase(),
  gstin: (r) => r.customer.gstin.toLowerCase(),
  total: (r) => r.total,
  owed: (r) => r.owed,
  count: (r) => r.count,
  last: (r) => r.last,
  status: (r) => (r.enabled ? 1 : 0),
};

/** A click cycles: ascending, descending, unsorted. */
export const nextSort = (sort: Sort, key: SortKey): Sort =>
  sort.key !== key ? { key, dir: 'asc' } : sort.dir === 'asc' ? { key, dir: 'desc' } : { key: null, dir: 'asc' };

export function sortRows(rows: readonly CustomerRow[], sort: Sort): CustomerRow[] {
  if (!sort.key) return [...rows];
  const value = sortValue[sort.key];
  const direction = sort.dir === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    const x = value(a), y = value(b);
    const result = typeof x === 'string' ? x.localeCompare(y as string, undefined, { numeric: true, sensitivity: 'base' }) : x - (y as number);
    return result * direction || a.index - b.index;
  });
}

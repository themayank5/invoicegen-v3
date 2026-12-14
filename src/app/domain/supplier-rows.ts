/** The figures on the Suppliers page: what was bought from each one and what is still owed. */
import { billPayState, billReturned } from './purchase-figures';
import { BillPayment, Purchase, Supplier, Supply } from './purchases';
import { money2 } from './values';

const sum = <T>(list: readonly T[], value: (item: T) => unknown): number => money2(list.reduce((a, item) => a + money2(value(item)), 0));
const paidIn = (list: readonly BillPayment[]) => sum(list, (p) => p.amount);

export { billReturned };

/** Still to pay on a bill, and what was paid beyond the goods kept. */
export function billBalance(bill: Purchase, supplies: readonly Supply[]): { due: number; excess: number } {
  const { due, excess } = billPayState(bill, supplies);
  return { due, excess };
}

export interface SupplierRow {
  supplier: Supplier;
  /** Position in suppliers.csv: keeps ties in file order. */
  index: number;
  bills: number;
  total: number;
  owed: number;
  last: string;
}

export function supplierRows(suppliers: readonly Supplier[], purchases: readonly Purchase[], supplies: readonly Supply[]): SupplierRow[] {
  const billIds = new Set(purchases.map((b) => b.id));
  const unbilled = supplies.filter((s) => !(s.billId && billIds.has(s.billId)));
  return suppliers.map((supplier, index) => {
    const bills = purchases.filter((b) => b.supplierId === supplier.id);
    const balances = bills.map((b) => billBalance(b, supplies));
    const onSupplies = sum(unbilled.filter((s) => s.supplierId === supplier.id), (s) => Math.max(0, money2(money2(s.total) - paidIn(s.payments))));
    return {
      supplier,
      index,
      bills: bills.length,
      total: sum(bills, (b) => b.total),
      owed: money2(balances.reduce((a, x) => a + x.due - x.excess, 0) + onSupplies),
      last: bills.reduce((latest, b) => (b.billDate > latest ? b.billDate : latest), ''),
    };
  });
}

export function supplierTotals(rows: readonly SupplierRow[], purchases: readonly Purchase[], supplies: readonly Supply[]) {
  const top = [...rows].sort((a, b) => b.total - a.total)[0];
  return {
    count: rows.length,
    withBills: rows.filter((r) => r.bills).length,
    bought: money2(purchases.reduce((a, b) => a + b.total - billReturned(b), 0)),
    bills: purchases.length,
    owed: sum(purchases, (b) => billBalance(b, supplies).due),
    owing: rows.filter((r) => r.owed > 0).length,
    top: top?.total ? top : null,
    noGstin: rows.filter((r) => !r.supplier.gstin).length,
  };
}

export type SupplierSortKey = 'name' | 'gstin' | 'phone' | 'address' | 'bills' | 'total' | 'owed' | 'last';
export interface SupplierSort { key: SupplierSortKey | null; dir: 'asc' | 'desc' }

export const SUPPLIER_COLUMNS: [SupplierSortKey, string, string][] = [
  ['name', 'Supplier', ''], ['gstin', 'GSTIN', ''], ['phone', 'Phone', ''], ['address', 'Address', ''],
  ['bills', 'Bills', 'text-center'], ['total', 'Total Bought', 'text-end'], ['owed', 'You Owe', 'text-end'], ['last', 'Last Bill', ''],
];

const sortValue: Record<SupplierSortKey, (r: SupplierRow) => string | number> = {
  name: (r) => r.supplier.name.toLowerCase(),
  gstin: (r) => r.supplier.gstin.toLowerCase(),
  phone: (r) => r.supplier.phone,
  address: (r) => r.supplier.address.toLowerCase(),
  bills: (r) => r.bills,
  total: (r) => r.total,
  owed: (r) => r.owed,
  last: (r) => r.last,
};

/** A click cycles: ascending, descending, unsorted. */
export const nextSupplierSort = (sort: SupplierSort, key: SupplierSortKey): SupplierSort =>
  sort.key !== key ? { key, dir: 'asc' } : sort.dir === 'asc' ? { key, dir: 'desc' } : { key: null, dir: 'asc' };

export function matchesSupplier(row: SupplierRow, search: string): boolean {
  const q = search.trim().toLowerCase();
  const s = row.supplier;
  return !q || [s.name, s.gstin, s.phone, s.address].some((v) => v.toLowerCase().includes(q));
}

/** Unsorted means by name, as the original shows it. */
export function sortSuppliers(rows: readonly SupplierRow[], sort: SupplierSort): SupplierRow[] {
  if (!sort.key) return [...rows].sort((a, b) => a.supplier.name.localeCompare(b.supplier.name));
  const value = sortValue[sort.key];
  const direction = sort.dir === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    const x = value(a), y = value(b);
    const result = typeof x === 'string' ? x.localeCompare(y as string, undefined, { numeric: true, sensitivity: 'base' }) : x - (y as number);
    return result * direction || a.index - b.index;
  });
}

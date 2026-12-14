/** The changes the Suppliers page makes. Each works on the list as it is in the file right now. */
import { Supplier } from '../../domain/purchases';
import { supplierKey } from '../../domain/suppliers';

export type SupplierChange = (current: Supplier[]) => Supplier[];

const CHANGED = 'This supplier was changed or deleted elsewhere. Reload the page and try again.';

// a row without an id gets a new one on every read, so the content decides
const content = (s: Supplier) => JSON.stringify({ ...s, id: '' });

function position(list: Supplier[], supplier: Supplier): number {
  const wanted = content(supplier);
  const byId = list.findIndex((s) => s.id === supplier.id && content(s) === wanted);
  const index = byId >= 0 ? byId : list.findIndex((s) => content(s) === wanted);
  if (index < 0) throw new Error(CHANGED);
  return index;
}

function refuseDuplicate(others: Supplier[], supplier: Supplier): void {
  if (others.some((s) => supplierKey(s.name) === supplierKey(supplier.name))) {
    throw new Error('A supplier with this name is already in the list.');
  }
}

export const addSupplier = (supplier: Supplier): SupplierChange => (list) => {
  refuseDuplicate(list, supplier);
  return [...list, supplier];
};

export const replaceSupplier = (original: Supplier, next: Supplier): SupplierChange => (list) => {
  const index = position(list, original);
  refuseDuplicate(list.filter((_, i) => i !== index), next);
  return list.map((s, i) => (i === index ? next : s));
};

export const removeSupplier = (supplier: Supplier): SupplierChange => (list) => {
  const index = position(list, supplier);
  return list.filter((_, i) => i !== index);
};

/** Adds those whose name is not in the list yet. */
export const importSuppliers = (incoming: readonly Supplier[], added: (fresh: Supplier[]) => void): SupplierChange => (list) => {
  const seen = new Set(list.map((s) => supplierKey(s.name)));
  const fresh = incoming.filter((s) => {
    if (seen.has(supplierKey(s.name))) return false;
    seen.add(supplierKey(s.name));
    return true;
  });
  added(fresh);
  if (!fresh.length) throw new Error('No new suppliers: they are all in the list already.');
  return [...list, ...fresh];
};

/** The changes the customer page makes. Each works on the list as it is in the file right now. */
import { Customer, customerKey } from '../../domain/customers';
import { CustomerChange } from './save-customers';

const CHANGED = 'This customer was changed or deleted elsewhere. Reload the page and try again.';

function position(list: Customer[], customer: Customer): number {
  const wanted = JSON.stringify(customer);
  const index = list.findIndex((c) => JSON.stringify(c) === wanted);
  if (index < 0) throw new Error(CHANGED);
  return index;
}

function refuseDuplicate(others: Customer[], customer: Customer, message = 'Another customer already has the same GSTIN or customer details.'): void {
  if (others.some((c) => customerKey(c) === customerKey(customer))) {
    throw new Error(message);
  }
}

export const addCustomer = (customer: Customer): CustomerChange => (list) => {
  refuseDuplicate(list, customer, 'This customer is already in the customer list.');
  return [...list, customer];
};

export const replaceCustomer = (original: Customer, next: Customer): CustomerChange => (list) => {
  const index = position(list, original);
  refuseDuplicate(list.filter((_, i) => i !== index), next);
  return list.map((c, i) => (i === index ? next : c));
};

export const removeCustomer = (customer: Customer): CustomerChange => (list) => {
  const index = position(list, customer);
  return list.filter((_, i) => i !== index);
};

/** Adds those not already in the list. */
export const importCustomers = (incoming: readonly Customer[], added: (count: number) => void): CustomerChange => (list) => {
  const seen = new Set(list.map(customerKey));
  const fresh = incoming.filter((c) => {
    if (seen.has(customerKey(c))) return false;
    seen.add(customerKey(c));
    return true;
  });
  added(fresh.length);
  return [...list, ...fresh];
};

export const removeCustomers = (customers: readonly Customer[]): CustomerChange => (list) => {
  const gone = new Set(customers.map((c) => position(list, c)));
  return list.filter((_, i) => !gone.has(i));
};

export const setActive = (customers: readonly Customer[], active: boolean): CustomerChange => (list) => {
  const picked = new Set(customers.map((c) => position(list, c)));
  return list.map((c, i) => (picked.has(i) ? { ...c, active } : c));
};

/** Puts a deleted customer back where it was. */
export const restoreCustomer = (customer: Customer, index: number): CustomerChange => (list) => {
  refuseDuplicate(list, customer);
  return [...list.slice(0, index), customer, ...list.slice(index)];
};

/** Restores several, in the order given, leaving out any that are back already. */
export const restoreCustomers = <E extends { customer: Customer; index: number }>(entries: readonly E[], skipped: (left: E[]) => void): CustomerChange => (list) => {
  const next = [...list];
  const left: E[] = [];
  for (const entry of entries) {
    const { customer, index } = entry;
    if (next.some((c) => customerKey(c) === customerKey(customer))) left.push(entry);
    else next.splice(Math.min(Math.max(index, 0), next.length), 0, customer);
  }
  skipped(left);
  return next;
};

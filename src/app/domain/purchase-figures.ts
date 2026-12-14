/** The sums behind purchases: bill totals, what is paid and owed, stock and numbering. The same rules as purchases.js. */
import { isoDate } from './format';
import { InvoiceRecord } from './invoices';
import { Item } from './items';
import { DebitNote, Line, Purchase, Supplier, Supply, stateFromGstin } from './purchases';
import { money2 } from './values';

export const supplierKey = (name: unknown): string => String(name || '').trim().toLowerCase();

export interface Books {
  suppliers: Supplier[];
  purchases: Purchase[];
  supplies: Supply[];
  items: Item[];
}

/* ---------- totals ---------- */

export interface Totals { taxable: number; cgst: number; sgst: number; igst: number; tax: number; total: number }

/** Totals from the lines. GST is worked out on the sum of each rate. */
export function purchaseTotals(lines: readonly { qty: unknown; rate: unknown; gst: unknown }[], intra: boolean): Totals {
  let taxable = 0, tax = 0;
  const bySlab: Record<number, number> = {};
  for (const l of lines) {
    const amount = lineValue(l);
    const g = Number(l.gst) || 0;
    taxable += amount;
    bySlab[g] = money2((bySlab[g] || 0) + amount);
  }
  for (const [g, amount] of Object.entries(bySlab)) tax += money2((amount * Number(g)) / 100);
  taxable = money2(taxable);
  tax = money2(tax);
  return {
    taxable, tax,
    cgst: intra ? money2(tax / 2) : 0,
    sgst: intra ? money2(tax - money2(tax / 2)) : 0,
    igst: intra ? 0 : tax,
    total: money2(taxable + tax),
  };
}

export const lineValue = (l: { qty: unknown; rate: unknown }): number => money2((Number(l.qty) || 0) * (Number(l.rate) || 0));

export const supplierState = (supplier: Supplier | undefined): string => supplier?.state || stateFromGstin(supplier?.gstin ?? '');

/** CGST + SGST or IGST. An unknown state counts as the same state. */
export function isIntra(supplier: Supplier | undefined, ownState: string): boolean {
  const theirs = supplierState(supplier);
  return !ownState || !theirs || ownState === theirs;
}

export const billGst = (b: { cgst: number; sgst: number; igst: number }): number => b.cgst + b.sgst + b.igst;

/* ---------- payments and returns ---------- */

export const sumPaid = (list: readonly { amount: unknown }[] | undefined): number =>
  money2((list ?? []).reduce((a, p) => a + money2(p.amount), 0));

export const laterRefunds = (r: DebitNote) => r.refunds ?? [];
export const dnRefunded = (r: DebitNote): number => money2(money2(r.refund?.amount) + sumPaid(laterRefunds(r)));
export const billReturned = (bill: Purchase): number => money2(bill.returns.reduce((a, r) => a + money2(r.total), 0));
export const billReturnedGst = (bill: Purchase): number => money2(bill.returns.reduce((a, r) => a + money2(r.cgst) + money2(r.sgst) + money2(r.igst), 0));
export const billMoneyBack = (bill: Purchase): number => money2(bill.returns.reduce((a, r) => a + dnRefunded(r) + money2(r.adjust?.amount), 0));

export const billSupplies = (bill: Purchase, supplies: readonly Supply[]): Supply[] =>
  bill.fromSupplies.map((id) => supplies.find((s) => s.id === id)).filter((s): s is Supply => Boolean(s));

export type PayState = 'paid' | 'part' | 'notpaid';

export interface BillState {
  state: PayState;
  paid: number; // includes advances on the bill's supplies
  due: number;
  net: number; // the bill less goods returned
  excess: number; // paid more than the goods kept: the supplier owes it back
  overdue: boolean;
  daysLate: number;
}

export function billPayState(bill: Purchase, supplies: readonly Supply[], today = isoDate()): BillState {
  const advance = sumPaid(billSupplies(bill, supplies).flatMap((s) => s.payments));
  const net = money2(money2(bill.total) - billReturned(bill));
  const paid = money2(sumPaid(bill.payments) + advance - billMoneyBack(bill));
  const due = money2(Math.max(0, net - paid));
  const excess = money2(Math.max(0, paid - net));
  const state: PayState = due <= 0 ? 'paid' : paid > 0 ? 'part' : 'notpaid';
  const overdue = Boolean(due > 0 && bill.dueDate && bill.dueDate < today);
  const daysLate = overdue ? Math.round((Date.parse(today) - Date.parse(bill.dueDate)) / 86400000) : 0;
  return { state, paid, due, net, excess, overdue, daysLate };
}

/** The bill a supply is in, if any. */
export const supplyBill = (supply: Supply, purchases: readonly Purchase[]): Purchase | undefined =>
  supply.billId ? purchases.find((b) => b.id === supply.billId) : undefined;

export function supplyPayState(s: Supply): { state: PayState; paid: number; due: number } {
  const paid = sumPaid(s.payments);
  const due = money2(Math.max(0, money2(s.total) - paid));
  return { state: due <= 0 ? 'paid' : paid > 0 ? 'part' : 'notpaid', paid, due };
}

export function owedToSupplier(books: Pick<Books, 'purchases' | 'supplies'>, supplierId: string): number {
  const onBills = books.purchases.filter((b) => b.supplierId === supplierId)
    .reduce((a, b) => { const x = billPayState(b, books.supplies); return a + x.due - x.excess; }, 0);
  const onSupplies = books.supplies.filter((s) => s.supplierId === supplierId && !supplyBill(s, books.purchases))
    .reduce((a, s) => a + supplyPayState(s).due, 0);
  return money2(onBills + onSupplies);
}

/* ---------- stock ---------- */

export const qtyText = (n: number): string => String(Math.round((n + Number.EPSILON) * 100) / 100);

export const catalogItem = (items: readonly Item[], name: string): Item | undefined =>
  items.find((i) => supplierKey(i.name) === supplierKey(name));

export interface StockChange {
  /** The new item list, or null when no item changes. */
  items: Item[] | null;
  /** An item this would take below zero (further than it already is). */
  negative: { item: Item; before: Item } | null;
  /** "Sugar 5 → 8 Kg" for every item whose stock moved. */
  moved: string[];
}

/** Stock moves by what the bill adds now, less what the earlier version of the same bill added. */
export function stockAfter(
  items: readonly Item[], purchases: readonly Purchase[], oldLines: readonly Line[] | undefined, newLines: readonly Line[],
  updateCost: boolean, billDate: string,
): StockChange {
  const quantities = (lines: readonly Line[] | undefined) => {
    const m = new Map<string, number>();
    for (const l of lines ?? []) {
      const key = supplierKey(l.name);
      if (key && Number(l.qty) > 0) m.set(key, (m.get(key) || 0) + (Number(l.qty) || 0));
    }
    return m;
  };
  const before = quantities(oldLines), after = quantities(newLines);
  let changed = false;
  const next = items.map((item) => {
    const key = supplierKey(item.name);
    let updated = item;
    const delta = (after.get(key) || 0) - (before.get(key) || 0);
    if (delta && item.stock !== null) {
      updated = { ...updated, stock: money2(item.stock + delta) };
      changed = true;
    }
    const line = updateCost ? newLines.find((l) => supplierKey(l.name) === key && Number(l.rate) > 0) : undefined;
    // an older bill does not overwrite a newer price
    if (line && money2(line.rate) !== money2(item.cost) && !purchases.some((b) => b.billDate > billDate && b.lines.some((l) => supplierKey(l.name) === key))) {
      updated = { ...updated, cost: money2(line.rate) };
      changed = true;
    }
    return updated;
  });
  let negative: StockChange['negative'] = null;
  const moved: string[] = [];
  next.forEach((item, i) => {
    const old = items[i];
    if (item.stock === null || old.stock === null || item.stock === old.stock) return;
    if (!negative && item.stock < 0 && item.stock < old.stock) negative = { item, before: old };
    moved.push(`${item.name} ${qtyText(old.stock)} → ${qtyText(item.stock)} ${item.unit || ''}`.trim());
  });
  return { items: changed ? next : null, negative, moved };
}

export const stockSentence = (moved: readonly string[]): string =>
  ` Stock: ${moved.slice(0, 3).join(', ')}${moved.length > 3 ? ` and ${moved.length - 3} more` : ''}.`;

/* ---------- numbering ---------- */

export type DocKind = 'bill' | 'challan';

const docsOf = (books: Pick<Books, 'purchases' | 'supplies'>, kind: DocKind, supplierId: string) =>
  kind === 'challan'
    ? books.supplies.filter((s) => s.supplierId === supplierId).map((s) => ({ no: s.challanNo, created: s.created }))
    : books.purchases.filter((b) => b.supplierId === supplierId).map((b) => ({ no: b.billNo, created: b.created || b.billDate }));

export const lastNoOf = (books: Pick<Books, 'purchases' | 'supplies'>, kind: DocKind, supplierId: string): string =>
  docsOf(books, kind, supplierId).sort((a, b) => b.created.localeCompare(a.created))[0]?.no || '';

/** The next number in this supplier's series (BE/C-152 -> BE/C-153), or CH-001 / BILL-001 for their first. */
export function nextDocNo(books: Pick<Books, 'purchases' | 'supplies'>, kind: DocKind, supplierId: string): string {
  if (!supplierId) return '';
  const taken = new Set(docsOf(books, kind, supplierId).map((d) => supplierKey(d.no)));
  const m = lastNoOf(books, kind, supplierId).match(/^(.*?)(\d+)(\D*)$/);
  let [prefix, n, width, suffix] = m ? [m[1], Number(m[2]), m[2].length, m[3]] : [kind === 'challan' ? 'CH-' : 'BILL-', 0, 3, ''];
  let no: string;
  do {
    n++;
    no = `${prefix}${String(n).padStart(width, '0')}${suffix}`;
  } while (taken.has(supplierKey(no)));
  return no;
}

export function financialYearLabel(date: string): string {
  const parsed = date ? new Date(`${date}T00:00:00`) : new Date();
  const d = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  const start = d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1;
  return `${String(start).slice(-2)}-${String(start + 1).slice(-2)}`;
}

/** DN/26-27/001: one series for the business, shared with debit notes to customers. */
export function nextDebitNoteNumber(date: string, purchases: readonly Purchase[], invoices: readonly InvoiceRecord[]): string {
  const fy = financialYearLabel(date);
  let max = 0;
  const count = (no: string) => {
    const m = String(no || '').trim().match(/^(.+)\/(\d{2}-\d{2})\/(\d+)$/);
    if (m && m[2] === fy && m[1].toUpperCase() === 'DN') max = Math.max(max, Number(m[3]));
  };
  purchases.forEach((b) => b.returns.forEach((r) => count(r.no)));
  invoices.forEach((r) => count(r.invoiceNo));
  return `DN/${fy}/${String(max + 1).padStart(3, '0')}`;
}

/* ---------- returns ---------- */

const lineKey = (l: Line) => `${supplierKey(l.name)}|${money2(l.rate)}|${Number(l.gst) || 0}`;

export interface ReturnRow { index: number; line: Line; returned: number; left: number }

/** Each bill line with what is already returned and what can still go back. */
export function returnRows(bill: Purchase): ReturnRow[] {
  const back = new Map<string, number>();
  for (const r of bill.returns) {
    for (const l of r.lines) back.set(lineKey(l), (back.get(lineKey(l)) || 0) + (Number(l.qty) || 0));
  }
  return bill.lines.map((line, index) => {
    const used = Math.min(Number(line.qty) || 0, back.get(lineKey(line)) || 0);
    back.set(lineKey(line), (back.get(lineKey(line)) || 0) - used);
    return { index, line, returned: used, left: money2((Number(line.qty) || 0) - used) };
  });
}

/** The lines of a new debit note, from the quantities typed against each bill line. */
export const returnLines = (bill: Purchase, quantities: Record<number, string>): Line[] =>
  returnRows(bill)
    .map((r) => ({ r, qty: Number(quantities[r.index] || 0) }))
    .filter((x) => x.qty > 0)
    .map(({ r, qty }) => ({ name: r.line.name, hsn: r.line.hsn || '', qty, unit: r.line.unit || 'Nos', rate: money2(r.line.rate), gst: Number(r.line.gst) || 0 }));

export const returnTotals = (bill: Purchase, lines: readonly Line[]): Totals => purchaseTotals(lines, !(money2(bill.igst) > 0));

/** The same item at the same rate and GST, added up. */
export function mergeLines(lines: readonly Line[]): Line[] {
  const merged = new Map<string, Line>();
  for (const l of lines) {
    const key = `${lineKey(l)}|${l.unit || 'Nos'}`;
    const m = merged.get(key) ?? { ...l, unit: l.unit || 'Nos', rate: money2(l.rate), gst: Number(l.gst) || 0, qty: 0 };
    m.qty = money2(m.qty + (Number(l.qty) || 0));
    merged.set(key, m);
  }
  return [...merged.values()];
}

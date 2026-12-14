import { describe, expect, it } from 'vitest';
import itemsText from '../../testing/sample-data/items.csv' with { loader: 'text' };
import purchasesText from '../../testing/sample-data/purchases.csv' with { loader: 'text' };
import suppliersText from '../../testing/sample-data/suppliers.csv' with { loader: 'text' };
import suppliesText from '../../testing/sample-data/supplies.csv' with { loader: 'text' };
import { parseItems } from './items';
import { Books, billPayState, catalogItem, mergeLines, nextDocNo, supplyBill } from './purchase-figures';
import { billList, supplyList, tabCounts } from './purchase-lists';
import { Draft, Outcome, Plan, blankLine, planDeleteBill, planDeletePayment, planDeleteReturn, planPayment, planReturn, planSave, refused } from './purchase-plans';
import { suppliesSaveRisk } from './purchase-risk';
import { parsePurchases, parseSuppliers, parseSupplies, suppliesCsv } from './purchases';

const TODAY = '2026-12-14';
const books: Books = {
  suppliers: parseSuppliers(suppliersText), purchases: parsePurchases(purchasesText), supplies: parseSupplies(suppliesText), items: parseItems(itemsText, true),
};
const BRIGHT = 'S-SAMPLE-5';
const stock = (b: Books, name: string) => catalogItem(b.items, name)!.stock!;

function done(outcome: Outcome): Plan {
  if (refused(outcome)) throw new Error(outcome.error);
  return outcome;
}
const apply = (before: Books, outcome: Outcome): Books => ({ ...before, ...done(outcome).books });
const error = (outcome: Outcome) => (refused(outcome) ? outcome.error : '');

const draft = (change: Partial<Draft> = {}): Draft => ({
  kind: 'bill', id: '', supplierId: 'S-SAMPLE-1', billNo: 'AW/0999', date: TODAY, dueDate: '', fromSupplies: [], updateCost: true, blocked: false, note: '',
  payStatus: 'notpaid', paidAmount: '', payMode: 'cash', payRef: '', autoNo: false,
  lines: [{ ...blankLine(), name: 'Basmati Rice', qty: '10', unit: 'Kg', rate: '80', gst: 5 }],
  ...change,
});

describe('saving a bill or a challan', () => {
  it('adds the stock, works out CGST + SGST and records what was paid', () => {
    const after = apply(books, planSave(draft({ payStatus: 'part', paidAmount: '500' }), books, '07', TODAY));
    const bill = after.purchases.at(-1)!;
    expect([bill.taxable, bill.cgst, bill.sgst, bill.igst, bill.total]).toEqual([800, 20, 20, 0, 840]);
    expect(billPayState(bill, after.supplies, TODAY)).toMatchObject({ state: 'part', paid: 500, due: 340 });
    expect(stock(after, 'Basmati Rice')).toBe(stock(books, 'Basmati Rice') + 10);
    expect(catalogItem(after.items, 'Basmati Rice')!.cost).toBe(80);
  });

  it('refuses what the form refuses, pointing at the box', () => {
    expect(planSave(draft({ supplierId: '' }), books, '07', TODAY)).toMatchObject({ field: 'supplier' });
    expect(planSave(draft({ billNo: 'aw/0412' }), books, '07', TODAY)).toMatchObject({ field: 'billNo' });
    expect(planSave(draft({ date: '2027-01-01' }), books, '07', TODAY)).toMatchObject({ field: 'date' });
    expect(planSave(draft({ lines: [{ ...blankLine(), name: 'Basmati Rice' }] }), books, '07', TODAY)).toMatchObject({ field: 'line:0:qty' });
    expect(planSave(draft({ payStatus: 'part', paidAmount: '9999' }), books, '07', TODAY)).toMatchObject({ field: 'paidAmount' });
  });

  it('makes the final bill from challans without adding their stock again', () => {
    const unbilled = books.supplies.filter((s) => s.supplierId === BRIGHT && !supplyBill(s, books.purchases));
    const lines = mergeLines(unbilled.flatMap((s) => s.lines))
      .map((l) => ({ name: l.name, hsn: l.hsn ?? '', qty: String(l.qty), unit: l.unit!, rate: String(l.rate), gst: l.gst, fromSupply: true }));
    const after = apply(books, planSave(draft({ supplierId: BRIGHT, fromSupplies: unbilled.map((s) => s.id), lines }), books, '07', TODAY));
    const bill = after.purchases.at(-1)!;
    expect(bill.total).toBeCloseTo(unbilled.reduce((a, s) => a + s.total, 0), 0);
    expect(after.supplies.filter((s) => s.billId === bill.id).length).toBe(unbilled.length);
    expect(after.items.map((i) => i.stock)).toEqual(books.items.map((i) => i.stock));
    // deleting it leaves the challans not billed again
    const undone = apply(after, planDeleteBill(bill.id, after));
    expect(undone.supplies).toEqual(books.supplies);
  });

  it('takes the stock off again when a bill is deleted', () => {
    const after = apply(books, planSave(draft(), books, '07', TODAY));
    const undone = apply(after, planDeleteBill(after.purchases.at(-1)!.id, after));
    expect(stock(undone, 'Basmati Rice')).toBe(stock(books, 'Basmati Rice'));
    expect(undone.purchases).toEqual(books.purchases);
  });

  it('writes challans that read back the same', () => {
    const text = suppliesCsv(books.supplies);
    expect(parseSupplies(text)).toEqual(books.supplies);
    expect(suppliesSaveRisk(suppliesText)).toBe('');
  });

  it('numbers the next document from the last one of that supplier', () => {
    expect(nextDocNo(books, 'challan', BRIGHT)).toBe('BE/C-153');
    expect(nextDocNo(books, 'challan', 'S-SAMPLE-1')).toBe('CH-001');
  });
});

describe('paying and returning', () => {
  const after = apply(books, planSave(draft(), books, '07', TODAY));
  const id = after.purchases.at(-1)!.id;
  const pay = { amount: '840', date: TODAY, mode: 'upi', reference: '', note: '' };

  it('records and deletes a payment', () => {
    expect(error(planPayment(id, { ...pay, amount: '841' }, after, TODAY))).toContain('more than what is left to pay');
    const paid = apply(after, planPayment(id, pay, after, TODAY));
    const bill = paid.purchases.at(-1)!;
    expect(billPayState(bill, paid.supplies, TODAY).state).toBe('paid');
    const undone = apply(paid, planDeletePayment(id, bill.payments[0].id, paid));
    expect(undone.purchases.at(-1)!.payments).toEqual([]);
  });

  it('lowers what is owed and the stock, and gives the debit note the next number', () => {
    const form = { date: TODAY, reason: 'Damaged', quantities: { 0: '4' }, note: '', settle: 'refund' as const, refundDate: TODAY, refundMode: 'cash', refundRef: '', adjustBillId: '' };
    expect(planReturn(id, { ...form, quantities: { 0: '11' } }, after, [], TODAY)).toMatchObject({ field: 'qty:0' });
    const sent = apply(after, planReturn(id, form, after, [], TODAY));
    const bill = sent.purchases.at(-1)!;
    expect(bill.returns[0].no).toMatch(/^DN\/26-27\/\d{3}$/);
    expect(billPayState(bill, sent.supplies, TODAY)).toMatchObject({ net: 504, due: 504 });
    expect(stock(sent, 'Basmati Rice')).toBe(stock(after, 'Basmati Rice') - 4);
    expect(error(planDeleteBill(id, sent))).toContain('debit note');
    expect(apply(sent, planDeleteReturn(id, bill.returns[0].id, sent)).items).toEqual(after.items);
  });

  it('asks how the money comes back when the goods were already paid for', () => {
    const paid = apply(after, planPayment(id, pay, after, TODAY));
    const sent = apply(paid, planReturn(id, { date: TODAY, reason: 'Damaged', quantities: { 0: '4' }, note: '', settle: 'credit', refundDate: TODAY, refundMode: 'cash', refundRef: '', adjustBillId: '' }, paid, [], TODAY));
    expect(billPayState(sent.purchases.at(-1)!, sent.supplies, TODAY).excess).toBe(336);
    const refunded = apply(sent, planPayment(id, { ...pay, amount: '336' }, sent, TODAY));
    expect(billPayState(refunded.purchases.at(-1)!, refunded.supplies, TODAY).excess).toBe(0);
  });
});

describe('the lists', () => {
  it('counts the tabs and filters bills and challans', () => {
    const none = { key: null, dir: 'asc' } as const;
    expect(tabCounts(books, '').bills).toBe(books.purchases.length);
    expect(billList(books, BRIGHT, '', 'all', none).every((b) => b.supplierId === BRIGHT)).toBe(true);
    expect(supplyList(books, '', '', 'unbilled', none).every((s) => !supplyBill(s, books.purchases))).toBe(true);
    expect(billList(books, '', 'rice', 'all', none).length).toBeGreaterThan(0);
  });
});

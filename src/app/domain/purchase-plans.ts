/**
 * What saving or deleting does to the files. Each plan checks the rules on the books it is given and returns
 * the lists to write and the message to show. The forms run a plan on the loaded data to show a problem next
 * to its box; the save runs it again on the files as they are at that moment.
 */
import { isoDate, rupees, shortDate } from './format';
import { InvoiceRecord } from './invoices';
import {
  Books, DocKind, billPayState, billReturned, billMoneyBack, isIntra, laterRefunds, lastNoOf, nextDebitNoteNumber,
  purchaseTotals, qtyText, returnLines, returnRows, returnTotals, stockAfter, stockSentence, sumPaid, supplierKey, supplyBill, supplyPayState,
} from './purchase-figures';
import { BillPayment, DebitNote, Line, Purchase, Supply } from './purchases';
import { money2, newRecordId } from './values';

export interface Plan {
  books: Partial<Pick<Books, 'purchases' | 'supplies' | 'items'>>;
  message: string;
}
export interface Refusal {
  error: string;
  /** The box the problem is in. */
  field?: string;
}
export type Outcome = Plan | Refusal;
export const refused = (outcome: Outcome): outcome is Refusal => 'error' in outcome;

const no = (error: string, field?: string): Refusal => ({ error, field });
const isDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value);
/** "1,250.50" or "₹ 1250" typed by the user. */
const typedAmount = (text: string): number => {
  const clean = String(text || '').replace(/[,\s₹]/g, '');
  return /^\d+(\.\d{1,2})?$/.test(clean) ? money2(clean) : 0;
};

/* ---------- bills and supplies ---------- */

export interface DraftLine {
  name: string; hsn: string; qty: string; unit: string; rate: string; gst: number;
  fromSupply?: boolean;
  /** Filled in from Item Details, so picking again does not overwrite what was typed. */
  linked?: boolean;
}

export interface Draft {
  kind: 'bill' | 'supply';
  id: string; // '' for a new one
  supplierId: string;
  billNo: string; // the challan number for a supply
  date: string;
  dueDate: string;
  fromSupplies: string[];
  lines: DraftLine[];
  updateCost: boolean;
  blocked: boolean;
  note: string;
  payStatus: 'notpaid' | 'paid' | 'part';
  paidAmount: string;
  payMode: string;
  payRef: string;
  /** The number was filled in by the app. */
  autoNo: boolean;
}

export const blankLine = (): DraftLine => ({ name: '', hsn: '', qty: '', unit: 'Nos', rate: '', gst: 18 });

export const docKind = (draft: Draft): DocKind => (draft.kind === 'supply' ? 'challan' : 'bill');

/** Lines that count towards the totals. */
export const filledLines = (draft: Draft): DraftLine[] => draft.lines.filter((l) => l.name.trim() && Number(l.qty) > 0);

export function numberHint(draft: Draft, books: Pick<Books, 'purchases' | 'supplies'>): string {
  if (draft.id) return '';
  if (!draft.supplierId) return 'Choose the supplier first.';
  const kind = docKind(draft);
  const last = lastNoOf(books, kind, draft.supplierId);
  if (draft.autoNo) {
    return kind === 'challan'
      ? `Filled in for you${last ? ` (last challan: ${last})` : ''}. If the supplier's challan has a different number, type that instead.`
      : `Filled in for you${last ? ` (last bill: ${last})` : ''}. Type the number printed on the supplier's bill if it is different.`;
  }
  return last ? (kind === 'challan' ? `Last challan from this supplier: ${last}` : `Last bill from this supplier: ${last}`) : '';
}

/** The checks both kinds share. Gives the lines to save. */
function checkDraft(draft: Draft, books: Books, today: string): Refusal | Line[] {
  const isSupply = draft.kind === 'supply';
  const fromSupplies = draft.fromSupplies.length > 0;
  const supplier = books.suppliers.find((s) => s.id === draft.supplierId);
  if (!supplier) return no('Choose the supplier. Add a new one with + New supplier.', 'supplier');
  if (!draft.billNo.trim()) return no(isSupply ? 'Enter the challan number.' : "Enter the supplier's bill number.", 'billNo');
  if (!isDate(draft.date)) return no(isSupply ? 'Choose the supply date.' : 'Choose the bill date.', 'date');
  if (draft.date > today) return no('The date cannot be in the future.', 'date');
  if (fromSupplies) {
    const latest = books.supplies.filter((s) => draft.fromSupplies.includes(s.id)).reduce((m, s) => (s.date > m ? s.date : m), '');
    if (latest && draft.date < latest) return no(`The bill date is before the last supply it covers (${shortDate(latest)}).`, 'date');
  }
  const used = draft.lines.map((line, index) => ({ line, index }))
    .filter(({ line }) => line.name.trim() || line.qty.trim() || line.rate.trim());
  if (!used.length) return no('Add at least one item: name, quantity and rate.', 'line:0:name');
  for (const { line, index } of used) {
    if (!line.name.trim()) return no('Every line needs an item name.', `line:${index}:name`);
    if (!(Number(line.qty) > 0)) return no(`${line.name}: enter the quantity bought.`, `line:${index}:qty`);
    if (!(Number(line.rate) >= 0) || line.rate.trim() === '') return no(`${line.name}: enter the rate before GST.`, `line:${index}:rate`);
  }
  if (draft.dueDate && draft.dueDate < draft.date) return no('The due date is before the bill date.', 'due');
  const same = (r: { id: string; supplierId: string }, number: string) =>
    r.id !== draft.id && r.supplierId === draft.supplierId && supplierKey(number) === supplierKey(draft.billNo);
  if (isSupply && books.supplies.some((s) => same(s, s.challanNo))) return no(`Challan ${draft.billNo} from ${supplier.name} is already saved.`, 'billNo');
  if (!isSupply && books.purchases.some((b) => same(b, b.billNo))) return no(`Bill ${draft.billNo} from ${supplier.name} is already saved.`, 'billNo');
  return used.map(({ line: l }) => ({
    name: l.name.trim(), hsn: l.hsn.trim(), qty: Number(l.qty), unit: l.unit || 'Nos', rate: money2(l.rate), gst: Number(l.gst) || 0,
    ...(fromSupplies ? { fromSupply: Boolean(l.fromSupply) } : {}),
  }));
}

function planSupply(draft: Draft, books: Books, ownState: string, lines: Line[], now: string): Outcome {
  const supplier = books.suppliers.find((s) => s.id === draft.supplierId)!;
  const { tax: _, ...totals } = purchaseTotals(lines, isIntra(supplier, ownState));
  const old = draft.id ? books.supplies.find((s) => s.id === draft.id) : undefined;
  if (draft.id && !old) return no('This supply was deleted elsewhere. Close this and try again.');
  const bill = old && supplyBill(old, books.purchases);
  if (bill) return no(`This supply is in bill ${bill.billNo}. Delete that bill first to change it.`);
  const paidBefore = old ? sumPaid(old.payments) : 0;
  if (old && paidBefore > totals.total + 0.001) {
    return no(`Advances of ${rupees(paidBefore)} are recorded on this supply, more than its new value (${rupees(totals.total)}). Delete an advance first (+ Pay).`);
  }
  let payments: BillPayment[] = old?.payments ?? [];
  if (!old && draft.payStatus !== 'notpaid') {
    const amount = draft.payStatus === 'paid' ? totals.total : money2(draft.paidAmount.replace(/[^\d.]/g, ''));
    if (!(amount > 0)) return no('Enter the amount paid now, or choose Not paid.', 'paidAmount');
    if (amount > totals.total + 0.001) return no(`The amount paid (${rupees(amount)}) is more than the supply value (${rupees(totals.total)}).`, 'paidAmount');
    payments = [{ id: newRecordId('Q'), date: draft.date, amount, mode: draft.payMode || 'cash', reference: draft.payRef.trim(), note: 'Advance, paid when the supply came' }];
  }
  const supply: Supply = {
    id: draft.id || newRecordId('C'), challanNo: draft.billNo.trim(), date: draft.date, supplierId: supplier.id, supplierName: supplier.name, ...totals,
    lines, note: draft.note.trim(), created: old?.created || now, billId: old?.billId || '', payments,
  };
  const stock = stockAfter(books.items, books.purchases, old?.lines, lines, draft.updateCost, draft.date);
  if (stock.negative) {
    const { item, before } = stock.negative;
    return no(`${item.name}: this change would make its stock ${qtyText(item.stock!)} ${item.unit || ''}. Only ${qtyText(before.stock ?? 0)} are in stock now (some were sold). Check the quantity.`);
  }
  return {
    books: {
      supplies: old ? books.supplies.map((s) => (s.id === old.id ? supply : s)) : [...books.supplies, supply],
      ...(stock.items ? { items: stock.items } : {}),
    },
    message: `Supply from ${supplier.name} saved (challan ${supply.challanNo}, ${rupees(supply.total)}).${stock.moved.length ? stockSentence(stock.moved) : ' Stock not changed.'} It waits for the final bill.`,
  };
}

export function planSave(draft: Draft, books: Books, ownState: string, today = isoDate(), now = new Date().toISOString()): Outcome {
  const checked = checkDraft(draft, books, today);
  if (!Array.isArray(checked)) return checked;
  if (draft.kind === 'supply') return planSupply(draft, books, ownState, checked, now);

  const lines = checked;
  const supplier = books.suppliers.find((s) => s.id === draft.supplierId)!;
  const fromSupplies = draft.fromSupplies.length > 0;
  const { tax, ...totals } = purchaseTotals(lines, isIntra(supplier, ownState));
  const old = draft.id ? books.purchases.find((b) => b.id === draft.id) : undefined;
  if (draft.id && !old) return no('This bill was deleted elsewhere. Close this and try again.');
  const covered = books.supplies.filter((s) => draft.fromSupplies.includes(s.id));
  if (fromSupplies && !old && covered.some((s) => supplyBill(s, books.purchases))) return no('One of these supplies is already billed. Close this and try again.');
  const advance = fromSupplies ? sumPaid(covered.flatMap((s) => s.payments)) : 0;
  const paidBefore = old ? billPayState(old, books.supplies).paid : advance;
  if (old && paidBefore > totals.total + 0.001) {
    return no(`Payments of ${rupees(paidBefore)} are recorded on this bill, more than the new total (${rupees(totals.total)}). Delete a payment first (+ Pay in the list).`);
  }
  let payments: BillPayment[] = old?.payments ?? [];
  if (!old && paidBefore > totals.total + 0.001) return no(`The advance already paid (${rupees(paidBefore)}) is more than this bill (${rupees(totals.total)}). Check the rates.`);
  if (!old && draft.payStatus !== 'notpaid') {
    const left = money2(totals.total - paidBefore);
    const amount = draft.payStatus === 'paid' ? left : money2(draft.paidAmount.replace(/[^\d.]/g, ''));
    if (!(amount > 0)) return no(draft.payStatus === 'paid' ? 'The advance already covers this bill. Choose Not paid.' : 'Enter the amount paid now, or choose Not paid.', 'paidAmount');
    if (amount > left + 0.001) return no(`The amount paid (${rupees(amount)}) is more than what is left to pay (${rupees(left)}).`, 'paidAmount');
    payments = [{ id: newRecordId('Q'), date: draft.date, amount, mode: draft.payMode || 'cash', reference: draft.payRef.trim(), note: 'Paid when the bill was entered' }];
  }
  if (old?.returns.length) {
    const returned = old.returns.flatMap((r) => r.lines);
    const back = new Map<string, number>();
    for (const l of returned) back.set(supplierKey(l.name), (back.get(supplierKey(l.name)) || 0) + (Number(l.qty) || 0));
    for (const [key, quantity] of back) {
      const kept = lines.filter((l) => supplierKey(l.name) === key).reduce((a, l) => a + l.qty, 0);
      if (kept < quantity - 0.0001) {
        return no(`${returned.find((l) => supplierKey(l.name) === key)?.name}: ${qtyText(quantity)} were returned on a debit note, so the bill must have at least that many. Delete the debit note first to lower it.`);
      }
    }
    if (paidBefore > money2(totals.total - billReturned(old)) + 0.001) {
      return no(`After the goods returned (${rupees(billReturned(old))}), the bill would be less than what was paid. Check the rates.`);
    }
  }
  const bill: Purchase = {
    id: draft.id || newRecordId('B'), returns: old?.returns ?? [], dueDate: draft.dueDate || '', payments, fromSupplies: [...draft.fromSupplies],
    billNo: draft.billNo.trim(), billDate: draft.date, supplierId: supplier.id, supplierName: supplier.name, ...totals,
    lines, note: draft.note.trim(), created: old?.created || now, blocked: draft.blocked,
  };
  // a final bill never moves stock (its supplies did); it can still update the purchase price
  const stock = stockAfter(books.items, books.purchases, fromSupplies ? lines : old?.lines, lines, draft.updateCost, draft.date);
  if (stock.negative) {
    const { item, before } = stock.negative;
    return no(`${item.name}: this change would make its stock ${qtyText(item.stock!)} ${item.unit || ''}. Only ${qtyText(before.stock ?? 0)} are in stock now (some were sold). Check the quantity, or correct the stock on the Item Details page first.`);
  }
  const state = billPayState(bill, books.supplies);
  const stockText = fromSupplies
    ? ` ${bill.fromSupplies.length} suppl${bill.fromSupplies.length === 1 ? 'y is' : 'ies are'} now billed. Stock was already added by them.`
    : stock.moved.length ? stockSentence(stock.moved) : ' Stock not changed.';
  return {
    books: {
      purchases: old ? books.purchases.map((b) => (b.id === old.id ? bill : b)) : [...books.purchases, bill],
      ...(fromSupplies ? { supplies: books.supplies.map((s) => (bill.fromSupplies.includes(s.id) ? { ...s, billId: bill.id } : s)) } : {}),
      ...(stock.items ? { items: stock.items } : {}),
    },
    message: `${fromSupplies ? 'Final bill' : 'Bill'} ${bill.billNo} from ${supplier.name} saved: ${rupees(bill.total)}, GST paid ${rupees(tax)}. ${state.due > 0 ? `You owe ${rupees(state.due)}.` : 'Paid in full.'}${stockText}`,
  };
}

/* ---------- deleting ---------- */

export interface Question { title: string; message: string; confirm: string }

export function billDeleteQuestion(bill: Purchase, books: Books): Question {
  if (bill.fromSupplies.length) {
    return {
      title: 'Delete this final bill?',
      message: `Bill ${bill.billNo} from ${bill.supplierName} (${rupees(bill.total)}) will be deleted. Its ${bill.fromSupplies.length} supplies become "not billed" again, so you can make the bill again. Stock does not change.${bill.payments.length ? ` Payments made on the bill (${rupees(sumPaid(bill.payments))}) are deleted too; advances on the supplies are kept.` : ''}`,
      confirm: 'Delete Bill',
    };
  }
  return {
    title: 'Delete this purchase bill?',
    message: `Bill ${bill.billNo} from ${bill.supplierName} (${rupees(bill.total)}) will be deleted. The quantities on it are taken off stock again.${bill.payments.length ? ` Its ${bill.payments.length} payment record${bill.payments.length === 1 ? '' : 's'} (${rupees(billPayState(bill, books.supplies).paid)}) will be deleted too.` : ''}`,
    confirm: 'Delete Bill',
  };
}

/** Why a bill cannot be deleted before anything is asked, or ''. */
export const billKept = (bill: Purchase): string =>
  bill.returns.length
    ? `Bill ${bill.billNo} has ${bill.returns.length} debit note${bill.returns.length === 1 ? '' : 's'} (goods returned). Delete ${bill.returns.length === 1 ? 'it' : 'them'} first with Return.`
    : '';

export function planDeleteBill(id: string, books: Books): Outcome {
  const bill = books.purchases.find((b) => b.id === id);
  if (!bill) return no('This bill was already deleted elsewhere.');
  if (billKept(bill)) return no(billKept(bill));
  const purchases = books.purchases.filter((b) => b.id !== id);
  if (bill.fromSupplies.length) {
    return {
      books: { purchases, supplies: books.supplies.map((s) => (s.billId === id ? { ...s, billId: '' } : s)) },
      message: `Bill ${bill.billNo} was deleted. Its supplies are not billed again.`,
    };
  }
  const stock = stockAfter(books.items, books.purchases, bill.lines, [], false, bill.billDate);
  if (stock.negative) {
    const { item } = stock.negative;
    return no(`Bill ${bill.billNo} was not deleted: ${item.name} would go to ${qtyText(item.stock!)} ${item.unit || ''} in stock (some were sold). Correct the stock on the Item Details page first.`);
  }
  return {
    books: { purchases, ...(stock.items ? { items: stock.items } : {}) },
    message: `Bill ${bill.billNo} was deleted.${stock.moved.length ? stockSentence(stock.moved) : ''}`,
  };
}

export const supplyDeleteQuestion = (s: Supply): Question => ({
  title: 'Delete this supply?',
  message: `Challan ${s.challanNo} from ${s.supplierName} (${rupees(s.total)}) will be deleted. The quantities on it are taken off stock again.${s.payments.length ? ` Its advance payments (${rupees(sumPaid(s.payments))}) are deleted too.` : ''}`,
  confirm: 'Delete Supply',
});

export function planDeleteSupply(id: string, books: Books): Outcome {
  const s = books.supplies.find((x) => x.id === id);
  if (!s) return no('This supply was already deleted elsewhere.');
  const bill = supplyBill(s, books.purchases);
  if (bill) return no(`Supply ${s.challanNo} is in bill ${bill.billNo}. Delete that bill first.`);
  const stock = stockAfter(books.items, books.purchases, s.lines, [], false, s.date);
  if (stock.negative) {
    const { item } = stock.negative;
    return no(`Supply ${s.challanNo} was not deleted: ${item.name} would go to ${qtyText(item.stock!)} in stock (some were sold). Correct the stock on the Item Details page first.`);
  }
  return {
    books: { supplies: books.supplies.filter((x) => x.id !== id), ...(stock.items ? { items: stock.items } : {}) },
    message: `Supply ${s.challanNo} was deleted. Its quantities were taken off stock.`,
  };
}

/* ---------- paying ---------- */

export interface PaymentForm { amount: string; date: string; mode: string; reference: string; note: string }

/** What "+ Pay" was opened for: a bill, or a supply not billed yet. */
export function payTarget(id: string, books: Pick<Books, 'purchases' | 'supplies'>) {
  const bill = books.purchases.find((b) => b.id === id);
  if (bill) {
    return { kind: 'bill' as const, record: bill, state: billPayState(bill, books.supplies), date: bill.billDate, no: bill.billNo };
  }
  const s = books.supplies.find((x) => x.id === id);
  return s ? { kind: 'supply' as const, record: s, state: { ...supplyPayState(s), excess: 0 }, date: s.date, no: s.challanNo } : null;
}

/** Money cannot come back before the goods went back. */
export const firstReturnDate = (bill: Purchase): string => bill.returns.map((r) => r.date).sort()[0] || bill.billDate;

const replaceRecord = (books: Books, kind: 'bill' | 'supply', id: string, change: <T extends Purchase | Supply>(r: T) => T): Plan['books'] =>
  kind === 'supply'
    ? { supplies: books.supplies.map((s) => (s.id === id ? change(s) : s)) }
    : { purchases: books.purchases.map((b) => (b.id === id ? change(b) : b)) };

// a refund recorded later is kept on the newest debit note that was not settled when it was saved
function planRefund(bill: Purchase, excess: number, billNo: string, form: PaymentForm, books: Books, today: string): Outcome {
  const amount = typedAmount(form.amount);
  if (!(amount > 0)) return no('Enter the amount you got back, for example 500 or 500.50.', 'amount');
  if (amount > excess + 0.001) return no(`The amount is more than the supplier owes you (${rupees(excess)}).`, 'amount');
  if (!isDate(form.date)) return no('Choose the date the money came back.', 'date');
  if (form.date < firstReturnDate(bill)) return no(`The date is before the goods went back (${shortDate(firstReturnDate(bill))}).`, 'date');
  if (form.date > today) return no('The date cannot be in the future.', 'date');
  const returns = [...bill.returns].sort((a, b) => a.date.localeCompare(b.date) || a.no.localeCompare(b.no));
  const target = [...returns].reverse().find((r) => !r.refund && !r.adjust) ?? returns.at(-1);
  if (!target) return no('There is no debit note on this bill.');
  const refund = { id: newRecordId('Q'), date: form.date, amount, mode: form.mode || 'cash', reference: form.reference.trim(), note: form.note.trim() };
  const purchases = books.purchases.map((b) => (b.id === bill.id
    ? { ...b, returns: b.returns.map((r) => (r.id === target.id ? { ...r, refunds: [...laterRefunds(r), refund] } : r)) }
    : b));
  const after = billPayState(purchases.find((b) => b.id === bill.id)!, books.supplies);
  return {
    books: { purchases },
    message: `Refund of ${rupees(amount)} from ${bill.supplierName} recorded for bill ${billNo}.${after.excess > 0 ? ` They still owe you ${rupees(after.excess)}.` : ' Nothing more is owed to you on this bill.'}`,
  };
}

export function planPayment(id: string, form: PaymentForm, books: Books, today = isoDate()): Outcome {
  const target = payTarget(id, books);
  if (!target) return no('This record was deleted elsewhere.');
  if (target.kind === 'bill' && target.state.excess > 0) return planRefund(target.record, target.state.excess, target.no, form, books, today);
  const amount = typedAmount(form.amount);
  if (!(amount > 0)) return no('Enter the amount paid, for example 5000 or 5000.50.', 'amount');
  if (amount > target.state.due + 0.001) return no(`The amount is more than what is left to pay (${rupees(target.state.due)}).`, 'amount');
  if (!isDate(form.date)) return no('Choose the date you paid.', 'date');
  if (form.date < target.date) return no(`The payment date is before the ${target.kind === 'supply' ? 'supply' : 'bill'} date (${shortDate(target.date)}).`, 'date');
  if (form.date > today) return no('The payment date cannot be in the future.', 'date');
  const payment: BillPayment = {
    id: newRecordId('Q'), date: form.date, amount, mode: form.mode || 'cash', reference: form.reference.trim(),
    note: form.note.trim() || (target.kind === 'supply' ? 'Advance' : ''),
  };
  const changed = replaceRecord(books, target.kind, id, (r) => ({ ...r, payments: [...r.payments, payment] }));
  const after = payTarget(id, { ...books, ...changed })!.state;
  const name = target.record.supplierName;
  return {
    books: changed,
    message: target.kind === 'supply'
      ? `${rupees(amount)} paid in advance to ${name} for challan ${target.no}.${after.due > 0 ? ` Still to pay ${rupees(after.due)}.` : ''} It counts on the final bill.`
      : after.due > 0 ? `${rupees(amount)} paid to ${name} for bill ${target.no}. You still owe ${rupees(after.due)}.` : `${rupees(amount)} paid to ${name}. Bill ${target.no} is now fully paid.`,
  };
}

/** Deletes a payment, or a refund recorded later. */
export function planDeletePayment(id: string, paymentId: string, books: Books): Outcome {
  const target = payTarget(id, books);
  if (!target) return no('This record was deleted elsewhere.');
  const removed = target.record.payments.find((x) => x.id === paymentId);
  const bill = target.kind === 'bill' ? target.record : null;
  const refund = removed || !bill ? undefined : bill.returns.flatMap(laterRefunds).find((x) => x.id === paymentId);
  if (!removed && !refund) return no('This payment was already deleted elsewhere.');
  // the money given back cannot be more than the money paid
  if (removed && bill && billMoneyBack(bill) > 0 && money2(target.state.paid - removed.amount) < -0.001) {
    return no(`This payment cannot be deleted: ${rupees(billMoneyBack(bill))} came back from the supplier on this bill. Delete the refund or its debit note first.`);
  }
  if (refund) {
    return {
      books: {
        purchases: books.purchases.map((b) => (b.id === id
          ? { ...b, returns: b.returns.map((n) => (n.refunds ? { ...n, refunds: n.refunds.filter((x) => x.id !== paymentId) } : n)) }
          : b)),
      },
      message: `Refund of ${rupees(refund.amount)} deleted.`,
    };
  }
  return {
    books: replaceRecord(books, target.kind, id, (r) => ({ ...r, payments: r.payments.filter((x) => x.id !== paymentId) })),
    message: `Payment of ${rupees(removed!.amount)} deleted.`,
  };
}

/* ---------- debit notes ---------- */

export const DN_REASONS = ['Damaged', 'Wrong item', 'More than ordered', 'Quality not good', 'Expired', 'Other'];

export interface ReturnForm {
  date: string;
  reason: string;
  quantities: Record<number, string>;
  note: string;
  settle: 'refund' | 'adjust' | 'credit';
  refundDate: string;
  refundMode: string;
  refundRef: string;
  adjustBillId: string;
}

/** Other bills of this supplier that the part already paid can be taken off. */
export const adjustableBills = (bill: Purchase, extra: number, books: Pick<Books, 'purchases' | 'supplies'>): Purchase[] =>
  books.purchases.filter((b) => b.supplierId === bill.supplierId && b.id !== bill.id && extra > 0 && billPayState(b, books.supplies).due >= extra);

export function planReturn(billId: string, form: ReturnForm, books: Books, invoices: readonly InvoiceRecord[], today = isoDate(), now = new Date().toISOString()): Outcome {
  const bill = books.purchases.find((b) => b.id === billId);
  if (!bill) return no('This bill was deleted elsewhere.');
  if (!isDate(form.date)) return no('Choose the date the goods went back.', 'date');
  if (form.date < bill.billDate) return no(`The date is before the bill date (${shortDate(bill.billDate)}).`, 'date');
  if (form.date > today) return no('The date cannot be in the future.', 'date');
  const rows = returnRows(bill);
  for (const r of rows) {
    const q = form.quantities[r.index];
    if (q === undefined || q.trim() === '') continue;
    if (!(Number(q) >= 0)) return no(`${r.line.name}: enter a quantity.`, `qty:${r.index}`);
    if (Number(q) > r.left + 0.0001) return no(`${r.line.name}: only ${qtyText(r.left)} can be returned.`, `qty:${r.index}`);
  }
  const lines = returnLines(bill, form.quantities);
  if (!lines.length) return no('Enter the quantity you are sending back.', `qty:${rows.find((r) => r.left > 0)?.index ?? 0}`);
  const { tax: _, ...totals } = returnTotals(bill, lines);
  const extra = money2(Math.max(0, totals.total - billPayState(bill, books.supplies).due));
  const number = nextDebitNoteNumber(form.date, books.purchases, invoices);
  const note: DebitNote = { id: newRecordId('D'), no: number, date: form.date, reason: form.reason, note: form.note.trim(), lines, ...totals, created: now };
  let target: Purchase | undefined;
  if (extra > 0 && form.settle === 'refund') {
    if (!isDate(form.refundDate) || form.refundDate < form.date || form.refundDate > today) {
      return no('Choose the date the money came back (on or after the debit note, not in the future).', 'refundDate');
    }
    note.refund = { amount: extra, date: form.refundDate, mode: form.refundMode || 'cash', reference: form.refundRef.trim() };
  } else if (extra > 0 && form.settle === 'adjust') {
    target = books.purchases.find((b) => b.id === form.adjustBillId);
    if (!target || billPayState(target, books.supplies).due < extra) return no('Choose the bill to take it off.', 'adjustBill');
    note.adjust = { amount: extra, billId: target.id, paymentId: newRecordId('Q') };
  }
  const stock = stockAfter(books.items, books.purchases, lines, [], false, form.date);
  if (stock.negative) {
    const { item, before } = stock.negative;
    return no(`${item.name}: only ${qtyText(before.stock ?? 0)} are in stock, so ${qtyText(lines.find((l) => supplierKey(l.name) === supplierKey(item.name))?.qty ?? 0)} cannot go back. Check the quantity, or correct the stock on the Item Details page.`);
  }
  const purchases = books.purchases.map((b) => {
    if (b.id === bill.id) return { ...b, returns: [...b.returns, note] };
    if (target && b.id === target.id) {
      return { ...b, payments: [...b.payments, { id: note.adjust!.paymentId, date: form.date, amount: extra, mode: 'other', reference: number, note: `Adjusted from debit note ${number} (goods returned on bill ${bill.billNo})`, debitNote: note.id }] };
    }
    return b;
  });
  const after = billPayState(purchases.find((b) => b.id === bill.id)!, books.supplies);
  const money = note.refund ? ` ${rupees(extra)} refund recorded.`
    : note.adjust ? ` ${rupees(extra)} taken off bill ${target!.billNo}.`
    : after.excess > 0 ? ` ${bill.supplierName} owes you ${rupees(after.excess)}. Use “Record refund” on the bill when they pay it.`
    : after.due > 0 ? ` You now owe ${rupees(after.due)} on this bill.` : '';
  // this message names the stock without the unit, as the original does
  const moved = stock.items
    ? books.items.flatMap((old, i) => (old.stock !== null && stock.items![i].stock !== old.stock ? [`${old.name} ${qtyText(old.stock)} → ${qtyText(stock.items![i].stock!)}`] : []))
    : [];
  return {
    books: { purchases, ...(stock.items ? { items: stock.items } : {}) },
    message: `Debit note ${number} saved: ${rupees(note.total)} of goods returned to ${bill.supplierName}.${money}${moved.length ? ` Stock: ${moved.slice(0, 3).join(', ')}.` : ''}`,
  };
}

export function planDeleteReturn(billId: string, noteId: string, books: Books): Outcome {
  const bill = books.purchases.find((b) => b.id === billId);
  const note = bill?.returns.find((r) => r.id === noteId);
  if (!bill || !note) return no('This debit note was already deleted elsewhere.');
  if (laterRefunds(note).length) return no(`Debit note ${note.no} has a refund recorded on it. Delete the refund first: close this and click the Paid tag of the bill.`);
  const target = note.adjust ? books.purchases.find((b) => b.id === note.adjust!.billId) : undefined;
  const stock = stockAfter(books.items, books.purchases, [], note.lines, false, note.date);
  const purchases = books.purchases.map((b) => {
    if (b.id === bill.id) return { ...b, returns: b.returns.filter((r) => r.id !== noteId) };
    if (target && b.id === target.id) return { ...b, payments: b.payments.filter((x) => x.id !== note.adjust!.paymentId) };
    return b;
  });
  return {
    books: { purchases, ...(stock.items ? { items: stock.items } : {}) },
    message: `Debit note ${note.no} deleted. The goods are back in stock${note.refund ? ', and the refund record is removed' : note.adjust ? `, and the ${rupees(note.adjust.amount)} on bill ${target?.billNo || ''} is removed` : ''}.`,
  };
}

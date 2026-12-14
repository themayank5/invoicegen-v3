/** suppliers.csv, purchases.csv and supplies.csv. */
import { pick, readTable, toCsv } from './csv';
import { STATES, isNotNo, isYes, jsonList, money2, newRecordId, normalizeState } from './values';

export interface Supplier {
  id: string; name: string; gstin: string; phone: string; email: string; address: string; state: string; active: boolean;
}

export interface BillPayment {
  id: string; date: string; amount: number; mode: string; reference: string; note: string; debitNote?: string;
}

export interface Amounts { taxable: number; cgst: number; sgst: number; igst: number; total: number }

/** One item on a bill, supply or debit note. Rates are before GST. */
export interface Line {
  name: string; hsn?: string; qty: number; unit?: string; rate: number; gst: number;
  fromSupply?: boolean; // on a final bill: the quantity comes from a supply
}

/** Goods sent back against a bill. */
export interface DebitNote extends Amounts {
  id: string; no: string; date: string; reason: string; note: string; lines: Line[]; created: string;
  refund?: { amount: number; date: string; mode: string; reference: string };
  refunds?: { id: string; date: string; amount: number; mode: string; reference: string; note: string }[];
  adjust?: { amount: number; billId: string; paymentId: string };
}

export interface Purchase extends Amounts {
  id: string; billNo: string; billDate: string; supplierId: string; supplierName: string;
  lines: Line[]; note: string; created: string; dueDate: string;
  payments: BillPayment[]; fromSupplies: string[]; returns: DebitNote[];
  blocked: boolean; // section 17(5): no GST credit on this bill
}

export interface Supply extends Amounts {
  id: string; challanNo: string; date: string; supplierId: string; supplierName: string;
  lines: Line[]; note: string; created: string; billId: string; payments: BillPayment[];
}

export const stateFromGstin = (gstin: string) => {
  const code = gstin.slice(0, 2);
  return STATES.some(([c]) => c === code) ? code : '';
};

const amounts = (v: Record<keyof Amounts, string>): Amounts => ({
  taxable: money2(v.taxable), cgst: money2(v.cgst), sgst: money2(v.sgst), igst: money2(v.igst), total: money2(v.total),
});

const amountCells = (a: Amounts) => [a.taxable, a.cgst, a.sgst, a.igst, a.total].map((n) => money2(n).toFixed(2));

const billPayments = (value: string): BillPayment[] =>
  jsonList<BillPayment>(value)
    .filter((p) => p && money2(p.amount) > 0)
    .map((p) => ({
      id: p.id || newRecordId('Q'), date: p.date || '', amount: money2(p.amount), mode: p.mode || 'cash',
      reference: p.reference || '', note: p.note || '', ...(p.debitNote ? { debitNote: String(p.debitNote) } : {}),
    }));

export function parseSuppliers(text: string): Supplier[] {
  const t = readTable(text);
  const columns = {
    id: t.column('id'), name: t.column('name', 'suppliername'), gstin: t.column('gstin'), phone: t.column('phone', 'mobile'),
    email: t.column('email'), address: t.column('address'), state: t.column('state'), active: t.column('active'),
  };
  return t.rows
    .map((row) => {
      const v = pick(row, columns);
      const gstin = v.gstin.toUpperCase();
      return { ...v, id: v.id || newRecordId('S'), gstin, state: normalizeState(v.state) || stateFromGstin(gstin), active: isNotNo(v.active) };
    })
    .filter((s) => s.name);
}

export function suppliersCsv(list: readonly Supplier[]): string {
  return toCsv(
    ['id', 'name', 'gstin', 'phone', 'email', 'address', 'state', 'active'],
    list.map((s) => [s.id, s.name, s.gstin, s.phone, s.email, s.address, s.state, s.active ? 'yes' : 'no']),
  );
}

export function parsePurchases(text: string): Purchase[] {
  const t = readTable(text);
  const columns = {
    id: t.column('id'), billNo: t.column('billno'), billDate: t.column('billdate'), supplierId: t.column('supplierid'),
    supplierName: t.column('supplier'), taxable: t.column('taxable'), cgst: t.column('cgst'), sgst: t.column('sgst'),
    igst: t.column('igst'), total: t.column('total'), lines: t.column('lines'), note: t.column('note'), created: t.column('created'),
    dueDate: t.column('duedate'), payments: t.column('payments'), fromSupplies: t.column('fromsupplies'),
    returns: t.column('returns'), blocked: t.column('creditblocked'),
  };
  return t.rows
    .map((row) => {
      const v = pick(row, columns);
      return {
        id: v.id || newRecordId('B'), billNo: v.billNo, billDate: v.billDate, supplierId: v.supplierId, supplierName: v.supplierName,
        ...amounts(v),
        lines: jsonList<Line>(v.lines), note: v.note, created: v.created, dueDate: v.dueDate,
        payments: billPayments(v.payments),
        fromSupplies: jsonList(v.fromSupplies).map(String),
        returns: jsonList<DebitNote>(v.returns).filter((r) => r && r.id && Array.isArray(r.lines)),
        blocked: isYes(v.blocked),
      };
    })
    .filter((b) => b.billNo || b.lines.length);
}

export function purchasesCsv(list: readonly Purchase[]): string {
  return toCsv(
    ['id', 'bill_no', 'bill_date', 'supplier_id', 'supplier', 'taxable', 'cgst', 'sgst', 'igst', 'total', 'lines', 'note', 'created', 'due_date', 'payments', 'from_supplies', 'returns', 'credit_blocked'],
    list.map((b) => [
      b.id, b.billNo, b.billDate, b.supplierId, b.supplierName, ...amountCells(b), JSON.stringify(b.lines), b.note, b.created,
      b.dueDate, JSON.stringify(b.payments), JSON.stringify(b.fromSupplies), JSON.stringify(b.returns), b.blocked ? 'yes' : '',
    ]),
  );
}

export function parseSupplies(text: string): Supply[] {
  const t = readTable(text);
  const columns = {
    id: t.column('id'), challanNo: t.column('challanno'), date: t.column('supplydate', 'date'), supplierId: t.column('supplierid'),
    supplierName: t.column('supplier'), taxable: t.column('taxable'), cgst: t.column('cgst'), sgst: t.column('sgst'),
    igst: t.column('igst'), total: t.column('total'), lines: t.column('lines'), note: t.column('note'), created: t.column('created'),
    billId: t.column('billid'), payments: t.column('payments'),
  };
  return t.rows
    .map((row) => {
      const v = pick(row, columns);
      return {
        id: v.id || newRecordId('C'), challanNo: v.challanNo, date: v.date, supplierId: v.supplierId, supplierName: v.supplierName,
        ...amounts(v),
        lines: jsonList<Line>(v.lines), note: v.note, created: v.created, billId: v.billId, payments: billPayments(v.payments),
      };
    })
    .filter((s) => s.challanNo || s.lines.length);
}

export function suppliesCsv(list: readonly Supply[]): string {
  return toCsv(
    ['id', 'challan_no', 'supply_date', 'supplier_id', 'supplier', 'taxable', 'cgst', 'sgst', 'igst', 'total', 'lines', 'note', 'created', 'bill_id', 'payments'],
    list.map((s) => [s.id, s.challanNo, s.date, s.supplierId, s.supplierName, ...amountCells(s), JSON.stringify(s.lines), s.note, s.created, s.billId, JSON.stringify(s.payments)]),
  );
}

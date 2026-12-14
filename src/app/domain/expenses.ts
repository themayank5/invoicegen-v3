import { pick, readTable, toCsv } from './csv';
import { isYes, money2, newRecordId } from './values';

export interface Expense {
  id: string; date: string; category: string; paidTo: string; billNo: string; gstin: string;
  taxable: number; gstRate: number; cgst: number; sgst: number; igst: number; total: number;
  payMode: string; reference: string; note: string; created: string; blocked: boolean;
}

export function parseExpenses(text: string): Expense[] {
  const t = readTable(text);
  const columns = {
    id: t.column('id'), date: t.column('date'), category: t.column('category'), paidTo: t.column('paidto', 'payee'),
    billNo: t.column('billno'), gstin: t.column('gstin'), taxable: t.column('taxable', 'amount'), gstRate: t.column('gstrate', 'gst'),
    cgst: t.column('cgst'), sgst: t.column('sgst'), igst: t.column('igst'), total: t.column('total'),
    payMode: t.column('paymode', 'mode'), reference: t.column('reference'), note: t.column('note'), created: t.column('created'),
    blocked: t.column('creditblocked'),
  };
  return t.rows
    .map((row) => {
      const v = pick(row, columns);
      const taxable = money2(v.taxable), cgst = money2(v.cgst), sgst = money2(v.sgst), igst = money2(v.igst);
      return {
        ...v,
        id: v.id || newRecordId('E'),
        category: v.category || 'Other',
        gstin: v.gstin.toUpperCase(),
        taxable, cgst, sgst, igst,
        gstRate: Number(v.gstRate) || 0,
        total: money2(v.total) || money2(taxable + cgst + sgst + igst),
        payMode: v.payMode || 'cash',
        blocked: isYes(v.blocked),
      };
    })
    .filter((x) => x.date && x.total > 0);
}

export function expensesCsv(list: readonly Expense[]): string {
  return toCsv(
    ['id', 'date', 'category', 'paid_to', 'bill_no', 'gstin', 'taxable', 'gst_rate', 'cgst', 'sgst', 'igst', 'total', 'pay_mode', 'reference', 'note', 'created', 'credit_blocked'],
    list.map((x) => [
      x.id, x.date, x.category, x.paidTo, x.billNo, x.gstin, money2(x.taxable).toFixed(2), x.gstRate,
      money2(x.cgst).toFixed(2), money2(x.sgst).toFixed(2), money2(x.igst).toFixed(2), money2(x.total).toFixed(2),
      x.payMode, x.reference, x.note, x.created, x.blocked ? 'yes' : '',
    ]),
  );
}

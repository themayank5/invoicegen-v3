import { dashRange } from '../features/dashboard/dashboard-figures';
import { gstr1Files } from './gstr-files';
import { Period, dueDate, periodList, returnData } from './gstr1';
import { gstr3bFigures } from './gstr3b';
import { Codes } from './hsn';
import { InvoiceRecord } from './invoices';
import { ReportBooks, periodFigures, receivables, topSellers } from './report-figures';

const seller = { name: 'Shop', gstin: '07AAAAA0000A1Z5', state: '07', taxMode: 'gst' };

function record(no: string, extra: Record<string, unknown> = {}, status: InvoiceRecord['status'] = 'saved'): InvoiceRecord {
  return {
    invoiceNo: no, customerName: 'Ravi', total: 236, invoiceDate: '2026-11-10', status,
    snapshot: {
      seller, meta: { no, date: '2026-11-10', due: '2026-11-20', pos: '07' }, customer: {}, priceMode: 'excl',
      items: [{ name: 'Rice', hsn: '100630', qty: 2, rate: 100, gst: 18, unit: 'Kg' }], ...extra,
    } as unknown as InvoiceRecord['snapshot'],
  };
}

const books = (invoices: InvoiceRecord[]): ReportBooks => ({
  invoices, payments: [], suppliers: [], purchases: [], supplies: [], expenses: [],
  items: [{ name: 'Rice', cost: 60 }] as unknown as ReportBooks['items'],
});

describe('the Dashboard figures', () => {
  it('counts sales, GST, profit and takes a returned credit note off them', () => {
    const credit = record('CN/1', { creditNote: { mode: 'return', against: 'INV/1' }, items: [{ name: 'Rice', qty: 1, rate: 100, gst: 18 }] }, 'creditnote');
    credit.total = 118;
    const data = books([record('INV/1'), credit, record('INV/2', {}, 'draft')]);
    const figures = periodFigures(data, ['2026-11-01', '2026-11-30']);
    expect(figures).toMatchObject({ invoices: 1, sales: 118, taxable: 100, gst: 18, profit: 40 });
    expect(topSellers(data, ['', '']).items).toEqual([{ name: 'Rice', total: 118, count: 1, qty: 1 }]);
    expect(periodFigures(data, ['2026-12-01', '2026-12-31']).sales).toBe(0);
  });

  it('sorts money owed by how late it is', () => {
    const owed = receivables(books([record('INV/1')]), ['', ''], '2026-12-31');
    expect(owed.buckets.d60).toEqual({ amount: 236, count: 1 });
    expect(owed.totals).toMatchObject({ owed: 236, overdueCount: 1, soonCount: 0 });
    expect(receivables(books([record('INV/1')]), ['', ''], '2026-11-15').totals.soonCount).toBe(1);
  });

  it('compares a month half over with the same days of the month before', () => {
    expect(dashRange('month', '2026-03-31')).toMatchObject({ from: '2026-03-01', to: '2026-03-31', prevFrom: '2026-02-01', prevTo: '2026-02-28' });
  });

  it('lists the periods to file, with their usual due dates', () => {
    const monthly = { frequency: 'monthly', bigTurnover: false };
    const periods = periodList([record('INV/1')], monthly, '2026-12-14');
    expect(periods.map((p) => p.id)).toEqual(['M:2026-12', 'M:2026-11']);
    expect(dueDate(periods[0], 'GSTR-1', monthly, '07')).toBe('2027-01-11');
    const quarterly = { frequency: 'quarterly', bigTurnover: false };
    const [current] = periodList([record('INV/1')], quarterly, '2026-12-14');
    expect(current.id).toBe('Q:2026-3');
    expect(dueDate(current, 'GSTR-3B', quarterly, '07')).toBe('2027-01-24');
  });

  const monthly = { frequency: 'monthly', bigTurnover: false };
  const november = () => periodList([record('INV/1')], monthly, '2026-12-14')[1];
  const codes = (...list: string[]): Codes => ({ hsn: list.map((c) => ({ c, d: 'Goods', low: 'goods', sac: false })), sac: [], byCode: new Map() });

  it('counts what stops a month from being filed', () => {
    const errors = (invoices: InvoiceRecord[], period: Period, known: Codes | null) =>
      returnData(invoices, period, monthly, known).problems.filter((p) => p.level === 'error').length;
    expect(errors([record('INV/1')], november(), codes('100630'))).toBe(0);
    // an unknown code, and a number used twice
    expect(errors([record('INV/1'), record('INV/1')], november(), codes())).toBe(2);
    expect(returnData([], november(), monthly, null).empty).toBe(true);
  });

  it('puts sales in their GSTR-1 sections and agrees with GSTR-3B', () => {
    const registered = record('INV/26-27/001', { customer: { gstin: '07AAAAA0000A1Z5' } });
    const far = record('INV/26-27/003', { meta: { pos: '27' }, items: [{ name: 'Rice', hsn: '100630', qty: 1000, rate: 200, gst: 5, unit: 'Kg' }] });
    far.total = 210000;
    const data = returnData([registered, far, record('INV/26-27/004')], november(), monthly, null);
    expect([data.b2b.length, data.b2cl.length, data.b2cs.length]).toEqual([1, 1, 1]);
    expect(data.docs[0]).toMatchObject({ total: 4, cancelled: 1, net: 3 });
    expect(data.totals).toMatchObject({ taxable: 200400, igst: 10000, cgst: 36, sgst: 36 });
    expect(gstr3bFigures(data).check.ok).toBe(true);
    expect(gstr1Files(data).map((f) => f.sheet)).toEqual(['b2b', 'b2cl', 'b2cs', 'hsn(b2b)', 'hsn(b2c)', 'docs']);
  });
});

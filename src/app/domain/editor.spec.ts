import { describe, expect, it } from 'vitest';
import { blankDraft, parseDraft } from './draft';
import { clampStock, isBlank, setDocType, startNew } from './editor';
import { fromQuotation, planSave, updateDraft } from './invoice-save';
import { InvoiceRecord } from './invoices';
import { Item } from './items';
import { refreshRowTaxes } from './row-tax';

type Loose = Record<string, any>;

const rice = { name: 'Rice', hsn: '100630', rate: 100, gst: 5, unit: 'Kg', stock: 4, active: true } as unknown as Item;
const next = (_date: string, quote: boolean) => (quote ? 'QTN/26-27/001' : 'INV/26-27/001');

const doc = (): Loose => {
  const d = blankDraft('2026-12-14') as Loose;
  d['seller'].name = 'Shop';
  d['seller'].state = '07';
  d['meta'].no = 'INV/26-27/001';
  d['meta'].pos = '07';
  d['items'] = [{ name: 'Rice', hsn: '100630', rate: 100, qty: 2, unit: 'Kg', gst: 5, disc: 0 }];
  return d;
};

const context = (invoices: InvoiceRecord[] = []) => ({
  nextNumber: () => 'INV/26-27/001', bigTurnover: false, books: { invoices, payments: [] }, filed: [], paper: 'a4', newDraftId: () => 'd1',
});

describe('the invoice being made', () => {
  it('lowers a quantity that is more than the stock', () => {
    const d = doc();
    d['items'][0].qty = 9;
    expect(clampStock(d, [rice])).toBe('Only 4 Kg of “Rice” in stock. The quantity was set to 4.');
    expect(d['items'][0].qty).toBe(4);
  });

  it('gets a quotation number and a valid-until date, and goes back', () => {
    const d = doc();
    setDocType(d, true, next);
    expect([d['meta'].no, d['meta'].valid]).toEqual(['QTN/26-27/001', '2026-12-29']);
    setDocType(d, false, next);
    expect([d['meta'].no, d['meta'].valid]).toEqual(['INV/26-27/001', '']);
  });

  it('starts again with an empty customer and row', () => {
    const d = doc();
    d['draftId'] = 'd1';
    expect(isBlank(d)).toBe(false);
    startNew(d, true, next, '2026-12-15');
    expect([isBlank(d), d['round'], d['draftId'], d['meta'].date]).toEqual([true, true, undefined, '2026-12-15']);
    expect(d['items']).toHaveLength(1);
  });

  it('takes the tax off every row when the business charges none', () => {
    const d = doc();
    d['seller'].taxMode = 'none';
    refreshRowTaxes(d, 'gst', [rice]);
    expect(d['items'][0].gst).toBe(0);
  });

  it('turns an old ₹ discount "on the final amount" into one before GST', () => {
    const read = parseDraft(JSON.stringify({ ...doc(), watermark: 'draft', discount: { type: 'amount', value: '5', basis: 'final' } }));
    expect([(read['discount'] as Loose)['basis'], read['watermark']]).toEqual(['taxable', 'paid']);
  });
});

describe('saving', () => {
  it('saves a paid invoice with its payment', () => {
    const plan = planSave(doc(), 'saved', context());
    const books = plan.change!({ invoices: [], payments: [] });
    expect([plan.problem, plan.no, plan.confirm]).toEqual(['', 'INV/26-27/001', undefined]);
    expect([books.invoices[0].status, books.invoices[0].total, books.payments[0].amount]).toEqual(['saved', 210, 210]);
  });

  it('asks before changing an issued invoice and keeps the earlier version', () => {
    const issued = planSave(doc(), 'saved', context()).change!({ invoices: [], payments: [] });
    const plan = planSave(doc(), 'saved', context(issued.invoices));
    expect(plan.confirm?.confirmLabel).toBe('Save over it anyway');
    const after = plan.change!(issued);
    expect(after.invoices).toHaveLength(1);
    expect((after.invoices[0].snapshot as Loose)['history']).toHaveLength(1);
  });

  it('refuses "Part paid" without an amount', () => {
    const plan = planSave({ ...doc(), watermark: 'partpaid' }, 'saved', context());
    expect([plan.field, plan.change]).toEqual(['part', undefined]);
  });

  it('keeps a draft without a number, in its place', () => {
    const books = planSave(doc(), 'draft', context()).change!({ invoices: [], payments: [] });
    const draft = books.invoices[0];
    expect([draft.status, draft.invoiceNo, draft.snapshot['draftId']]).toEqual(['draft', '', 'd1']);
    const edited = structuredClone(draft.snapshot) as Loose;
    edited['items'][0].qty = 3;
    const after = updateDraft(draft, edited, () => 'd2').change(books);
    expect([after.invoices.length, after.invoices[0].total, after.invoices[0].snapshot['draftId']]).toEqual([1, 315, 'd1']);
  });

  it('turns a quotation into an invoice that remembers it', () => {
    const quote = { invoiceNo: 'QTN/26-27/001', status: 'quotation', snapshot: { ...doc(), docType: 'quotation', convertedTo: 'x' } } as unknown as InvoiceRecord;
    const made = fromQuotation(quote, 'convert', () => 'INV/26-27/002', '2026-12-20');
    expect([made['docType'], made['quoteRef'], made['meta'].no, made['meta'].date, made['convertedTo']])
      .toEqual(['invoice', 'QTN/26-27/001', 'INV/26-27/002', '2026-12-20', undefined]);
  });
});

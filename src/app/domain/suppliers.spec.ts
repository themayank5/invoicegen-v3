
import { describe, expect, it } from 'vitest';
import { cleanPhone } from '../shared/contact-field';
import purchasesText from '../../testing/sample-data/purchases.csv' with { loader: 'text' };
import suppliersText from '../../testing/sample-data/suppliers.csv' with { loader: 'text' };
import suppliesText from '../../testing/sample-data/supplies.csv' with { loader: 'text' };
import { parsePurchases, parseSuppliers, parseSupplies } from './purchases';
import { matchesSupplier, sortSuppliers, supplierRows, supplierTotals } from './supplier-rows';
import { makeSupplier, purchasesSaveRisk, readSupplierImport, supplierTemplateCsv, suppliersSaveRisk } from './suppliers';

const suppliers = parseSuppliers(suppliersText);
const purchases = parsePurchases(purchasesText);
const supplies = parseSupplies(suppliesText);
const rows = supplierRows(suppliers, purchases, supplies);

describe('supplier figures', () => {
  // the numbers the original app shows for the sample data
  it('matches the cards of the original', () => {
    const totals = supplierTotals(rows, purchases, supplies);
    expect([totals.count, totals.withBills, totals.bought, totals.bills, totals.owed, totals.owing, totals.noGstin])
      .toEqual([6, 6, 60802.4, 7, 13916, 3, 1]);
    expect([totals.top?.supplier.name, totals.top?.total]).toEqual(['Agarwal Wholesale', 22853]);
  });

  it('lists by name until a column is clicked, and searches name, GSTIN, phone and address', () => {
    expect(sortSuppliers(rows, { key: null, dir: 'asc' })[0].supplier.name).toBe('Agarwal Wholesale');
    expect(sortSuppliers(rows, { key: 'total', dir: 'desc' })[1].supplier.name).toBe('Tiruppur Knits');
    expect(rows.filter((r) => matchesSupplier(r, 'kanpur')).map((r) => r.supplier.name)).toEqual(['Ganga Edible Oils']);
  });
});

describe('supplier files', () => {
  it('takes the state from the GSTIN and keeps an inactive supplier inactive', () => {
    const made = makeSupplier({ name: ' Nova ', gstin: '27aaaaa0000a1z5', phone: '', email: '', address: '', state: '' }, { ...suppliers[0], active: false });
    expect([made.id, made.name, made.gstin, made.state, made.active]).toEqual([suppliers[0].id, 'Nova', '27AAAAA0000A1Z5', '27', false]);
  });

  it('imports its own template only once rows are added', () => {
    expect(() => readSupplierImport(supplierTemplateCsv())).toThrow('only has the example row');
  });

  it('refuses to rewrite a file it would lose data from', () => {
    expect(suppliersSaveRisk(suppliersText)).toBe('');
    expect(purchasesSaveRisk(purchasesText)).toBe('');
    expect(suppliersSaveRisk('name,bank account\r\nA,1')).toContain('columns');
    expect(purchasesSaveRisk('bill_no,lines\r\n1,"[broken"')).toContain('cannot be read');
  });

  it('drops what cannot be part of a phone number', () => {
    expect(cleanPhone('ab+98 76-x')).toBe('+98 76-');
    expect(cleanPhone('+91 (98) 7')).toBe('+91 (98) 7');
  });
});

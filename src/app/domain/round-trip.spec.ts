/**
 * The golden files hold what the ORIGINAL app writes after reading the same input.
 * The Angular code must produce exactly that, or saving from it would change people's data.
 */
import sampledata_customers from '../../testing/sample-data/customers.csv' with { loader: 'text' };
import sampledata_items from '../../testing/sample-data/items.csv' with { loader: 'text' };
import sampledata_seller from '../../testing/sample-data/seller.csv' with { loader: 'text' };
import sampledata_bank from '../../testing/sample-data/bank.csv' with { loader: 'text' };
import sampledata_terms from '../../testing/sample-data/terms.csv' with { loader: 'text' };
import sampledata_invoices from '../../testing/sample-data/invoices.csv' with { loader: 'text' };
import sampledata_payments from '../../testing/sample-data/payments.csv' with { loader: 'text' };
import sampledata_suppliers from '../../testing/sample-data/suppliers.csv' with { loader: 'text' };
import sampledata_purchases from '../../testing/sample-data/purchases.csv' with { loader: 'text' };
import sampledata_supplies from '../../testing/sample-data/supplies.csv' with { loader: 'text' };
import sampledata_expenses from '../../testing/sample-data/expenses.csv' with { loader: 'text' };
import golden_customers from '../../testing/golden/customers.csv' with { loader: 'text' };
import golden_items from '../../testing/golden/items.csv' with { loader: 'text' };
import golden_seller from '../../testing/golden/seller.csv' with { loader: 'text' };
import golden_bank from '../../testing/golden/bank.csv' with { loader: 'text' };
import golden_terms from '../../testing/golden/terms.csv' with { loader: 'text' };
import golden_invoices from '../../testing/golden/invoices.csv' with { loader: 'text' };
import golden_payments from '../../testing/golden/payments.csv' with { loader: 'text' };
import golden_suppliers from '../../testing/golden/suppliers.csv' with { loader: 'text' };
import golden_purchases from '../../testing/golden/purchases.csv' with { loader: 'text' };
import golden_supplies from '../../testing/golden/supplies.csv' with { loader: 'text' };
import golden_expenses from '../../testing/golden/expenses.csv' with { loader: 'text' };
import messy_customers from '../../testing/messy/customers.csv' with { loader: 'text' };
import messy_items from '../../testing/messy/items.csv' with { loader: 'text' };
import messy_seller from '../../testing/messy/seller.csv' with { loader: 'text' };
import messy_bank from '../../testing/messy/bank.csv' with { loader: 'text' };
import messy_terms from '../../testing/messy/terms.csv' with { loader: 'text' };
import messy_invoices from '../../testing/messy/invoices.csv' with { loader: 'text' };
import messy_payments from '../../testing/messy/payments.csv' with { loader: 'text' };
import messy_suppliers from '../../testing/messy/suppliers.csv' with { loader: 'text' };
import messy_purchases from '../../testing/messy/purchases.csv' with { loader: 'text' };
import messy_supplies from '../../testing/messy/supplies.csv' with { loader: 'text' };
import messy_expenses from '../../testing/messy/expenses.csv' with { loader: 'text' };
import messygolden_customers from '../../testing/messy-golden/customers.csv' with { loader: 'text' };
import messygolden_items from '../../testing/messy-golden/items.csv' with { loader: 'text' };
import messygolden_seller from '../../testing/messy-golden/seller.csv' with { loader: 'text' };
import messygolden_bank from '../../testing/messy-golden/bank.csv' with { loader: 'text' };
import messygolden_terms from '../../testing/messy-golden/terms.csv' with { loader: 'text' };
import messygolden_invoices from '../../testing/messy-golden/invoices.csv' with { loader: 'text' };
import messygolden_payments from '../../testing/messy-golden/payments.csv' with { loader: 'text' };
import messygolden_suppliers from '../../testing/messy-golden/suppliers.csv' with { loader: 'text' };
import messygolden_purchases from '../../testing/messy-golden/purchases.csv' with { loader: 'text' };
import messygolden_supplies from '../../testing/messy-golden/supplies.csv' with { loader: 'text' };
import messygolden_expenses from '../../testing/messy-golden/expenses.csv' with { loader: 'text' };
import { csvSafeText, parseCsv, toCsv } from './csv';
import { customersCsv, parseCustomers } from './customers';
import { expensesCsv, parseExpenses } from './expenses';
import { invoicesCsv, parseInvoices } from './invoices';
import { itemsCsv, parseItems } from './items';
import { parsePayments, paymentsCsv } from './payments';
import { banksCsv, parseBanks, parseSellers, parseTerms, sellersCsv, termsCsv } from './profiles';
import { parsePurchases, parseSuppliers, parseSupplies, purchasesCsv, suppliersCsv, suppliesCsv } from './purchases';

type Case = [string, string, string];

const writers: Record<string, (text: string) => string> = {
  'customers.csv': (t) => customersCsv(parseCustomers(t)),
  'items.csv': (t) => itemsCsv(parseItems(t, true)),
  'seller.csv': (t) => sellersCsv(parseSellers(t)),
  'bank.csv': (t) => banksCsv(parseBanks(t)),
  'terms.csv': (t) => termsCsv(parseTerms(t)),
  'invoices.csv': (t) => invoicesCsv(parseInvoices(t)),
  'payments.csv': (t) => paymentsCsv(parsePayments(t)),
  'suppliers.csv': (t) => suppliersCsv(parseSuppliers(t)),
  'purchases.csv': (t) => purchasesCsv(parsePurchases(t)),
  'supplies.csv': (t) => suppliesCsv(parseSupplies(t)),
  'expenses.csv': (t) => expensesCsv(parseExpenses(t)),
};

const samples: Case[] = [
  ['customers.csv', sampledata_customers, golden_customers],
  ['items.csv', sampledata_items, golden_items],
  ['seller.csv', sampledata_seller, golden_seller],
  ['bank.csv', sampledata_bank, golden_bank],
  ['terms.csv', sampledata_terms, golden_terms],
  ['invoices.csv', sampledata_invoices, golden_invoices],
  ['payments.csv', sampledata_payments, golden_payments],
  ['suppliers.csv', sampledata_suppliers, golden_suppliers],
  ['purchases.csv', sampledata_purchases, golden_purchases],
  ['supplies.csv', sampledata_supplies, golden_supplies],
  ['expenses.csv', sampledata_expenses, golden_expenses],
];

const messy: Case[] = [
  ['customers.csv', messy_customers, messygolden_customers],
  ['items.csv', messy_items, messygolden_items],
  ['seller.csv', messy_seller, messygolden_seller],
  ['bank.csv', messy_bank, messygolden_bank],
  ['terms.csv', messy_terms, messygolden_terms],
  ['invoices.csv', messy_invoices, messygolden_invoices],
  ['payments.csv', messy_payments, messygolden_payments],
  ['suppliers.csv', messy_suppliers, messygolden_suppliers],
  ['purchases.csv', messy_purchases, messygolden_purchases],
  ['supplies.csv', messy_supplies, messygolden_supplies],
  ['expenses.csv', messy_expenses, messygolden_expenses],
];

// reading a file drops its byte order mark, here and in the browser
const noMark = (text: string) => text.replace(/^\uFEFF/, '');

describe('data files', () => {
  it.each([...samples, ...messy])('%s matches the original app', (name, input, golden) => {
    const written = writers[name](input);
    expect(written.startsWith('\uFEFF')).toBe(true);
    expect(noMark(written)).toBe(noMark(golden));
  });

  it('keeps commas, quotes, line breaks and formula-like text', () => {
    const row = ['a, b', 'say "hi"', 'line 1\nline 2', '=SUM(A1)', "'=already", '-42'];
    expect(parseCsv(toCsv(['a', 'b', 'c', 'd', 'e', 'f'], [row]))[1]).toEqual(row);
    expect(csvSafeText('=SUM(A1)')).toBe("'=SUM(A1)");
    expect(csvSafeText('-42')).toBe('-42');
  });

  it('rejects an unclosed quote', () => {
    expect(() => parseCsv('name\n"broken')).toThrow(/unclosed/);
  });
});

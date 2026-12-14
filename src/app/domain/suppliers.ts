/** What the Suppliers page does with suppliers.csv: the form, the CSV import and the checks before a rewrite. */
import { csvSafeText, readTable } from './csv';
import { Supplier, parsePurchases, parseSuppliers, stateFromGstin } from './purchases';
import { checkGstin, phoneProblem } from './validation';
import { newRecordId, normalizeState } from './values';

export const supplierKey = (name: string): string => name.trim().toLowerCase();

export interface SupplierInput { name: string; gstin: string; phone: string; email: string; address: string; state: string }

export function makeSupplier(input: SupplierInput, original: Supplier | null): Supplier {
  const gstin = input.gstin.trim().toUpperCase();
  return {
    id: original?.id ?? newRecordId('S'),
    name: input.name.trim(),
    gstin,
    phone: input.phone.trim(),
    email: input.email.trim(),
    address: input.address.trim(),
    state: normalizeState(input.state) || stateFromGstin(gstin),
    active: original?.active ?? true,
  };
}

/** The same bytes as the original's template, which quotes its header row too. */
export function supplierTemplateCsv(): string {
  const rows = [
    ['Supplier name', 'GSTIN', 'Phone', 'Email', 'Address', 'State'],
    ['EXAMPLE - Agarwal Wholesale (this row is not imported)', '07ABCPE1234F1ZD', '9876543210', 'agarwal@example.com', 'Naya Bazar, New Delhi 110006', 'Delhi'],
  ];
  return `﻿${rows.map((row) => row.map((v) => `"${csvSafeText(v).replace(/"/g, '""')}"`).join(',')).join('\r\n')}\r\n`;
}

export function readSupplierImport(text: string): { suppliers: Supplier[]; examples: number } {
  const all = parseSuppliers(text);
  const example = /^example\b/i;
  const examples = all.filter((s) => example.test(s.name)).length;
  const suppliers = all.filter((s) => !example.test(s.name)).map((s) => ({ ...s, id: newRecordId('S') }));
  if (!suppliers.length) {
    throw new Error(examples
      ? 'The file only has the example row. Add your suppliers below it (or replace it), then import again.'
      : 'No supplier rows were found. Each row needs a Supplier name.');
  }
  return { suppliers, examples };
}

/** What an import tells the user about rows worth a second look. */
export const importProblems = (added: readonly Supplier[]) => ({
  gstin: added.filter((s) => s.gstin && checkGstin(s.gstin).status !== 'ok').length,
  phone: added.filter((s) => s.phone && phoneProblem(s.phone)).length,
});

export function suppliersSaveRisk(text: string): string {
  const table = readTable(text);
  const fields = [['id'], ['name', 'suppliername'], ['gstin'], ['phone', 'mobile'], ['email'], ['address'], ['state'], ['active']];
  if (fields.filter((names) => table.column(...names) >= 0).length !== table.headers.length) return 'it has columns the app does not know';
  const skipped = table.rows.length - parseSuppliers(text).length;
  return skipped ? `${skipped} row(s) have no supplier name` : '';
}

const PURCHASE_COLUMNS = ['id', 'billno', 'billdate', 'supplierid', 'supplier', 'taxable', 'cgst', 'sgst', 'igst', 'total', 'lines', 'note', 'created', 'duedate', 'payments', 'fromsupplies', 'returns', 'creditblocked'];

const isList = (text: string) => {
  try {
    return Array.isArray(JSON.parse(text));
  } catch {
    return false;
  }
};

export function purchasesSaveRisk(text: string): string {
  const table = readTable(text);
  if (table.headers.some((header) => !PURCHASE_COLUMNS.includes(header))) return 'it has columns the app does not know';
  const lists = ['lines', 'payments', 'fromsupplies', 'returns'].map((name) => table.column(name)).filter((i) => i >= 0);
  if (table.rows.some((row) => lists.some((i) => row[i]?.trim() && !isList(row[i])))) return 'a list inside it cannot be read';
  const skipped = table.rows.length - parsePurchases(text).length;
  return skipped ? `${skipped} row(s) have no bill number and no items` : '';
}

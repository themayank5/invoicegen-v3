/** Why rewriting supplies.csv would lose data, or ''. */
import { readTable } from './csv';
import { parseSupplies } from './purchases';

const COLUMNS = ['id', 'challanno', 'supplydate', 'date', 'supplierid', 'supplier', 'taxable', 'cgst', 'sgst', 'igst', 'total', 'lines', 'note', 'created', 'billid', 'payments'];

const isList = (text: string) => {
  try {
    return Array.isArray(JSON.parse(text));
  } catch {
    return false;
  }
};

export function suppliesSaveRisk(text: string): string {
  const table = readTable(text);
  if (table.headers.some((header) => !COLUMNS.includes(header))) return 'it has columns the app does not know';
  const lists = ['lines', 'payments'].map((name) => table.column(name)).filter((i) => i >= 0);
  if (table.rows.some((row) => lists.some((i) => row[i]?.trim() && !isList(row[i])))) return 'a list inside it cannot be read';
  const skipped = table.rows.length - parseSupplies(text).length;
  return skipped ? `${skipped} row(s) have no challan number and no items` : '';
}

import { readTable, toCsv } from './csv';

const STATUSES = ['draft', 'quotation', 'creditnote', 'debitnote', 'cancelled'] as const;
export type InvoiceStatus = (typeof STATUSES)[number] | 'saved';

/** The whole invoice as it was saved. Typed further when the invoice page is ported. */
export interface InvoiceSnapshot {
  meta: Record<string, unknown>;
  items: unknown[];
  terms?: { list?: string[]; text?: string };
  [key: string]: unknown;
}

export interface InvoiceRecord {
  invoiceNo: string;
  customerName: string;
  total: number;
  invoiceDate: string;
  status: InvoiceStatus;
  snapshot: InvoiceSnapshot;
}

const toStatus = (value: string): InvoiceStatus =>
  STATUSES.find((status) => status === value.trim().toLowerCase()) ?? 'saved';

/** Older invoices kept the terms as one block of text. */
function withTermsList(snapshot: InvoiceSnapshot): InvoiceSnapshot {
  if (Array.isArray(snapshot.terms?.list)) return snapshot;
  const text = typeof snapshot.terms?.text === 'string' ? snapshot.terms.text : '';
  return { ...snapshot, terms: { list: text.split(/\r?\n/).map((term) => term.trim()).filter(Boolean) } };
}

export function parseInvoices(text: string): InvoiceRecord[] {
  const table = readTable(text);
  if (!table.headers.length) throw new Error('invoices.csv is empty.');
  const columns = {
    invoiceNo: table.column('invoiceno'),
    customerName: table.column('customername'),
    total: table.column('total'),
    invoiceDate: table.column('invoicedate'),
    snapshot: table.column('snapshot'),
  };
  const missing = Object.entries(columns).find(([, index]) => index < 0);
  if (missing) throw new Error(`invoices.csv is missing the required "${missing[0]}" column.`);
  const status = table.column('status');

  return table.rows.map((row, index) => {
    const line = index + 2;
    let snapshot: InvoiceSnapshot;
    try {
      snapshot = withTermsList(JSON.parse(row[columns.snapshot]));
    } catch (error) {
      throw new Error(`Invoice archive row ${line} has an invalid snapshot: ${(error as Error).message}`);
    }
    if (!snapshot.meta || !Array.isArray(snapshot.items)) {
      throw new Error(`Invoice archive row ${line} does not contain a valid invoice snapshot.`);
    }
    const total = Number(row[columns.total]);
    if (!Number.isFinite(total)) throw new Error(`Invoice archive row ${line} has an invalid total.`);
    return {
      invoiceNo: row[columns.invoiceNo],
      customerName: row[columns.customerName],
      total,
      invoiceDate: row[columns.invoiceDate],
      status: status >= 0 ? toStatus(String(row[status] || '')) : 'saved',
      snapshot,
    };
  });
}

export function invoicesCsv(list: readonly InvoiceRecord[]): string {
  return toCsv(
    ['invoice_no', 'customer_name', 'total', 'invoice_date', 'status', 'snapshot'],
    list.map((r) => [r.invoiceNo, r.customerName, r.total.toFixed(2), r.invoiceDate, r.status, JSON.stringify(r.snapshot)]),
  );
}

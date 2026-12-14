/**
 * Writes invoices.csv and payments.csv, moves stock by the difference in what the invoices sell, and adds the
 * edit log rows. Both files are read afresh first.
 */
import { PictureFolder, storePicture } from './image-assets';
import { readTable } from '../../domain/csv';
import { BooksChange } from '../../domain/invoice-changes';
import { InvoiceRecord, invoicesCsv, parseInvoices } from '../../domain/invoices';
import { Item, parseItems } from '../../domain/items';
import { Books } from '../../domain/ledger';
import { parsePayments, paymentsCsv } from '../../domain/payments';
import { shortDate } from '../../domain/format';
import { appendToLog, changeRows } from './edit-log';
import { saveItems } from './save-items';
import { WritableFolder, writeText } from './writable-folder';

async function read(folder: WritableFolder, name: string, optional = false): Promise<string> {
  try {
    return await (await (await folder.getFileHandle(name)).getFile()).text();
  } catch (error) {
    if (!optional || (error as Error).name !== 'NotFoundError') throw error;
    return '';
  }
}

function risk(file: string, text: string, fields: string[][], kept: number): void {
  const table = readTable(text);
  const why = fields.filter((names) => table.column(...names) >= 0).length !== table.headers.length ? 'it has columns the app does not know'
    : table.rows.length !== kept ? `${table.rows.length - kept} row(s) cannot be read` : '';
  if (why) throw new Error(`Not saved. Rewriting ${file} would lose data: ${why}. Correct the file first.`);
}

/** Quantity of each item sold: saved invoices, less goods a credit note put back in stock. */
function sold(invoices: readonly InvoiceRecord[]): Map<string, number> {
  const usage = new Map<string, number>();
  for (const r of invoices) {
    const back = r.status === 'creditnote' && !!(r.snapshot['creditNote'] as { restock?: boolean })?.restock && !r.snapshot['cancelled'];
    if (r.status !== 'saved' && !back) continue;
    for (const line of r.snapshot.items as { name?: string; qty?: unknown }[]) {
      const name = String(line.name || '').trim().toLowerCase();
      const qty = (Number(line.qty) || 0) * (back ? -1 : 1);
      if (name && qty) usage.set(name, (usage.get(name) || 0) + qty);
    }
  }
  return usage;
}

export function stockChange(items: Item[], before: readonly InvoiceRecord[], after: readonly InvoiceRecord[]): Item[] | null {
  const was = sold(before), now = sold(after);
  let changed = false;
  const next = items.map((item) => {
    const name = item.name.trim().toLowerCase();
    const delta = (now.get(name) || 0) - (was.get(name) || 0);
    if (!delta || item.stock === null || item.stock === undefined) return item;
    changed = true;
    return { ...item, stock: Math.round((item.stock - delta) * 100) / 100 };
  });
  return changed ? next : null;
}

export interface SavedInvoices {
  books: Books;
  items?: Item[];
  /** Set when the invoices were saved but the stock could not be. */
  stockFailed: boolean;
}

/** A new invoice carries its logo and signature inside it: they are stored as files, and only referred to. */
async function storePictures(folder: WritableFolder, invoices: readonly InvoiceRecord[]): Promise<InvoiceRecord[]> {
  const inline = (value: unknown): value is string => typeof value === 'string' && value.startsWith('data:image/');
  const out: InvoiceRecord[] = [];
  for (const record of invoices) {
    const snap = record.snapshot as { seller?: { logo?: unknown }; sign?: { sig?: unknown } };
    const logo = snap.seller?.logo, sig = snap.sign?.sig;
    if (!inline(logo) && !inline(sig)) {
      out.push(record);
      continue;
    }
    const snapshot = { ...record.snapshot } as Record<string, any>;
    if (inline(logo)) snapshot['seller'] = { ...snapshot['seller'], logo: await storePicture(folder as unknown as PictureFolder, logo) };
    if (inline(sig)) snapshot['sign'] = { ...snapshot['sign'], sig: await storePicture(folder as unknown as PictureFolder, sig) };
    out.push({ ...record, snapshot: snapshot as InvoiceRecord['snapshot'] });
  }
  return out;
}

export async function saveInvoices(folder: WritableFolder, gstSeller: boolean, change: BooksChange): Promise<SavedInvoices> {
  const invoiceText = await read(folder, 'invoices.csv');
  const paymentText = await read(folder, 'payments.csv', true);
  const before: Books = { invoices: parseInvoices(invoiceText), payments: paymentText.trim() ? parsePayments(paymentText) : [] };
  let after = change(before);
  if (after.invoices !== before.invoices) after = { ...after, invoices: await storePictures(folder, after.invoices) };
  const invoicesChanged = after.invoices !== before.invoices;
  const paymentsChanged = after.payments !== before.payments;

  // nothing is written until both files are known to be safe to rewrite
  if (invoicesChanged) risk('invoices.csv', invoiceText, [['invoiceno'], ['customername'], ['total'], ['invoicedate'], ['status'], ['snapshot']], before.invoices.length);
  if (paymentsChanged && paymentText.trim()) {
    risk('payments.csv', paymentText, [['paymentid', 'id'], ['date', 'paymentdate'], ['invoiceno', 'invoice', 'invoicenumber'], ['customername', 'customer'], ['amount'], ['mode', 'paymentmode'], ['reference', 'ref', 'referenceno'], ['note', 'notes'], ['auto']], before.payments.length);
  }
  if (invoicesChanged) await writeText(folder, 'invoices.csv', invoicesCsv(after.invoices));
  if (paymentsChanged) await writeText(folder, 'payments.csv', paymentsCsv(after.payments));

  try {
    const rows: string[][] = [];
    if (invoicesChanged) {
      // the whole document is compared as one thing
      const flat = (r: InvoiceRecord) => ({ status: r.status, 'invoice no': r.invoiceNo, date: r.invoiceDate, customer: r.customerName, total: r.total, 'document contents': contents(r), key: `${r.invoiceNo}|${r.status === 'creditnote' || r.status === 'debitnote' ? r.status : 'inv'}` });
      rows.push(...changeRows('Invoice / note', before.invoices.map(flat), after.invoices.map(flat), (r) => r.key, (r) => `${r['invoice no']} (${r.customer || 'no customer'})`));
    }
    if (paymentsChanged) rows.push(...changeRows('Payment', before.payments, after.payments, (p) => p.id, (p) => `${p.invoiceNo || p.id} ${shortDate(p.date || '')}`));
    await appendToLog(folder, rows);
  } catch (error) {
    console.warn('Could not write the edit log.', error); // never undoes a save that worked
  }

  const saved: SavedInvoices = { books: after, stockFailed: false };
  if (!invoicesChanged) return saved;
  try {
    const text = await read(folder, 'items.csv');
    if (stockChange(parseItems(text, gstSeller), before.invoices, after.invoices)) {
      saved.items = await saveItems(folder, gstSeller, (items) => stockChange(items, before.invoices, after.invoices) ?? items);
    }
  } catch (error) {
    console.error('Could not update stock after saving the invoice.', error);
    saved.stockFailed = true;
  }
  return saved;
}

/** A fingerprint of the saved document, as the original app logs it. */
function contents(r: InvoiceRecord): string {
  const text = JSON.stringify(r.snapshot ?? null);
  return `${text.length}:${text.split('').reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 0)}`;
}

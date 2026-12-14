import { Customer } from '../domain/customers';
import { restoreRecord } from '../domain/invoice-changes';
import { InvoiceRecord } from '../domain/invoices';
import { Item } from '../domain/items';
import { restoreCustomers } from './database/customer-changes';
import { DatabaseService } from './database/database.service';
import { restoreItems } from './database/item-changes';
import type { TrashEntry } from './trash';

// Loaded when something is restored from the Trash.

const sameInvoice = (list: readonly InvoiceRecord[], record: InvoiceRecord) =>
  !!record.invoiceNo && list.some((i) => i.invoiceNo === record.invoiceNo && i.status === record.status);

/** Puts one record back, or says why it cannot. */
export async function putBack(database: DatabaseService, entry: TrashEntry): Promise<void> {
  const refuse = (message: string) => (left: readonly unknown[]) => {
    if (left.length) throw new Error(message);
  };
  if (entry.kind === 'invoice') {
    const record = entry.data as InvoiceRecord;
    await database.updateInvoices((books) => {
      if (sameInvoice(books.invoices, record)) throw new Error(`${entry.label} already exists, so it was not restored again.`);
      return restoreRecord(record, entry.index)(books);
    });
  } else if (entry.kind === 'customer') {
    const one = [{ customer: entry.data as Customer, index: entry.index }];
    await database.updateCustomers(restoreCustomers(one, refuse('A customer with the same name and details already exists.')));
  } else {
    const one = [{ item: entry.data as Item, index: entry.index }];
    await database.updateItems(restoreItems(one, refuse('An item with this name already exists.')));
  }
}

/** Puts many records back, one kind at a time, and reports the ids that went in after each kind is saved. */
export async function putAllBack(database: DatabaseService, entries: readonly TrashEntry[], saved: (done: Set<string>, skipped: number) => void): Promise<void> {
  for (const kind of ['invoice', 'customer', 'item'] as const) {
    const chosen = entries.filter((e) => e.kind === kind);
    if (!chosen.length) continue;
    // newest delete first, and each batch in list order, so every record returns to its own position
    const ordered = [...chosen].sort((a, b) => b.deletedAt - a.deletedAt || a.index - b.index);
    let skipped: string[] = []; // ids that stay in the trash
    const keep = (left: readonly { id: string }[]) => (skipped = left.map((e) => e.id));
    if (kind === 'invoice') {
      await database.updateInvoices((books) => {
        let next = books;
        skipped = [];
        for (const e of ordered) {
          const record = e.data as InvoiceRecord;
          if (sameInvoice(next.invoices, record)) skipped.push(e.id);
          else next = restoreRecord(record, e.index)(next);
        }
        return next;
      });
    } else if (kind === 'customer') {
      await database.updateCustomers(restoreCustomers(ordered.map((e) => ({ id: e.id, customer: e.data as Customer, index: e.index })), keep));
    } else {
      await database.updateItems(restoreItems(ordered.map((e) => ({ id: e.id, item: e.data as Item, index: e.index })), keep));
    }
    saved(new Set(chosen.map((e) => e.id).filter((id) => !skipped.includes(id))), skipped.length);
  }
}

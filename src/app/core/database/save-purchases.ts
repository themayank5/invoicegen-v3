/**
 * Saving on the Purchase Bills page. One action can change purchases.csv, supplies.csv and items.csv together,
 * so every file is read afresh and checked before any of them is written.
 */
import { itemsCsv, itemsSaveRisk, parseItems } from '../../domain/items';
import { Books } from '../../domain/purchase-figures';
import { Outcome, refused } from '../../domain/purchase-plans';
import { parsePurchases, parseSuppliers, parseSupplies, purchasesCsv, suppliesCsv } from '../../domain/purchases';
import { purchasesSaveRisk } from '../../domain/suppliers';
import { suppliesSaveRisk } from '../../domain/purchase-risk';
import { appendToLog, changeRows } from './edit-log';
import { WritableFolder, writeText } from './writable-folder';

export type BooksPlan = (current: Books) => Outcome;

export interface SavedBooks {
  books: Books;
  message: string;
}

async function read(folder: WritableFolder, name: string): Promise<string> {
  try {
    return await (await (await folder.getFileHandle(name)).getFile()).text();
  } catch (error) {
    if ((error as Error).name === 'NotFoundError') return '';
    throw error;
  }
}

export async function saveBooks(folder: WritableFolder, gstSeller: boolean, plan: BooksPlan): Promise<SavedBooks> {
  const text = {
    suppliers: await read(folder, 'suppliers.csv'),
    purchases: await read(folder, 'purchases.csv'),
    supplies: await read(folder, 'supplies.csv'),
    items: await read(folder, 'items.csv'),
  };
  const before: Books = {
    suppliers: parseSuppliers(text.suppliers),
    purchases: parsePurchases(text.purchases),
    supplies: parseSupplies(text.supplies),
    items: text.items ? parseItems(text.items, gstSeller) : [],
  };
  const outcome = plan(before);
  if (refused(outcome)) throw new Error(outcome.error);
  const after: Books = { ...before, ...outcome.books };

  const supplierName = (id: string) => before.suppliers.find((s) => s.id === id)?.name || 'supplier';
  // purchases first, then supplies, then stock: the order the original writes in
  const files = [
    {
      name: 'purchases.csv', changed: !!outcome.books.purchases,
      risk: () => purchasesSaveRisk(text.purchases),
      write: () => purchasesCsv(after.purchases),
      rows: () => changeRows('Purchase bill', before.purchases, after.purchases, (b) => b.id, (b) => `${b.billNo || b.id} (${supplierName(b.supplierId)})`),
    },
    {
      name: 'supplies.csv', changed: !!outcome.books.supplies,
      risk: () => suppliesSaveRisk(text.supplies),
      write: () => suppliesCsv(after.supplies),
      rows: () => changeRows('Stock in', before.supplies, after.supplies, (s) => s.id || s.challanNo, (s) => s.challanNo || s.id || 'stock in'),
    },
    {
      name: 'items.csv', changed: !!outcome.books.items,
      risk: () => itemsSaveRisk(text.items, gstSeller),
      write: () => itemsCsv(after.items),
      rows: () => changeRows('Item', before.items, after.items, (i) => i.name.toLowerCase(), (i) => i.name || '(no name)'),
    },
  ].filter((file) => file.changed);

  for (const file of files) {
    const risk = file.risk();
    if (risk) throw new Error(`Not saved. Rewriting ${file.name} would lose data: ${risk}. Correct the file first.`);
  }
  for (const file of files) {
    await writeText(folder, file.name, file.write());
    try {
      await appendToLog(folder, file.rows());
    } catch (error) {
      console.warn('Could not write the edit log.', error); // never undoes a save that worked
    }
  }
  return { books: after, message: outcome.message };
}

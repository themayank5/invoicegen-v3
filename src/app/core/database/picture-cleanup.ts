/**
 * A one-time step for an older data folder: pictures still written inside invoices.csv and seller.csv
 * are moved into the images folder, and the CSV files keep only a reference to each.
 */
import { InvoiceRecord, parseInvoices } from '../../domain/invoices';
import { readProfileImport } from '../../domain/profile-rules';
import { saveInvoices } from './save-invoices';
import { saveProfiles } from './save-profiles';
import { WritableFolder } from './writable-folder';

const inline = (value: unknown): boolean => typeof value === 'string' && /^data:image\//i.test(value);

const hasPictures = (record: InvoiceRecord): boolean => {
  const snapshot = record.snapshot as { seller?: { logo?: unknown }; sign?: { sig?: unknown } };
  return inline(snapshot.seller?.logo) || inline(snapshot.sign?.sig);
};

async function file(folder: FileSystemDirectoryHandle, name: string): Promise<File | null> {
  try {
    return await (await folder.getFileHandle(name)).getFile();
  } catch {
    return null;
  }
}

/** The file as it was, kept once beside it. */
async function keepCopy(folder: FileSystemDirectoryHandle, name: string, copy: string): Promise<void> {
  if (await file(folder, copy)) return;
  const source = await file(folder, name);
  if (!source) return;
  const writable = await (await folder.getFileHandle(copy, { create: true })).createWritable();
  await writable.write(await source.arrayBuffer());
  await writable.close();
}

export interface Cleaned {
  /** Bytes of invoices.csv and seller.csv together. */
  before: number;
  after: number;
}

/** Null when there is nothing to move. */
export async function movePictures(folder: FileSystemDirectoryHandle, gstSeller: boolean): Promise<Cleaned | null> {
  const text = async (name: string) => (await file(folder, name))?.text() ?? '';
  const invoiceText = await text('invoices.csv');
  const sellerText = await text('seller.csv');
  const invoiceNeeds = invoiceText.includes('data:image/') && parseInvoices(invoiceText).some(hasPictures);
  const sellerNeeds = sellerText.includes('data:image/')
    && readProfileImport('seller', sellerText).some((s) => inline(s.logo) || inline(s.sig));
  if (!invoiceNeeds && !sellerNeeds) return null;

  const size = async () => ((await file(folder, 'invoices.csv'))?.size ?? 0) + ((await file(folder, 'seller.csv'))?.size ?? 0);
  const before = await size();
  const target = folder as unknown as WritableFolder;
  if (invoiceNeeds) {
    await keepCopy(folder, 'invoices.csv', 'invoices.before-image-cleanup.csv');
    await saveInvoices(target, gstSeller, (books) => ({ ...books, invoices: [...books.invoices] }));
  }
  if (sellerNeeds) {
    await keepCopy(folder, 'seller.csv', 'seller.before-image-cleanup.csv');
    await saveProfiles(target, 'seller', (sellers) => [...sellers]);
  }
  return { before, after: await size() };
}

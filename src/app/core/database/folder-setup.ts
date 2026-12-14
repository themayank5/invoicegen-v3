/** Makes the data files of a folder that does not have them all. */
import { customersCsv } from '../../domain/customers';
import { invoicesCsv } from '../../domain/invoices';
import { itemsCsv } from '../../domain/items';
import { banksCsv, sellersCsv, termsCsv } from '../../domain/profiles';
import { Folder, missingFiles } from './folder-checks';
import { WritableFolder, writeText } from './writable-folder';

/** Each new file has its header row only. Gives the names of the files made. */
export async function createMissingFiles(folder: Folder): Promise<string[]> {
  const empty = {
    customers: () => customersCsv([]), items: () => itemsCsv([]), seller: () => sellersCsv([]),
    bank: () => banksCsv([]), terms: () => termsCsv([]), invoices: () => invoicesCsv([]),
  };
  const made: string[] = [];
  for (const kind of await missingFiles(folder)) {
    await writeText(folder as unknown as WritableFolder, `${kind}.csv`, empty[kind]());
    made.push(`${kind}.csv`);
  }
  return made;
}

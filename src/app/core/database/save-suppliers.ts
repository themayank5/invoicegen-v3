import { Purchase, Supplier, parsePurchases, parseSuppliers, parseSupplies, purchasesCsv, suppliersCsv } from '../../domain/purchases';
import { purchasesSaveRisk, suppliersSaveRisk } from '../../domain/suppliers';
import { saveRecords } from './save-records';
import { SupplierChange } from './supplier-changes';
import { WritableFolder } from './writable-folder';

/** A file that an older data folder may not have reads as empty. */
async function readIfThere(folder: WritableFolder, name: string): Promise<string> {
  try {
    return await (await (await folder.getFileHandle(name)).getFile()).text();
  } catch (error) {
    if ((error as Error).name === 'NotFoundError') return '';
    throw error;
  }
}

export const saveSuppliers = (folder: WritableFolder, change: SupplierChange): Promise<Supplier[]> =>
  saveRecords(folder, {
    file: 'suppliers.csv',
    kind: 'Supplier',
    optional: true,
    parse: parseSuppliers,
    write: suppliersCsv,
    risk: suppliersSaveRisk,
    key: (s) => s.id,
    label: (s) => s.name || s.id,
  }, change);

/**
 * Saves an edited supplier, and puts the new name on their purchase bills. Both files are checked before
 * either one is written.
 */
export async function saveSupplierEdit(folder: WritableFolder, supplier: Supplier, change: SupplierChange) {
  const text = await readIfThere(folder, 'purchases.csv');
  const renamed = (b: Purchase) => b.supplierId === supplier.id && b.supplierName !== supplier.name;
  const rename = !!text && parsePurchases(text).some(renamed);
  const risk = rename ? purchasesSaveRisk(text) : '';
  if (risk) throw new Error(`Not saved. Rewriting purchases.csv would lose data: ${risk}. Correct the file first.`);

  const suppliers = await saveSuppliers(folder, change);
  if (!rename) return { suppliers };
  const purchases = await saveRecords<Purchase>(folder, {
    file: 'purchases.csv',
    kind: 'Purchase bill',
    parse: parsePurchases,
    write: purchasesCsv,
    risk: purchasesSaveRisk,
    key: (b) => b.id,
    label: (b) => `${b.billNo || b.id} (${b.supplierName || 'supplier'})`,
  }, (list) => list.map((b) => (renamed(b) ? { ...b, supplierName: supplier.name } : b)));
  return { suppliers, purchases };
}

/** Why a supplier cannot be deleted, or ''. */
export function supplierInUse(name: string, bills: number, challans: number): string {
  if (bills) return `${name} has ${bills} purchase bill${bills === 1 ? '' : 's'}, so it cannot be deleted. Delete the bills first.`;
  if (challans) return `${name} has ${challans} challan${challans === 1 ? '' : 's'}, so it cannot be deleted. Delete the challans first (Purchase Bills › Not billed).`;
  return '';
}

/** Deletes a supplier who has no bills and no challans, judged by the files as they are now. */
export async function deleteSupplier(folder: WritableFolder, supplier: Supplier, change: SupplierChange): Promise<Supplier[]> {
  const bills = parsePurchases(await readIfThere(folder, 'purchases.csv')).filter((b) => b.supplierId === supplier.id);
  const challans = parseSupplies(await readIfThere(folder, 'supplies.csv')).filter((s) => s.supplierId === supplier.id);
  const refusal = supplierInUse(supplier.name, bills.length, challans.length);
  if (refusal) throw new Error(refusal);
  return saveSuppliers(folder, change);
}

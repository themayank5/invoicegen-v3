import { Item, itemsCsv, itemsSaveRisk, parseItems } from '../../domain/items';
import { saveRecords } from './save-records';
import { WritableFolder } from './writable-folder';

export type ItemChange = (current: Item[]) => Item[];

export const saveItems = (folder: WritableFolder, gstSeller: boolean, change: ItemChange): Promise<Item[]> =>
  saveRecords(folder, {
    file: 'items.csv',
    kind: 'Item',
    parse: (text) => parseItems(text, gstSeller),
    write: itemsCsv,
    risk: (text) => itemsSaveRisk(text, gstSeller),
    key: (i) => i.name.toLowerCase(),
    label: (i) => i.name || '(no name)',
  }, change);

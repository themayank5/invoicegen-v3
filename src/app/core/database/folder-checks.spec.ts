import { Folder, folderState, innerDataFolder, isSampleFolder, missingFiles } from './folder-checks';
import { createMissingFiles } from './folder-setup';
import { changeRows } from './edit-log';

const missing = () => Object.assign(new Error('missing'), { name: 'NotFoundError' });

/** A folder in memory: file texts, and folders inside it. */
function folder(name: string, files: Record<string, string> = {}, inner: Folder[] = []) {
  return {
    name,
    files,
    async getFileHandle(file: string, options?: { create?: boolean }) {
      if (!(file in files) && !options?.create) throw missing();
      return {
        getFile: async () => ({ text: async () => files[file] }),
        createWritable: async () => ({
          write: async (text: string) => void (files[file] = text),
          close: async () => undefined,
          abort: async () => undefined,
        }),
      };
    },
    async *values() {
      for (const entry of inner) yield Object.assign(entry, { kind: 'directory' });
    },
  } as unknown as Folder & { files: Record<string, string> };
}

const data = (row = '') => Object.fromEntries(['customers', 'items', 'seller', 'bank', 'terms', 'invoices'].map((k) => [`${k}.csv`, `name\r\n${row}`]));

describe('looking at a chosen folder', () => {
  it('lists the data files a folder lacks, and makes only those', async () => {
    const target = folder('new', { 'items.csv': 'name\r\nSoap' });
    expect(await missingFiles(target)).toEqual(['customers', 'seller', 'bank', 'terms', 'invoices']);
    expect(await createMissingFiles(target)).toHaveLength(5);
    expect(target.files['items.csv']).toBe('name\r\nSoap');
    expect(await folderState(target)).toEqual({ complete: true, records: true });
    expect(await missingFiles(target)).toEqual([]);
  });

  it('means the one folder inside that holds the data', async () => {
    const inside = folder('InvoiceGen Data', data('Asha'));
    expect(await innerDataFolder(folder('Documents', {}, [inside]))).toBe(inside);
    // the chosen folder has records of its own: it is the one meant
    expect(await innerDataFolder(folder('mine', data('Asha'), [inside]))).toBeNull();
    // two of them: nothing is guessed
    expect(await innerDataFolder(folder('both', {}, [inside, folder('old', data('Ravi'))]))).toBeNull();
  });

  it('knows the sample folder by its README', async () => {
    expect(await isSampleFolder(folder('s', { 'README.txt': '﻿InvoiceGen sample data\r\n' }))).toBe(true);
    expect(await isSampleFolder(folder('s', { 'README.txt': 'My notes' }))).toBe(false);
    expect(await isSampleFolder(folder('s'))).toBe(false);
  });
});

describe('the edit log', () => {
  it('does not write pictures into the log', () => {
    const rows = changeRows('Seller profile', [{ name: 'A', logo: 'data:image/png;base64,AA', sig: null }], [{ name: 'A', logo: 'asset:1.png', sig: 'asset:2.png' }], (r) => r.name, (r) => r.name);
    expect(rows).toEqual([]);
  });
});

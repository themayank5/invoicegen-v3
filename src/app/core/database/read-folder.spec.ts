import { ReadableFolder, readFolder } from './read-folder';

const folderOf = (files: Record<string, string>): ReadableFolder => ({
  async getFileHandle(name) {
    if (!(name in files)) throw new DOMException('missing', 'NotFoundError');
    return { getFile: async () => ({ text: async () => files[name] }) };
  },
});

const minimal: Record<string, string> = {
  'customers.csv': 'name,address\r\n"Asha","Pune"\r\n',
  'items.csv': 'name,hsn/sac,rate\r\n',
  'seller.csv': 'name,address\r\n',
  'bank.csv': 'bank\r\n',
  'terms.csv': 'set_name,term\r\n',
  'invoices.csv': 'invoice_no,customer_name,total,invoice_date,status,snapshot\r\n',
};

describe('readFolder', () => {
  it('reads an older folder that has only the six main files', async () => {
    const data = await readFolder(folderOf(minimal));
    expect(data.customers.map((c) => c.name)).toEqual(['Asha']);
    expect(data.expenses).toEqual([]);
  });

  it('names a missing file', async () => {
    const files = { ...minimal };
    delete files['bank.csv'];
    await expect(readFolder(folderOf(files))).rejects.toThrow(/missing bank\.csv/);
  });

  it('names the file that cannot be read', async () => {
    await expect(readFolder(folderOf({ ...minimal, 'invoices.csv': 'wrong\r\n' }))).rejects.toThrow(/^invoices\.csv:/);
  });
});
